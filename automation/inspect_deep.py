"""
Deep one-shot exploration: search the real STB, click View, click OK on
service-date dialog, then enumerate EVERYTHING — including scroll-revealed
content and hidden DOM regions that may have become visible.

One login only. Detailed output.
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


_log = get_logger("deep")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"
STB = "N70195466134"


async def full_enumerate(page):
    """Capture ALL elements with visibility state, plus page dimensions."""
    return await page.evaluate("""() => {
        const isVis = (el) => {
            const r = el.getBoundingClientRect();
            return r.width > 0 && r.height > 0 && el.offsetParent !== null;
        };
        const collect = (sel) => Array.from(document.querySelectorAll(sel)).map(el => ({
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            type: el.getAttribute('type'),
            name: el.getAttribute('name'),
            text: (el.innerText || el.value || el.alt || '').trim().slice(0, 80),
            href: el.getAttribute('href'),
            visible: isVis(el),
            bounds: (() => { const r = el.getBoundingClientRect(); return { top: Math.round(r.top + window.scrollY), height: Math.round(r.height) }; })()
        }));
        return {
            url: location.href,
            scrollHeight: document.documentElement.scrollHeight,
            scrollY: window.scrollY,
            viewportH: window.innerHeight,
            buttons: collect('input[type="submit"], input[type="button"], input[type="image"], button').filter(b => b.id || b.text),
            links: collect('a').filter(a => a.text || a.href),
            sections: Array.from(document.querySelectorAll('div, section, fieldset, table')).filter(el => {
                if (!isVis(el)) return false;
                if (el.id && (el.id.toLowerCase().includes('pack') || el.id.toLowerCase().includes('plan') || el.id.toLowerCase().includes('detail') || el.id.toLowerCase().includes('subscri') || el.id.toLowerCase().includes('alacart') || el.id.toLowerCase().includes('basic'))) return true;
                const r = el.getBoundingClientRect();
                return r.width > 400 && r.height > 100 && el.id;
            }).slice(0, 30).map(el => ({
                tag: el.tagName.toLowerCase(),
                id: el.id || null,
                class: el.className.toString().slice(0, 60),
                top: Math.round(el.getBoundingClientRect().top + window.scrollY),
                height: Math.round(el.getBoundingClientRect().height),
                child_buttons: Array.from(el.querySelectorAll('input[type="submit"], button, input[type="image"]')).filter(b => {
                    const r = b.getBoundingClientRect();
                    return r.width > 0 && r.height > 0;
                }).map(b => ({ id: b.id || null, text: (b.innerText || b.value || '').trim().slice(0, 40) }))
            }))
        };
    }""")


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

    _log.info("navigating to Home → AssignPlan → search → View → OK on dialog")
    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    ap = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap, wait_until="networkidle")
    await asyncio.sleep(1.5)
    await agent.dismiss_all_modals()

    await agent.page.evaluate("""() => {
        const el = document.querySelector('#MasterBody_txtSearchParam');
        if (el) { el.removeAttribute('readonly'); el.focus(); }
    }""")
    await agent.page.fill("#MasterBody_txtSearchParam", STB, timeout=5000)
    await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    await asyncio.sleep(2)
    await agent.dismiss_all_modals()

    # State A: search results
    state_a = await full_enumerate(agent.page)
    await capture(agent.page, "deep_A_search_results")

    # Click View
    _log.info("clicking View")
    await agent.page.click("#MasterBody_GridVC_btnServiceDt_0", force=True, timeout=5000)
    await agent.page.wait_for_load_state("networkidle", timeout=10_000)
    await asyncio.sleep(2)
    await capture(agent.page, "deep_B_after_view")

    # Click OK on service date dialog
    try:
        _log.info("clicking OK on service date")
        await agent.page.click("#MasterBody_btnServicedt", force=True, timeout=5000)
        await agent.page.wait_for_load_state("networkidle", timeout=15_000)
        await asyncio.sleep(3)  # longer wait — JS may need time
    except Exception as e:
        _log.warning(f"servicedt OK failed: {e}")
    await capture(agent.page, "deep_C_after_servicedt_ok")
    await agent.dismiss_all_modals()
    await capture(agent.page, "deep_D_after_dismiss")

    # Scroll to bottom to make sure we see everything
    await agent.page.evaluate("window.scrollTo(0, document.body.scrollHeight)")
    await asyncio.sleep(1.5)
    await capture(agent.page, "deep_E_scrolled_bottom")

    # State F: after everything, full enumeration
    state_f = await full_enumerate(agent.page)
    await agent.page.evaluate("window.scrollTo(0, 0)")
    await asyncio.sleep(0.5)
    await capture(agent.page, "deep_F_scrolled_top_final")

    out = f"deep_state_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump({"state_a_after_search": state_a, "state_f_after_view_ok": state_f}, f, indent=2)

    print("=" * 70)
    print("STATE A (after initial search):")
    print(f"  url: {state_a['url']}")
    print(f"  scrollHeight: {state_a['scrollHeight']}px (viewport {state_a['viewportH']}px)")
    print(f"  visible buttons: {sum(1 for b in state_a['buttons'] if b['visible'])}")
    print(f"  visible sections: {len(state_a['sections'])}")
    print()
    print("STATE F (after View → OK → scroll, FINAL):")
    print(f"  url: {state_f['url']}")
    print(f"  scrollHeight: {state_f['scrollHeight']}px")
    print(f"  visible buttons: {sum(1 for b in state_f['buttons'] if b['visible'])}")
    print()
    print("  NEW visible buttons in state F (not in state A):")
    a_ids = {b["id"] for b in state_a["buttons"] if b["visible"] and b["id"]}
    for b in state_f["buttons"]:
        if b["visible"] and b["id"] and b["id"] not in a_ids:
            print(f"    {b['type'] or '?':8} {b['id']:55} text={b['text']}")
    print()
    print("  ALL visible sections in state F (with their inner buttons):")
    for s in state_f["sections"]:
        print(f"    [{s['tag']}] #{s['id']} top={s['top']} h={s['height']} child_buttons={len(s['child_buttons'])}")
        for cb in s["child_buttons"][:8]:
            if cb["id"] or cb["text"]:
                print(f"        - {cb['id'] or '?':45} text={cb['text']}")
    print()
    print(f"DOM dump: {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
