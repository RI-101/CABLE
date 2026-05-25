"""
Activate / add-plan flow on the Hathway Connect portal.

Confirmed end-to-end via portal exploration on 2026-05-15 with real
subscriber STB N70195466134. Full chain:

  1. Navigate to frmAssignPlan.aspx
  2. Dismiss persistent modals (OTP cancel, update-details skip)
  3. JS-unlock the readonly search input, fill with VC/STB
  4. Click Search (force=true)
  5. Dismiss any post-search modals
  6. Click "Main TV" tab (#MasterBody_lnkAddon1)
  7. Dismiss any modals revealed by tab switch
  8. Click "Add Plan" (#MasterBody_btnOpenAddPopup)
  9. Select Payterm radio + Type radio
 10. (Optional) Apply broadcaster filter via #MasterBody_ddlBC
 11. Tick the pack-row checkbox matching the requested plan
 12. Click #MasterBody_btnAddPlan to submit
 13. Confirm any post-submit dialog
 14. Capture proof screenshot

In TEST_MODE the chain runs through step 11 (selection) but skips the
final Submit/Add click — so we can validate selectors safely.
"""

from __future__ import annotations

import asyncio
import os
import re
from typing import Any
from urllib.parse import urljoin
from playwright.async_api import Page
from utils.logger import get_logger
from utils.screenshot import capture


_log = get_logger()

ASSIGNPLAN_PAGE = "frmAssignPlan.aspx"

# Confirmed selectors
SEARCH_INPUT = "#MasterBody_txtSearchParam"
SEARCH_BTN = "#MasterBody_btnSearch"
MAIN_TV_TAB = "#MasterBody_lnkAddon1"
OPEN_ADD_POPUP = "#MasterBody_btnOpenAddPopup"
PACK_GRID_PANEL = "#MasterBody_pnlnewlangrd"
BROADCASTER_FILTER = "#MasterBody_ddlBC"
FILTER_APPLY_BTN = "#MasterBody_btnsearchfilter2"
SUBMIT_ADD_PLAN = "#MasterBody_btnAddPlan"
POST_SUBMIT_CONFIRM_BTNS = [
    "#MasterBody_btnPopCnfm",
    "#MasterBody_btnDuplicatePlans",
    "#MasterBody_btnOkMsg",
]


def _is_test_mode() -> bool:
    return os.environ.get("TEST_MODE", "true").lower() in ("true", "1", "yes")


async def _unlock_and_fill(page: Page, selector: str, value: str) -> None:
    await page.evaluate(
        """(sel) => {
            const el = document.querySelector(sel);
            if (el) { el.removeAttribute('readonly'); el.focus(); }
        }""",
        selector,
    )
    await asyncio.sleep(0.2)
    await page.fill(selector, value, timeout=5000)


async def _dismiss_modals(page: Page) -> None:
    """Inline dismiss — used between steps. The agent's full
    dismiss_all_modals isn't available here, so cover the common ones."""
    for sel in (
        "#btnOtpCancel",
        "#MasterBody_btnBankDetSkip",
        "#MasterBody_btnDTHSkip",
        "#btnSkip",
        "#btnDPASkip",
    ):
        try:
            el = await page.query_selector(sel)
            if el and await el.is_visible():
                await el.click(timeout=1500, force=True)
                await asyncio.sleep(0.5)
        except Exception:
            continue


async def perform_activate(
    page: Page,
    stb_number: str,
    network_id: str,
    job_id: str,
    plan: str | None,
    payterm_days: int = 30,
    plan_type: str = "Hathway Bouquet",
    broadcaster: str | None = None,
) -> dict[str, Any]:
    log_tag = f"activate[{network_id[:8]}/{stb_number}]"
    _log.info(f"{log_tag} starting (test_mode={_is_test_mode()}, plan={plan!r})")
    shots: list[str] = []

    # Step 1-2: navigate + initial dismiss
    target = urljoin(page.url, ASSIGNPLAN_PAGE)
    try:
        await page.goto(target, wait_until="networkidle", timeout=20_000)
    except Exception as e:
        return {"success": False, "message": f"AssignPlan nav failed: {e}", "screenshots": shots}
    await asyncio.sleep(1.2)
    await _dismiss_modals(page)
    shots.append(await capture(page, "act_01_assignplan", job_id))

    # Step 3-4: search
    try:
        await _unlock_and_fill(page, SEARCH_INPUT, stb_number)
        await page.click(SEARCH_BTN, force=True, timeout=5000)
    except Exception as e:
        shots.append(await capture(page, "act_02_search_failed", job_id))
        return {"success": False, "message": f"search failed: {e}", "screenshots": shots}

    try:
        await page.wait_for_load_state("networkidle", timeout=15_000)
    except Exception:
        pass
    await asyncio.sleep(1.5)
    await _dismiss_modals(page)
    shots.append(await capture(page, "act_03_results", job_id))

    # Verify the customer was actually found (View button should now be present)
    found = await page.query_selector("#MasterBody_GridVC_btnServiceDt_0")
    if not found:
        shots.append(await capture(page, "act_04_no_customer_found", job_id))
        return {
            "success": False,
            "message": f"STB {stb_number} not found on portal",
            "permanent": True,
            "screenshots": shots,
        }

    # Step 6-7: Main TV tab
    try:
        await page.click(MAIN_TV_TAB, force=True, timeout=5000)
        await page.wait_for_load_state("networkidle", timeout=10_000)
    except Exception as e:
        shots.append(await capture(page, "act_05_main_tv_fail", job_id))
        return {"success": False, "message": f"Main TV click: {e}", "screenshots": shots}
    await asyncio.sleep(2)
    await _dismiss_modals(page)
    shots.append(await capture(page, "act_06_main_tv_view", job_id))

    # Step 8: open Add Plan popup
    try:
        await page.click(OPEN_ADD_POPUP, force=True, timeout=5000)
        await page.wait_for_load_state("networkidle", timeout=10_000)
    except Exception as e:
        shots.append(await capture(page, "act_07_add_plan_fail", job_id))
        return {"success": False, "message": f"Add Plan open: {e}", "screenshots": shots}
    await asyncio.sleep(2)
    shots.append(await capture(page, "act_08_plan_popup", job_id))

    # Step 9: select Payterm radio (30/90/180/360)
    # The portal uses ASP.NET radiobuttons; their IDs vary, so click by text.
    payterm_label = {30: "30 Days", 90: "90 Days", 180: "180 Days", 360: "360 Days"}.get(
        payterm_days, "30 Days"
    )
    await page.evaluate(
        """(label) => {
            const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
            for (const r of radios) {
                const next = r.parentElement ? r.parentElement.innerText : '';
                if (next && next.trim().startsWith(label)) {
                    r.click();
                    return true;
                }
            }
            return false;
        }""",
        payterm_label,
    )
    await asyncio.sleep(0.5)

    # Step 9b: select Type radio
    await page.evaluate(
        """(label) => {
            const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
            for (const r of radios) {
                const next = r.parentElement ? r.parentElement.innerText : '';
                if (next && next.trim().startsWith(label)) {
                    r.click();
                    return true;
                }
            }
            return false;
        }""",
        plan_type,
    )
    await asyncio.sleep(0.5)

    # Step 10: optional broadcaster filter
    if broadcaster:
        try:
            await page.select_option(BROADCASTER_FILTER, value=broadcaster, timeout=3000)
            await asyncio.sleep(0.5)
        except Exception as e:
            _log.warning(f"{log_tag} could not set broadcaster filter: {e}")
        try:
            await page.click(FILTER_APPLY_BTN, force=True, timeout=3000)
            await page.wait_for_load_state("networkidle", timeout=8000)
            await asyncio.sleep(1)
        except Exception:
            pass

    # Step 11: find and tick the pack row matching `plan`
    if plan:
        norm_plan = re.sub(r"\s+", " ", plan.strip().lower())
        ticked = await page.evaluate(
            """(want) => {
                const grid = document.querySelector('#MasterBody_pnlnewlangrd');
                if (!grid) return { ok: false, reason: 'grid missing' };
                const rows = Array.from(grid.querySelectorAll('tr'));
                for (const row of rows) {
                    const text = (row.innerText || '').replace(/\\s+/g, ' ').trim().toLowerCase();
                    if (text.includes(want)) {
                        const cb = row.querySelector('input[type="checkbox"]');
                        if (cb) { cb.click(); return { ok: true, matched: text.slice(0, 80) }; }
                    }
                }
                return { ok: false, reason: 'no match' };
            }""",
            norm_plan,
        )
        if not ticked.get("ok"):
            shots.append(await capture(page, "act_09_no_plan_match", job_id))
            return {
                "success": False,
                "message": f"could not find pack matching '{plan}' in popup grid",
                "screenshots": shots,
            }
        await asyncio.sleep(0.5)

    shots.append(await capture(page, "act_10_pre_submit", job_id))

    if _is_test_mode():
        _log.info(f"{log_tag} TEST_MODE — NOT clicking final Add submit")
        return {
            "success": True,
            "message": "test_mode: full chain executed, Submit/Add SKIPPED",
            "test_mode": True,
            "stb_number": stb_number,
            "plan": plan,
            "payterm_days": payterm_days,
            "plan_type": plan_type,
            "broadcaster": broadcaster,
            "screenshots": shots,
        }

    # Step 12: SUBMIT
    try:
        await page.click(SUBMIT_ADD_PLAN, force=True, timeout=5000)
        await page.wait_for_load_state("networkidle", timeout=20_000)
    except Exception as e:
        shots.append(await capture(page, "act_11_submit_fail", job_id))
        return {"success": False, "message": f"Add submit failed: {e}", "screenshots": shots}
    await asyncio.sleep(2.5)

    # Step 13: confirm dialog if present
    for sel in POST_SUBMIT_CONFIRM_BTNS:
        try:
            el = await page.query_selector(sel)
            if el and await el.is_visible():
                await el.click(timeout=2000, force=True)
                await asyncio.sleep(1)
        except Exception:
            continue

    shots.append(await capture(page, "act_12_done", job_id))
    _log.info(f"{log_tag} completed")
    return {
        "success": True,
        "message": f"activated {stb_number} with {plan or 'default plan'}",
        "stb_number": stb_number,
        "plan": plan,
        "payterm_days": payterm_days,
        "plan_type": plan_type,
        "screenshots": shots,
    }


