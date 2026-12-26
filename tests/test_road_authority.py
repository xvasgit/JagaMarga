"""Rules of section 4.4 in ARCHITECTURE.md, on the invented roads of conftest.py."""

import io
import json
from contextlib import closing

import pytest

from authority import road_authority, road_names
from authority.road_authority import decide, road_name, toll_id

# Kept before conftest.py replaces them
REAL_LOOK_UP, REAL_VILLAGE = road_names.look_up, road_names.village
REAL_REGION = road_names.region
M = 1 / 110_574  # One metre of latitude, in degrees


def ids(result):
    question = result["question"]
    return result["id"], result["certainty"], question and question["type"]


def test_no_question_far_from_special_roads():
    assert ids(decide(-6.20, 106.82, 9, {})) == ("dki_bina_marga", "matched", None)
    assert ids(decide(-6.42, 106.91, 9, {})) == ("bogor_pu", "inferred", None)


@pytest.mark.parametrize("point", [(-6.9175, 107.6191), (-6.40, 106.82), (-6.365, 106.90)])
def test_outside_the_covered_areas(point):
    assert ids(decide(*point, 9, {})) == ("unsupported", "uncertain", None)


@pytest.mark.parametrize(
    ("distance_m", "accuracy_m", "asked"),
    [(29, 5, True), (31, 5, False), (45, 48, True), (45, 40, False), (60, 500, False)],
)
def test_toll_limit_follows_gps_accuracy_up_to_50_m(distance_m, accuracy_m, asked):
    result = decide(-6.30 + distance_m * M, 106.81, accuracy_m, {})
    assert bool(result["question"]) == asked


@pytest.mark.parametrize(("distance_m", "asked"), [(34, True), (36, False)])
def test_main_road_limit(distance_m, asked):
    assert bool(decide(-6.40 + distance_m * M, 106.91, 5, {})["question"]) == asked


def test_provincial_road():
    result = decide(-6.45, 106.91, 5, {"on_road": "yes"})
    assert ids(result) == ("west_java_pu", "matched", None) and result["level"] == "provincial"


def test_corridor_covers_only_its_own_road():
    beside = (-6.20 + 45 * M, 106.99)  # Farther than the usual limit, but still asked
    assert ids(decide(*beside, 5, {})) == (None, None, "on_road")
    assert ids(decide(*beside, 5, {"on_road": "yes"})) == ("national_pu", "matched", None)
    assert ids(decide(*beside, 5, {"on_road": "no"})) == ("unsupported", "uncertain", None)
    assert ids(decide(-6.20 + 60 * M, 106.99, 5, {})) == ("unsupported", "uncertain", None)


def test_corridor_road_inside_jakarta():
    assert ids(decide(-6.20, 106.965, 5, {"on_road": "yes"})) == ("national_pu", "matched", None)
    assert ids(decide(-6.20, 106.965, 5, {"on_road": "no"})) == ("dki_bina_marga", "matched", None)


# These use the real extra_roads.geojson, which is in Git.
def test_city_road_in_south_tangerang():
    pin = (-6.3190, 106.6810)
    assert decide(*pin, 5, {})["question"]["text"] == "Is the pothole on Jalan Raya Rawa Buntu?"
    yes = decide(*pin, 5, {"on_road": "yes"})
    assert ids(yes) == ("south_tangerang_pu", "inferred", None) and yes["level"] == "city"
    assert ids(decide(*pin, 5, {"on_road": "unknown"}))[1] == "uncertain"
    assert ids(decide(*pin, 5, {"on_road": "no"}))[0] == "unsupported"
    assert road_name(*pin) == road_name(*pin, {"on_road": "yes"}) == "Jalan Raya Rawa Buntu"
    assert road_name(*pin, {"on_road": "no"}) is None


@pytest.mark.parametrize(
    ("pin", "authority_id", "name"),
    [
        ((-6.3212, 106.6769), "estate_de_latinos", "Jalan Contoh"),
        ((-6.3968, 106.9434), "estate_legenda_wisata", "Jalan Legenda Wisata Boulevard"),
        ((-6.4005, 106.9425), "estate_legenda_wisata", "Jalan Contoh"),
    ],
)
def test_housing_estates(pin, authority_id, name):
    result = decide(*pin, 5, {})
    assert ids(result) == (authority_id, "inferred", None) and result["level"] == "estate"
    assert road_name(*pin) == name


def test_poor_accuracy_is_always_uncertain():
    assert decide(-6.20, 106.82, 51, {})["certainty"] == "uncertain"
    assert decide(-6.42, 106.91, 51, {})["certainty"] == "uncertain"
    assert decide(-6.40, 106.91, 51, {"on_road": "yes"})["certainty"] == "uncertain"


def test_question_names_the_main_road_not_the_road_at_the_pin(monkeypatch):
    def look_up(lat, lon):
        return ("Jalan Utama" if abs(lat + 6.40) < M else "Gang Kecil"), False

    monkeypatch.setattr(road_names, "look_up", look_up)
    pin = (-6.40 + 15 * M, 106.91)
    assert decide(*pin, 5, {})["question"]["text"] == "Is the pothole on Jalan Utama?"
    assert road_name(*pin) == "Gang Kecil"
    assert road_name(*pin, {"on_road": "yes"}) == "Jalan Utama"
    assert road_name(*pin, {"on_road": "no"}) == "Gang Kecil"
    assert road_name(-6.40, 106.91, {"on_road": "no"}) is None


def test_toll_road_is_named_only_after_a_yes(monkeypatch):
    assert road_name(-6.30, 106.81) is None
    assert road_name(-6.30, 106.81, {"on_toll": "no"}) is None
    assert road_name(-6.30, 106.81, {"on_toll": "yes"}) == "Tol Contoh"
    monkeypatch.setattr(road_names, "look_up", lambda lat, lon: (None, False))
    assert road_name(-6.30, 106.81, {"on_toll": "yes"}) == "Jalan Tol Demo Selatan"
    assert "main road next to this pin" in decide(-6.40, 106.91, 5, {})["question"]["text"]


@pytest.mark.parametrize(
    ("operator", "expected"),
    [
        ("PT Jasa Marga (Persero) Tbk", "toll_jasa_marga"),
        ("PT. Trans Bumi Serbaraja", "toll_trans_bumi_serbaraja"),
        (None, "toll_unknown"),
    ],
)
def test_toll_id(operator, expected):
    assert toll_id(operator) == expected


def test_names_are_cached_and_errors_pause_the_lookups(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(road_names, "INTERVAL_S", 0)
    monkeypatch.setattr(road_names, "_paused_until", 0.0)
    calls = []

    def fetch(lat, lon):
        calls.append(lat)
        if lat == 0:
            raise TimeoutError
        place = {"name": "Jalan Contoh", "village": "Desa", "within": "Kota", "region": "Kota"}
        return {**place, "motorway": False}

    monkeypatch.setattr(road_names, "fetch", fetch)
    assert REAL_LOOK_UP(1, 1) == REAL_LOOK_UP(1.00001, 1) == ("Jalan Contoh", False)
    assert calls == [1]
    assert REAL_LOOK_UP(0, 0) == REAL_LOOK_UP(2, 2) == (None, False)
    assert calls == [1, 0]
    assert REAL_LOOK_UP(1, 1) == ("Jalan Contoh", False)  # The cache still answers
    assert REAL_VILLAGE(1, 1) == ("Desa", "Kota") and REAL_VILLAGE(0, 0) == (None, "")
    assert calls == [1, 0]


def test_missing_data_says_what_to_run(tmp_path, monkeypatch):
    monkeypatch.setattr(road_authority, "DATA_FILE", tmp_path / "missing.geojson")
    road_authority.load_data.cache_clear()
    with pytest.raises(RuntimeError, match="scripts/fetch_roads.py"):
        decide(-6.20, 106.82, 9, {})


@pytest.mark.parametrize(
    ("address", "village", "region"),
    [
        # Shapes that OpenStreetMap really returned on 27 December 2026
        ({"village": "Jakasampurna", "city": "Bekasi"}, "Jakasampurna", "Bekasi"),
        ({"village": "Sertajaya", "regency": "Kab Bekasi"}, "Sertajaya", "Kabupaten Bekasi"),
        ({"city_district": "Ilir Timur II", "city": "Palembang"}, "Ilir Timur II", "Palembang"),
        (
            {"village": "Tanjung Garbus I", "city": "Lubuk Pakam", "county": "Kabupaten Deli Serdang"},
            "Tanjung Garbus I",
            "Kabupaten Deli Serdang",
        ),
        ({}, None, None),
    ],
)
def test_places_from_openstreetmap(monkeypatch, address, village, region):
    answer = io.BytesIO(json.dumps({"category": "place", "address": address}).encode())
    monkeypatch.setattr(road_names.urllib.request, "urlopen", lambda *_, **__: answer)
    place = road_names.fetch(1, 1)
    assert (place["village"], place["region"]) == (village, region)


def test_old_cached_places_are_looked_up_again(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    monkeypatch.setattr(road_names, "_paused_until", 0.0)
    monkeypatch.setattr(road_names, "INTERVAL_S", 0)
    with closing(road_names._open_cache()) as cache, cache:
        cache.execute("INSERT INTO places VALUES (?, ?)", ("1.0000,1.0000", '{"name": "Lama"}'))
    monkeypatch.setattr(road_names, "fetch", lambda *_: {**road_names.UNKNOWN, "region": "Kota"})
    assert REAL_REGION(1, 1) == "Kota"
    monkeypatch.setattr(road_names, "fetch", None)  # Now it must come from the cache
    assert REAL_REGION(1, 1) == "Kota"
