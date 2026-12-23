"""Run the steps in order: detect -> group -> assess severity -> decide authority."""

import logging
import re
from typing import get_args

from PIL import Image

from ai.detector import detect
from ai.grouping import group
from ai.severity import assess
from authority.report_text import build_report
from authority.road_authority import decide, road_name
from backend import db
from backend.schemas import Severity

log = logging.getLogger(__name__)

MAX_TRACK_GAP_MS = 10_000
CROP_MAX_PX = 320


def locate(track: list[dict], taken_at: int) -> dict:
    """Position of a photo, interpolated from the GPS track.

    All values are None when the nearest GPS point is too old. The user then places a pin.
    """
    nowhere = {"lat": None, "lon": None, "accuracy_m": None}
    if not track:
        return nowhere
    nearest = min(track, key=lambda p: abs(p["t"] - taken_at))
    if abs(nearest["t"] - taken_at) > MAX_TRACK_GAP_MS:
        return nowhere
    before = max((p for p in track if p["t"] <= taken_at), key=lambda p: p["t"], default=nearest)
    after = min((p for p in track if p["t"] >= taken_at), key=lambda p: p["t"], default=nearest)
    gap = after["t"] - before["t"]
    if gap <= 0 or gap > 2 * MAX_TRACK_GAP_MS:
        return {key: nearest[key] for key in nowhere}
    share = (taken_at - before["t"]) / gap
    return {
        "lat": before["lat"] + share * (after["lat"] - before["lat"]),
        "lon": before["lon"] + share * (after["lon"] - before["lon"]),
        "accuracy_m": max(before["accuracy_m"], after["accuracy_m"]),
    }


def make_crop(photo_file: str, boxes: list[dict], spot_id: str) -> str:
    """Save the area around the largest box. Only crops go to the LLM and the public map."""
    x, y, w, h = max((b["box"] for b in boxes), key=lambda b: b[2] * b[3])
    path = db.crop_path(spot_id)
    with Image.open(db.photo_path(photo_file)) as image:
        width, height = image.size
        area = (
            int(max(0, x - w / 2) * width),
            int(max(0, y - h / 2) * height),
            max(1, round(min(1, x + 1.5 * w) * width)),
            max(1, round(min(1, y + 1.5 * h) * height)),
        )
        left, top = min(area[0], area[2] - 1), min(area[1], area[3] - 1)
        crop = image.crop((left, top, area[2], area[3])).convert("RGB")
    crop.thumbnail((CROP_MAX_PX, CROP_MAX_PX))
    crop.save(path, "JPEG", quality=80)  # A new file, so EXIF data is not copied.
    return str(path)


def safe_assess(crop: str) -> tuple[str | None, str | None]:
    """The LLM may fail or answer badly. The flow continues without it."""
    try:
        result = assess(crop)
        severity, description = result.get("severity"), result.get("description")
    except Exception:
        log.exception("Severity assessment failed")
        return None, None
    if severity not in get_args(Severity):
        severity = None
    if not isinstance(description, str) or re.search(r"\d", description):
        description = None
    return severity, description


def place(lat: float | None, lon: float | None, accuracy_m: float | None) -> dict:
    """Location fields of a spot, including its road name and authority."""
    found = lat is not None and lon is not None
    return {
        "lat": lat,
        "lon": lon,
        "accuracy_m": accuracy_m,
        "answers": {},
        "road_name": road_name(lat, lon) if found else None,
        "authority": decide(lat, lon, accuracy_m, {}) if found else None,
    }


def analyze_trip(trip_id: str) -> None:
    """Background job. Always ends with the trip 'ready' or 'failed'."""
    try:
        with db.connect() as conn:
            trip = db.get(conn, "trips", trip_id)
            photos = {p["id"]: p for p in db.for_trip(conn, "photos", trip_id)}

        detections = []
        for photo in photos.values():
            boxes = detect(str(db.photo_path(photo["file"])))
            if boxes:
                detections.append(
                    {
                        "photo_id": photo["id"],
                        "taken_at": photo["taken_at"],
                        "lat": photo["lat"],
                        "lon": photo["lon"],
                        "boxes": boxes,
                    }
                )

        spots = []
        for item in group(detections, trip["mode"]) if detections else []:
            photo = photos[item["photo_id"]]
            spot_id = db.new_id("s")
            severity, description = safe_assess(make_crop(photo["file"], item["boxes"], spot_id))
            spots.append(
                {
                    "id": spot_id,
                    "trip_id": trip_id,
                    "photo_id": photo["id"],
                    "source": "ai",
                    "boxes": item["boxes"],
                    "severity_ai": severity,
                    "description": description,
                    **place(item["lat"], item["lon"], photo["accuracy_m"]),
                }
            )

        with db.connect() as conn:
            db.delete_ai_spots(conn, trip_id)
            for spot in spots:
                db.insert(conn, "spots", spot)
            db.update(conn, "trips", trip_id, {"status": "ready"})
    except Exception:
        log.exception("Analysis failed for trip %s", trip_id)
        with db.connect() as conn:
            db.update(conn, "trips", trip_id, {"status": "failed"})


def draft_reports(spots: list[dict], photos: dict[str, dict]) -> list[tuple[dict, list[str]]]:
    """One report per authority, as (report values, spot ids)."""
    groups: dict[str, list[dict]] = {}
    for spot in spots:
        groups.setdefault(spot["authority"]["id"], []).append(
            {**spot, "taken_at": photos[spot["photo_id"]]["taken_at"]}
        )
    drafts = []
    for members in groups.values():
        # Show the least certain result, so the report never sounds surer than its spots.
        rank = ["matched", "inferred", "uncertain"]
        authority = max((s["authority"] for s in members), key=lambda a: rank.index(a["certainty"]))
        built = build_report(authority, members)
        values = {"id": db.new_id("r"), "authority": authority, "status": "draft", **built}
        drafts.append((values, [s["id"] for s in members]))
    return drafts
