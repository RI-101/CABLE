"""
HathwayAgent — owns a long-lived Playwright session for ONE Hathway
operator account. Reused across multiple jobs to minimize login frequency
and CAPTCHA exposure.

CRITICAL NOTES about the Hathway Connect portal:
  - URL: https://partners.hathway-connect.com/Login.aspx
  - Tech: ASP.NET WebForms (PostBack-driven, __VIEWSTATE preserved per page)
  - Session: cookie-based, ~30 min idle timeout (guess — verify empirically)
  - CAPTCHA may appear on login

Selectors below are PLACEHOLDERS. Run `python explore_portal.py` once
against a real account to discover actual element IDs, then update
the constants in `actions/*.py`.
"""

from __future__ import annotations

import asyncio
import os
from typing import Any
from playwright.async_api import async_playwright, Browser, BrowserContext, Page
from utils.logger import get_logger


_log = get_logger()
_BASE_URL = "https://partners.hathway-connect.com"
_DEFAULT_TIMEOUT_MS = 30_000


class HathwayAgent:
    def __init__(self, network_id: str, username: str, password: str):
        self.network_id = network_id
        self.username = username
        self.password = password
        self._playwright = None
        self._browser: Browser | None = None
        self._context: BrowserContext | None = None
        self._page: Page | None = None
        self._logged_in = False
        # Stable post-login base URL — captured ONCE after successful login.
        # Used by url_for() so action navigations always resolve to the
        # authenticated `hathway-connect.com/hathway{N}/Transaction/` base,
        # even if `page.url` later drifts to login or elsewhere.
        self._post_login_base: str | None = None

    @property
    def page(self) -> Page:
        if self._page is None:
            raise RuntimeError("Agent not started — call start() first")
        return self._page

    @property
    def logged_in(self) -> bool:
        return self._logged_in

    async def start(self) -> None:
        if self._browser is not None:
            return
        self._playwright = await async_playwright().start()
        self._browser = await self._playwright.chromium.launch(
            headless=True,
            args=["--no-sandbox", "--disable-dev-shm-usage", "--disable-gpu"],
        )
        self._context = await self._browser.new_context(
            viewport={"width": 1366, "height": 900},
            accept_downloads=True,
            user_agent=(
                "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) "
                "AppleWebKit/537.36 (KHTML, like Gecko) "
                "Chrome/127.0.0.0 Safari/537.36"
            ),
        )
        self._context.set_default_timeout(_DEFAULT_TIMEOUT_MS)
        self._page = await self._context.new_page()
        _log.info(f"agent[{self.network_id[:8]}] browser started")

    async def goto(self, path: str = "/", wait_until: str = "networkidle") -> None:
        url = path if path.startswith("http") else f"{_BASE_URL}{path}"
        await self.page.goto(url, wait_until=wait_until)

    async def dismiss_otp_modal(self) -> bool:
        """The Hathway portal puts a persistent OTP-entry modal on every
        page. Dismiss it via the Cancel button. Returns True if a modal
        was actively dismissed."""
        try:
            cancel = await self.page.query_selector("#btnOtpCancel")
            if cancel and await cancel.is_visible():
                await cancel.click(timeout=2000, force=True)
                await asyncio.sleep(0.5)
                return True
        except Exception:
            pass
        return False

    # Modals known to appear on Hathway dashboard. CAREFULLY ORDERED:
    # only Cancel/Skip/Later/No/Close buttons — NEVER any I-Accept /
    # I-Agree / Confirm buttons, which would commit the operator to
    # legal or financial terms.
    _DISMISS_SELECTORS = [
        "#btnOtpCancel",
        "#btnOtpCancelNew",
        "#MasterBody_btnDetailsSkip",
        "#MasterBody_btnUpdateSkip",
        "#MasterBody_btnBankDetSkip",
        "#MasterBody_btnDTHSkip",
        "#MasterBody_ButtonClaimLater",
        "#btnaccetLater",
        "#btnDPASkip",
        "#btnSkip",
        "#btnSkipNew",
        "#btnNo",
        "#btnVerifyCancel",
        "#Button3",
        "#Button4",
        "#btnOk",       # generic OK — usually closes informational popups
        "#btnOkNew",
    ]

    async def dismiss_all_modals(self, max_rounds: int = 6) -> list[str]:
        """Keep clicking dismiss buttons until no more visible modals
        remain (or we've spun max_rounds times). Returns a list of
        selectors actually clicked, for debugging.

        Strategy in order per round:
          1. Try every known Cancel/Skip/Later/No/Close button by ID.
          2. Text-based fallback for Skip-labeled inputs.
          3. JS-find-and-click any visible element whose id/text/src
             contains "close" (catches the Hathway Kannada-music style
             promo popups that use AjaxControlToolkit ModalPopupExtender).
        """

        clicked: list[str] = []
        for _ in range(max_rounds):
            any_clicked = False

            # 1. ID-based dismiss
            for sel in self._DISMISS_SELECTORS:
                try:
                    el = await self.page.query_selector(sel)
                    if el and await el.is_visible():
                        await el.click(timeout=1500, force=True)
                        await asyncio.sleep(0.6)
                        clicked.append(sel)
                        any_clicked = True
                        break
                except Exception:
                    continue
            if any_clicked:
                continue

            # 2. Text "Skip" fallback (avoid Accept/Agree)
            try:
                skip = self.page.locator(
                    'input[type="submit"][value="Skip"]:visible, '
                    'input[type="button"][value="Skip"]:visible, '
                    'button:visible:has-text("Skip"):not(:has-text("Accept")):not(:has-text("Agree"))'
                ).first
                if await skip.count() > 0 and await skip.is_visible(timeout=500):
                    await skip.click(force=True, timeout=1500)
                    await asyncio.sleep(0.6)
                    clicked.append("text=Skip")
                    any_clicked = True
                    continue
            except Exception:
                pass

            # 3. JS-click any visible close-like element. Hathway promo
            # popups (pnlhomemage etc.) have a close X image inside the
            # popup div that doesn't match any specific ID pattern.
            try:
                closed = await self.page.evaluate("""() => {
                    let closed = 0;
                    document.querySelectorAll('img, button, input, a, span').forEach(el => {
                        const r = el.getBoundingClientRect();
                        if (r.width === 0 || r.height === 0 || !el.offsetParent) return;
                        const txt = (el.innerText || el.value || el.alt || '').toLowerCase();
                        const id = (el.id || '').toLowerCase();
                        const src = (el.src || '').toLowerCase();
                        const close_match = (
                            id.includes('close') || src.includes('close') ||
                            txt === 'close' || txt === 'x' || txt === '×'
                        );
                        if (close_match) {
                            try { el.click(); closed++; } catch(e) {}
                        }
                    });
                    return closed;
                }""")
                if closed > 0:
                    await asyncio.sleep(0.6)
                    clicked.append(f"js-close[{closed}]")
                    any_clicked = True
                    continue
            except Exception:
                pass

            if not any_clicked:
                break
        return clicked

    async def navigate_post_login(self, relative_page: str) -> bool:
        """Navigate to a post-login page (e.g. 'frmAssignPlan.aspx') by
        resolving relative to the current versioned path. Also dismisses
        the OTP modal on arrival. Returns True if we ended up on the
        target (not bounced back to login)."""
        from urllib.parse import urljoin
        target = urljoin(self.page.url, relative_page)
        try:
            await self.page.goto(target, wait_until="networkidle", timeout=20_000)
        except Exception as e:
            _log.warning(f"agent[{self.network_id[:8]}] nav to {relative_page} timeout: {e}")

        await asyncio.sleep(1.5)
        await self.dismiss_otp_modal()
        if "login" in self.page.url.lower():
            self._logged_in = False
            return False
        return True

    async def ensure_on_home(self) -> bool:
        """Navigate to the post-login Home.aspx. Uses the stable base URL
        captured during login so this works even if the page is currently
        elsewhere (login page, splash, a report, etc.)."""
        if "Home.aspx" in self.page.url and "login" not in self.page.url.lower():
            await self.dismiss_otp_modal()
            return True
        target = self.url_for("Home.aspx")
        try:
            await self.page.goto(target, wait_until="networkidle", timeout=20_000)
        except Exception:
            pass

        await asyncio.sleep(1.5)
        await self.dismiss_otp_modal()
        return "Home.aspx" in self.page.url and "login" not in self.page.url.lower()

    async def ensure_logged_in(self) -> dict[str, Any]:
        """Login if not already authenticated. Returns dict with success/message.

        Uses the bundled OCR captcha solver. On OCR failure, retries up to
        2 more times with a fresh CAPTCHA refresh before giving up.

        On success, captures the post-login URL as the stable base for
        future navigations.
        """
        if self._logged_in:
            return {"success": True, "message": "already logged in"}
        from actions.login import perform_login
        from utils.captcha import async_solver

        last_result: dict[str, Any] = {}
        for attempt in range(1, 4):
            result = await perform_login(
                self.page, self.username, self.password, self.network_id,
                captcha_solver=async_solver,
            )
            last_result = result
            if result["success"]:
                self._logged_in = True
                # Capture the stable post-login base. The redirect lands on
                # `hathway-connect.com/hathway{N}/Transaction/frmSliderShowPage.aspx`.
                # We strip the filename so future paths resolve correctly.
                from urllib.parse import urlparse
                url = self.page.url
                parsed = urlparse(url)
                # Keep everything up to and including the last directory
                path = parsed.path
                if "/" in path:
                    path = path.rsplit("/", 1)[0] + "/"
                self._post_login_base = f"{parsed.scheme}://{parsed.netloc}{path}"
                _log.info(f"agent[{self.network_id[:8]}] post-login base: {self._post_login_base}")
                return result
            # OCR or CAPTCHA wrong — try again with fresh page (which refreshes CAPTCHA)
            if "captcha" in result.get("message", "").lower() and attempt < 3:
                _log.warning(f"agent[{self.network_id[:8]}] captcha attempt {attempt} failed, retrying")
                continue
            break
        return last_result

    def url_for(self, relative: str) -> str:
        """Resolve a relative URL against the stable post-login base.

        Use this instead of `urljoin(page.url, ...)` in actions because
        `page.url` can drift (e.g., after a navigation that lost session
        and got redirected to login). The post-login base is captured
        once after the successful login and is the canonical anchor.
        """
        from urllib.parse import urljoin
        if not self._post_login_base:
            # Fallback to page.url if we don't have a stable base yet
            return urljoin(self.page.url, relative)
        return urljoin(self._post_login_base, relative)

    async def is_session_alive(self) -> bool:
        """Cheap probe: check current URL without navigating away.

        DO NOT navigate to `_BASE_URL` (`partners.hathway-connect.com`) — the
        post-login session lives on `hathway-connect.com` (no `partners.`),
        so navigating to the login domain destroys the session. Just check
        whether we're already on a known-authenticated URL.
        """
        if not self._logged_in:
            return False
        try:
            url = self.page.url.lower()
            # If we're on the login page or have no URL yet, session lost
            if "login.aspx" in url or url in ("", "about:blank"):
                self._logged_in = False
                return False
            # If we're on an authenticated path, trust the flag
            if "hathway-connect.com" in url and "login" not in url:
                return True
            # Otherwise be conservative — probe via a same-origin nav
            from urllib.parse import urljoin
            await self.page.goto(urljoin(self.page.url, "Home.aspx"), wait_until="domcontentloaded", timeout=10_000)
            new_url = self.page.url.lower()
            if "login" in new_url:
                self._logged_in = False
                return False
            return True
        except Exception:
            self._logged_in = False
            return False

    async def close(self) -> None:
        try:
            if self._context:
                await self._context.close()
            if self._browser:
                await self._browser.close()
            if self._playwright:
                await self._playwright.stop()
        except Exception as e:
            _log.warning(f"agent[{self.network_id[:8]}] close error: {e}")
        finally:
            self._browser = None
            self._context = None
            self._page = None
            self._playwright = None
            self._logged_in = False


def is_test_mode() -> bool:
    return os.environ.get("TEST_MODE", "true").lower() in ("true", "1", "yes")
