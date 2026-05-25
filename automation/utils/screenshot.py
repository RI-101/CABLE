"""Screenshot helper with consistent naming."""

from __future__ import annotations

import os
from datetime import datetime
from playwright.async_api import Page


SCREENSHOT_DIR = os.environ.get("SCREENSHOT_DIR", "./screenshots")
os.makedirs(SCREENSHOT_DIR, exist_ok=True)


async def capture(page: Page, label: str, job_id: str | None = None) -> str:
    """Capture a full-page screenshot, return the file path."""
    ts = datetime.utcnow().strftime("%Y%m%dT%H%M%S")
    safe_label = "".join(c if c.isalnum() or c in "-_" else "_" for c in label)
    parts = [safe_label, ts]
    if job_id:
        parts.insert(0, job_id[:8])
    filename = "_".join(parts) + ".png"
    path = os.path.join(SCREENSHOT_DIR, filename)
    await page.screenshot(path=path, full_page=True)
    return path
