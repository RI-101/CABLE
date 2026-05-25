"""
After searching the real STB, click the 'Main TV' tab and map the
revealed interface. This is the activation/pack-management surface
the boss uses daily.

Usage: python inspect_main_tv.py [STB_NUMBER]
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

_log = get_logger("main-tv")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"
STB = sys.argv[1] if len(sys.argv) > 1 else "N70195466134"


async def enumerate_state(page) -> dict:
    js = """() => {
        const isVis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && el.offsetParent !== null;
        };
        return {
            url: location.href,
            inputs: Array.from(document.querySelectorAll('input, select, textarea')).filter(isVis).map(el => ({
                tag: el.tagName.toLowerCase(),
                type: el.getAttribute('type'),
                id: el.id || null,
                name: el.getAttribute('name'),
                placeholder: el.getAttribute('placeholder'),
                value: el.tagName === 'SELECT' ? null : (el.value || null)
            })),
            buttons: Array.from(document.querySelectorAll('input[type="submit"], input[type="button"], input[type="image"], button, a.btn, a[role="button"]')).filter(isVis).map(b => ({
                tag: b.tagName.toLowerCase(),
                type: b.getAttribute('type'),
                id: b.id || null,
                text: (b.innerText || b.value || '').trim().slice(0, 60)
            })),
            dropdowns: Array.from(document.querySelectorAll('select')).filter(isVis).map(s => ({
                id: s.id || null,
                name: s.getAttribute('name'),
                option_count: s.options.length,
                options: Array.from(s.options).slice(0, 60).map(o => ({
                    value: o.value, text: (o.text || '').trim().slice(0, 80)
                }))
            })),
            visible_panels: Array.from(document.querySelectorAll('[id*="pnl" i], [id*="UpdatePanel" i], [id*="Panel" i]')).filter(isVis).map(p => ({
                id: p.id || null,
                class: p.className.toString().slice(0, 60),
                heading: (p.innerText || '').trim().split('\\n')[0].slice(0, 80)
            })).slice(0, 30),
            labels: Array.from(document.querySelectorAll('td, th, label, span, b, strong')).filter(el => {
                if (!isVis(el)) return false;
                const t = (el.innerText || '').trim();
                return t && t.length > 2 && t.length < 80;
            }).slice(0, 60).map(el => ({tag: el.tagName.toLowerCase(), id: el.id || null, text: (el.innerText || '').trim().slice(0,80)}))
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
    await capture(agent.page, "mtv_01_results")

    # Discover candidate Main TV tab/link
    candidates = await agent.page.evaluate("""() => {
        const out = [];
        document.querySelectorAll('a, li, div, span, button').forEach(el => {
            const t = (el.innerText || '').trim();
            if (t === 'Main TV' || t === 'MAIN TV' || t === 'Add TV' || t === 'ADD TV' ||
                /^main tv\\b/i.test(t) || /^add tv\\b/i.test(t)) {
                const r = el.getBoundingClientRect();
                out.push({
                    tag: el.tagName.toLowerCase(),
                    id: el.id || null,
                    class: el.className.toString().slice(0,60),
                    text: t.slice(0, 50),
                    href: el.getAttribute('href'),
                    onclick: el.getAttribute('onclick'),
                    visible: r.width > 0 && r.height > 0 && el.offsetParent !== null
                });
            }
        });
        return out;
    }""")
    print()
    print("=== Main TV / Add TV candidate elements ===")
    for c in candidates:
        v = "VIS" if c["visible"] else "hid"
        print(f"  [{v}] {c['tag']:6} #{c['id'] or '-':30} text={c['text']!r}")
        if c.get("onclick"):
            print(f"        onclick={(c['onclick'] or '')[:120]}")
        if c.get("href"):
            print(f"        href={c['href']}")

    # Click "Main TV" specifically. Try multiple strategies.
    clicked_via = None
    # Strategy 1: by ID if visible
    for c in candidates:
        if c["visible"] and "Main" in c["text"] and c["id"]:
            try:
                await agent.page.click(f"#{c['id']}", force=True, timeout=3000)
                clicked_via = f"#{c['id']}"
                break
            except Exception:
                pass
    # Strategy 2: by text
    if not clicked_via:
        try:
            await agent.page.evaluate("""() => {
                const els = Array.from(document.querySelectorAll('a, li, span, div, button, td'));
                const target = els.find(e => (e.innerText || '').trim() === 'Main TV');
                if (target) target.click();
            }""")
            clicked_via = "text=Main TV (js click)"
        except Exception as e:
            print(f"  text-based click failed: {e}")

    _log.info(f"Main TV clicked via: {clicked_via}")
    try:
        await agent.page.wait_for_load_state("networkidle", timeout=10_000)
    except Exception:
        pass
    await asyncio.sleep(2.5)
    await capture(agent.page, "mtv_02_after_main_tv_click")
    await agent.dismiss_all_modals()
    await capture(agent.page, "mtv_03_after_dismiss")

    info = await enumerate_state(agent.page)
    out = f"main_tv_state_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(info, f, indent=2)

    print()
    print(f"URL: {info['url']}")
    print(f"Visible inputs:  {len(info['inputs'])}")
    print(f"Visible buttons: {len(info['buttons'])}")
    print(f"Visible dropdowns: {len(info['dropdowns'])}")
    print(f"Visible panels:  {len(info['visible_panels'])}")
    print()
    print("VISIBLE PANELS (heading + id):")
    for p in info["visible_panels"]:
        print(f"  #{p['id'] or '-':40} heading={p['heading']!r}")
    print()
    print("VISIBLE BUTTONS:")
    for b in info["buttons"]:
        if b.get("id") or b.get("text"):
            print(f"  [{b['type'] or '-':6}] #{b['id'] or '-':50} text={b['text']}")
    print()
    print("VISIBLE INPUTS (MasterBody only):")
    for inp in info["inputs"]:
        if inp.get("id") and "MasterBody" in (inp.get("id") or ""):
            print(f"  [{inp['type'] or '-':8}] #{inp['id']:50} placeholder={inp.get('placeholder') or '-'}")
    print()
    print("DROPDOWNS (non-language):")
    for d in info["dropdowns"]:
        if d["id"] != "ddlLang":
            print(f"  #{d['id']} ({d['option_count']} options)")
            for opt in d["options"][:15]:
                print(f"    [{opt['value']}] {opt['text']}")
    print()
    print(f"Full DOM dump → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
