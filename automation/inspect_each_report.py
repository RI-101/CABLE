"""
Visit each high-priority Hathway report page in one login session.
For each: navigate, dismiss modals, capture screenshot, extract any
forms/tables/data visible, and write a per-report summary.

This is read-only — never clicks any Submit / Generate / Run button
that might trigger a heavy server-side report job.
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

_log = get_logger("each-report")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"


async def map_report_page(page) -> dict:
    """Capture structure of whatever report page we're on."""
    js = """() => {
        const isVis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && el.offsetParent !== null;
        };
        const body = (document.body.innerText || '').trim();
        const error_indicator = (
            body.includes('Sorry, something went wrong') ||
            body.includes('Object reference not set') ||
            body.includes('error') && body.length < 200
        );

        // Forms / filters
        const inputs = Array.from(document.querySelectorAll('input, select, textarea')).filter(isVis).filter(el => {
            const t = (el.getAttribute('type') || '').toLowerCase();
            return !['hidden'].includes(t);
        }).map(el => ({
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute('type'),
            id: el.id || null,
            name: el.getAttribute('name'),
            placeholder: el.getAttribute('placeholder'),
            option_count: el.tagName === 'SELECT' ? el.options.length : null,
            sample_options: el.tagName === 'SELECT' ? Array.from(el.options).slice(0, 8).map(o => o.text.trim().slice(0,40)) : null
        }));

        const buttons = Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], button, input[type="image"]')).filter(isVis).map(b => ({
            type: b.getAttribute('type'),
            id: b.id || null,
            text: (b.innerText || b.value || '').trim().slice(0, 50)
        }));

        // Data tables — only ones with actual rows (>3 rows beyond header is "has data")
        const tables = Array.from(document.querySelectorAll('table')).filter(t => {
            if (!isVis(t)) return false;
            if (t.rows.length < 2) return false;
            const txt = (t.innerText || '').toLowerCase();
            // skip header/nav tables
            if (txt.includes('welcome ') || txt.includes('change image') || txt.includes('session time')) return false;
            return true;
        }).map(t => {
            const headerRow = t.rows[0];
            const headers = headerRow ? Array.from(headerRow.cells).map(c => (c.innerText || '').trim().slice(0, 40)) : [];
            const samples = Array.from(t.rows).slice(1, 4).map(r => Array.from(r.cells).map(c => (c.innerText || '').trim().slice(0, 60)));
            return {
                id: t.id || null,
                rows: t.rows.length,
                cols: headerRow ? headerRow.cells.length : 0,
                headers: headers,
                sample_rows: samples
            };
        }).slice(0, 8);

        return {
            url: location.href,
            title: document.title,
            has_error: error_indicator,
            visible_inputs: inputs.length,
            visible_buttons: buttons.length,
            inputs: inputs,
            buttons: buttons.filter(b => b.text || (b.id && b.id !== 'ImgNotification')),
            data_tables: tables,
            body_sample: body.slice(0, 300)
        };
    }"""
    return await page.evaluate(js)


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
    _log.info(f"base url: {base}")

    # Fetch the report catalog from DB
    catalog = (
        client.table("hathway_reports_catalog")
        .select("name, url_path, category, scrape_priority")
        .order("scrape_priority")
        .order("name")
        .execute()
        .data
    )

    # Pick the most useful reports — priority 1-3 plus a few key 4s
    priorities_to_visit = [r for r in catalog if (r.get("scrape_priority") or 5) <= 3]
    # Cap to 12 in this run to stay within session window
    to_visit = priorities_to_visit[:12]

    print(f"Will visit {len(to_visit)} reports:")
    for r in to_visit:
        print(f"  P{r['scrape_priority']} · {r['name']:50} ({r['url_path']})")
    print()

    results = []
    for r in to_visit:
        name = r["name"]
        relative = r["url_path"]
        target = urljoin(base, f"../Reports/{relative}")
        _log.info(f"→ {name}")
        _log.info(f"  URL: {target}")
        try:
            await agent.page.goto(target, wait_until="networkidle", timeout=20_000)
        except Exception as e:
            _log.warning(f"  nav timeout: {e}")
        await asyncio.sleep(1.5)
        await agent.dismiss_all_modals()
        safe_name = "".join(c if c.isalnum() else "_" for c in name)[:40]
        await capture(agent.page, f"rpt_{safe_name}")
        info = await map_report_page(agent.page)
        info["report_name"] = name
        info["report_url"] = relative
        info["category"] = r["category"]
        results.append(info)
        _log.info(
            f"  → inputs={info['visible_inputs']} buttons={info['visible_buttons']} "
            f"tables={len(info['data_tables'])} error={info['has_error']}"
        )

    out = f"reports_each_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(results, f, indent=2)

    # Per-report summary
    print()
    print("=" * 80)
    for info in results:
        print()
        print(f"## {info['report_name']}  [{info['category']}]")
        print(f"   URL after nav: {info['url']}")
        if info.get("has_error"):
            print(f"   ⚠ ERROR: {info['body_sample'][:120]}")
            continue
        if info["data_tables"]:
            print(f"   📊 HAS DATA — {len(info['data_tables'])} data table(s):")
            for t in info["data_tables"]:
                hdrs = ", ".join(h for h in t["headers"] if h)[:120]
                print(f"      [{t['rows']}r × {t['cols']}c] {hdrs}")
                if t["sample_rows"]:
                    print(f"        row1: {t['sample_rows'][0][:4]}")
        elif info["inputs"]:
            # Probably a form — list the filters
            print(f"   📝 FORM — filters needed before data:")
            for inp in info["inputs"][:6]:
                if inp.get("id") and "MasterBody" in (inp.get("id") or ""):
                    if inp.get("option_count"):
                        print(f"      {inp['tag']} #{inp['id']} ({inp['option_count']} options: {inp['sample_options'][:5]})")
                    else:
                        print(f"      {inp['tag']}[{inp.get('type') or '?'}] #{inp['id']} placeholder={inp.get('placeholder')}")
            if info["buttons"]:
                run_btns = [b for b in info["buttons"] if any(kw in b["text"].lower() for kw in ["view", "show", "submit", "run", "generate", "go", "search"])]
                if run_btns:
                    print(f"      run buttons: " + ", ".join(f"#{b['id']}: {b['text']!r}" for b in run_btns[:3]))
        else:
            print(f"   (empty page or auth issue)")
            print(f"   body: {info['body_sample'][:120]}")

    print()
    print(f"Full dump → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
