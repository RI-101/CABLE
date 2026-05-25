"""
Full activation-flow exploration with a REAL STB number.

Flow:
  1. Login (OCR captcha)
  2. Navigate to Home, dismiss ALL modals
  3. Verify Home is clean (count visible tiles)
  4. Navigate to AssignPlan, dismiss modals
  5. Search by VC for the real STB number
  6. Dismiss any post-search modals
  7. Map the results page DOM

Usage:
  python inspect_real_search.py <STB_NUMBER>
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


_log = get_logger("real-search")
NETWORK = "7248c0b4-be6d-4222-83c4-e715282cb738"  # Sri Mahalakshmi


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
        labels: Array.from(document.querySelectorAll('label, td, th, span, div')).map(el => ({
            text: (el.innerText || '').trim()
        })).filter(x => x.text && x.text.length > 2 && x.text.length < 80).slice(0, 50)
    })"""
    return await page.evaluate(js)


async def main():
    if len(sys.argv) < 2:
        print("Usage: python inspect_real_search.py <STB_NUMBER>")
        sys.exit(1)
    stb = sys.argv[1]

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

    _log.info("=== STAGE 1: login ===")
    login = await agent.ensure_logged_in()
    if not login["success"]:
        _log.error(f"login failed: {login['message']}")
        await agent.close()
        sys.exit(2)
    _log.info(f"logged in → {agent.page.url}")

    _log.info("=== STAGE 2: navigate to Home + dismiss all modals ===")
    home = urljoin(agent.page.url, "Home.aspx")
    await agent.page.goto(home, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(2)
    await capture(agent.page, "rs_01_home_raw")

    dismissed = await agent.dismiss_all_modals(max_rounds=8)
    _log.info(f"dismissed {len(dismissed)} modal(s): {dismissed}")
    await capture(agent.page, "rs_02_home_clean")
    _log.info(f"on URL: {agent.page.url}")

    home_info = await _enumerate(agent.page)
    visible_buttons = [b for b in home_info["buttons"] if b["visible"]]
    _log.info(
        f"home has {len(visible_buttons)} visible buttons "
        f"({len([b for b in visible_buttons if b['text']])} with text)"
    )

    _log.info("=== STAGE 3: navigate to AssignPlan ===")
    ap_url = urljoin(agent.page.url, "frmAssignPlan.aspx")
    await agent.page.goto(ap_url, wait_until="networkidle", timeout=20_000)
    await asyncio.sleep(2)
    await capture(agent.page, "rs_03_assignplan_raw")
    dismissed = await agent.dismiss_all_modals(max_rounds=8)
    _log.info(f"AssignPlan: dismissed {len(dismissed)} modal(s): {dismissed}")
    await capture(agent.page, "rs_04_assignplan_clean")

    _log.info(f"=== STAGE 4: search by VC for real STB '{stb}' ===")
    # Force radio + JS-focus search field
    try:
        radio = await agent.page.query_selector("#MasterBody_rdoSearchParamType_0")
        if radio:
            await radio.click(force=True, timeout=3000)
    except Exception as e:
        _log.warning(f"could not click VC radio: {e}")

    try:
        await agent.page.evaluate("""() => {
            const el = document.querySelector('#MasterBody_txtSearchParam');
            if (el) { el.removeAttribute('readonly'); el.focus(); }
        }""")
        await asyncio.sleep(0.3)
        await agent.page.fill("#MasterBody_txtSearchParam", stb, timeout=5000)
        await capture(agent.page, "rs_05_search_filled")
        await agent.page.click("#MasterBody_btnSearch", force=True, timeout=5000)
    except Exception as e:
        _log.error(f"search failed: {e}")
        await capture(agent.page, "rs_06_search_error")
        await agent.close()
        sys.exit(3)

    try:
        await agent.page.wait_for_load_state("networkidle", timeout=15_000)
    except Exception:
        pass
    await asyncio.sleep(2)
    await capture(agent.page, "rs_07_search_results_raw")

    # One more pass to dismiss any post-search modals
    post_search = await agent.dismiss_all_modals(max_rounds=4)
    _log.info(f"post-search dismissed: {post_search}")
    await capture(agent.page, "rs_08_results_clean")

    results_info = await _enumerate(agent.page)

    out = f"results_map_{NETWORK[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out, "w") as f:
        json.dump(
            {
                "stb": stb,
                "url_after_search": agent.page.url,
                "home_info": home_info,
                "results_info": results_info,
                "dismissed_modals": {
                    "home": dismissed,
                    "post_search": post_search,
                },
            },
            f,
            indent=2,
        )
    _log.info(f"map → {out}")

    print()
    print("=" * 60)
    print(f"Final URL: {results_info['url']}")
    print(f"Visible inputs: {sum(1 for i in results_info['inputs'] if i['visible'])}")
    print(f"Visible buttons: {sum(1 for b in results_info['buttons'] if b['visible'])}")
    print()
    print("VISIBLE INPUTS ON RESULTS PAGE:")
    for inp in results_info["inputs"]:
        if inp["visible"] and (inp.get("id") or inp.get("name")):
            print(
                f"  type={inp['type'] or '?':10} "
                f"id={inp['id'] or '-':45} "
                f"placeholder={inp.get('placeholder') or '-'}"
            )
    print()
    print("VISIBLE BUTTONS ON RESULTS PAGE:")
    for b in results_info["buttons"]:
        if b["visible"] and (b.get("id") or b.get("text")):
            print(
                f"  type={b['type'] or '?':8} "
                f"id={b['id'] or '-':45} "
                f"text={b['text']}"
            )
    print()
    print("Screenshots:")
    for s in [
        "rs_01_home_raw",
        "rs_02_home_clean",
        "rs_03_assignplan_raw",
        "rs_04_assignplan_clean",
        "rs_05_search_filled",
        "rs_07_search_results_raw",
        "rs_08_results_clean",
    ]:
        print(f"  ./screenshots/{s}_*.png")

    await agent.close()


if __name__ == "__main__":
    asyncio.run(main())
