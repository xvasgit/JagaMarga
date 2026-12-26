"""Compare the severity that the AI suggests with a person's rating. Owner: Arif.

Run from the repo root, with GEMINI_API_KEY in .env:

    python -m eval.severity.evaluate

The potholes and both of the person's ratings come from eval/detection/test_key.json. Each pothole
takes the same steps as in the app, one request at a time and slowly enough for the free quota.
"""

import json
import os
import tempfile
import time
from collections import Counter
from pathlib import Path

from backend import db
from backend.pipeline import make_crop, safe_assess
from eval.detection.evaluate import app_photo, load_key

LEVELS = ["minor", "moderate", "severe"]
PAUSE_S = 4.5  # the free quota is 15 requests per minute


def main() -> None:
    results = []
    with tempfile.TemporaryDirectory() as folder:
        os.environ["DATA_DIR"] = folder  # keeps these photos out of the app's own data
        for name in ("photos", "crops"):
            (Path(folder) / name).mkdir()
        for name, pothole in load_key("test").items():
            if pothole is None:
                continue
            db.photo_path("photo.jpg").write_bytes(app_photo(name))
            severity, description = safe_assess(make_crop("photo.jpg", [pothole], "crop"))
            result = {
                "photo": name,
                "person": pothole["severity"],
                "person_again": pothole["severity_again"],
                "ai": severity,
                "description": description,
            }
            results.append(result)
            print(*result.values(), sep=" | ")
            time.sleep(PAUSE_S)

    counts = Counter((result["person"], result["ai"]) for result in results)
    print("\nPerson \\ AI  " + "".join(f"{level or 'none':>10}" for level in [*LEVELS, None]))
    for person in LEVELS:
        print(
            f"{person:<12} " + "".join(f"{counts[person, level]:>10}" for level in [*LEVELS, None])
        )
    print(f"\nSame severity, of {len(results)} potholes:")
    for one, other in (("person", "ai"), ("person_again", "ai"), ("person", "person_again")):
        print(f"  {one} and {other}: {sum(result[one] == result[other] for result in results)}")
    text = json.dumps(results, indent=2, ensure_ascii=False)
    (Path(__file__).parent / "results.json").write_text(text + "\n", encoding="utf-8")


if __name__ == "__main__":
    main()
