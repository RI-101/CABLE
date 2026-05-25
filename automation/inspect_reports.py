"""
One-shot exploration of all Hathway Reports + Plan / Pack pages.

For each known URL, navigate, dismiss modals, capture:
  - URL after navigation
  - Title
  - All tables (rows + headers)
  - All buttons/inputs
  - Screenshot

Goal: find tabular data we can extract (subscriber list, plan catalog,
revenue numbers) to drive ARKS's own reporting.
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import datetime
from urllib.parse import urljoin
from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from utils.screenshot import capture
from hathway_agent import HathwayAgent


_log = get_logger("reports-explore")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"

# Every URL we know about from Home.aspx nav + the reports we want to map.
# Relative paths — resolved against current page after login.
URLS_TO_VISIT = [
    # Reports
    ("Self Help Tool", "../Reports/rptSelfHelpTool.aspx"),
    ("Non-CAS report", "../Reports/rptnoncasreport.aspx"),
    ("Legal details", "../Reports/rptHwaylcolegelDet.aspx"),
    ("E-CAF for sample STB", "../Reports/rptEcafCustDetails.aspx?vc=N70195466134"),
    # Other useful pages
    ("Master dashboard", "../Master/frmDashboard_hwc.aspx"),
    ("Balance Management", "TransBalanceManagementPages.aspx"),
    ("Bulk operations", "TransBulkPages.aspx"),
    ("Inventory", "frmInventoryManu.aspx"),
    ("Self Care", "frmSelfcare.aspx"),
    ("LCO Admin", "../Master/mstLCOAdminPages.aspx"),
    ("Help Desk", "../Master/mstHelpDeskPages.aspx"),
    ("Notifications", "TransNotificationPages.aspx"),
]


async def map_page(page) -> dict:
    """Capture meaningful structure on whatever page we're on."""
    js = """() => {
        const isVis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && el.offsetParent !== null;
        };
        // Find tabular data
        const tables = Array.from(document.querySelectorAll('table')).filter(t => {
            const r = t.getBoundingClientRect();
            return r.width > 100 && r.height > 30 && t.offsetParent && t.rows.length > 0;
        }).slice(0, 10).map(t => {
            const headerRow = t.rows[0];
            const headers = headerRow ? Array.from(headerRow.cells).map(c => (c.innerText || '').trim().slice(0, 40)) : [];
            const sampleRows = Array.from(t.rows).slice(1, 6).map(r => Array.from(r.cells).map(c => (c.innerText || '').trim().slice(0, 60)));
            return {
                id: t.id || null,
                rows: t.rows.length,
                cols: headerRow ? headerRow.cells.length : 0,
                headers: headers,
                sample_rows: sampleRows
            };
        });
        // Find dropdowns with their options (plan lists usually)
        const selects = Array.from(document.querySelectorAll('select')).filter(isVis).map(s => ({
            id: s.id,
            label: (() => {
                let p = s.previousElementSibling;
                while (p && !p.innerText) p = p.previousElementSibling;
                return p ? p.innerText.trim().slice(0,40) : null;
            })(),
            option_count: s.options.length,
            sample_options: Array.from(s.options).slice(0, 30).map(o => ({
                value: o.value,
                text: (o.text||'').trim().slice(0, 80)
            }))
        }));
        const buttons = Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], button')).filter(b => isVis(b) && (b.id || b.value || b.innerText)).map(b => ({
            id: b.id || null,
            text: (b.innerText || b.value || '').trim().slice(0,40)
        }));
        return {
            url: location.href,
            title: document.title,
            error_message: (() => {
                const err = document.querySelector('.error, .alert-danger, [class*="error"]');
                if (err) return err.innerText.trim().slice(0,200);
                if (document.body.innerText.includes('Sorry, something went wrong')) return 'Hathway server error page';
                return null;
            })(),
            scroll_height: document.documentElement.scrollHeight,
            tables: tables,
            selects: selects,
            buttons: buttons,
            body_text_sample: document.body.innerText.slice(0, 300)
        };
    }"""
    return await page.evaluate(js)


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", NETWORK)
        .limit(1)
        .execute()
        .data[0]
    )
    u, p = decrypt(row["hathway_username_encrypted"]), decrypt(row["hathway_password_encrypted"])

    agent = HathwayAgent(NETWORK, u, p)
    await agent.start()
    login = await agent.ensure_logged_in()
    if not login["success"]:
        _log.error(f"login failed: {login['message']}")
        await agent.close()
        sys.exit(2)

    # Get to a clean Home first to establish the post-login URL base
    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()
    base_url = agent.page.url  # something like /hathway6/Transaction/Home.aspx
    _log.info(f"base url: {base_url}")

    results = []
    for label, rel_url in URLS_TO_VISIT:
        target = urljoin(base_url, rel_url)
        _log.info(f"→ {label} | {target}")
        try:
            await agent.page.goto(target, wait_until="networkidle", timeout=15_000)
        except Exception as e:
            _log.warning(f"  nav timeout: {e}")
        await asyncio.sleep(1.5)
        await agent.dismiss_all_modals()
        info = await map_page(agent.page)
        info["label"] = label
        info["target"] = target
        safe_label = label.replace(" ", "_").replace("/", "_")
        await capture(agent.page, f"reports_{safe_label[:30]}")
        results.append(info)
        _log.info(
            f"  → url={info['url'][:80]} "
            f"tables={len(info['tables'])} "
            f"selects={len(info['selects'])} "
            f"buttons={len(info['buttons'])}"
        )

    out = f"reports_explore_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(results, f, indent=2)

    print()
    print("=" * 70)
    print(f"Visited {len(results)} pages.")
    print(f"Full results → {out}")
    print()
    for r in results:
        print(f"## {r['label']}")
        print(f"   final URL: {r['url']}")
        if r.get("error_message"):
            print(f"   ⚠ ERROR: {r['error_message']}")
            continue
        if r["tables"]:
            for i, t in enumerate(r["tables"]):
                print(f"   TABLE [{t['id'] or '?'}] {t['rows']} rows × {t['cols']} cols")
                if t["headers"]:
                    print(f"     headers: {t['headers'][:8]}")
                if t["sample_rows"]:
                    print(f"     row0: {t['sample_rows'][0][:6]}")
        if r["selects"]:
            for s in r["selects"]:
                if s["option_count"] > 5 and s["id"] != "ddlLang":
                    print(f"   SELECT #{s['id']} {s['option_count']} options (label: {s.get('label') or '?'})")
                    for opt in s["sample_options"][:5]:
                        print(f"     - {opt['text']}")
        print()

    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
