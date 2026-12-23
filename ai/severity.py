"""Suggest a severity and describe the damage. Owner: Arif."""


def assess(crop_path: str) -> dict:
    """Return {"severity": "minor" | "moderate" | "severe" | None, "description": str | None}.

    The description is one Indonesian sentence without digits, because it goes into the
    report. Raising an exception is fine: the pipeline continues without a suggestion.

    PLACEHOLDER: always returns the same answer. No LLM is called.
    """
    return {
        "severity": "moderate",
        "description": "Lubang terlihat di jalur kiri dan permukaannya terkelupas.",
    }
