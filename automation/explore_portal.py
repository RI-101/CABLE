"""
Hathway portal explorer — run ONCE per network to map the portal's
structure so we can update placeholder selectors with real IDs.

Usage:
  python explore_portal.py --network <network_uuid>
  python explore_portal.py --network <network_uuid> --headed

What it does:
  1. Decrypts credentials for the given network.
  2. Logs in (visible browser if --headed, headless otherwise).
  3. Takes a screenshot of the landing page.
  4. Enumerates every <a>, <button>, and form input on the landing page
     and prints/saves a JSON map.
  5. Visits every internal link, taking one screenshot per page,
     capturing forms and buttons.
  6. Writes everything to `portal_map_<network>.json` in this directory.

Output: paste portal_map_*.json (or the relevant sections) back so the
selectors in `actions/*.py` can be updated.

This tool does NOT click activate/deactivate buttons — read-only
exploration.
"""

from __future__ import annotations

import argparse
import asyncio
import json
import os
import sys
from datetime import datetime
from typing import Any
from urllib.parse import urldefrag, urljoin, urlparse

from dotenv import load_dotenv

load_dotenv()

from utils.logger import get_logger  # noqa: E402
from utils.supabase_client import get_client  # noqa: E402
from utils.encryption import decrypt  # noqa: E402
from utils.screenshot import capture  # noqa: E402
from hathway_agent import HathwayAgent  # noqa: E402


_log = get_logger("portal-explorer")
_BASE = "https://partners.hathway-connect.com"
_ALLOWED_HOSTS = {"partners.hathway-connect.com", "hathway-connect.com"}


async def _enumerate_page(page) -> dict[str, Any]:
    """Capture forms, inputs, buttons, and links on the current page."""
    links_js = """() => Array.from(document.querySelectorAll('a')).map(a => ({
        text: (a.innerText || '').trim().slice(0, 80),
        href: a.getAttribute('href'),
        id: a.id || null,
        onclick: a.getAttribute('onclick') ? true : false
    })).filter(a => a.href && !a.href.startsWith('javascript:#'))"""
    inputs_js = """() => Array.from(document.querySelectorAll('input, select, textarea')).map(el => ({
        tag: el.tagName.toLowerCase(),
        type: el.getAttribute('type'),
        id: el.id || null,
        name: el.getAttribute('name'),
        placeholder: el.getAttribute('placeholder'),
        value: el.tagName === 'INPUT' && ['submit','button','reset','hidden'].includes(el.type) ? el.value : null
    }))"""
    buttons_js = """() => Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"]')).map(b => ({
        tag: b.tagName.toLowerCase(),
        type: b.getAttribute('type'),
        id: b.id || null,
        name: b.getAttribute('name'),
        text: (b.innerText || b.value || '').trim().slice(0, 80)
    }))"""
    forms_js = """() => Array.from(document.querySelectorAll('form')).map(f => ({
        id: f.id || null,
        action: f.getAttribute('action'),
        method: f.getAttribute('method'),
        input_count: f.querySelectorAll('input,select,textarea').length
    }))"""

    return {
        "url": page.url,
        "title": await page.title(),
        "links": await page.evaluate(links_js),
        "inputs": await page.evaluate(inputs_js),
        "buttons": await page.evaluate(buttons_js),
        "forms": await page.evaluate(forms_js),
    }


def _is_internal(href: str, current_url: str) -> bool:
    if not href or href.startswith("javascript:") or href.startswith("#"):
        return False
    if href.startswith("mailto:") or href.startswith("tel:"):
        return False
    # Skip ASP.NET PostBack pseudo-links — those need a real click, not navigation
    if "WebForm_DoPostBack" in href:
        return False
    abs_url = urljoin(current_url, href)
    parsed = urlparse(abs_url)
    return parsed.netloc == "" or parsed.netloc in _ALLOWED_HOSTS


async def explore(network_id: str, headed: bool, max_pages: int) -> None:
    client = get_client()
    net = (
        client.table("networks")
        .select("id, name, hathway_username_encrypted, hathway_password_encrypted")
        .eq("id", network_id)
        .limit(1)
        .execute()
    )
    if not net.data:
        print(f"Network {network_id} not found", file=sys.stderr)
        sys.exit(1)
    row = net.data[0]
    if not row["hathway_username_encrypted"] or not row["hathway_password_encrypted"]:
        print(
            f"Network {row['name']} has no credentials — add them in /boss/settings first",
            file=sys.stderr,
        )
        sys.exit(1)

    username = decrypt(row["hathway_username_encrypted"])
    password = decrypt(row["hathway_password_encrypted"])
    _log.info(f"exploring portal for network: {row['name']}")

    # Allow runtime override of headless
    if headed:
        os.environ["PWHEADED"] = "1"

    agent = HathwayAgent(network_id, username, password)

    # Monkey-patch the start to use headed mode if requested
    if headed:
        from playwright.async_api import async_playwright

        async def headed_start():
            agent._playwright = await async_playwright().start()
            agent._browser = await agent._playwright.chromium.launch(
                headless=False, slow_mo=300
            )
            agent._context = await agent._browser.new_context(
                viewport={"width": 1366, "height": 900}
            )
            agent._page = await agent._context.new_page()

        await headed_start()
    else:
        await agent.start()

    login = await agent.ensure_logged_in()
    if not login["success"]:
        _log.error(f"login failed: {login['message']}")
        await agent.close()
        sys.exit(2)

    # Try to navigate past any splash / promotional page to the real Home.
    # Most Hathway accounts land on frmSliderShowPage.aspx — skip directly
    # to Home.aspx where the actual subscriber-management nav lives.
    if "frmSliderShowPage" in agent.page.url or "Slider" in agent.page.url:
        try:
            _log.info("skipping splash page → Home.aspx")
            await agent.page.goto(
                "https://hathway-connect.com/hathway8/Transaction/Home.aspx",
                wait_until="networkidle",
                timeout=20_000,
            )
            await asyncio.sleep(1.5)
        except Exception as e:
            _log.warning(f"could not jump to Home.aspx: {e}")

    visited: set[str] = set()
    queue: list[str] = [agent.page.url]
    pages: list[dict[str, Any]] = []

    while queue and len(pages) < max_pages:
        url = queue.pop(0)
        url = urldefrag(url)[0]  # strip fragment
        if url in visited:
            continue
        visited.add(url)

        try:
            if agent.page.url != url:
                await agent.page.goto(url, wait_until="domcontentloaded", timeout=20_000)
                await asyncio.sleep(1.5)
            await capture(agent.page, f"explore_{len(pages):02d}")
            info = await _enumerate_page(agent.page)
            pages.append(info)
            _log.info(
                f"  [{len(pages):02d}] {info['title'][:40]:40} · {len(info['links'])} links · "
                f"{len(info['inputs'])} inputs · {len(info['buttons'])} buttons"
            )
            for link in info["links"]:
                href = link.get("href")
                if href and _is_internal(href, url):
                    abs_url = urljoin(url, href)
                    if abs_url not in visited and abs_url not in queue:
                        queue.append(abs_url)
        except Exception as e:
            _log.warning(f"  could not visit {url}: {e}")

    out_path = f"portal_map_{network_id[:8]}_{datetime.utcnow().strftime('%Y%m%dT%H%M%S')}.json"
    with open(out_path, "w") as f:
        json.dump(
            {"network_id": network_id, "network_name": row["name"], "pages": pages},
            f,
            indent=2,
        )
    _log.info(f"wrote {out_path}")
    print("")
    print(f"Done — explored {len(pages)} pages.")
    print(f"Map: {out_path}")
    print(f"Screenshots: {os.environ.get('SCREENSHOT_DIR', './screenshots')}/")
    print("")
    print("Paste the JSON (or just the 'inputs' and 'buttons' sections of")
    print("the subscriber-management pages) back to update selectors in")
    print("actions/login.py, actions/activate.py, actions/deactivate.py.")

    await agent.close()


def parse_args() -> argparse.Namespace:
    p = argparse.ArgumentParser(description="Explore the Hathway portal structure")
    p.add_argument("--network", required=True, help="Network UUID from public.networks")
    p.add_argument("--headed", action="store_true", help="Show browser window (good for debugging)")
    p.add_argument("--max-pages", type=int, default=20, help="Cap pages visited")
    return p.parse_args()


if __name__ == "__main__":
    args = parse_args()
    asyncio.run(explore(args.network, args.headed, args.max_pages))
