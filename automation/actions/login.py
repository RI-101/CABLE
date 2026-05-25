"""Login flow for Hathway Connect partner portal.

Selectors confirmed by inspect_login.py against the live portal
on 2026-05-14:

  Username input  → #txtUsername
  Password input  → #txtPassword
  CAPTCHA input   → #txtcaptcha
  CAPTCHA image   → #imgCaptcha (src=/GenerateCaptcha.aspx?<token>)
  Refresh CAPTCHA → #imgcatcharefresh
  Login button    → #ibtLogIn  (input[type="image"], NOT input[type="submit"])

The CAPTCHA is mandatory on every login. This module ALWAYS pauses
after filling username/password and returns `captcha_required` unless
a `captcha_solution` callable is provided to perform_login().
"""

from __future__ import annotations

import asyncio
from typing import Any, Awaitable, Callable
from playwright.async_api import Page
from utils.logger import get_logger
from utils.screenshot import capture


_log = get_logger()

USERNAME_SELECTOR = "#txtUsername"
PASSWORD_SELECTOR = "#txtPassword"
CAPTCHA_INPUT_SELECTOR = "#txtcaptcha"
CAPTCHA_IMAGE_SELECTOR = "#imgCaptcha"
LOGIN_BUTTON_SELECTOR = "#ibtLogIn"


CaptchaSolver = Callable[[bytes], Awaitable[str]]


async def get_captcha_bytes(page: Page) -> bytes | None:
    """Download the current CAPTCHA image as raw PNG bytes."""
    try:
        element = await page.query_selector(CAPTCHA_IMAGE_SELECTOR)
        if not element:
            return None
        return await element.screenshot()
    except Exception:
        return None


async def perform_login(
    page: Page,
    username: str,
    password: str,
    network_id: str,
    captcha_solver: CaptchaSolver | None = None,
) -> dict[str, Any]:
    """Log into the Hathway partner portal.

    Returns:
      {"success": True}                                  on success
      {"success": False, "message": "captcha_required",  if no solver given
        "captcha_image_b64": "..."}
      {"success": False, "message": "<error>"}           on failure
    """
    log_tag = f"login[{network_id[:8]}]"
    _log.info(f"{log_tag} navigating to login page")
    try:
        await page.goto(
            "https://partners.hathway-connect.com/Login.aspx",
            wait_until="networkidle",
            timeout=30_000,
        )
    except Exception as e:
        return {"success": False, "message": f"could not reach login page: {e}"}

    # Fill credentials
    try:
        await page.fill(USERNAME_SELECTOR, username, timeout=5000)
        await page.fill(PASSWORD_SELECTOR, password, timeout=5000)
    except Exception as e:
        path = await capture(page, "login_field_fill_failed")
        return {
            "success": False,
            "message": f"could not fill username/password: {e}",
            "screenshot_path": path,
        }

    # Handle CAPTCHA
    captcha_bytes = await get_captcha_bytes(page)
    if captcha_bytes is None:
        path = await capture(page, "login_no_captcha_img")
        return {
            "success": False,
            "message": "captcha image element not found — DOM may have changed",
            "screenshot_path": path,
        }

    if captcha_solver is None:
        # No solver provided — return the CAPTCHA image to caller so they
        # can hand it off to a human, OCR, or external service.
        import base64
        path = await capture(page, "login_captcha_pending")
        return {
            "success": False,
            "message": "captcha_required",
            "captcha_image_b64": base64.b64encode(captcha_bytes).decode("ascii"),
            "screenshot_path": path,
        }

    try:
        captcha_text = await captcha_solver(captcha_bytes)
    except Exception as e:
        return {"success": False, "message": f"captcha solver failed: {e}"}

    if not captcha_text:
        return {"success": False, "message": "captcha solver returned empty"}

    try:
        await page.fill(CAPTCHA_INPUT_SELECTOR, captcha_text.strip(), timeout=5000)
        await page.click(LOGIN_BUTTON_SELECTOR, timeout=5000)
    except Exception as e:
        path = await capture(page, "login_submit_failed")
        return {
            "success": False,
            "message": f"could not submit login: {e}",
            "screenshot_path": path,
        }

    try:
        await page.wait_for_load_state("networkidle", timeout=20_000)
    except Exception:
        pass
    await asyncio.sleep(1.5)

    if "login" in page.url.lower():
        path = await capture(page, "login_failed_still_on_login")
        return {
            "success": False,
            "message": "still on login page — captcha wrong or credentials invalid",
            "screenshot_path": path,
        }

    path = await capture(page, "login_success")
    _log.info(f"{log_tag} login succeeded → {page.url}")
    return {"success": True, "message": "logged in", "screenshot_path": path}
