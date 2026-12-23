"""Stand-ins for the AI, so the API tests need no model file, network or API key."""

import pytest
from PIL import Image

from backend import pipeline


@pytest.fixture(autouse=True)
def fixed_ai_answers(monkeypatch):
    """Every photo has the same pothole, except a nearly black one, which has none."""

    def detect(image_path):
        with Image.open(image_path) as image:
            brightest = image.convert("L").getextrema()[1]
        if brightest < 40:
            return []
        return [{"box": [0.41, 0.62, 0.18, 0.09], "confidence": 0.82}]

    def assess(crop_path):
        return {"severity": "moderate", "description": "Lubang terlihat di jalur kiri."}

    monkeypatch.setattr(pipeline, "detect", detect)
    monkeypatch.setattr(pipeline, "assess", assess)
