"""
Fetch Hathway Master Dashboard data and persist a snapshot to
public.network_metrics in Supabase.

This is the cheap, fast sync — one navigation, scrapes ~10 numbers.
Call this from main.py when a `dashboard_sync` job comes through.
"""

from __future__ import annotations

import re
from datetime import datetime
from typing import Any
from urllib.parse import urljoin
from playwright.async_api import Page
from utils.logger import get_logger
from utils.screenshot import capture
from utils.supabase_client import get_client


_log = get_logger()


def _parse_number(text: str) -> int | None:
    if not text:
        return None
    digits = re.sub(r"[^\d]", "", text)
    if not digits:
        return None
    try:
        return int(digits)
    except ValueError:
        return None


def _parse_float(text: str) -> float | None:
    if not text:
        return None
    match = re.search(r"\d+\.\d+|\d+", text.replace(",", ""))
    if not match:
        return None
    try:
        return float(match.group())
    except ValueError:
        return None


async def perform_dashboard_sync(
    page: Page, network_id: str, job_id: str
) -> dict[str, Any]:
    log_tag = f"sync[{network_id[:8]}]"
    _log.info(f"{log_tag} fetching master dashboard")

    # Navigate from current logged-in state to Master dashboard
    target = urljoin(page.url, "../Master/frmDashboard_hwc.aspx")
    try:
        await page.goto(target, wait_until="networkidle", timeout=20_000)
    except Exception as e:
        return {"success": False, "message": f"could not load dashboard: {e}"}

    # Dismiss any modals
    import asyncio
    await asyncio.sleep(1.5)
    try:
        cancel = await page.query_selector("#btnOtpCancel")
        if cancel and await cancel.is_visible():
            await cancel.click(timeout=2000, force=True)
            await asyncio.sleep(0.5)
    except Exception:
        pass

    screenshot = await capture(page, "dashboard_sync", job_id)

    # Scrape numbers. Hathway dashboard shows the data as label:value pairs in
    # visible <td>/<span>/<div> elements. We grep the body text.
    body_text = await page.evaluate("() => document.body.innerText")

    metrics: dict[str, Any] = {}

    # Wallet balance: "Actual Balance : 513.46"
    m = re.search(r"Actual\s*Balance\s*:\s*([\d,]+\.\d+|\d+)", body_text)
    if m:
        metrics["actual_balance"] = _parse_float(m.group(1))

    # Inventory: "Inventory Balance : 0"
    m = re.search(r"Inventory\s*Balance\s*:\s*(\d+)", body_text)
    if m:
        metrics["inventory_balance"] = _parse_number(m.group(1))

    # Active / Inactive / Total: paired with explicit labels
    # The page renders them as "Active :\n451" pattern
    m = re.search(r"Active\s*:\s*\n?\s*(\d+)", body_text)
    if m:
        metrics["active_subscribers"] = _parse_number(m.group(1))
    m = re.search(r"InActive\s*:\s*\n?\s*(\d+)", body_text)
    if m:
        metrics["inactive_subscribers"] = _parse_number(m.group(1))
    m = re.search(r"Total\s*:\s*\n?\s*(\d+)", body_text)
    if m:
        metrics["total_subscribers"] = _parse_number(m.group(1))

    # Expiring 7 days
    m = re.search(r"VC\s*Expiring\s*in\s*Next\s*7\s*days\s*:\s*\n?\s*(\d+)", body_text, re.I)
    if m:
        metrics["expiring_7d"] = _parse_number(m.group(1))

    # Free / Purge inventory
    m = re.search(r"Free\s*Inventories\s*:\s*\n?\s*(\d+)", body_text, re.I)
    if m:
        metrics["free_inventories"] = _parse_number(m.group(1))
    m = re.search(r"Purge\s*Inventories\s*:\s*\n?\s*(\d+)", body_text, re.I)
    if m:
        metrics["purge_inventories"] = _parse_number(m.group(1))

    # Their "Last Refreshed" timestamp
    m = re.search(r"Last\s*Refreshed\s*:\s*(\d{2}-\d{2}-\d{4}\s+[\d:]+\s*[ap]m)", body_text, re.I)
    if m:
        metrics["last_refreshed_hathway"] = m.group(1)

    _log.info(f"{log_tag} scraped: {metrics}")

    # Persist to network_metrics
    client = get_client()
    insert_payload = {
        "network_id": network_id,
        "source": "master_dashboard",
        "raw_data": metrics,
        **metrics,
    }
    # remove None values to let DB defaults stand
    insert_payload = {k: v for k, v in insert_payload.items() if v is not None}
    try:
        client.table("network_metrics").insert(insert_payload).execute()
    except Exception as e:
        _log.error(f"{log_tag} insert failed: {e}")
        return {
            "success": False,
            "message": f"scraped but DB insert failed: {e}",
            "metrics": metrics,
            "screenshots": [screenshot],
        }

    return {
        "success": True,
        "message": f"synced {len(metrics)} metrics",
        "metrics": metrics,
        "screenshots": [screenshot],
    }
