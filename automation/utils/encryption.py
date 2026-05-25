"""
AES-256-GCM decryption — wire-compatible with `lib/encryption.ts` (Node).

Stored format: base64(iv) : base64(authTag) : base64(ciphertext)
  - iv: 12 bytes
  - authTag: 16 bytes (GCM tag)
  - ciphertext: variable
"""

from __future__ import annotations

import base64
import os
import secrets
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


_KEY_BYTES = 32  # AES-256


def _load_key() -> bytes:
    hex_key = os.environ.get("ENCRYPTION_KEY")
    if not hex_key:
        raise RuntimeError("ENCRYPTION_KEY is not set")
    if len(hex_key) != _KEY_BYTES * 2:
        raise RuntimeError(
            f"ENCRYPTION_KEY must be {_KEY_BYTES * 2} hex chars (32 bytes)"
        )
    return bytes.fromhex(hex_key)


# Loaded once at import time — never re-read from env on every decrypt call
_KEY: bytes = _load_key()


def decrypt(stored: str) -> str:
    """Decrypt a value produced by Node's `encrypt()`."""
    parts = stored.split(":")
    if len(parts) != 3:
        raise ValueError("Invalid ciphertext envelope")
    iv  = base64.b64decode(parts[0])
    tag = base64.b64decode(parts[1])
    ct  = base64.b64decode(parts[2])
    plaintext = AESGCM(_KEY).decrypt(iv, ct + tag, None)
    return plaintext.decode("utf-8")


def encrypt(plaintext: str) -> str:
    """Encrypt with the same wire format Node expects.
    Only used by tests — production encryption happens in Next.js API routes.
    """
    iv = secrets.token_bytes(12)
    ct_and_tag = AESGCM(_KEY).encrypt(iv, plaintext.encode("utf-8"), None)
    ct, tag = ct_and_tag[:-16], ct_and_tag[-16:]
    return ":".join(
        base64.b64encode(p).decode("ascii") for p in (iv, tag, ct)
    )
