"""Compare the detector with the marks of three more people on the test photos. Owner: Arif.

Run from the repo root:

    python -m eval.detection.raters

raters.json holds their marks. README.md in this folder explains what the numbers mean.
"""

import json
from itertools import combinations
from statistics import median

from ai import detector
from eval.detection.evaluate import HERE, app_photo, compare, detect_all, load_key


def on_target(box: list[float], marked: list[float]) -> bool:
    """Is the center of the model's box inside the area that a person marked?"""
    x, y = box[0] + box[2] / 2, box[1] + box[3] / 2
    return marked[0] <= x <= marked[0] + marked[2] and marked[1] <= y <= marked[1] + marked[3]


def count_on_target(key: dict, detections: dict[str, list[dict]]) -> int:
    return sum(
        any(on_target(found["box"], pothole["box"]) for found in detections[name])
        for name, pothole in key.items()
        if pothole
    )


def by_chance(key: dict, detections: dict[str, list[dict]]) -> float:
    """The average count when every photo gets the boxes of another photo."""
    names = list(key)
    counts = []
    for shift in range(1, len(names)):
        moved = {name: detections[names[i - shift]] for i, name in enumerate(names)}
        counts.append(count_on_target(key, moved))
    return sum(counts) / len(counts)


def main() -> None:
    raters = {"Arif": load_key("test")}
    raters |= json.loads((HERE / "raters.json").read_text(encoding="utf-8"))["raters"]
    detections, _ = detect_all(detector.MODEL, {name: app_photo(name) for name in raters["Arif"]})
    for rater, key in raters.items():
        outcome = compare(key, detections, detector.CONFIDENCE)
        found, missed, wrong, empty = map(len, outcome.values())
        marked = [name for name, pothole in key.items() if pothole]
        size = median(key[name]["box"][2] * key[name]["box"][3] for name in marked)
        print(
            f"{rater}: found {found} of {found + missed}, wrong box in {wrong} of {wrong + empty}, "
            f"on target {count_on_target(key, detections)} (by chance "
            f"{by_chance(key, detections):.1f}), no box at all "
            f"{sum(not detections[name] for name in marked)}, typical mark {size:.1%} of the photo"
        )
    for (a, first), (b, second) in combinations(raters.items(), 2):
        both = [name for name in first if first[name] and second[name]]
        print(
            f"{a} and {b}: agree on pothole or not in "
            f"{sum(bool(first[name]) == bool(second[name]) for name in first)} of {len(first)}, "
            f"same severity in "
            f"{sum(first[name]['severity'] == second[name]['severity'] for name in both)} "
            f"of {len(both)}"
        )


if __name__ == "__main__":
    main()
