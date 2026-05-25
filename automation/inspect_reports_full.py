"""
Final focused fetch:
  - Full report catalog (all 40 reports + their PostBack targets)
  - Master Dashboard data (Base Summary + Financial Summary)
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

_log = get_logger("reports-final")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", NETWORK).limit(1).execute().data[0]
    )
    u, p = decrypt(row["hathway_username_encrypted"]), decrypt(row["hathway_password_encrypted"])
    agent = HathwayAgent(NETWORK, u, p)
    await agent.start()
    await agent.ensure_logged_in()

    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()
    base = agent.page.url

    output = {}

    # Pull full report catalog from Non-CAS page
    _log.info("fetching report catalog")
    await agent.page.goto(urljoin(base, "../Reports/rptnoncasreport.aspx"), wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()
    await capture(agent.page, "final_reports_catalog")
    catalog = await agent.page.evaluate("""() => {
        const grid = document.querySelector('#MasterBody_xDlstState');
        if (!grid) return [];
        const reports = [];
        grid.querySelectorAll('a, span').forEach(el => {
            const t = (el.innerText || '').trim();
            if (!t || t.length < 3 || t.length > 80) return;
            const href = el.getAttribute('href') || '';
            const onclick = el.getAttribute('onclick') || '';
            reports.push({
                name: t,
                tag: el.tagName.toLowerCase(),
                id: el.id || null,
                href: href.slice(0, 200),
                onclick: onclick.slice(0, 300)
            });
        });
        return reports;
    }""")
    output["reports_catalog"] = catalog
    _log.info(f"  found {len(catalog)} reports in catalog")

    # Master Dashboard
    _log.info("fetching master dashboard")
    await agent.page.goto(urljoin(base, "../Master/frmDashboard_hwc.aspx"), wait_until="networkidle")
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()
    await capture(agent.page, "final_master_dashboard")
    dash = await agent.page.evaluate("""() => {
        // Pull every visible number and label
        const allText = [];
        document.querySelectorAll('td, span, div, label, b, strong').forEach(el => {
            if (el.children.length > 3) return;  // skip containers
            const r = el.getBoundingClientRect();
            if (r.width === 0 || !el.offsetParent) return;
            const t = (el.innerText || '').trim();
            if (t && t.length > 1 && t.length < 100) allText.push({tag: el.tagName.toLowerCase(), id: el.id || null, text: t});
        });
        return {
            url: location.href,
            title: document.title,
            visible_text: allText.slice(0, 200),
            tables: Array.from(document.querySelectorAll('table')).map(t => ({
                id: t.id || null,
                rows: t.rows.length,
                content: Array.from(t.rows).slice(0, 30).map(r => Array.from(r.cells).map(c => (c.innerText||'').trim().slice(0,80)))
            }))
        };
    }""")
    output["master_dashboard"] = dash

    # Customer Master Report — most useful for syncing subscriber list
    _log.info("trying Customer Master Report (the goldmine)")
    # We need to find its URL. It's in the catalog; click via JS.
    try:
        clicked = await agent.page.evaluate("""() => {
            const links = Array.from(document.querySelectorAll('a, span'));
            const target = links.find(el => (el.innerText || '').trim() === 'Customer Master Report');
            if (!target) return false;
            target.click();
            return true;
        }""")
        if clicked:
            try:
                await agent.page.wait_for_load_state("networkidle", timeout=10_000)
            except Exception:
                pass
            await asyncio.sleep(3)
            await agent.dismiss_all_modals()
            await capture(agent.page, "final_customer_master_report")
            cmr = await agent.page.evaluate("""() => ({
                url: location.href,
                title: document.title,
                inputs: Array.from(document.querySelectorAll('input, select')).filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && el.offsetParent;
                }).map(el => ({type: el.getAttribute('type'), id: el.id || null, name: el.getAttribute('name'), placeholder: el.getAttribute('placeholder')})),
                buttons: Array.from(document.querySelectorAll('input[type=\"submit\"], button')).filter(el => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && el.offsetParent;
                }).map(el => ({id: el.id || null, text: (el.innerText || el.value || '').trim().slice(0,40)})),
                body_text: document.body.innerText.slice(0, 1500)
            })""")
            output["customer_master_report"] = cmr
            _log.info(f"  CMR URL: {cmr['url']}")
        else:
            output["customer_master_report"] = {"error": "link not found"}
    except Exception as e:
        output["customer_master_report"] = {"error": str(e)}

    out = f"reports_final_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(output, f, indent=2)

    print()
    print("=" * 70)
    print(f"REPORT CATALOG ({len(output['reports_catalog'])} entries):")
    for r in output["reports_catalog"]:
        if r["name"].strip() and r["name"] not in ("Customer Last Five Transactions", "Bulk Transaction Report"):
            pb_target = "PostBack" if "__doPostBack" in r["onclick"] else r["href"][:50]
            print(f"  {r['name']:45} → {pb_target}")
    print()
    print("MASTER DASHBOARD (visible content):")
    seen = set()
    for item in dash.get("visible_text", []):
        t = item["text"]
        if t in seen or len(t) < 4 or "Welcome SRI" in t or "Session" in t or "Change " in t:
            continue
        seen.add(t)
        if any(c.isdigit() for c in t) or any(kw in t.lower() for kw in ["balance", "active", "total", "summary", "subscribers", "stb"]):
            print(f"  {t}")
    print()
    if "customer_master_report" in output and "url" in output["customer_master_report"]:
        cmr = output["customer_master_report"]
        print(f"CUSTOMER MASTER REPORT page:")
        print(f"  URL: {cmr['url']}")
        print(f"  inputs: {len(cmr['inputs'])}, buttons: {len(cmr['buttons'])}")
        for b in cmr["buttons"]:
            if b["id"] and "MasterBody" in (b["id"] or ""):
                print(f"  button {b['id']}: {b['text']}")
    print()
    print(f"Full dump → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
