"""
Continue the activation-flow exploration past the search results.
Clicks the "View" button on the search results to reach the
service-management page where activate/deactivate/plan-change live.

Usage:  python inspect_service_details.py N70195466134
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


_log = get_logger("svc-details")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"


async def _enumerate(page):
    js = """() => ({
        url: location.href,
        title: document.title,
        inputs: Array.from(document.querySelectorAll('input, select, textarea')).map(el => ({
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute('type'),
            id: el.id || null,
            name: el.getAttribute('name'),
            placeholder: el.getAttribute('placeholder'),
            value: ['submit','button','image'].includes((el.type||'').toLowerCase()) ? el.value : null,
            visible: (() => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && el.offsetParent !== null;
            })()
        })),
        buttons: Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], input[type="image"], a.btn, a[role="button"]')).map(b => ({
            tag: b.tagName.toLowerCase(),
            type: b.getAttribute('type'),
            id: b.id || null,
            text: (b.innerText || b.value || '').trim().slice(0, 60),
            visible: (() => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && b.offsetParent !== null;
            })()
        })),
        dropdowns: Array.from(document.querySelectorAll('select')).map(s => ({
            id: s.id || null,
            name: s.getAttribute('name'),
            visible: (() => {
                const r = s.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && s.offsetParent !== null;
            })(),
            options: Array.from(s.options).slice(0, 30).map(o => ({
                value: o.value, text: (o.text || '').trim()
            }))
        }))
    })"""
    return await page.evaluate(js)


async def main():
    if len(sys.argv) < 2:
        print("Usage: python inspect_service_details.py <STB>")
        sys.exit(1)
    stb = sys.argv[1]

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
    await agent.ensure_logged_in()

    # Navigate to Home → AssignPlan → search → View
    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    ap = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    _log.info(f"searching for STB {stb}")
    await agent.page.query_selector("#MasterBody_rdoSearchParamType_0")
    await agent.page.evaluate("""() => {
        const el = document.querySelector('#MasterBody_txtSearchParam');
        if (el) { el.removeAttribute('readonly'); el.focus(); }
    }""")
    await agent.page.fill("#MasterBody_txtSearchParam", stb, timeout=5000)
    await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()
    await capture(agent.page, "sd_01_search_results")

    _log.info("clicking View button on results row")
    try:
        await agent.page.click("#MasterBody_GridVC_btnServiceDt_0", force=True, timeout=8000)
    except Exception as e:
        _log.error(f"View click failed: {e}")
        await capture(agent.page, "sd_02_view_click_error")
        await agent.close()
        sys.exit(3)

    try:
        await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    except Exception:
        pass
    await asyncio.sleep(2)
    await capture(agent.page, "sd_03_service_details_raw")
    await agent.dismiss_all_modals()
    await capture(agent.page, "sd_04_service_details_clean")

    info = await _enumerate(agent.page)
    out = f"service_details_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump({"stb": stb, **info}, f, indent=2)

    print()
    print("=" * 60)
    print(f"URL: {info['url']}")
    print(f"Visible inputs: {sum(1 for i in info['inputs'] if i['visible'])}")
    print(f"Visible buttons: {sum(1 for b in info['buttons'] if b['visible'])}")
    print(f"Dropdowns: {len([d for d in info['dropdowns'] if d['visible']])}")
    print()
    print("VISIBLE BUTTONS:")
    for b in info["buttons"]:
        if b["visible"] and (b.get("id") or b.get("text")):
            print(f"  type={b['type'] or '?':8} id={b['id'] or '-':50} text={b['text']}")
    print()
    print("VISIBLE INPUTS (non-trivial):")
    for inp in info["inputs"]:
        if inp["visible"] and inp.get("id") and "MasterBody" in (inp.get("id") or ""):
            print(f"  type={inp['type'] or '?':10} id={inp['id']:50} placeholder={inp.get('placeholder') or '-'}")
    print()
    print("DROPDOWNS (likely plan selector):")
    for d in info["dropdowns"]:
        if d["visible"]:
            print(f"  id={d['id']} options={len(d['options'])}")
            for opt in d["options"][:10]:
                print(f"    [{opt['value']}] {opt['text'][:60]}")
    print()
    print(f"Full DOM → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
