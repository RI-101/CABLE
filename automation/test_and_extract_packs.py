"""
ONE login → do both:
  1. Open the Add Plan popup
  2. For each Payterm (30/90/180/360), scrape every pack row
     and upsert into public.plans for ALL three networks.
  3. Run the TEST_MODE activate flow end-to-end (no submit).

The pack catalog is portal-wide (same packs available across operators),
so we mirror the rows into each of the 3 networks for filter convenience.
"""

from __future__ import annotations

import asyncio
import os
import re
import sys
import uuid
from datetime import datetime, timezone
from urllib.parse import urljoin
from dotenv import load_dotenv

load_dotenv()
os.environ["TEST_MODE"] = "true"  # safety

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from utils.screenshot import capture
from hathway_agent import HathwayAgent
from actions.activate import perform_activate


_log = get_logger("extract")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"
STB = "N70195466134"
PAYTERMS = [30, 90, 180, 360]


def parse_num(x: str) -> float | None:
    if not x:
        return None
    cleaned = re.sub(r"[^\d.\-]", "", x.replace(",", ""))
    try:
        return float(cleaned) if cleaned else None
    except ValueError:
        return None


def parse_int(x: str) -> int | None:
    n = parse_num(x)
    return int(n) if n is not None else None


def derive_code(name: str) -> str:
    """Stable code from the pack name."""
    code = re.sub(r"\s+", "_", name.strip().upper())
    code = re.sub(r"[^A-Z0-9_]", "", code)
    return code[:80]


async def scrape_packs(page) -> list[dict]:
    """Extract pack rows from #MasterBody_pnlnewlangrd. Returns one
    dict per row with name/MRP/LCO/BC/SD/HD."""
    return await page.evaluate(
        """() => {
            const grid = document.querySelector('#MasterBody_pnlnewlangrd');
            if (!grid) return [];
            const rows = Array.from(grid.querySelectorAll('tr'));
            const out = [];
            for (const row of rows) {
                const cells = Array.from(row.querySelectorAll('td'));
                if (cells.length < 6) continue;
                const cellText = cells.map(c => (c.innerText || '').trim());
                // Header rows have no checkbox / no numeric MRP cell
                if (cellText[0].toLowerCase() === 'plan name') continue;
                // Skip rows that look like headers or empties
                if (!cellText[0] || cellText[0].toLowerCase().includes('plan name')) continue;
                out.push({
                    name: cellText[0],
                    mrp: cellText[1] || null,
                    lco_price: cellText[2] || null,
                    bc_price: cellText[3] || null,
                    sd_count: cellText[4] || null,
                    hd_count: cellText[5] || null,
                });
            }
            return out;
        }"""
    )


async def click_payterm(page, days: int) -> bool:
    label = f"{days} Days"
    return await page.evaluate(
        """(label) => {
            const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
            for (const r of radios) {
                const t = r.parentElement ? (r.parentElement.innerText || '').trim() : '';
                if (t.startsWith(label)) { r.click(); return true; }
            }
            return false;
        }""",
        label,
    )


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", NETWORK).limit(1).execute().data[0]
    )
    all_networks = (
        client.table("networks").select("id, name").execute().data
    )
    network_ids = [n["id"] for n in all_networks]

    u, p = decrypt(row["hathway_username_encrypted"]), decrypt(row["hathway_password_encrypted"])
    agent = HathwayAgent(NETWORK, u, p)
    await agent.start()
    await agent.ensure_logged_in()

    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    ap = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    # Search
    await agent.page.evaluate("""() => {
        const el = document.querySelector('#MasterBody_txtSearchParam');
        if (el) { el.removeAttribute('readonly'); el.focus(); }
    }""")
    await agent.page.fill("#MasterBody_txtSearchParam", STB, timeout=5000)
    await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()

    # Main TV → Add Plan popup
    await agent.page.click("#MasterBody_lnkAddon1", force=True, timeout=5000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()
    await agent.page.click("#MasterBody_btnOpenAddPopup", force=True, timeout=5000)
    await asyncio.sleep(2.5)
    await capture(agent.page, "tep_01_popup_30d")

    by_payterm: dict[int, list[dict]] = {}

    # Default is 30 days
    by_payterm[30] = await scrape_packs(agent.page)
    _log.info(f"30d packs scraped: {len(by_payterm[30])}")

    for days in (90, 180, 360):
        ok = await click_payterm(agent.page, days)
        if not ok:
            _log.warning(f"could not click {days} Days radio")
            continue
        try:
            await agent.page.wait_for_load_state("networkidle", timeout=10_000)
        except Exception:
            pass
        await asyncio.sleep(2)
        await capture(agent.page, f"tep_02_popup_{days}d")
        by_payterm[days] = await scrape_packs(agent.page)
        _log.info(f"{days}d packs scraped: {len(by_payterm[days])}")

    total = sum(len(v) for v in by_payterm.values())
    print()
    print(f"Total pack rows scraped: {total}")
    for d, ps in by_payterm.items():
        print(f"  {d}d: {len(ps)} packs")

    # Upsert into plans for every network (so each network sees the catalog)
    now_iso = datetime.now(timezone.utc).isoformat()
    upsert_rows: list[dict] = []
    for days, packs in by_payterm.items():
        for pack in packs:
            base_code = derive_code(pack["name"])
            code = f"{base_code}_{days}D"
            for nid in network_ids:
                upsert_rows.append({
                    "id": str(uuid.uuid4()),
                    "network_id": nid,
                    "hathway_plan_code": code,
                    "name": pack["name"],
                    "mrp_price": parse_num(pack["mrp"]),
                    "monthly_price": parse_num(pack["lco_price"]),
                    "bc_price": parse_num(pack["bc_price"]),
                    "sd_count": parse_int(pack["sd_count"]),
                    "hd_count": parse_int(pack["hd_count"]),
                    "payterm_days": days,
                    "type_label": "hathway_bouquet",
                    "category": "scraped",
                    "is_active": True,
                    "source": "hathway_scrape",
                    "last_scraped_at": now_iso,
                })

    print(f"\nUpserting {len(upsert_rows)} plan rows ({total} packs × {len(network_ids)} networks)…")
    if upsert_rows:
        # Use upsert via service-role client. supabase-py upsert handles on_conflict.
        # We need batches because supabase rejects huge payloads.
        batch_size = 200
        inserted = 0
        for i in range(0, len(upsert_rows), batch_size):
            batch = upsert_rows[i : i + batch_size]
            try:
                client.table("plans").upsert(
                    batch, on_conflict="network_id,hathway_plan_code,payterm_days"
                ).execute()
                inserted += len(batch)
            except Exception as e:
                _log.error(f"batch upsert {i} failed: {e}")
        print(f"upserted {inserted}/{len(upsert_rows)} rows")

    # Now also run TEST_MODE activate to validate the full flow
    print()
    print("=" * 70)
    print("Running TEST_MODE activate flow (final submit is SKIPPED):")
    res = await perform_activate(
        agent.page,
        STB,
        NETWORK,
        "test-final-" + uuid.uuid4().hex[:6],
        plan="BBC INDIA BOUQUET",
        payterm_days=30,
        plan_type="Hathway Bouquet",
    )
    print(f"  success={res['success']}")
    print(f"  message={res['message']}")
    print(f"  test_mode={res.get('test_mode')}")
    print(f"  screenshots ({len(res.get('screenshots', []))}):")
    for s in res.get("screenshots", []):
        print(f"    {s}")

    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
