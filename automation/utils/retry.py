"""Exponential backoff helper for job retry scheduling."""

from datetime import datetime, timedelta, timezone


def next_attempt_at(attempts: int) -> str:
    """Return ISO timestamp for the next retry attempt.

    Attempts: 1 → 1 min, 2 → 5 min, 3+ → 15 min.
    """
    delay_min = {1: 1, 2: 5}.get(attempts, 15)
    return (datetime.now(timezone.utc) + timedelta(minutes=delay_min)).isoformat()
