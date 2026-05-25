"""
Run dashboard_sync against every active network with credentials.
Inserts a fresh metrics snapshot into public.network_metrics.

Usage:  python sync_all_networks.py
"""

from __future__ import annotations

import asyncio
import sys
import uuid
from urllib.parse import urljoin
from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from hathway_agent import HathwayAgent
from actions.dashboard_sync import perform_dashboard_sync


_log = get_logger("sync-all")


async def sync_one(network: dict) -> dict:
    nid = network["id"]
    name = network["name"]
    _log.info(f"[{name}] starting sync")
    try:
        u = decrypt(network["hathway_username_encrypted"])
        p = decrypt(network["hathway_password_encrypted"])
    except Exception as e:
        return {"network": name, "success": False, "error": f"decrypt: {e}"}

    agent = HathwayAgent(nid, u, p)
    try:
        await agent.start()
        login = await agent.ensure_logged_in()
        if not login["success"]:
            return {"network": name, "success": False, "error": f"login: {login['message']}"}

        await agent.ensure_on_home()
        result = await perform_dashboard_sync(
            agent.page, nid, str(uuid.uuid4())
        )
        return {"network": name, **result}
    finally:
        await agent.close()


async def main():
    client = get_client()
    rows = (
        client.table("networks")
        .select("id, name, hathway_username_encrypted, hathway_password_encrypted, is_active")
        .eq("is_active", True)
        .order("name")
        .execute()
        .data
    )

    rows = [r for r in rows if r["hathway_username_encrypted"] and r["hathway_password_encrypted"]]
    _log.info(f"will sync {len(rows)} networks")

    results = []
    for r in rows:
        result = await sync_one(r)
        results.append(result)
        # Small breather between networks to avoid hammering
        await asyncio.sleep(3)

    print()
    print("=" * 60)
    for r in results:
        status = "OK " if r.get("success") else "FAIL"
        net = r["network"]
        if r.get("success"):
            m = r.get("metrics", {})
            print(f"[{status}] {net}")
            print(f"        active={m.get('active_subscribers')} "
                  f"inactive={m.get('inactive_subscribers')} "
                  f"total={m.get('total_subscribers')} "
                  f"expiring={m.get('expiring_7d')} "
                  f"wallet=₹{m.get('actual_balance')}")
        else:
            print(f"[{status}] {net}: {r.get('error') or r.get('message')}")


if __name__ == "__main__":
    asyncio.run(main())
