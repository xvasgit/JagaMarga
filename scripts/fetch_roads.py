"""Download the road data and boundaries that authority/road_authority.py needs.

    python scripts/fetch_roads.py

Sources: Bina Marga (roads), Jakarta Satu (Jakarta boundary) and OpenStreetMap contributors
(Gunung Putri boundary, ODbL). The licence of the first two is not stated, so the result
stays out of Git.
"""

import json
import re
import sys
import urllib.parse
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from datetime import date
from pathlib import Path

from shapely.geometry import mapping, shape
from shapely.ops import unary_union

DATA = Path(__file__).resolve().parent.parent / "authority" / "data"
OUTPUT = DATA / "roads.geojson"
EXTRA = DATA / "extra_roads.geojson"  # In Git: areas and roads that Bina Marga does not have

BINA_MARGA = "https://gisportal.binamarga.pu.go.id/arcgis/rest/services"
JAKARTA = (
    "https://jakartasatu.jakarta.go.id/server/rest/services/Batas_Administrasi_Update"
    "/Batas_Administrasi_DKI_Jakarta_Update_View/FeatureServer/5/query"
)
NOMINATIM = "https://nominatim.openstreetmap.org/lookup"
GUNUNG_PUTRI = "R19957690"  # OpenStreetMap relation. Bina Marga has no shape for this district.

PAGE = 1000
MARGIN = 0.001  # Degrees, about 110 m. Keeps roads that run just outside a boundary.
DETAIL = 0.00001  # Degrees, about 1 m

# kind: (layer, filter, name field, operator field)
ROADS = {
    "toll": ("Tol/Jalan_Tol_Operasi", "1=1", "NAMA_RUAS", "PENGELOLA"),
    "national": ("Jalan/Road_Network_National", "ROAD_STATUS = 'N'", "LINK_NAME", None),
    "provincial": ("Jalan/Jalan_Daerah", "STATUS = 'Jalan Provinsi'", "NM_RUAS", None),
}

# Single roads outside the two areas. Only the road itself is covered, not the places around it.
# name: (kind, filter)
CORRIDORS = {
    "trans_yogi": ("national", "LINKID = '2209712'"),  # Also called Alternatif Cibubur
    "lembang_ciater": (
        "provincial",
        "NM_RUAS IN ('LEMBANG - BTS. SUBANG', 'SUBANG - BTS. BANDUNG/KAB. SUBANG')",
    ),
}
CORRIDOR_WIDTH = 0.00045  # Degrees on each side, about 50 m: MAX_ACCURACY_M in road_authority.py


def get_json(url: str, **params):
    request = urllib.request.Request(
        f"{url}?{urllib.parse.urlencode(params)}", headers={"User-Agent": "road-data-download"}
    )
    with urllib.request.urlopen(request, timeout=60) as response:
        data = json.load(response)
    if isinstance(data, dict) and "error" in data:
        raise RuntimeError(f"{url} answered: {data['error']}")
    return data


def fetch_jakarta():
    data = get_json(
        JAKARTA,
        where="1=1",
        outFields="WADMKK",
        outSR=4326,
        f="geojson",
        maxAllowableOffset=0.00005,
        geometryPrecision=6,
    )
    cities = [f for f in data["features"] if "Seribu" not in f["properties"]["WADMKK"]]
    if len(cities) != 5:
        raise RuntimeError(f"Expected the 5 cities of Jakarta, got {len(cities)}")
    return unary_union([shape(f["geometry"]).buffer(0) for f in cities])


def fetch_gunung_putri():
    [place] = get_json(NOMINATIM, osm_ids=GUNUNG_PUTRI, format="jsonv2", polygon_geojson=1)
    area = shape(place["geojson"])
    if place["name"] != "Gunung Putri" or area.geom_type not in ("Polygon", "MultiPolygon"):
        raise RuntimeError("The OpenStreetMap boundary of Gunung Putri has changed")
    return area.buffer(0)


def fetch_corridor(name: str):
    kind, where = CORRIDORS[name]
    data = get_json(
        f"{BINA_MARGA}/{ROADS[kind][0]}/MapServer/0/query",
        where=where,
        outFields="OBJECTID",
        outSR=4326,
        f="geojson",
    )
    lines = [shape(f["geometry"]) for f in data["features"] if f["geometry"]]
    if not lines:
        raise RuntimeError(f"The Bina Marga data no longer has the road for {name}")
    return unary_union(lines).buffer(CORRIDOR_WIDTH).simplify(DETAIL)


def fetch_roads(kind: str, area) -> list[dict]:
    layer, where, name_field, operator_field = ROADS[kind]
    nearby = area.buffer(MARGIN)
    roads, offset = [], 0
    while True:
        features = get_json(
            f"{BINA_MARGA}/{layer}/MapServer/0/query",
            where=where,
            geometry=",".join(map(str, nearby.bounds)),
            geometryType="esriGeometryEnvelope",
            inSR=4326,
            spatialRel="esriSpatialRelIntersects",
            outFields=",".join(filter(None, ["OBJECTID", name_field, operator_field])),
            outSR=4326,
            orderByFields="OBJECTID",
            resultOffset=offset,
            resultRecordCount=PAGE,
            f="geojson",
        )["features"]
        for feature in features:
            if not feature["geometry"]:
                continue
            line = shape(feature["geometry"]).intersection(nearby).simplify(DETAIL)
            if line.is_empty or line.length == 0:
                continue
            values = feature["properties"]
            properties = {"kind": kind, "name": clean(values[name_field])}
            if operator_field:
                properties["operator"] = clean(values[operator_field])
            roads.append(as_feature(line, properties))
        if len(features) < PAGE:
            return roads
        offset += PAGE


def clean(text: str | None) -> str | None:
    return re.sub(r"\s+", " ", text).strip() if text else None


def extra_areas():
    features = json.loads(EXTRA.read_text(encoding="utf-8"))["features"]
    return unary_union([shape(f["geometry"]) for f in features if f["properties"]["kind"] == "area"])


def as_feature(geometry, properties: dict) -> dict:
    return {"type": "Feature", "geometry": mapping(geometry), "properties": properties}


def main() -> None:
    with ThreadPoolExecutor(4) as pool:
        jakarta, gunung_putri = pool.submit(fetch_jakarta), pool.submit(fetch_gunung_putri)
        corridors = dict(zip(CORRIDORS, pool.map(fetch_corridor, CORRIDORS), strict=True))
        areas = {"jakarta": jakarta.result(), "gunung_putri": gunung_putri.result(), **corridors}
        # In Jakarta only toll roads matter: every other public road has the same manager.
        jobs = [("toll", "jakarta")]
        jobs += [(kind, area) for area in areas if area != "jakarta" for kind in ROADS]
        jobs += [(kind, "extra") for kind in ROADS]
        places = {**areas, "extra": extra_areas()}
        results = list(pool.map(lambda job: fetch_roads(job[0], places[job[1]]), jobs))

    features = [as_feature(a, {"kind": "area", "name": name}) for name, a in areas.items()]
    for (kind, area), roads in zip(jobs, results, strict=True):
        # Only the two big areas must have every kind of road.
        if not roads and area in ("jakarta", "gunung_putri"):
            sys.exit(f"No {kind} roads found in {area}. The old file was kept.")
        print(f"{area}: {len(roads)} {kind} sections")
        features += roads

    # Written to a second file first, so a failure never leaves half a file behind.
    temporary = OUTPUT.with_suffix(".tmp")
    content = {
        "type": "FeatureCollection",
        "fetched_on": date.today().isoformat(),
        "features": features,
    }
    temporary.write_text(json.dumps(content), encoding="utf-8")
    temporary.replace(OUTPUT)
    print(f"Saved {OUTPUT} ({OUTPUT.stat().st_size // 1024} KB)")


if __name__ == "__main__":
    main()
