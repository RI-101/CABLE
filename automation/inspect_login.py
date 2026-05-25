"""
Read-only inspection of the Hathway login page. Does NOT submit anything.
Just visits the page and dumps every input/button so we can update
selectors and assess CAPTCHA situation.

Usage:  python inspect_login.py
"""

from __future__ import annotations

import asyncio
import json
from datetime import datetime
from playwright.async_api import async_playwright

LOGIN_URL = "https://partners.hathway-connect.com/Login.aspx"


async def main() -> None:
    async with async_playwright() as p:
        browser = await p.chromium.launch(headless=True, args=["--no-sandbox"])
        ctx = await browser.new_context(
            viewport={"width": 1366, "height": 900},
            user_agent=(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/127.0.0.0 Safari/537.36"
            ),
        )
        page = await ctx.new_page()
        print(f"navigating to {LOGIN_URL}")
        await page.goto(LOGIN_URL, wait_until="networkidle")
        await asyncio.sleep(2)

        ts = datetime.utcnow().strftime("%Y%m%dT%H%M%S")
        png_path = f"screenshots/login_inspect_{ts}.png"
        await page.screenshot(path=png_path, full_page=True)
        print(f"screenshot → {png_path}")

        info = await page.evaluate("""() => ({
            url: location.href,
            title: document.title,
            inputs: Array.from(document.querySelectorAll('input, select, textarea')).map(el => ({
                tag: el.tagName.toLowerCase(),
                type: el.getAttribute('type'),
                id: el.id || null,
                name: el.getAttribute('name'),
                placeholder: el.getAttribute('placeholder'),
                value: el.tagName === 'INPUT' && ['submit','button','reset'].includes((el.type||'').toLowerCase()) ? el.value : null,
                visible: (() => {
                    const r = el.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && el.offsetParent !== null;
                })()
            })),
            buttons: Array.from(document.querySelectorAll('button, input[type="submit"], input[type="button"], input[type="image"]')).map(b => ({
                tag: b.tagName.toLowerCase(),
                type: b.getAttribute('type'),
                id: b.id || null,
                name: b.getAttribute('name'),
                value: b.value || null,
                text: (b.innerText || '').trim().slice(0, 80),
                onclick: !!b.getAttribute('onclick'),
                visible: (() => {
                    const r = b.getBoundingClientRect();
                    return r.width > 0 && r.height > 0 && b.offsetParent !== null;
                })()
            })),
            forms: Array.from(document.querySelectorAll('form')).map(f => ({
                id: f.id || null,
                name: f.getAttribute('name'),
                action: f.getAttribute('action'),
                method: f.getAttribute('method')
            })),
            images: Array.from(document.querySelectorAll('img')).filter(i => {
                const src = (i.src || '').toLowerCase();
                const id = (i.id || '').toLowerCase();
                return src.includes('captcha') || id.includes('captcha') || src.includes('image.aspx') || src.includes('imghandler');
            }).map(i => ({
                id: i.id || null,
                src: i.src,
                alt: i.alt,
                width: i.width,
                height: i.height
            })),
            captcha_candidates: Array.from(document.querySelectorAll('input')).filter(el => {
                const name = (el.name || '').toLowerCase();
                const id = (el.id || '').toLowerCase();
                const ph = (el.placeholder || '').toLowerCase();
                return name.includes('captcha') || id.includes('captcha') || ph.includes('captcha') || ph.includes('code');
            }).map(el => ({id: el.id, name: el.name, placeholder: el.placeholder}))
        })""")

        out = f"login_inspect_{ts}.json"
        with open(out, "w") as f:
            json.dump(info, f, indent=2)
        print(f"DOM map → {out}")
        print("")
        print("=" * 60)
        print(f"URL: {info['url']}")
        print(f"Title: {info['title']}")
        print(f"Forms: {len(info['forms'])}")
        print(f"Inputs: {len(info['inputs'])} ({sum(1 for i in info['inputs'] if i['visible'])} visible)")
        print(f"Buttons: {len(info['buttons'])} ({sum(1 for b in info['buttons'] if b['visible'])} visible)")
        print(f"Captcha-looking images: {len(info['images'])}")
        print(f"Captcha-looking inputs: {len(info['captcha_candidates'])}")
        print("")
        print("VISIBLE INPUTS:")
        for el in info["inputs"]:
            if el["visible"]:
                print(f"  type={el['type'] or '?':10} id={el['id'] or '-':25} name={el['name'] or '-':30} placeholder={el['placeholder'] or '-'}")
        print("")
        print("VISIBLE BUTTONS:")
        for b in info["buttons"]:
            if b["visible"]:
                print(f"  type={b['type'] or '?':10} id={b['id'] or '-':25} name={b['name'] or '-':25} value={b['value'] or '-':25} text={b['text']}")
        print("")
        print("CAPTCHA IMAGES:")
        for img in info["images"]:
            print(f"  id={img['id']} src={img['src'][:80]} {img['width']}x{img['height']}")

        await browser.close()


if __name__ == "__main__":
    asyncio.run(main())
