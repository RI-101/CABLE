"""
ARKS automation worker — queue poller entry point.

Run:  python main.py

Lifecycle:
  1. Poll `automation_jobs` every POLL_INTERVAL seconds for jobs whose
     `status IN ('pending', 'retrying')` and `scheduled_at <= now()`.
  2. Atomically claim a job (UPDATE status='processing' WHERE id=... AND status IN (...)).
  3. Fetch network credentials, decrypt.
  4. Get or warm a HathwayAgent for that network (reused across jobs).
  5. Execute action; upload screenshots; write `automation_jobs.result`.
  6. On failure: increment attempts. If under max_attempts → status='retrying'
     with exponential backoff. Otherwise → status='failed'.

The agent cache is in-process; if you scale to multiple workers, each
maintains its own cache (that's fine — at most N+1 logins per network
where N is your worker count).
"""

from __future__ import annotations

import asyncio
import os
import sys
import signal
from datetime import datetime, timezone
from typing import Any

from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger  # noqa: E402
from utils.supabase_client import get_client  # noqa: E402
from utils.encryption import decrypt  # noqa: E402
from utils.storage import upload_screenshot  # noqa: E402
from utils.retry import next_attempt_at  # noqa: E402
from hathway_agent import HathwayAgent  # noqa: E402
from actions.activate import perform_activate  # noqa: E402
from actions.dashboard_sync import perform_dashboard_sync  # noqa: E402
from actions.quick_recharge import perform_quick_recharge  # noqa: E402
from actions.customer_master_sync import perform_customer_master_sync  # noqa: E402


_log = get_logger()
_POLL_INTERVAL = int(os.environ.get("POLL_INTERVAL", "10"))
_MAX_CONCURRENT = int(os.environ.get("MAX_CONCURRENT", "3"))

_agents: dict[str, HathwayAgent] = {}
_agent_lock = asyncio.Lock()
# Per-network lock — jobs within a network must serialize because they
# share the same Playwright Page. Cross-network concurrency is allowed.
_network_locks: dict[str, asyncio.Lock] = {}
_network_locks_guard = asyncio.Lock()
_shutdown = asyncio.Event()


async def get_network_lock(network_id: str) -> asyncio.Lock:
    async with _network_locks_guard:
        if network_id not in _network_locks:
            _network_locks[network_id] = asyncio.Lock()
        return _network_locks[network_id]


# -------------------------------------------------------------
# Job claiming & status updates
# -------------------------------------------------------------

async def claim_jobs(batch: int) -> list[dict[str, Any]]:
    """Atomically claim up to `batch` pending/retrying jobs.

    Uses an UPDATE with a CTE/subquery so two workers don't claim the
    same row. supabase-py doesn't expose CTEs cleanly via its REST
    builder, so we run two phases: select candidate IDs, then update
    those IDs only if still pending. Small race window is acceptable
    (the update is idempotent because we check status='pending').
    """
    client = get_client()
    now_iso = datetime.now(timezone.utc).isoformat()

    candidates = (
        client.table("automation_jobs")
        .select("id, network_id, customer_id, job_type, payload, attempts")
        .in_("status", ["pending", "retrying"])
        .lte("scheduled_at", now_iso)
        .order("scheduled_at")
        .limit(batch)
        .execute()
    )
    rows = candidates.data or []
    if not rows:
        return []

    claimed = []
    for row in rows:
        result = (
            client.table("automation_jobs")
            .update(
                {
                    "status": "processing",
                    "started_at": now_iso,
                    "attempts": row["attempts"] + 1,
                }
            )
            .eq("id", row["id"])
            .in_("status", ["pending", "retrying"])
            .execute()
        )
        if result.data:
            claimed.append({**row, "attempts": row["attempts"] + 1})
    return claimed


async def mark_completed(
    job: dict[str, Any], result: dict[str, Any], proof_url: str | None
) -> None:
    client = get_client()
    client.table("automation_jobs").update(
        {
            "status": "completed",
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "result": result,
            "proof_screenshot_url": proof_url,
            "error_message": None,
        }
    ).eq("id", job["id"]).execute()


async def mark_failed(
    job: dict[str, Any], err: str, proof_url: str | None, retry: bool
) -> None:
    client = get_client()
    payload: dict[str, Any] = {
        "error_message": err,
        "proof_screenshot_url": proof_url,
    }
    if retry:
        payload["status"] = "retrying"
        payload["scheduled_at"] = next_attempt_at(job["attempts"])
    else:
        payload["status"] = "failed"
        payload["completed_at"] = datetime.now(timezone.utc).isoformat()
    client.table("automation_jobs").update(payload).eq("id", job["id"]).execute()


# -------------------------------------------------------------
# Network credentials & agent pooling
# -------------------------------------------------------------

async def get_agent(network_id: str) -> HathwayAgent | None:
    async with _agent_lock:
        existing = _agents.get(network_id)
        if existing and await existing.is_session_alive():
            return existing

        client = get_client()
        net_resp = (
            client.table("networks")
            .select("id, name, hathway_username_encrypted, hathway_password_encrypted, is_active")
            .eq("id", network_id)
            .limit(1)
            .execute()
        )
        rows = net_resp.data or []
        if not rows:
            _log.error(f"network {network_id} not found")
            return None
        net = rows[0]
        if not net["is_active"]:
            _log.warning(f"network {network_id} inactive — skipping")
            return None
        if not net["hathway_username_encrypted"] or not net["hathway_password_encrypted"]:
            _log.warning(f"network {net['name']} has no credentials — skipping")
            return None

        try:
            username = decrypt(net["hathway_username_encrypted"])
            password = decrypt(net["hathway_password_encrypted"])
        except Exception as e:
            _log.error(f"decrypt failed for {net['name']}: {e}")
            return None

        if existing:
            await existing.close()

        agent = HathwayAgent(network_id, username, password)
        await agent.start()
        login_result = await agent.ensure_logged_in()
        if not login_result["success"]:
            _log.error(f"login failed for {net['name']}: {login_result['message']}")
            await agent.close()
            return None

        _agents[network_id] = agent
        return agent


# -------------------------------------------------------------
# Job execution
# -------------------------------------------------------------

def _test_mode() -> bool:
    """TEST_MODE defaults to TRUE for safety. Set TEST_MODE=false in
    production explicitly to enable real browser automation."""
    return os.environ.get("TEST_MODE", "true").lower() in ("true", "1", "yes")


async def run_job(job: dict[str, Any]) -> None:
    job_id = job["id"]
    job_type = job["job_type"]
    network_id = job["network_id"]
    payload = job.get("payload") or {}
    _log.info(f"job {job_id[:8]} type={job_type} network={network_id[:8]} attempt={job['attempts']}")

    # TEST_MODE hard-stop: log the job and mark it completed without
    # launching a browser or touching Hathway. Per spec — TEST_MODE
    # defaults to true; only explicit TEST_MODE=false hits the portal.
    if _test_mode():
        _log.info(
            f"job {job_id[:8]} TEST_MODE skip — would have run {job_type} "
            f"for network {network_id[:8]} with payload={payload}"
        )
        client = get_client()
        client.table("automation_jobs").update({
            "status": "completed",
            "completed_at": datetime.now(timezone.utc).isoformat(),
            "result": {
                "test_mode": True,
                "skipped": True,
                "would_run": job_type,
                "payload": payload,
            },
        }).eq("id", job_id).execute()
        return

    # Serialize jobs within a network — they share the same browser page
    net_lock = await get_network_lock(network_id)
    async with net_lock:
        await _run_job_locked(job, job_id, job_type, network_id, payload)


async def _run_job_locked(job, job_id, job_type, network_id, payload):
    agent = await get_agent(network_id)
    if agent is None:
        await mark_failed(
            job,
            "agent unavailable — check network credentials or login status",
            None,
            retry=job["attempts"] < 3,
        )
        return

    try:
        if job_type == "activate":
            result = await perform_activate(
                agent.page,
                payload.get("stb_number", ""),
                network_id,
                job_id,
                payload.get("plan"),
            )
        elif job_type == "dashboard_sync":
            await agent.ensure_on_home()
            result = await perform_dashboard_sync(agent.page, network_id, job_id)
        elif job_type == "recharge":
            await agent.ensure_on_home()
            result = await perform_quick_recharge(
                agent.page,
                payload.get("stb_number", ""),
                network_id,
                job_id,
            )
        elif job_type == "customer_master_sync":
            await agent.ensure_on_home()
            result = await perform_customer_master_sync(agent, network_id, job_id)
        else:
            await mark_failed(job, f"unknown job_type {job_type}", None, retry=False)
            return
    except Exception as e:
        _log.exception(f"job {job_id[:8]} crashed")
        await mark_failed(
            job, f"crash: {e}", None, retry=job["attempts"] < 3
        )
        return

    # Upload last screenshot as proof
    proof_url: str | None = None
    screenshots = result.get("screenshots") or []
    if screenshots:
        proof_url = upload_screenshot(screenshots[-1], network_id, job_id)

    if result.get("success"):
        await mark_completed(job, result, proof_url)
        _log.info(f"job {job_id[:8]} completed")
    else:
        await mark_failed(
            job,
            result.get("message", "unknown failure"),
            proof_url,
            retry=job["attempts"] < 3 and not result.get("permanent", False),
        )
        _log.warning(f"job {job_id[:8]} failed: {result.get('message')}")


# -------------------------------------------------------------
# Main loop
# -------------------------------------------------------------

async def loop() -> None:
    _log.info(
        f"worker started · poll={_POLL_INTERVAL}s · concurrency={_MAX_CONCURRENT} · "
        f"test_mode={os.environ.get('TEST_MODE', 'true')}"
    )
    while not _shutdown.is_set():
        try:
            jobs = await claim_jobs(_MAX_CONCURRENT)
            if jobs:
                await asyncio.gather(*(run_job(j) for j in jobs), return_exceptions=True)
            else:
                try:
                    await asyncio.wait_for(_shutdown.wait(), timeout=_POLL_INTERVAL)
                except asyncio.TimeoutError:
                    pass
        except Exception as e:
            _log.exception(f"poller crashed in outer loop: {e}")
            await asyncio.sleep(5)

    _log.info("worker shutting down — closing agents")
    for agent in list(_agents.values()):
        await agent.close()
    _agents.clear()


def _install_signal_handlers(loop_: asyncio.AbstractEventLoop) -> None:
    def _on_signal():
        _log.info("received shutdown signal")
        _shutdown.set()

    for sig in (signal.SIGINT, signal.SIGTERM):
        try:
            loop_.add_signal_handler(sig, _on_signal)
        except NotImplementedError:
            # Windows doesn't support add_signal_handler
            pass


def main() -> int:
    loop_ = asyncio.new_event_loop()
    asyncio.set_event_loop(loop_)
    _install_signal_handlers(loop_)
    try:
        loop_.run_until_complete(loop())
    finally:
        loop_.close()
    return 0


if __name__ == "__main__":
    sys.exit(main())
