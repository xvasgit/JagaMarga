"""Merge detections into damage spots. Owner: Arif."""


def group(detections: list[dict], mode: str) -> list[dict]:
    """Merge detections that show the same damage spot.

    In:  [{"photo_id", "taken_at", "lat", "lon", "boxes"}, ...], ordered by taken_at.
         lat and lon can be None.
    Out: [{"photo_id", "lat", "lon", "boxes"}, ...]

    Photo mode is final: one photo is one spot.
    PLACEHOLDER for video mode: the whole recording becomes one spot. The real rule is in
    section 4.2 of ARCHITECTURE.md.
    """
    if mode == "video" and detections:
        detections = [max(detections, key=_largest_box)]
    return [{key: d[key] for key in ("photo_id", "lat", "lon", "boxes")} for d in detections]


def _largest_box(detection: dict) -> float:
    return max(b["box"][2] * b["box"][3] for b in detection["boxes"])
