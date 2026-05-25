"""
Recharge flow (job_type='recharge').

Sequence:
  1. frmAssignPlan.aspx → search by stb_number, dismiss modals
  2. Guard: STB not found → raise ticket to Pack Manager, stop
  3. Main TV tab
  4. Read subscriber status + Valid Upto from plans grid
  5. Guard: status Inactive → raise ticket to Pack Manager, stop
  6. Recharge:
       Valid Upto in the future → Quick Recharge button
       Expired / no date        → tick Challrenew (renew-all) → Submit
  7. Parse new Valid Upto → update DB:
       plan_expiry       = new Valid Upto from Hathway
       service_started_at = old plan_expiry (previous expiry = start of new period)
  8. Retrack: Main TV → BtnRetract
  9. Any unrecoverable error → raise ticket to Pack Manager
"""

from __future__ import annotations

import asyncio
import os
import re
from datetime import date
from typing import Any
from urllib.parse import urljoin

from playwright.async_api import Page

from utils.logger import get_logger
from utils.screenshot import capture
from utils.supabase_client import get_client
from actions.activate import (
    ASSIGNPLAN_PAGE,
    SEARCH_INPUT,
    SEARCH_BTN,
    MAIN_TV_TAB,
    POST_SUBMIT_CONFIRM_BTNS,
    _unlock_and_fill,
    _dismiss_modals,
)

_log = get_logger()

QUICK_RECHARGE_BTN = "#MasterBody_btnQuickRecharge"
CHALLRENEW_CB      = "#MasterBody_Challrenew"
RETRACK_BTN        = "#MasterBody_BtnRetract"


def _is_test_mode() -> bool:
    return os.environ.get("TEST_MODE", "true").lower() in ("true", "1", "yes")


# ------------------------------------------------------------------
# Date parsing helpers
# ------------------------------------------------------------------

def _parse_hathway_date(text: str) -> date | None:
    """Parse dd/mm/yyyy from Hathway page text."""
    m = re.search(r"(\d{2})/(\d{2})/(\d{4})", text)
    if not m:
        return None
    try:
        return date(int(m.group(3)), int(m.group(2)), int(m.group(1)))
    except ValueError:
        return None


def _extract_valid_upto(body_text: str) -> date | None:
    """Find the first Valid Upto date in the plans grid body text."""
    idx = body_text.find("Valid Upto")
    if idx == -1:
        idx = 0
    snippet = body_text[idx: idx + 400]
    return _parse_hathway_date(snippet)


def _is_inactive(body_text: str) -> bool:
    """Return True if the subscriber status shown on the page is Inactive."""
    m = re.search(r"status\s*[:\s]+(\w+)", body_text.lower())
    if m:
        return m.group(1).strip() in ("inactive", "inactve")
    return False


# ------------------------------------------------------------------
# Ticket helper
# ------------------------------------------------------------------

async def _raise_ticket(
    network_id: str,
    customer_id: str,
    job_id: str,
    reason: str,
    screenshot_url: str | None = None,
) -> None:
    """Insert an open ticket assigned to the Pack Manager of this network."""
    try:
        db = get_client()
        pm = (
            db.table("users")
            .select("id")
            .eq("network_id", network_id)
            .eq("role", "pack_manager")
            .limit(1)
            .execute()
        )
        assigned_to = (pm.data or [{}])[0].get("id")

        db.table("tickets").insert({
            "ticket_type":       "complaint",
            "customer_id":       customer_id,
            "network_id":        network_id,
            "assigned_to":       assigned_to,
            "status":            "open",
            "priority":          "high",
            "complaint_type":    "other",
            "description":       f"[Auto] Recharge failed for job {job_id[:8]}: {reason}",
            "screenshot_url":    screenshot_url,
            "automation_job_id": job_id,
        }).execute()
        _log.info(f"ticket raised → pack_manager ({assigned_to}) reason={reason!r}")
    except Exception as e:
        _log.error(f"failed to raise ticket: {e}")


# ------------------------------------------------------------------
# DB helpers
# ------------------------------------------------------------------

def _get_customer(network_id: str, stb_number: str) -> dict | None:
    db = get_client()
    r = (
        db.table("customers")
        .select("id, plan_expiry, service_started_at, status")
        .eq("network_id", network_id)
        .eq("stb_number", stb_number)
        .limit(1)
        .execute()
    )
    return (r.data or [None])[0]


def _update_customer_after_recharge(
    customer_id: str,
    new_expiry: date,
    old_expiry: date | None,
) -> None:
    """
    After a successful recharge:
      plan_expiry        = new Valid Upto from Hathway
      service_started_at = old plan_expiry (previous expiry = start of new period)
      status             = active
    """
    db = get_client()
    payload: dict[str, Any] = {
        "plan_expiry": new_expiry.isoformat(),
        "status":      "active",
    }
    if old_expiry:
        payload["service_started_at"] = old_expiry.isoformat()
    db.table("customers").update(payload).eq("id", customer_id).execute()


# ------------------------------------------------------------------
# Main action
# ------------------------------------------------------------------

async def perform_quick_recharge(
    page: Page, stb_number: str, network_id: str, job_id: str
) -> dict[str, Any]:
    log_tag = f"recharge[{network_id[:8]}/{stb_number}]"
    _log.info(f"{log_tag} start (test_mode={_is_test_mode()})")
    shots: list[str] = []

    customer = _get_customer(network_id, stb_number)
    if not customer:
        _log.warning(f"{log_tag} customer not found in DB")

    # ── 1. Navigate & search ──────────────────────────────────────
    target = urljoin(page.url, ASSIGNPLAN_PAGE)
    try:
        await page.goto(target, wait_until="networkidle", timeout=20_000)
    except Exception as e:
        msg = f"navigation failed: {e}"
        if customer:
            shots.append(await capture(page, "rch_nav_err", job_id))
            await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
        return {"success": False, "message": msg, "screenshots": shots}

    await asyncio.sleep(1.2)
    await _dismiss_modals(page)

    try:
        await _unlock_and_fill(page, SEARCH_INPUT, stb_number)
        await page.click(SEARCH_BTN, force=True, timeout=5_000)
        await page.wait_for_load_state("networkidle", timeout=15_000)
    except Exception as e:
        msg = f"search failed: {e}"
        shots.append(await capture(page, "rch_search_err", job_id))
        if customer:
            await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
        return {"success": False, "message": msg, "screenshots": shots}

    await asyncio.sleep(1.5)
    await _dismiss_modals(page)

    # ── 2. Guard: STB not found ───────────────────────────────────
    if not await page.query_selector("#MasterBody_GridVC_btnServiceDt_0"):
        msg = f"STB {stb_number} not found on Hathway portal"
        shots.append(await capture(page, "rch_not_found", job_id))
        if customer:
            await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
        return {"success": False, "message": msg, "permanent": True, "screenshots": shots}

    # ── 3. Main TV tab ────────────────────────────────────────────
    try:
        await page.click(MAIN_TV_TAB, force=True, timeout=5_000)
        await page.wait_for_load_state("networkidle", timeout=10_000)
    except Exception as e:
        msg = f"Main TV tab failed: {e}"
        shots.append(await capture(page, "rch_maintv_err", job_id))
        if customer:
            await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
        return {"success": False, "message": msg, "screenshots": shots}

    await asyncio.sleep(2)
    await _dismiss_modals(page)
    shots.append(await capture(page, "rch_01_main_tv", job_id))

    body_text = await page.evaluate("() => document.body.innerText")

    # ── 4. Guard: Inactive subscriber ────────────────────────────
    if _is_inactive(body_text):
        msg = f"subscriber {stb_number} is Inactive — no action taken"
        _log.warning(f"{log_tag} {msg}")
        shots.append(await capture(page, "rch_inactive", job_id))
        if customer:
            await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
        return {"success": False, "message": msg, "permanent": True, "screenshots": shots}

    # ── 5. Read Valid Upto from grid ──────────────────────────────
    hathway_expiry = _extract_valid_upto(body_text)
    _log.info(f"{log_tag} Hathway Valid Upto = {hathway_expiry}")

    # ── 6. Recharge ───────────────────────────────────────────────
    # Capture old DB expiry now — used as service_started_at after recharge.
    db_expiry: date | None = None
    if customer and customer.get("plan_expiry"):
        db_expiry = date.fromisoformat(customer["plan_expiry"])
    today = date.today()
    plan_is_active = hathway_expiry is not None and hathway_expiry >= today

    if _is_test_mode():
        action = "Quick Recharge" if plan_is_active else "Challrenew + Submit"
        return {
            "success":  True,
            "message":  f"test_mode: would run {action} for {stb_number} (expiry={hathway_expiry})",
            "test_mode": True,
            "screenshots": shots,
        }

    if plan_is_active:
        _log.info(f"{log_tag} plan active until {hathway_expiry} → Quick Recharge")
        try:
            await page.click(QUICK_RECHARGE_BTN, force=True, timeout=5_000)
            await page.wait_for_load_state("networkidle", timeout=20_000)
        except Exception as e:
            msg = f"Quick Recharge click failed: {e}"
            shots.append(await capture(page, "rch_qr_err", job_id))
            if customer:
                await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
            return {"success": False, "message": msg, "screenshots": shots}
    else:
        _log.info(f"{log_tag} plan expired (expiry={hathway_expiry}) → Challrenew + Submit")
        try:
            cb = await page.query_selector(CHALLRENEW_CB)
            if cb:
                await cb.check(force=True, timeout=5_000)
                await asyncio.sleep(0.8)
            await page.click(QUICK_RECHARGE_BTN, force=True, timeout=5_000)
            await page.wait_for_load_state("networkidle", timeout=20_000)
        except Exception as e:
            msg = f"Challrenew + Submit failed: {e}"
            shots.append(await capture(page, "rch_renew_err", job_id))
            if customer:
                await _raise_ticket(network_id, customer["id"], job_id, msg, shots[-1])
            return {"success": False, "message": msg, "screenshots": shots}

    await asyncio.sleep(2.5)

    for sel in POST_SUBMIT_CONFIRM_BTNS:
        try:
            el = await page.query_selector(sel)
            if el and await el.is_visible():
                await el.click(timeout=2_000, force=True)
                await asyncio.sleep(1)
        except Exception:
            continue

    shots.append(await capture(page, "rch_02_post_submit", job_id))

    # ── 8. Update DB after recharge ───────────────────────────────
    # service_started_at = old plan_expiry (previous expiry = start of new period)
    # plan_expiry        = new Valid Upto from Hathway
    body_after = await page.evaluate("() => document.body.innerText")
    new_expiry = _extract_valid_upto(body_after)
    _log.info(f"{log_tag} new Valid Upto after recharge = {new_expiry}")

    if new_expiry and customer:
        _update_customer_after_recharge(
            customer["id"],
            new_expiry=new_expiry,
            old_expiry=hathway_expiry,   # old Hathway expiry = start of new period
        )
        _log.info(
            f"{log_tag} DB updated: plan_expiry={new_expiry}, "
            f"service_started_at={hathway_expiry}"
        )
    elif customer:
        _log.warning(f"{log_tag} could not parse new Valid Upto — DB not updated")

    # ── 9. Retrack ────────────────────────────────────────────────
    _log.info(f"{log_tag} clicking Retrack")
    try:
        await _dismiss_modals(page)
        await page.click(RETRACK_BTN, force=True, timeout=5_000)
        await page.wait_for_load_state("networkidle", timeout=15_000)
        await asyncio.sleep(2)
        await _dismiss_modals(page)
    except Exception as e:
        _log.warning(f"{log_tag} Retrack failed (non-fatal): {e}")

    shots.append(await capture(page, "rch_03_retrack", job_id))

    return {
        "success":    True,
        "message":    f"recharged {stb_number}, new expiry={new_expiry}",
        "new_expiry": new_expiry.isoformat() if new_expiry else None,
        "screenshots": shots,
    }
