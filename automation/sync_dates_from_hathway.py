"""
One-shot: pull Customer Master Summary XLSX from Hathway for ONE network,
match every row to existing customers by STB, and update their dates +
status from Hathway truth.

Run:
  cd automation
  .venv/bin/python sync_dates_from_hathway.py 1339024711   # Sri Mahalakshmi

This is the manual trigger the user wants — TEST_MODE is bypassed for this
one operation because the boss explicitly asked for it. The daily pg_cron
job (arks-daily-customer-master at 03:00 UTC) will do the same thing every
24h automatically once the worker is running.
"""

from __future__ import annotations

import asyncio
import os
import sys
import uuid
from datetime import datetime, timezone
from dotenv import load_dotenv

# Force TEST_MODE=false for THIS run only — user-initiated sync
os.environ["TEST_MODE"] = "false"

load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from hathway_agent import HathwayAgent
from actions.customer_master_sync import perform_customer_master_sync

_log = get_logger("date-sync")


async def main():
    if len(sys.argv) < 2:
        print("Usage: python sync_dates_from_hathway.py <hathway_account_id>")
        print("       e.g. 1339024711 (Sri Mahalakshmi)")
        print("            1339023985 (AR Digital Services)")
        print("            1339045637 (Sri Lakshmi Cable Network)")
        sys.exit(1)

    target_account = sys.argv[1]
    client = get_client()
    row = (
        client.table("networks")
        .select("id, name, hathway_username_encrypted, hathway_password_encrypted, is_active")
        .eq("hathway_account_id", target_account)
        .limit(1)
        .execute()
        .data
    )
    if not row:
        print(f"Network with account ID {target_account} not found")
        sys.exit(2)
    net = row[0]
    if not net["hathway_username_encrypted"] or not net["hathway_password_encrypted"]:
        print(f"No credentials for {net['name']}")
        sys.exit(2)

    _log.info(f"=== Syncing dates from Hathway for {net['name']} ===")

    u = decrypt(net["hathway_username_encrypted"])
    p = decrypt(net["hathway_password_encrypted"])

    agent = HathwayAgent(net["id"], u, p)
    try:
        await agent.start()
        login = await agent.ensure_logged_in()
        if not login["success"]:
            _log.error(f"login failed: {login['message']}")
            sys.exit(3)
        await agent.ensure_on_home()

        job_id = str(uuid.uuid4())
        result = await perform_customer_master_sync(agent.page, net["id"], job_id)

        print()
        print("=" * 60)
        if result.get("success"):
            print(f"✓ {result.get('message')}")
            print(f"  inserted: {result.get('inserted', 0)}")
            print(f"  updated:  {result.get('updated', 0)}")
            print(f"  skipped:  {result.get('skipped', 0)}")
        else:
            print(f"✗ {result.get('message')}")
            for s in result.get("screenshots", []):
                print(f"    screenshot: {s}")
    finally:
        await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
