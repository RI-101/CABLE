"""
Targeted post-login exploration: login → click Skip on splash → map the
real Home page (navigation, subscriber-management entry points).
"""

from __future__ import annotations

import asyncio
import json
import sys
from datetime import datetime
from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger
from utils.supabase_client import get_client
from utils.encryption import decrypt
from utils.screenshot import capture
from hathway_agent import HathwayAgent


_log = get_logger("inspect-home")
NETWORK = sys.argv[1] if len(sys.argv) > 1 else "7248c0b4-be6d-4222-83c4-e715282cb738"


async def _click_if_visible(page, selectors: list[str], wait_after: float = 1.0) -> bool:
    for sel in selectors:
        try:
            el = await page.query_selector(sel)
            if el and await el.is_visible():
                await el.click(timeout=3000)
                await asyncio.sleep(wait_after)
                return True
        except Exception:
            continue
    return False


async def _enumerate(page) -> dict:
    js = """() => ({
        url: location.href,
        title: document.title,
        links: Array.from(document.querySelectorAll('a')).map(a => ({
            text: (a.innerText || '').trim().slice(0, 80),
            href: a.getAttribute('href'),
            id: a.id || null,
            onclick: a.getAttribute('onclick')
        })).filter(a => a.text || (a.href && !a.href.startsWith('javascript:#'))),
        inputs: Array.from(document.querySelectorAll('input, select, textarea')).map(el => ({
            tag: el.tagName.toLowerCase(),
            type: el.getAttribute('type'),
            id: el.id || null,
            name: el.getAttribute('name'),
            placeholder: el.getAttribute('placeholder'),
            visible: (() => {
                const r = el.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && el.offsetParent !== null;
            })()
        })),
        buttons: Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], input[type="image"]')).map(b => ({
            tag: b.tagName.toLowerCase(),
            type: b.getAttribute('type'),
            id: b.id || null,
            text: (b.innerText || b.value || '').trim().slice(0, 60),
            visible: (() => {
                const r = b.getBoundingClientRect();
                return r.width > 0 && r.height > 0 && b.offsetParent !== null;
            })()
        })),
        menu_items: Array.from(document.querySelectorAll('[id*="menu" i], [class*="menu" i], [class*="nav" i], li > a, ul > li')).slice(0, 40).map(el => ({
            tag: el.tagName.toLowerCase(),
            id: el.id || null,
            class: el.className || null,
            text: (el.innerText || '').trim().slice(0, 80)
        })).filter(m => m.text)
    })"""
    return await page.evaluate(js)


async def main():
    client = get_client()
    row = (
        client.table("networks")
        .select("name, hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", NETWORK)
        .limit(1)
        .execute()
        .data[0]
    )
    username = decrypt(row["hathway_username_encrypted"])
    password = decrypt(row["hathway_password_encrypted"])
    _log.info(f"network: {row['name']}")

    agent = HathwayAgent(NETWORK, username, password)
    await agent.start()
    login = await agent.ensure_logged_in()
    if not login["success"]:
        _log.error(f"login failed: {login['message']}")
        await agent.close()
        sys.exit(2)

    _log.info(f"post-login URL: {agent.page.url}")
    await capture(agent.page, "post_login_landing")

    # The splash page has a "SKIP" link to Home.aspx. Click it (or navigate
    # directly using URL math based on the current location).
    from urllib.parse import urljoin
    home_url = urljoin(agent.page.url, "Home.aspx")
    _log.info(f"navigating directly to Home.aspx → {home_url}")
    try:
        await agent.page.goto(home_url, wait_until="networkidle", timeout=20_000)
        await asyncio.sleep(2)
        await capture(agent.page, "home_after_navigate")
    except Exception as e:
        _log.warning(f"direct nav failed: {e}")

    # If any modal dialogs are still up after landing on Home, try to dismiss them
    dismiss_selectors = [
        '#btnOk', '#btnSkip', '#btnaccetLater', '#ButtonClaimLater',
        '#btnVerifyCancel', '#BtnRejectMiaterms', '#BtnRejectMiatermsWB',
        '#btnOkNew', '#btnDPASkip', 'input[id="Button4"]', '#btnNo',
    ]
    for sel in dismiss_selectors:
        clicked = await _click_if_visible(agent.page, [sel], wait_after=1.0)
        if clicked:
            _log.info(f"  dismissed dialog: {sel}")
            await capture(agent.page, f"after_dismiss_{sel.lstrip('#')}")

    # One more screenshot at presumed clean Home state
    final_path = await capture(agent.page, "home_final")
    _log.info(f"final URL: {agent.page.url}")
    _log.info(f"final screenshot: {final_path}")

    info = await _enumerate(agent.page)
    info["network_name"] = row["name"]
    info["network_id"] = NETWORK
    info["timestamp"] = datetime.utcnow().isoformat()

    out = f"home_map_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(info, f, indent=2)

    print()
    print("=" * 60)
    print(f"URL: {info['url']}")
    print(f"Title: {info['title']!r}")
    print(f"Visible inputs: {sum(1 for i in info['inputs'] if i['visible'])}")
    print(f"Visible buttons: {sum(1 for b in info['buttons'] if b['visible'])}")
    print(f"Real links: {len(info['links'])}")
    print(f"Menu items: {len(info['menu_items'])}")
    print()
    print("MENU/NAV items:")
    for m in info["menu_items"][:30]:
        if m.get("text"):
            print(f"  [{m['tag']}] {m['text'][:70]}")
    print()
    print("LINKS (non-javascript):")
    for l in info["links"]:
        href = l.get("href") or ""
        if href and not href.startswith("javascript:"):
            print(f"  {l['text'][:30]:30}  {href[:80]}")
    print()
    print(f"Full map → {out}")
    print(f"Screenshot → {final_path}")

    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
