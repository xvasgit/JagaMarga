"""Merge detections into damage spots. Owner: Arif."""

from math import cos, hypot, radians

MAX_GAP_MS = 1_500
MAX_DISTANCE_M = 15
METRES_PER_DEGREE = 111_320


def group(detections: list[dict], mode: str) -> list[dict]:
    """Merge detections that show the same damage spot.

    In:  [{"photo_id", "taken_at", "lat", "lon", "boxes"}, ...], ordered by taken_at.
         lat and lon can be None.
    Out: [{"photo_id", "lat", "lon", "boxes"}, ...]

    In photo mode, one photo is one spot. In video mode, the rule in section 4.2 of
    ARCHITECTURE.md applies, and each spot is shown by its frame with the largest box.
    """
    spots: list[list[dict]] = []
    for detection in detections:
        if mode == "video" and spots and _same_spot(spots[-1], detection):
            spots[-1].append(detection)
        else:
            spots.append([detection])
    best = [max(spot, key=_largest_box) for spot in spots]
    return [{key: frame[key] for key in ("photo_id", "lat", "lon", "boxes")} for frame in best]


def _same_spot(spot: list[dict], detection: dict) -> bool:
    """Whether a detection still shows the spot before it. Without GPS, only the time counts."""
    first, last = spot[0], spot[-1]
    if detection["taken_at"] - last["taken_at"] > MAX_GAP_MS:
        return False
    if first["lat"] is None or detection["lat"] is None:
        return True
    north = detection["lat"] - first["lat"]
    east = (detection["lon"] - first["lon"]) * cos(radians(first["lat"]))
    return hypot(north, east) * METRES_PER_DEGREE <= MAX_DISTANCE_M


def _largest_box(detection: dict) -> float:
    return max(b["box"][2] * b["box"][3] for b in detection["boxes"])
