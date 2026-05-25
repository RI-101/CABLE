"""
One-off: download Customer Master Summary TSV from Hathway and inspect
the actual column names + date formats. Saves the file to data/ so we
can fix the date parser without burning more Hathway logins.
"""

from __future__ import annotations

import asyncio
import os
import shutil
import sys
from urllib.parse import urljoin
from dotenv import load_dotenv

os.environ["TEST_MODE"] = "false"
load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from hathway_agent import HathwayAgent

_log = get_logger("cms-inspect")
TARGET_ACCOUNT = sys.argv[1] if len(sys.argv) > 1 else "1339023985"  # AR Digital


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
        .eq("hathway_account_id", TARGET_ACCOUNT)
        .limit(1)
        .execute()
        .data[0]
    )
    u, p = decrypt(row["hathway_username_encrypted"]), decrypt(row["hathway_password_encrypted"])

    agent = HathwayAgent(row["id"], u, p)
    try:
        await agent.start()
        await agent.ensure_logged_in()
        await agent.ensure_on_home()
        target = urljoin(agent.page.url, "../Reports/rptCustomerMasterSummaryReport.aspx")
        await agent.page.goto(target, wait_until="networkidle")
        await asyncio.sleep(2)

        _log.info(f"clicking Generate Excel...")
        async with agent.page.expect_download(timeout=180_000) as dl:
            await agent.page.click("#MasterBody_btnGenerateExcel", force=True)
        download = await dl.value
        src_path = await download.path()

        # Save to data/
        os.makedirs("/Users/rishi/Personal/ARKS/data", exist_ok=True)
        dst = f"/Users/rishi/Personal/ARKS/data/cms_{row['name'].replace(' ','_')}.tsv"
        shutil.copy(str(src_path), dst)
        _log.info(f"saved to {dst}")

        with open(dst, "r", errors="replace") as f:
            lines = f.readlines()

        headers = lines[0].rstrip().split("\t")
        print()
        print(f"=== {row['name']}: {len(lines)-1} rows · {len(headers)} cols ===")
        print()
        print("ALL COLUMNS:")
        for i, h in enumerate(headers):
            print(f"  [{i:2d}] {h!r}")
        print()
        print("DATE-RELATED COLUMNS — sample values:")
        for i, h in enumerate(headers):
            if any(kw in h.lower() for kw in ["date", "expir", "start", "end"]):
                samples = []
                for li in range(1, min(8, len(lines))):
                    cells = lines[li].rstrip().split("\t")
                    if i < len(cells):
                        samples.append(cells[i])
                print(f"  [{i:2d}] {h!r} → {samples[:5]}")
    finally:
        await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
