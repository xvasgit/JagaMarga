"""Decide which authority manages the road at a point. Owner: Adit.

PLACEHOLDER: every result below comes from a rough box or a demo point, not from road data.
The real rules are in section 4.4 of ARCHITECTURE.md.
"""

from math import cos, hypot, radians

# Demo points that trigger a question within DEMO_RADIUS_M.
TOLL_DEMO = (-6.2921, 106.8)
ROAD_DEMO = (-6.37935, 106.84923)
DEMO_RADIUS_M = 500

# Rough box around Jakarta, Depok and Bekasi: south, west, north, east.
COVERAGE = (-6.47, 106.68, -6.08, 107.05)


def decide(lat: float, lon: float, accuracy_m: float, answers: dict) -> dict:
    """Return the "authority" object of section 6.2.

    answers holds what the user told us: {"on_toll": "yes" | "no" | "unknown", "on_road": ...}.
    When an answer is needed, "question" is set and "id" is None.
    """
    south, west, north, east = COVERAGE
    if not (south <= lat <= north and west <= lon <= east):
        return _result("unsupported", "Pemerintah daerah setempat", None, "uncertain")

    unsure = accuracy_m > 50 or "unknown" in answers.values()

    if _near(lat, lon, TOLL_DEMO):
        if "on_toll" not in answers:
            return _ask("on_toll", "Is the pothole inside the toll road?")
        if answers["on_toll"] == "yes":
            return _result("toll_demo", "Pengelola Jalan Tol", "toll", _sure("matched", unsure))

    if _near(lat, lon, ROAD_DEMO):
        if "on_road" not in answers:
            return _ask("on_road", f"Is the pothole on {road_name(lat, lon)}?")
        if answers["on_road"] != "no":
            return _result("national_pu", "Kementerian PU", "national", _sure("matched", unsure))

    if lat < -6.36:
        return _result("depok_pu", "Dinas PU Kota Depok", "city", _sure("inferred", unsure))
    if lon > 106.97:
        return _result("bekasi_pu", "Dinas PU Kota Bekasi", "city", _sure("inferred", unsure))
    return _result(
        "dki_bina_marga", "Dinas Bina Marga DKI Jakarta", "provincial", _sure("matched", unsure)
    )


def road_name(lat: float, lon: float) -> str | None:
    """Road name shown to the user. PLACEHOLDER for a cached Nominatim lookup."""
    return "Jalan Ir. H. Juanda" if _near(lat, lon, ROAD_DEMO) else "Jalan Contoh"


def _near(lat: float, lon: float, point: tuple[float, float]) -> bool:
    dy = (lat - point[0]) * 110_574
    dx = (lon - point[1]) * 111_320 * cos(radians(lat))
    return hypot(dx, dy) <= DEMO_RADIUS_M


def _sure(certainty: str, unsure: bool) -> str:
    return "uncertain" if unsure else certainty


def _result(authority_id: str, name: str, level: str | None, certainty: str) -> dict:
    return {
        "id": authority_id,
        "name": name,
        "level": level,
        "certainty": certainty,
        "reason": "Placeholder result, not based on road data",
        "question": None,
    }


def _ask(question_type: str, text: str) -> dict:
    return {
        "id": None,
        "name": None,
        "level": None,
        "certainty": None,
        "reason": "Placeholder question, not based on road data",
        "question": {"type": question_type, "text": text},
    }
