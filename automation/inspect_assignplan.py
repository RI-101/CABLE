"""
Inspect frmAssignPlan.aspx — the suspected subscriber activation page.

Flow: login → dismiss OTP dialog → navigate to frmAssignPlan.aspx → map DOM.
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


_log = get_logger("inspect-assignplan")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"


async def _click(page, sel: str, wait_after: float = 1.0) -> bool:
    try:
        el = await page.query_selector(sel)
        if el and await el.is_visible():
            await el.click(timeout=3000)
            await asyncio.sleep(wait_after)
            return True
    except Exception:
        pass
    return False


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
        labels_with_text: Array.from(document.querySelectorAll('label, td, th, span')).map(el => ({
            text: (el.innerText || '').trim()
        })).filter(x => x.text && x.text.length < 60 && x.text.length > 2).slice(0, 40)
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

    agent = HathwayAgent(NETWORK, username, password)
    await agent.start()
    login = await agent.ensure_logged_in()
    if not login["success"]:
        _log.error(f"login failed: {login['message']}")
        await agent.close()
        sys.exit(2)

    # Navigate to Home from splash
    home = urljoin(agent.page.url, "Home.aspx")
    _log.info(f"→ {home}")
    await agent.page.goto(home, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(1.5)
    await capture(agent.page, "ap_01_home_with_otp")

    # Dismiss OTP dialog if present
    if await _click(agent.page, "#btnOtpCancel", 2.0):
        _log.info("dismissed OTP dialog via Cancel")
        await capture(agent.page, "ap_02_after_otp_cancel")
    else:
        _log.info("no OTP cancel found — maybe already dismissed or non-modal")

    # Now try navigating to frmAssignPlan.aspx
    ap_url = urljoin(agent.page.url, "frmAssignPlan.aspx")
    _log.info(f"→ {ap_url}")
    try:
        await agent.page.goto(ap_url, wait_until="networkidle", timeout=20_000)
    except Exception as e:
        _log.warning(f"AssignPlan nav timeout: {e}")
    await asyncio.sleep(2)
    await capture(agent.page, "ap_03_assignplan_landing")
    _log.info(f"after navigation: url={agent.page.url}")

    # Dismiss any straggler dialogs on AssignPlan
    for sel in ("#btnOtpCancel", "#btnOk", "#btnSkip", "#btnNo"):
        if await _click(agent.page, sel, 1.0):
            _log.info(f"  dismissed {sel}")

    await capture(agent.page, "ap_04_assignplan_clean")

    info = await _enumerate(agent.page)
    out = f"assignplan_map_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(info, f, indent=2)

    print()
    print("=" * 60)
    print(f"URL: {info['url']}")
    print(f"Title: {info['title']!r}")
    print(f"Visible inputs: {sum(1 for i in info['inputs'] if i['visible'])}")
    print(f"Visible buttons: {sum(1 for b in info['buttons'] if b['visible'])}")
    print()
    print("VISIBLE INPUTS:")
    for inp in info["inputs"]:
        if inp["visible"]:
            print(f"  type={inp['type'] or '?':10} id={inp['id'] or '-':40} placeholder={inp.get('placeholder') or '-'}")
    print()
    print("VISIBLE BUTTONS:")
    for b in info["buttons"]:
        if b["visible"]:
            print(f"  type={b['type'] or '?':8} id={b['id'] or '-':40} text={b['text']}")
    print()
    print("LABELS / FIELD HINTS:")
    seen = set()
    for label in info["labels_with_text"]:
        t = label["text"]
        if t not in seen and len(t) > 3:
            seen.add(t)
            print(f"  · {t}")
            if len(seen) >= 30:
                break

    print()
    print(f"Map → {out}")
    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
