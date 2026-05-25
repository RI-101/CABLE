"""
After clicking View → OK on service-date confirmation, map the actual
pack-management page where activate/deactivate/plan happen.

Usage:  python inspect_pack_management.py N70195466134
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


_log = get_logger("pack-mgmt")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"


async def _enumerate(page):
    js = """() => ({
        url: location.href,
        title: document.title,
        inputs: Array.from(document.querySelectorAll('input, select, textarea')).map(el => ({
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
        buttons: Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], input[type="image"]')).map(b => ({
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
            visible: (() => {
                const r = s.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && s.offsetParent !== null;
            })(),
            options: Array.from(s.options).slice(0, 50).map(o => ({
                value: o.value, text: (o.text || '').trim()
            }))
        })),
        tabs: Array.from(document.querySelectorAll('a, li, span, div')).filter(el => {
            const t = (el.innerText || '').trim();
            return t.length > 2 && t.length < 40 && /pack|plan|alacarte|broadcast|service|disconnect|deactiv|activ|recharge|hold|terminate/i.test(t);
        }).slice(0, 40).map(el => ({
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            text: (el.innerText || '').trim().slice(0, 60),
            visible: (() => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && el.offsetParent !== null;
            })()
        }))
    })"""
    return await page.evaluate(js)


async def main():
    if len(sys.argv) < 2:
        print("Usage: python inspect_pack_management.py <STB>")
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

    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    ap = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    await agent.page.evaluate("""() => {
        const el = document.querySelector('#MasterBody_txtSearchParam');
        if (el) { el.removeAttribute('readonly'); el.focus(); }
    }""")
    await agent.page.fill("#MasterBody_txtSearchParam", stb, timeout=5000)
    await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()

    _log.info("clicking View")
    await agent.page.click("#MasterBody_GridVC_btnServiceDt_0", force=True, timeout=8000)
    await asyncio.sleep(2)
    await capture(agent.page, "pm_01_after_view")

    _log.info("clicking OK on service-date confirmation")
    try:
        await agent.page.click("#MasterBody_btnServicedt", force=True, timeout=5000)
    except Exception as e:
        _log.warning(f"service-date OK click failed: {e}")
    try:
        await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    except Exception:
        pass
    await asyncio.sleep(2.5)
    await capture(agent.page, "pm_02_after_ok_raw")
    await agent.dismiss_all_modals()
    await capture(agent.page, "pm_03_after_ok_clean")

    info = await _enumerate(agent.page)

    out = f"pack_management_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump({"stb": stb, **info}, f, indent=2)

    print()
    print("=" * 60)
    print(f"URL: {info['url']}")
    print(f"Visible inputs: {sum(1 for i in info['inputs'] if i['visible'])}")
    print(f"Visible buttons: {sum(1 for b in info['buttons'] if b['visible'])}")
    print(f"Visible dropdowns: {sum(1 for d in info['dropdowns'] if d['visible'])}")
    print()
    print("VISIBLE BUTTONS:")
    for b in info["buttons"]:
        if b["visible"] and (b.get("id") or b.get("text")):
            print(f"  type={b['type'] or '?':8} id={b['id'] or '-':52} text={b['text']}")
    print()
    print("VISIBLE INPUTS in MasterBody:")
    for inp in info["inputs"]:
        if inp["visible"] and inp.get("id") and "MasterBody" in (inp.get("id") or ""):
            print(f"  type={inp['type'] or '?':10} id={inp['id']:55} placeholder={inp.get('placeholder') or '-'}")
    print()
    print("DROPDOWNS:")
    for d in info["dropdowns"]:
        if d["visible"] and d["id"] and d["id"] != "ddlLang":
            print(f"  id={d['id']} options={len(d['options'])}")
            for opt in d["options"][:15]:
                print(f"    [{opt['value']}] {opt['text'][:60]}")
    print()
    print("TABS / TEXT REFERENCES (pack/plan/activate/etc.):")
    seen = set()
    for t in info["tabs"]:
        if t["visible"] and t["text"] not in seen:
            seen.add(t["text"])
            print(f"  [{t['tag']:6}] {t['text']}")
            if len(seen) > 25:
                break
    print()
    print(f"Full DOM → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
