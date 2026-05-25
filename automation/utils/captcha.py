"""
CAPTCHA solver for the Hathway login page.

The portal's CAPTCHA is a 110x30 PNG with 6 italic digits on the left
and a refresh icon glyph on the right. ddddocr reads all 6 digits
reliably (~100% in sample testing) but mis-reads the refresh icon as
an extra character.

Strategy:
  1. Crop the right ~25% of the image to remove the refresh icon.
  2. Run ddddocr on the cropped image.
  3. Return only the digit characters.
  4. If the result isn't exactly 6 digits, return None — the caller
     can refresh the CAPTCHA and retry.

ddddocr lazy-loads ONNX model on first call (~30MB), then is fast.
"""

from __future__ import annotations

import io
import re
from typing import Optional

# Lazy-load — the model file is loaded on first use only
_ocr_instance = None


def _ocr():
    global _ocr_instance
    if _ocr_instance is None:
        import ddddocr  # type: ignore
        _ocr_instance = ddddocr.DdddOcr(show_ad=False, beta=False)
    return _ocr_instance


def _crop_right(png_bytes: bytes, right_fraction: float = 0.20) -> bytes:
    """Crop the right `right_fraction` off the image."""
    try:
        from PIL import Image  # type: ignore
    except ImportError:
        return png_bytes

    img = Image.open(io.BytesIO(png_bytes))
    w, h = img.size
    cropped = img.crop((0, 0, int(w * (1 - right_fraction)), h))
    buf = io.BytesIO()
    cropped.save(buf, format="PNG")
    return buf.getvalue()


def solve(png_bytes: bytes) -> Optional[str]:
    """Solve a Hathway CAPTCHA. Returns the 6-digit string or None."""
    cropped = _crop_right(png_bytes)
    raw = _ocr().classification(cropped)
    digits = re.sub(r"\D", "", raw or "")
    if len(digits) == 6:
        return digits
    # If cropping was too aggressive and we lost a digit, try uncropped
    if len(digits) < 6:
        raw2 = _ocr().classification(png_bytes)
        digits2 = re.sub(r"\D", "", raw2 or "")
        # Take first 6 if uncropped gave us more (likely picked up the icon)
        if len(digits2) >= 6:
            return digits2[:6]
    return None


async def async_solver(png_bytes: bytes) -> str:
    """Adapter for `actions/login.py` which expects an awaitable solver."""
    result = solve(png_bytes)
    if result is None:
        raise RuntimeError("CAPTCHA OCR returned non-6-digit result")
    return result
