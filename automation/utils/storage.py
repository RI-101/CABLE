"""Upload screenshots to Supabase Storage and return a signed URL."""

from __future__ import annotations

import os
import uuid
from datetime import datetime
from utils.supabase_client import get_client


_BUCKET = os.environ.get("STORAGE_BUCKET", "automation-proof")
_SIGNED_URL_TTL_SECONDS = 60 * 60 * 24 * 30  # 30 days


def upload_screenshot(file_path: str, network_id: str, job_id: str) -> str | None:
    """Upload a local PNG to the storage bucket, return signed URL or None."""
    if not os.path.exists(file_path):
        return None

    timestamp = datetime.utcnow().strftime("%Y%m%dT%H%M%S")
    rand = uuid.uuid4().hex[:8]
    object_path = f"{network_id}/{job_id}/{timestamp}_{rand}.png"

    client = get_client()
    with open(file_path, "rb") as f:
        try:
            client.storage.from_(_BUCKET).upload(
                object_path,
                f.read(),
                {"content-type": "image/png", "upsert": "false"},
            )
        except Exception as e:
            from utils.logger import get_logger
            get_logger().warning(f"storage upload failed: {e}")
            return None

    try:
        signed = client.storage.from_(_BUCKET).create_signed_url(
            object_path, _SIGNED_URL_TTL_SECONDS
        )
        return signed.get("signedURL") or signed.get("signed_url")
    except Exception:
        return None
