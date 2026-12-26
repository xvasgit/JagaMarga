"""Road and village names from OpenStreetMap (Nominatim). Owner: Adit.

Usage policy: at most 1 request per second, and results must be cached.
https://operations.osmfoundation.org/policies/nominatim/
"""

import json
import logging
import os
import re
import sqlite3
import threading
import time
import urllib.parse
import urllib.request
from contextlib import closing

from backend import db

log = logging.getLogger(__name__)

URL = "https://nominatim.openstreetmap.org/reverse"
INTERVAL_S = 1.1
TIMEOUT_S = 4
PAUSE_AFTER_ERROR_S = 60  # Without this, every spot would wait for a server that is down.

UNKNOWN = {"name": None, "motorway": False, "village": None, "within": "", "region": None}

_lock = threading.Lock()
_next_request = 0.0
_paused_until = 0.0


def look_up(lat: float, lon: float) -> tuple[str | None, bool]:
    """Return (road name, is it a motorway). (None, False) if unknown or unreachable."""
    place = _find(lat, lon)
    return place["name"], place["motorway"]


def village(lat: float, lon: float) -> tuple[str | None, str]:
    """Return (village, places around it), such as ("Rawa Buntu", "Serpong, ..., Banten")."""
    place = _find(lat, lon)
    return place["village"], place["within"]


def region(lat: float, lon: float) -> str | None:
    """Return the city or regency, such as "Kota Medan" or "Kabupaten Bekasi".

    Often it is only "Bekasi", because OpenStreetMap does not always say which of the two it is.
    """
    return _find(lat, lon)["region"]


def _find(lat: float, lon: float) -> dict:
    global _next_request, _paused_until
    key = f"{lat:.4f},{lon:.4f}"  # About 11 m, so nearby spots share an answer
    with _lock, closing(_open_cache()) as cache, cache:
        row = cache.execute("SELECT place FROM places WHERE key = ?", (key,)).fetchone()
        if row and "region" in (place := json.loads(row[0])):  # Older answers have no region
            return place
        if time.monotonic() < _paused_until:
            return UNKNOWN
        time.sleep(max(0.0, _next_request - time.monotonic()))
        try:
            place = fetch(lat, lon)
        except (OSError, ValueError) as error:
            log.warning("Road name lookup failed: %s", error)
            _paused_until = time.monotonic() + PAUSE_AFTER_ERROR_S
            return UNKNOWN
        finally:
            _next_request = time.monotonic() + INTERVAL_S
        cache.execute("REPLACE INTO places VALUES (?, ?)", (key, json.dumps(place)))
        return place


def fetch(lat: float, lon: float) -> dict:
    """One request to Nominatim. Only the coordinates are sent."""
    query = urllib.parse.urlencode(
        {"lat": lat, "lon": lon, "format": "jsonv2", "zoom": 17, "accept-language": "id"}
    )
    agent = os.environ.get("NOMINATIM_USER_AGENT") or "pothole-report-app/0.1"
    request = urllib.request.Request(f"{URL}?{query}", headers={"User-Agent": agent})
    with urllib.request.urlopen(request, timeout=TIMEOUT_S) as response:
        place = json.load(response)
    is_road = place.get("category") == "highway"
    address = place.get("address", {})
    # OpenStreetMap is not consistent here: the same level can be a village, suburb or town.
    names = [address.get(k) for k in ("village", "suburb", "town", "city_district", "district")]
    found = next(filter(None, names), None)
    levels = ("town", "city_district", "district", "city", "county", "regency", "state")
    around = [address.get(key) for key in levels]
    # With a county, "city" is only a town in it, such as Lubuk Pakam in Deli Serdang.
    region = address.get("county") or address.get("regency") or address.get("city")
    return {
        "name": is_road and place.get("name") or None,
        "motorway": is_road and place.get("type") in ("motorway", "motorway_link"),
        "village": found,
        "within": ", ".join(name for name in around if name and name != found),
        "region": region and re.sub(r"^Kab\.? ", "Kabupaten ", region),
    }


def _open_cache() -> sqlite3.Connection:
    folder = db.data_dir()
    folder.mkdir(parents=True, exist_ok=True)
    cache = sqlite3.connect(folder / "road_names.db", timeout=10)
    cache.execute("CREATE TABLE IF NOT EXISTS places (key TEXT PRIMARY KEY, place TEXT)")
    return cache
