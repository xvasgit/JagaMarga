"""Score the detector on Indonesian road photos that it was not trained on. Owner: Arif.

Run from the repo root:

    python -m eval.detection.evaluate test                    # the app's model, for the README
    python -m eval.detection.evaluate dev old.onnx new.onnx   # compare models before choosing one

The photos come from the IROSCD download, still zipped, in datasets/. README.md in this folder
explains the method.
"""

import json
import sys
import time
import zipfile
from io import BytesIO
from pathlib import Path

from PIL import Image

from ai import detector

HERE = Path(__file__).parent
ENOUGH_OVERLAP = 0.5  # shared area of two boxes, divided by the area they cover together (IoU)
CONFIDENCES = (0.25, 0.35, 0.45)  # compared on the development photos


def load_key(name: str) -> dict:
    """{"train/Damaged_Road/000036": {"box": [x, y, w, h]}, "train/Normal_Road/000036": None}"""
    return json.loads((HERE / f"{name}_key.json").read_text(encoding="utf-8"))["photos"]


def app_photo(name: str) -> bytes:
    """One photo the way the web app sends it: a JPEG, 960 px wide."""
    download = next(Path("datasets").glob("IROSCD Indonesia*.zip"))
    with zipfile.ZipFile(download) as archive:
        member = next(file for file in archive.namelist() if f"/{name}." in file)
        image = Image.open(archive.open(member)).convert("RGB")
    photo = BytesIO()
    image.resize((960, round(960 * image.height / image.width))).save(photo, "JPEG", quality=80)
    return photo.getvalue()


def detect_all(model: Path, photos: dict[str, bytes]) -> tuple[dict[str, list[dict]], float]:
    """The detections in every photo, and the time per photo in milliseconds."""
    detector.MODEL = model
    detector.load_model.cache_clear()
    detector.detect(BytesIO(next(iter(photos.values()))))  # the first call also loads the model
    start = time.perf_counter()
    detections = {name: detector.detect(BytesIO(photo)) for name, photo in photos.items()}
    return detections, (time.perf_counter() - start) * 1000 / len(photos)


def overlap(a: list[float], b: list[float]) -> float:
    width = min(a[0] + a[2], b[0] + b[2]) - max(a[0], b[0])
    height = min(a[1] + a[3], b[1] + b[3]) - max(a[1], b[1])
    shared = max(width, 0) * max(height, 0)
    return shared / (a[2] * a[3] + b[2] * b[3] - shared)


def compare(
    key: dict, detections: dict[str, list[dict]], confidence: float
) -> dict[str, list[str]]:
    """Sort the photos by outcome."""
    outcome = {"found": [], "missed": [], "wrongly_marked": [], "rightly_empty": []}
    for name, pothole in key.items():
        boxes = [found["box"] for found in detections[name] if found["confidence"] >= confidence]
        if pothole is None:
            outcome["wrongly_marked" if boxes else "rightly_empty"].append(name)
        else:
            hit = any(overlap(pothole["box"], box) >= ENOUGH_OVERLAP for box in boxes)
            outcome["found" if hit else "missed"].append(name)
    return outcome


def main() -> None:
    name, *models = sys.argv[1:]
    key = load_key(name)
    photos = {photo: app_photo(photo) for photo in key}
    confidences = CONFIDENCES if name == "dev" else (detector.CONFIDENCE,)
    detector.CONFIDENCE = min(confidences)
    for model in map(Path, models or [detector.MODEL]):
        detections, ms = detect_all(model, photos)
        print(f"\n{model}: {ms:.0f} ms per photo")
        for confidence in confidences:
            outcome = compare(key, detections, confidence)
            found, missed, wrong, empty = map(len, outcome.values())
            score = found / (found + missed) - wrong / (wrong + empty)
            print(
                f"  confidence {confidence:.2f}: main pothole found in {found} of {found + missed}, "
                f"wrong box in {wrong} of {wrong + empty} photos without one, score {score:.2f}"
            )
        if name == "test":
            result = {"confidence": confidence, "ms_per_photo": round(ms), **outcome}
            (HERE / "results.json").write_text(
                json.dumps(result, indent=2) + "\n", encoding="utf-8"
            )


if __name__ == "__main__":
    main()
