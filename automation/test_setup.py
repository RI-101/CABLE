"""
Sanity check the worker's setup before running real jobs.

Verifies:
  1. Required env vars are present.
  2. Supabase service-role connection works.
  3. ENCRYPTION_KEY round-trips correctly.
  4. ENCRYPTION_KEY matches whatever was used to encrypt the first
     network credential row (if any are set).
  5. Storage bucket exists.

Run:  python test_setup.py
"""

from __future__ import annotations

import os
import sys
from dotenv import load_dotenv

load_dotenv()

from utils.supabase_client import get_client  # noqa: E402
from utils.encryption import encrypt, decrypt  # noqa: E402


def check(label: str, fn) -> bool:
    try:
        fn()
        print(f"  OK  {label}")
        return True
    except Exception as e:
        print(f"  FAIL {label}: {e}")
        return False


def env_present() -> None:
    required = ["SUPABASE_URL", "SUPABASE_SERVICE_ROLE_KEY", "ENCRYPTION_KEY"]
    missing = [k for k in required if not os.environ.get(k)]
    if missing:
        raise RuntimeError(f"missing env: {', '.join(missing)}")


def supabase_reachable() -> None:
    client = get_client()
    res = client.table("networks").select("id, name").limit(3).execute()
    rows = res.data or []
    if not rows:
        raise RuntimeError("query succeeded but no networks rows (run db:migrate + seed)")


def encryption_roundtrip() -> None:
    sample = "test_value_123"
    ct = encrypt(sample)
    back = decrypt(ct)
    if back != sample:
        raise RuntimeError(f"roundtrip mismatch: '{back}' != '{sample}'")


def existing_creds_decryptable() -> None:
    client = get_client()
    res = (
        client.table("networks")
        .select("name, hathway_username_encrypted, hathway_password_encrypted")
        .not_.is_("hathway_username_encrypted", "null")
        .limit(1)
        .execute()
    )
    rows = res.data or []
    if not rows:
        print("       (no credentials set yet — skipping)")
        return
    row = rows[0]
    try:
        decrypt(row["hathway_username_encrypted"])
        decrypt(row["hathway_password_encrypted"])
    except Exception as e:
        raise RuntimeError(
            f"could not decrypt credentials for '{row['name']}' — "
            f"ENCRYPTION_KEY does not match the one used to encrypt: {e}"
        )


def storage_bucket_exists() -> None:
    client = get_client()
    bucket = os.environ.get("STORAGE_BUCKET", "automation-proof")
    buckets = client.storage.list_buckets()
    names = [b.name if hasattr(b, "name") else b.get("name") for b in buckets]
    if bucket not in names:
        raise RuntimeError(
            f"bucket '{bucket}' not found — run `npm run storage:setup` from project root"
        )


def main() -> int:
    print("ARKS worker setup check")
    print("-----------------------")
    results = [
        check("env vars present", env_present),
        check("supabase reachable", supabase_reachable),
        check("encryption roundtrip", encryption_roundtrip),
        check("existing creds decryptable", existing_creds_decryptable),
        check("storage bucket exists", storage_bucket_exists),
    ]
    print("-----------------------")
    failed = sum(1 for r in results if not r)
    if failed:
        print(f"{failed} check(s) failed.")
        return 1
    print("all checks passed.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
