"""Score the authority decision on 30 points with answers from official documents. Owner: Razqa.

Run from the repo root, after scripts/fetch_roads.py:

    python -m eval.authority.evaluate

It writes results.json. README.md in this folder explains the method.
"""

import json
from collections import Counter
from pathlib import Path

from authority.road_authority import decide

HERE = Path(__file__).parent


def ask_app(point: dict, accuracy_m: float) -> tuple[dict, list[str]]:
    """The final decision, and the questions asked on the way. Answers are given only when asked."""
    answers = {}
    while True:
        decision = decide(point["lat"], point["lon"], accuracy_m, answers)
        if decision["question"] is None:
            return decision, list(answers)
        asked = decision["question"]["type"]
        answers[asked] = point["answers"][asked]


def judge(expected_id: str, decision: dict) -> str:
    """An answer that the app itself calls uncertain is not a claim, so it is neither right nor wrong."""
    if decision["certainty"] == "uncertain":
        return "uncertain"
    return "correct" if decision["id"] == expected_id else "wrong"


def main() -> None:
    test = json.loads((HERE / "test_points.json").read_text(encoding="utf-8"))
    rows = []
    for point in test["points"]:
        decision, questions = ask_app(point, test["accuracy_m"])
        expected = point["expected_authority_id"]
        rows.append(
            {
                "id": point["id"],
                "road": point["road"],
                "match": point["match"],
                "expected": expected,
                "got": decision["id"],
                "certainty": decision["certainty"],
                "questions": questions,
                "result": judge(expected, decision),
                "same_id": decision["id"] == expected,
                "reason": decision["reason"],
            }
        )

    summary = {}
    for name, matches in (
        ("documented", ("name", "section")),
        ("named_in_document", ("name",)),
        ("listed_as_section", ("section",)),
        ("no_document", ("none",)),
    ):
        counts = Counter(row["result"] for row in rows if row["match"] in matches)
        summary[name] = {"points": counts.total()} | {
            result: counts[result] for result in ("correct", "wrong", "uncertain")
        }

    results = {"accuracy_m": test["accuracy_m"], "summary": summary, "points": rows}
    text = json.dumps(results, indent=2, ensure_ascii=False) + "\n"
    (HERE / "results.json").write_text(text, encoding="utf-8", newline="\n")

    print(json.dumps(summary, indent=2))
    for row in rows:
        if row["result"] != "correct":
            print(f"{row['id']} {row['road']}: {row['result']}, expected {row['expected']}, got {row['got']}")


if __name__ == "__main__":
    main()
