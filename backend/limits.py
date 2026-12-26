"""Daily limits on new trips, so one visitor cannot flood the map or use up the LLM quota.

Counted in memory only: addresses are never saved, and a restart starts from zero.
"""

import os
from collections import Counter
from datetime import UTC, datetime
from threading import Lock

from fastapi import HTTPException, Request

_lock = Lock()
_trips: Counter[str] = Counter()
_day = None


def reset() -> None:
    _trips.clear()


def count_trip(request: Request) -> None:
    """Count one new trip, or answer 429. People on the same Wi-Fi share one address."""
    global _day
    # Only a proxy that overwrites this header can be trusted, so it is off by default.
    header = os.environ.get("CLIENT_IP_HEADER", "").strip()
    address = (header and request.headers.get(header)) or (request.client and request.client.host)
    per_address = int(os.environ.get("TRIPS_PER_ADDRESS") or 50)
    in_total = int(os.environ.get("TRIPS_PER_DAY") or 500)
    with _lock:
        today = datetime.now(UTC).date()
        if today != _day:
            _trips.clear()
            _day = today
        if _trips[address] >= per_address or _trips.total() >= in_total:
            raise HTTPException(429, "The daily limit for new reports is reached. Try tomorrow")
        _trips[address] += 1
