"""Rules for merging the detections of a recording. See section 4.2 of ARCHITECTURE.md."""

from ai.grouping import group

METRE = 1 / 111_320  # in degrees of latitude


def seen(name: str, seconds: float, metres: float | None = 0, size: float = 0.1) -> dict:
    """One frame with one pothole, this far along a road that runs north."""
    located = metres is not None
    return {
        "photo_id": name,
        "taken_at": 1_766_620_800_000 + round(seconds * 1000),
        "lat": -6.23 + metres * METRE if located else None,
        "lon": 106.83 if located else None,
        "boxes": [{"box": [0.4, 0.6, size, size], "confidence": 0.8}],
    }


def shown(*frames: dict, mode: str = "video") -> list[str]:
    return [spot["photo_id"] for spot in group(list(frames), mode)]


def test_frames_close_together_are_one_spot():
    assert len(shown(seen("a", 0.0, 0), seen("b", 0.5, 4), seen("c", 2.0, 8))) == 1


def test_a_longer_gap_starts_a_new_spot():
    assert len(shown(seen("a", 0.0, 0), seen("b", 0.5, 1), seen("c", 2.1, 2))) == 2


def test_a_spot_ends_15_metres_after_its_first_frame():
    # Damage all along the road, 6 m between frames. The fourth frame is 18 m from the first.
    frames = [seen(str(number), number / 2, number * 6) for number in range(6)]
    assert len(shown(*frames)) == 2


def test_the_frame_with_the_largest_box_is_shown_with_its_own_position():
    frames = [seen("far", 0.0, 0, 0.05), seen("near", 0.5, 4, 0.30), seen("passing", 1.0, 8, 0.20)]
    [spot] = group(frames, "video")
    assert spot == {key: frames[1][key] for key in ("photo_id", "lat", "lon", "boxes")}


def test_without_gps_only_the_time_counts():
    assert len(shown(seen("a", 0.0, None), seen("b", 1.0, None), seen("c", 4.0, None))) == 2
    assert len(shown(seen("a", 0.0, None), seen("b", 1.0, 40))) == 1


def test_every_photo_is_its_own_spot_in_photo_mode():
    assert shown(seen("a", 0.0, 0), seen("b", 0.5, 1), mode="photo") == ["a", "b"]
