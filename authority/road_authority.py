"""Decide which authority manages the road at a point. Owner: Adit.

The rules are in section 4.4 of ARCHITECTURE.md. The data comes from scripts/fetch_roads.py.
"""

import json
import re
from functools import cache
from math import cos, radians
from pathlib import Path
from typing import NamedTuple

import shapely
from shapely.geometry import Point, shape
from shapely.geometry.base import BaseGeometry
from shapely.ops import nearest_points
from shapely.strtree import STRtree

from authority import road_names

DATA_FILE = Path(__file__).with_name("data") / "roads.geojson"
EXTRA_FILE = DATA_FILE.with_name("extra_roads.geojson")

TOLL_LIMIT_M = 30
MAIN_ROAD_LIMIT_M = 35  # Pins placed by hand are often 20 to 30 m off, and asking is cheap.
NAME_LIMIT_M = 20
MAX_ACCURACY_M = 50  # Worse than this, the result is always uncertain.

# Flat metres are accurate enough here: the whole area is within 0.8 degrees of latitude.
METRES_PER_LAT = 110_574
METRES_PER_LON = 111_320 * cos(radians(-6.3))

# kind: (authority id, name, certainty)
MAIN_ROADS = {
    "national": ("national_pu", "Kementerian PU", "matched"),
    "provincial": (
        "west_java_pu",
        "Dinas Bina Marga dan Penataan Ruang Provinsi Jawa Barat",
        "matched",
    ),
    # No road list of this city was found. The city did widen this road itself.
    "city": (
        "south_tangerang_pu",
        "Dinas Sumber Daya Air, Bina Marga dan Bina Konstruksi Kota Tangerang Selatan",
        "inferred",
    ),
}

ESTATES = {"de_latinos": "De Latinos", "legenda_wisata": "Legenda Wisata"}


class Road(NamedTuple):
    kind: str
    name: str | None
    operator: str | None
    line: BaseGeometry


class Match(NamedTuple):
    road: Road
    distance_m: float
    lat: float
    lon: float


@cache
def load_data() -> tuple[dict[str, BaseGeometry], dict[str, tuple[STRtree, list[Road]]]]:
    """Return (areas, roads per kind), in metres. Raises if the data was not downloaded."""
    if not DATA_FILE.exists():
        raise RuntimeError("Road data is missing. Run: python scripts/fetch_roads.py")
    # The extra file goes first: an estate wins over the district around it.
    files = [json.loads(f.read_text(encoding="utf-8")) for f in (EXTRA_FILE, DATA_FILE)]
    areas, roads = {}, {kind: [] for kind in ("toll", *MAIN_ROADS, "estate")}
    for feature in files[0]["features"] + files[1]["features"]:
        values = feature["properties"]
        geometry = shapely.transform(
            shape(feature["geometry"]), lambda lonlat: lonlat * (METRES_PER_LON, METRES_PER_LAT)
        )
        if values["kind"] == "area":
            areas[values["name"]] = geometry
        else:
            road = Road(values["kind"], values["name"], values.get("operator"), geometry)
            roads[road.kind].append(road)
    return areas, {kind: (STRtree([r.line for r in rs]), rs) for kind, rs in roads.items()}


def decide(lat: float, lon: float, accuracy_m: float, answers: dict) -> dict:
    """Return the "authority" object of section 6.2.

    answers holds what the user told us: {"on_toll": "yes" | "no" | "unknown", "on_road": ...}.
    When an answer is needed, "question" is set and "id" is None.
    """
    area = _area(lat, lon)
    if area is None:
        return _unsupported("Outside the areas and roads this app covers")
    unsure = accuracy_m > MAX_ACCURACY_M

    toll = _nearest(["toll"], lat, lon, _limit(TOLL_LIMIT_M, accuracy_m))
    if toll:
        answer = answers.get("on_toll")
        if answer is None:
            return _ask("on_toll", "Is the pothole inside the toll road?", toll)
        if answer == "yes":
            return _result(
                toll_id(toll.road.operator),
                toll.road.operator or "Pengelola Jalan Tol",
                "toll",
                "uncertain" if unsure or not toll.road.operator else "matched",
                f"The user confirmed the toll road. Nearest section: {_describe(toll)}",
            )
        unsure = unsure or answer == "unknown"

    # In a corridor only the main road is covered, so always ask before giving up on it.
    in_corridor = area not in ("jakarta", "gunung_putri", *ESTATES)
    limit = MAX_ACCURACY_M if in_corridor else _limit(MAIN_ROAD_LIMIT_M, accuracy_m)
    main = _nearest(list(MAIN_ROADS), lat, lon, limit)
    if main:
        answer = answers.get("on_road")
        if answer is None:
            name, motorway = _name_of(main)
            place = name if name and not motorway else "the main road next to this pin"
            return _ask("on_road", f"Is the pothole on {place}?", main)
        if answer != "no":
            authority_id, authority_name, certainty = MAIN_ROADS[main.road.kind]
            unsure = unsure or answer == "unknown"
            source = "OpenStreetMap" if main.road.kind == "city" else "Bina Marga"
            return _result(
                authority_id,
                authority_name,
                main.road.kind,
                "uncertain" if unsure else certainty,
                f"Nearest {main.road.kind} road in the {source} data: {_describe(main)}",
            )

    if in_corridor:
        return _unsupported("Next to a covered road, but not on it")
    if area in ESTATES:
        return _result(
            f"estate_{area}",
            f"Pengelola Perumahan {ESTATES[area]}",
            "estate",
            "uncertain" if unsure else "inferred",
            "Inside a housing estate. The estate manages its roads until the government takes over",
        )
    if area == "jakarta":
        return _result(
            "dki_bina_marga",
            "Dinas Bina Marga DKI Jakarta",
            "provincial",
            "uncertain" if unsure else "matched",
            "In DKI Jakarta, and not on a toll or national road in the data",
        )
    return _result(
        "bogor_pu",
        "Dinas PUPR Kabupaten Bogor",
        "regency",
        "uncertain" if unsure else "inferred",
        "Not on a toll, national or provincial road, so probably a regency road",
    )


def road_name(lat: float, lon: float, answers: dict | None = None) -> str | None:
    """Road name for the user and the report.

    Once the user confirms a toll or main road, that road is named, not the one nearest to the
    pin. A road the user ruled out is never named, and neither is an unconfirmed toll road.
    """
    answers = answers or {}
    if answers.get("on_toll") == "yes":
        road = _nearest(["toll"], lat, lon, MAX_ACCURACY_M)
    elif answers.get("on_road") == "yes":
        road = _nearest(list(MAIN_ROADS), lat, lon, MAX_ACCURACY_M)
    else:
        # Not confirmed, but OpenStreetMap has another name for these roads, or none.
        kinds = ["estate"] if answers.get("on_road") == "no" else ["estate", "city"]
        road = _nearest(kinds, lat, lon, NAME_LIMIT_M)
    on_toll = road is not None and road.road.kind == "toll"

    name, motorway = _name_of(road) if road else road_names.look_up(lat, lon)
    if name and answers.get("on_road") == "no":
        ruled_out = _nearest(list(MAIN_ROADS), lat, lon, MAX_ACCURACY_M)
        if ruled_out and name == road_names.look_up(ruled_out.lat, ruled_out.lon)[0]:
            return None
    if name and motorway == on_toll:
        return name
    return f"Jalan Tol {road.road.name}" if on_toll and road.road.name else None


def _name_of(match: Match) -> tuple[str | None, bool]:
    """Return (road name, is it a motorway), like road_names.look_up."""
    if match.road.kind in ("city", "estate"):
        return match.road.name, False
    return road_names.look_up(match.lat, match.lon)


def toll_id(operator: str | None) -> str:
    """'PT Jasa Marga (Persero) Tbk' -> 'toll_jasa_marga'. channels.json uses the same ids."""
    name = re.sub(r"\bPT\b|\(Persero\)|\bTbk\b", " ", operator or "unknown", flags=re.IGNORECASE)
    return "toll_" + re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_")


def _limit(base_m: float, accuracy_m: float) -> float:
    return max(base_m, min(accuracy_m, MAX_ACCURACY_M))


def _point(lat: float, lon: float) -> Point:
    return Point(lon * METRES_PER_LON, lat * METRES_PER_LAT)


def _area(lat: float, lon: float) -> str | None:
    areas, _ = load_data()
    point = _point(lat, lon)
    return next((name for name, area in areas.items() if area.covers(point)), None)


def _nearest(kinds: list[str], lat: float, lon: float, limit_m: float) -> Match | None:
    """The nearest road of these kinds, or None if it is farther than the limit."""
    _, roads = load_data()
    point = _point(lat, lon)
    best = None
    for kind in kinds:
        tree, members = roads[kind]
        index = tree.nearest(point)
        if index is None:
            continue
        distance = members[index].line.distance(point)
        if distance <= limit_m and (best is None or distance < best[1]):
            best = members[index], distance
    if best is None:
        return None
    on_line = nearest_points(best[0].line, point)[0]
    return Match(*best, on_line.y / METRES_PER_LAT, on_line.x / METRES_PER_LON)


def _describe(match: Match) -> str:
    return f"{match.road.name or 'unnamed'}, {match.distance_m:.0f} m away"


def _result(
    authority_id: str, name: str, level: str | None, certainty: str, reason: str
) -> dict:
    return {
        "id": authority_id,
        "name": name,
        "level": level,
        "certainty": certainty,
        "reason": reason,
        "question": None,
    }


def _unsupported(reason: str) -> dict:
    return _result("unsupported", "Pemerintah daerah setempat", None, "uncertain", reason)


def _ask(question_type: str, text: str, match: Match) -> dict:
    return {
        "id": None,
        "name": None,
        "level": None,
        "certainty": None,
        "reason": f"Close to a {match.road.kind} road: {_describe(match)}",
        "question": {"type": question_type, "text": text},
    }
