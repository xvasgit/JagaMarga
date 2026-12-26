"""Stand-ins for the AI, the road data and OpenStreetMap.

The tests need no model file, network, API key or downloaded data.
"""

import json

import pytest
from PIL import Image

from authority import road_authority, road_names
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


def _box(south, west, north, east):
    ring = [[west, south], [east, south], [east, north], [west, north], [west, south]]
    return {"type": "Polygon", "coordinates": [ring]}


def _line(*points):
    return {"type": "LineString", "coordinates": [[lon, lat] for lat, lon in points]}


def _feature(geometry, **properties):
    return {"type": "Feature", "geometry": geometry, "properties": properties}


# Invented roads, not copied from the real data. One thousandth of a degree is about 110 m.
ROADS = [
    _feature(_box(-6.36, 106.70, -6.10, 106.97), kind="area", name="jakarta"),
    _feature(_box(-6.47, 106.88, -6.37, 106.98), kind="area", name="gunung_putri"),
    # A corridor: one road that starts in "jakarta" and leaves it to the east.
    _feature(_box(-6.2005, 106.96, -6.1995, 107.00), kind="area", name="demo_corridor"),
    _feature(_line((-6.20, 106.96), (-6.20, 107.00)), kind="national", name="DEMO CORRIDOR"),
    _feature(
        _line((-6.30, 106.80), (-6.30, 106.82)),
        kind="toll",
        name="Demo Selatan",
        operator="PT Contoh Marga (Persero) Tbk",
    ),
    _feature(_line((-6.40, 106.90), (-6.40, 106.92)), kind="national", name="DEMO NATIONAL"),
    _feature(_line((-6.45, 106.90), (-6.45, 106.92)), kind="provincial", name="DEMO PROVINCIAL"),
]


@pytest.fixture(autouse=True)
def invented_roads(tmp_path, monkeypatch):
    file = tmp_path / "roads.geojson"
    file.write_text(json.dumps({"type": "FeatureCollection", "features": ROADS}), "utf-8")
    monkeypatch.setattr(road_authority, "DATA_FILE", file)
    road_authority.load_data.cache_clear()
    yield
    road_authority.load_data.cache_clear()


@pytest.fixture(autouse=True)
def fixed_road_names(monkeypatch):
    """The toll road is called "Tol Contoh", every other road "Jalan Contoh"."""

    def look_up(lat, lon):
        on_toll = abs(lat + 6.30) < 0.00001
        return ("Tol Contoh", True) if on_toll else ("Jalan Contoh", False)

    monkeypatch.setattr(road_names, "look_up", look_up)
    monkeypatch.setattr(road_names, "village", lambda lat, lon: ("Desa Contoh", "Kota Contoh"))
    monkeypatch.setattr(road_names, "region", lambda lat, lon: "Kota Contoh")
