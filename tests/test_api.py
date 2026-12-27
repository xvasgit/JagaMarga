import io
import json
from urllib.parse import parse_qs, urlsplit

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from authority import report_text, road_authority, road_names
from backend import db, limits, main, pipeline
from backend.main import app

T0 = 1_798_160_400_000  # An arbitrary moment, in epoch ms
MONAS = (-6.1754, 106.8272)
# These match the invented roads in conftest.py.
TOLL = (-6.3001, 106.81)
MAIN_ROAD = (-6.4001, 106.91)
SIDE_ROAD = (-6.42, 106.91)
BANDUNG = (-6.9175, 107.6191)


def jpeg(color="gray", size=(960, 720)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
    limits.reset()
    with TestClient(app) as test_client:
        yield test_client


def start(client, mode="photo"):
    trip = client.post("/api/trips", json={"mode": mode}).json()
    client.headers["X-Trip-Token"] = trip["token"]
    return f"/api/trips/{trip['trip_id']}"


def upload(client, url, images, times=None):
    times = times or [T0 + i * 1000 for i in range(len(images))]
    files = [("photos", ("a.jpg", image, "image/jpeg")) for image in images]
    return client.post(f"{url}/photos", files=files, data={"taken_at": times})


def run(client, *places, image=None, mode="photo", accuracy=9):
    """One photo per place, analyzed. The test client finishes background jobs first."""
    url = start(client, mode)
    times = [T0 + i * 60_000 for i in range(len(places))]
    assert upload(client, url, [image or jpeg()] * len(places), times).status_code == 201
    track = [
        {"t": t, "lat": p[0], "lon": p[1], "accuracy_m": accuracy}
        for t, p in zip(times, places, strict=True)
        if p
    ]
    assert client.post(f"{url}/analyze", json={"track": track}).status_code == 202
    return url, client.get(url).json()


def patch(client, spot, **changes):
    return client.patch(f"/api/spots/{spot['id']}", json=changes)


def test_photo_flow_from_capture_to_sent_report(client):
    url, trip = run(client, MONAS)
    assert trip["status"] == "ready"
    [spot] = trip["spots"]
    assert spot["source"] == "ai" and spot["status"] == "pending"
    assert client.get("/api/map").json() == []

    confirmed = patch(client, spot, status="confirmed").json()
    assert confirmed["severity_final"] == confirmed["severity_ai"] == "moderate"

    [report] = client.post(f"{url}/reports").json()
    assert report["spot_ids"] == [spot["id"]]
    assert report["text"].startswith("Yth. Dinas Bina Marga DKI Jakarta,")
    assert "Perkiraan keparahan: sedang, dikonfirmasi pelapor." in report["text"]
    assert "?q=-6.17540,106.82720" in report["text"]

    sent = client.patch(f"/api/reports/{report['id']}", json={"status": "sent", "ticket": "A1"})
    assert sent.json()["status"] == "sent" and sent.json()["ticket"] == "A1"
    assert patch(client, spot, status="rejected").status_code == 409
    assert client.post(f"{url}/reports").status_code == 409


def test_one_report_per_authority(client):
    url, trip = run(client, MONAS, SIDE_ROAD, MONAS)
    for spot in trip["spots"]:
        patch(client, spot, status="confirmed")
    reports = client.post(f"{url}/reports").json()
    assert {r["authority"]["id"]: len(r["spot_ids"]) for r in reports} == {
        "dki_bina_marga": 2,
        "bogor_pu": 1,
    }


def test_undetected_pothole_can_be_marked_and_reported(client):
    url, trip = run(client, MONAS, image=jpeg("black"))
    assert trip["status"] == "ready" and trip["spots"] == []
    body = {
        "photo_id": trip["photos"][0]["id"],
        "box": [0.9, 0.9, 0.1, 0.1],
        "severity_final": "severe",
    }
    spot = client.post(f"{url}/spots", json=body).json()
    assert spot["source"] == "user" and spot["boxes"][0]["confidence"] is None
    assert (spot["severity_ai"], spot["severity_final"]) == ("moderate", "severe")
    assert [x["id"] for x in client.get("/api/map").json()] == [spot["id"]]
    [report] = client.post(f"{url}/reports").json()
    assert "berat" in report["text"] and spot["description"] in report["text"]


@pytest.mark.parametrize("answer", [{"severity": None, "description": None}, None])
def test_photo_without_visible_damage_is_never_public(client, monkeypatch, answer):
    """The LLM saw no damage, or it failed. The map shows the spot once it was reported."""
    monkeypatch.setattr(pipeline, "assess", lambda _: answer)
    url, trip = run(client, MONAS, image=jpeg("black"))
    body = {"photo_id": trip["photos"][0]["id"], "box": [0, 0, 1, 1], "severity_final": "minor"}
    spot = client.post(f"{url}/spots", json=body).json()
    assert spot["status"] == "confirmed" and spot["severity_ai"] is None
    assert client.get("/api/map").json() == []
    [report] = client.post(f"{url}/reports").json()
    assert report_text.DEFAULT_DESCRIPTION in report["text"]
    assert client.get("/api/map").json() == []
    client.patch(f"/api/reports/{report['id']}", json={"status": "sent"})
    [item] = client.get("/api/map").json()
    assert (item["id"], item["ai_confirmed"], item["crop"]) == (spot["id"], False, None)


def files(tmp_path):
    return sorted(f.name for folder in ("photos", "crops") for f in (tmp_path / folder).iterdir())


def test_deleting_the_only_spot_deletes_everything(client, tmp_path):
    url, trip = run(client, MONAS)
    [spot] = trip["spots"]
    patch(client, spot, status="confirmed")
    [report] = client.post(f"{url}/reports").json()
    assert len(files(tmp_path)) == 2
    assert client.delete(f"/api/spots/{spot['id']}").json() == {"trip_deleted": True}
    assert files(tmp_path) == [] and client.get("/api/map").json() == []
    assert client.get(url).status_code == 404
    assert client.get(f"/api/photos/{spot['photo_id']}").status_code == 404
    assert client.patch(f"/api/reports/{report['id']}", json={}).status_code == 404


def test_deleting_a_spot_keeps_what_others_need(client, tmp_path):
    url, trip = run(client, MONAS, SIDE_ROAD)
    [first, second] = trip["spots"]
    body = {"photo_id": first["photo_id"], "box": [0, 0, 1, 1], "severity_final": "minor"}
    marked = client.post(f"{url}/spots", json=body).json()
    patch(client, second, status="confirmed")
    client.post(f"{url}/reports")

    assert client.delete(f"/api/spots/{marked['id']}").json() == {"trip_deleted": False}
    left = client.get(url).json()
    assert [x["id"] for x in left["spots"]] == [first["id"], second["id"]]
    assert len(left["photos"]) == 2  # The first spot still needs the photo
    assert len(client.post(f"{url}/reports").json()) == 1

    # A dismissed spot on the same photo goes with it.
    marked = client.post(f"{url}/spots", json=body).json()
    patch(client, first, status="rejected")
    client.delete(f"/api/spots/{marked['id']}")
    left = client.get(url).json()
    assert [x["id"] for x in left["spots"]] == [second["id"]] and len(left["photos"]) == 1
    assert files(tmp_path) == sorted([f"{second['photo_id']}.jpg", f"{second['id']}.jpg"])


def test_spot_in_a_sent_report_cannot_be_deleted(client, tmp_path):
    url, trip = run(client, MONAS)
    [spot] = trip["spots"]
    patch(client, spot, status="confirmed")
    [report] = client.post(f"{url}/reports").json()
    client.patch(f"/api/reports/{report['id']}", json={"status": "sent"})
    assert client.delete(f"/api/spots/{spot['id']}").status_code == 409
    assert len(files(tmp_path)) == 2


def send_all(client, url, trip):
    for spot in trip["spots"]:
        patch(client, spot, status="confirmed")
    reports = client.post(f"{url}/reports").json()
    for report in reports:
        client.patch(f"/api/reports/{report['id']}", json={"status": "sent"})
    return reports


def test_reporter_can_delete_a_sent_report(client, tmp_path):
    url, trip = run(client, MONAS, SIDE_ROAD)
    first, second = send_all(client, url, trip)
    assert len(client.get("/api/map").json()) == 2
    assert client.delete(f"/api/reports/{first['id']}").json() == {"trip_deleted": False}
    assert [x["id"] for x in client.get("/api/map").json()] == second["spot_ids"]
    assert len(client.get(url).json()["photos"]) == 1 and len(files(tmp_path)) == 2
    assert client.delete(f"/api/reports/{first['id']}").status_code == 404

    assert client.delete(f"/api/reports/{second['id']}").json() == {"trip_deleted": True}
    assert client.get("/api/map").json() == [] and files(tmp_path) == []
    assert client.get(url).status_code == 404


def test_deleting_a_report_leaves_drafts_alone(client):
    url, trip = run(client, MONAS, SIDE_ROAD)
    first, second = trip["spots"]
    patch(client, first, status="confirmed")
    [sent] = client.post(f"{url}/reports").json()
    client.patch(f"/api/reports/{sent['id']}", json={"status": "sent"})
    patch(client, second, status="confirmed")
    [draft] = client.post(f"{url}/reports").json()
    assert client.delete(f"/api/reports/{draft['id']}").status_code == 409
    assert client.delete(f"/api/reports/{sent['id']}").status_code == 200
    assert client.patch(f"/api/reports/{draft['id']}", json={"ticket": "1"}).status_code == 200


def test_admin_can_remove_any_spot(client, tmp_path, monkeypatch):
    monkeypatch.setenv("ADMIN_KEY", "a-long-admin-key-for-tests")
    admin = {"X-Admin-Key": "a-long-admin-key-for-tests"}
    url, trip = run(client, MONAS, (MONAS[0] + 0.01, MONAS[1]))
    [report] = send_all(client, url, trip)
    client.headers.pop("X-Trip-Token")  # The admin does not have the reporter's token
    assert client.get("/api/admin", headers=admin).status_code == 204
    first, second = [f"/api/admin/spots/{x}" for x in report["spot_ids"]]
    assert client.delete(first, headers=admin).json() == {"trip_deleted": False}
    assert [x["id"] for x in client.get("/api/map").json()] == report["spot_ids"][1:]
    assert client.delete(second, headers=admin).json() == {"trip_deleted": True}
    assert client.get("/api/map").json() == [] and files(tmp_path) == []
    assert client.delete(first, headers=admin).status_code == 404


@pytest.mark.parametrize(
    ("configured", "sent", "status"),
    [
        ("a-long-admin-key-for-tests", None, 401),
        ("a-long-admin-key-for-tests", "wrong", 401),
        ("", "", 503),
        ("short", "short", 503),
    ],
)
def test_admin_needs_the_right_key(client, monkeypatch, configured, sent, status):
    monkeypatch.setenv("ADMIN_KEY", configured)
    url, trip = run(client, MONAS)
    send_all(client, url, trip)
    headers = {} if sent is None else {"X-Admin-Key": sent}
    spot = f"/api/admin/spots/{trip['spots'][0]['id']}"
    assert client.get("/api/admin", headers=headers).status_code == status
    assert client.delete(spot, headers=headers).status_code == status
    assert len(client.get("/api/map").json()) == 1


@pytest.mark.parametrize(
    ("place", "answer", "authority_id", "certainty"),
    [
        (TOLL, "yes", "toll_contoh_marga", "matched"),
        (TOLL, "no", "dki_bina_marga", "matched"),
        (TOLL, "unknown", "dki_bina_marga", "uncertain"),
        (MAIN_ROAD, "yes", "national_pu", "matched"),
        (MAIN_ROAD, "no", "bogor_pu", "inferred"),
        (MAIN_ROAD, "unknown", "national_pu", "uncertain"),
    ],
)
def test_question_must_be_answered_before_reporting(
    client, place, answer, authority_id, certainty
):
    url, trip = run(client, place)
    [spot] = trip["spots"]
    assert spot["authority"]["id"] is None and spot["authority"]["question"]
    patch(client, spot, status="confirmed")
    assert client.post(f"{url}/reports").status_code == 409
    authority = patch(client, spot, answer=answer).json()["authority"]
    assert (authority["id"], authority["certainty"]) == (authority_id, certainty)
    assert patch(client, spot, answer="yes").status_code == 409
    assert client.post(f"{url}/reports").status_code == 201


def test_without_gps_the_user_places_a_pin(client):
    url, trip = run(client, None)
    [spot] = trip["spots"]
    assert spot["lat"] is None and spot["authority"] is None
    patch(client, spot, status="confirmed")
    assert client.post(f"{url}/reports").status_code == 409
    assert client.get("/api/map").json() == []
    assert patch(client, spot, lat=BANDUNG[0]).status_code == 422
    moved = patch(client, spot, lat=BANDUNG[0], lon=BANDUNG[1]).json()
    assert moved["authority"]["id"] == "unsupported"
    assert client.post(f"{url}/reports").json()[0]["channel_id"] == "sp4n_lapor"


def test_changing_a_spot_removes_its_draft(client):
    url, trip = run(client, MONAS)
    [spot] = trip["spots"]
    patch(client, spot, status="confirmed")
    [old] = client.post(f"{url}/reports").json()
    patch(client, spot, severity_final="severe")
    assert client.patch(f"/api/reports/{old['id']}", json={"status": "sent"}).status_code == 404
    assert "berat" in client.post(f"{url}/reports").json()[0]["text"]


@pytest.mark.parametrize(
    "answer",
    [
        RuntimeError("quota"),
        None,
        {"severity": "huge", "description": "Lubang selebar 50 cm."},
    ],
)
def test_flow_works_when_the_llm_fails(client, monkeypatch, answer):
    def broken(_):
        if isinstance(answer, Exception):
            raise answer
        return answer

    monkeypatch.setattr(pipeline, "assess", broken)
    _, trip = run(client, MONAS)
    [spot] = trip["spots"]
    assert spot["severity_ai"] is None and spot["description"] is None
    assert patch(client, spot, status="confirmed").status_code == 409
    assert patch(client, spot, status="confirmed", severity_final="minor").status_code == 200


def test_failed_analysis_can_be_retried_or_skipped(client, monkeypatch):
    def broken(_):
        raise RuntimeError("model missing")

    with monkeypatch.context() as patched:
        patched.setattr(pipeline, "detect", broken)
        url, trip = run(client, MONAS)
    assert trip["status"] == "failed" and trip["photos"][0]["lat"] == MONAS[0]
    body = {"photo_id": trip["photos"][0]["id"], "box": [0, 0, 1, 1], "severity_final": "minor"}
    assert client.post(f"{url}/spots", json=body).status_code == 201
    assert client.post(f"{url}/analyze", json={"track": []}).status_code == 202
    trip = client.get(url).json()
    assert trip["status"] == "ready"
    assert sorted(x["source"] for x in trip["spots"]) == ["ai", "user"]
    assert trip["photos"][0]["lat"] == MONAS[0]  # The retry sent no track


def test_restart_releases_a_stuck_analysis(client):
    url = start(client)
    trip_id = url.rsplit("/", 1)[1]
    with db.connect() as conn:
        db.update(conn, "trips", trip_id, {"status": "analyzing"})
    db.init()
    assert client.get(url).json()["status"] == "failed"


def test_video_mode_accepts_batches(client):
    url = start(client, "video")
    assert upload(client, url, [jpeg()] * 10).status_code == 201
    assert upload(client, url, [jpeg()] * 11).status_code == 413
    client.post(f"{url}/analyze", json={"track": []})
    trip = client.get(url).json()
    assert len(trip["photos"]) == 10 and len(trip["spots"]) == 1
    assert upload(client, url, [jpeg()]).status_code == 409


def test_upload_limits(client, tmp_path, monkeypatch):
    url = start(client)
    png = io.BytesIO()
    Image.new("RGB", (10, 10)).save(png, "PNG")
    assert upload(client, url, [png.getvalue()]).status_code == 415
    assert upload(client, url, [jpeg()[:500]]).status_code == 415
    assert upload(client, url, [jpeg() + b"0" * 3 * 1024 * 1024]).status_code == 413
    assert upload(client, url, [jpeg()] * 2, times=[T0]).status_code == 422
    assert client.post(f"{url}/analyze", json={"track": []}).status_code == 409
    monkeypatch.setattr("backend.main.MAX_PHOTOS", 1)
    assert upload(client, url, [jpeg()] * 2).status_code == 413
    assert list((tmp_path / "photos").iterdir()) == []


def test_private_data_needs_the_right_token(client):
    url, trip = run(client, MONAS)
    [spot] = trip["spots"]
    patch(client, spot, status="confirmed")
    [report] = client.post(f"{url}/reports").json()
    owner = client.headers["X-Trip-Token"]
    calls = [
        ("GET", url, None),
        ("POST", f"{url}/analyze", {"track": []}),
        (
            "POST",
            f"{url}/spots",
            {"photo_id": spot["photo_id"], "box": [0, 0, 1, 1], "severity_final": "minor"},
        ),
        ("PATCH", f"/api/spots/{spot['id']}", {"status": "rejected"}),
        ("DELETE", f"/api/spots/{spot['id']}", None),
        ("POST", f"{url}/reports", None),
        ("PATCH", f"/api/reports/{report['id']}", {"status": "sent"}),
        ("GET", f"/api/photos/{spot['photo_id']}", None),
    ]
    start(client)  # The client now holds the token of another trip.
    for method, path, body in calls:
        assert client.request(method, path, json=body).status_code == 404, path
    assert upload(client, url, [jpeg()]).status_code == 404
    del client.headers["X-Trip-Token"]
    for method, path, body in calls:
        assert client.request(method, path, json=body).status_code == 401, path
    assert upload(client, url, [jpeg()]).status_code == 401
    photo = client.get(f"/api/photos/{spot['photo_id']}", headers={"X-Trip-Token": owner})
    assert photo.status_code == 200 and photo.content == jpeg()


def test_new_trips_are_limited_per_day(client, monkeypatch):
    monkeypatch.setenv("CLIENT_IP_HEADER", "X-Real-IP")
    monkeypatch.setenv("TRIPS_PER_ADDRESS", "2")
    monkeypatch.setenv("TRIPS_PER_DAY", "3")

    def new_trip(address):
        headers = {"X-Real-IP": address}
        return client.post("/api/trips", json={"mode": "photo"}, headers=headers).status_code

    assert [new_trip("a"), new_trip("a"), new_trip("a")] == [201, 201, 429]
    assert [new_trip("b"), new_trip("b")] == [201, 429]  # Three in total
    monkeypatch.setattr(limits, "_day", None)  # The next day
    assert new_trip("a") == 201


def test_address_header_is_ignored_without_a_trusted_proxy(client, monkeypatch):
    monkeypatch.delenv("CLIENT_IP_HEADER", raising=False)
    monkeypatch.setenv("TRIPS_PER_ADDRESS", "1")
    codes = [
        client.post("/api/trips", json={"mode": "photo"}, headers={"X-Real-IP": x}).status_code
        for x in ("a", "b")
    ]
    assert codes == [201, 429]


def test_marks_by_hand_are_limited(client, monkeypatch):
    monkeypatch.setattr(main, "MAX_MARKS", 1)
    url, trip = run(client, MONAS)
    body = {"photo_id": trip["photos"][0]["id"], "box": [0, 0, 1, 1], "severity_final": "minor"}
    codes = [client.post(f"{url}/spots", json=body).status_code for _ in range(2)]
    assert codes == [201, 429]


def test_public_map_exposes_only_safe_fields(client):
    _, trip = run(client, MONAS)
    patch(client, trip["spots"][0], status="confirmed")
    del client.headers["X-Trip-Token"]
    [item] = client.get("/api/map").json()
    assert set(item) == {
        "id", "lat", "lon", "road_name", "severity", "authority_name", "ai_confirmed", "crop",
    }  # fmt: skip
    assert item["crop"].startswith("data:image/jpeg;base64,")


def test_photo_position_is_interpolated():
    track = [
        {"t": 1000, "lat": -6.0, "lon": 106.0, "accuracy_m": 5},
        {"t": 3000, "lat": -6.2, "lon": 106.2, "accuracy_m": 12},
    ]
    middle = pipeline.locate(track, 2000)
    assert middle == pytest.approx({"lat": -6.1, "lon": 106.1, "accuracy_m": 12})
    assert pipeline.locate(track, 4000)["lat"] == -6.2
    assert pipeline.locate(track, 60_000)["lat"] is None
    assert pipeline.locate([], 2000)["lat"] is None


def test_verified_channels_come_first_then_the_fallback(tmp_path, monkeypatch):
    """Uses its own channels, so checking a real contact never breaks this test."""

    def channel(verified):
        return {"verified": verified, "guide": []}

    config = {
        "fallback": "fallback",
        "estate_fallback": "estate",
        "authorities": {"mixed": ["unchecked", "checked"], "listed": ["checked", "fallback"]},
        "channels": {
            "fallback": channel(True),
            "estate": channel(False),
            "unchecked": channel(False),
            "checked": channel(True),
        },
    }
    file = tmp_path / "channels.json"
    file.write_text(json.dumps(config), encoding="utf-8")
    monkeypatch.setattr(report_text, "CHANNELS_FILE", file)

    def ids(authority_id):
        return [channel_id for channel_id, _ in report_text.channels_for(authority_id)]

    assert ids("mixed") == ids("listed") == ["checked", "fallback"]
    assert ids("not_listed") == ["fallback"]
    assert ids("estate_contoh") == ["estate"]  # Never sent to the government


def test_report_menu_is_ready_to_use(client):
    url, trip = run(client, MAIN_ROAD, MAIN_ROAD)
    for spot in trip["spots"]:
        patch(client, spot, answer="yes")
        patch(client, spot, status="confirmed")
    [report] = client.post(f"{url}/reports").json()
    whatsapp, lapor = report["channels"]

    chat = urlsplit(whatsapp["url"])
    assert (whatsapp["id"], chat.netloc) == ("pu_whatsapp", "wa.me")
    assert chat.path == "/6281510000158" and parse_qs(chat.query)["text"] == [report["text"]]

    assert lapor["id"] == "sp4n_lapor" and lapor["url"] == "https://www.lapor.go.id"
    fields = {field["label"]: field["value"] for field in lapor["fields"]}
    assert fields == {
        "Judul Laporan": "2 titik jalan berlubang di Jalan Contoh",
        "Isi Laporan": report["text"],
        "Tanggal Kejadian": "25-12-2026",
        "Lokasi Kejadian": "Desa Contoh",
        "Instansi Tujuan": "Kementerian Pekerjaan Umum",
        "Kategori Laporan": "Jalan Berlubang",
    }

    sent = client.patch(f"/api/reports/{report['id']}", json={"status": "sent"}).json()
    assert sent["channels"] == report["channels"]


def test_forms_work_without_a_place_name(monkeypatch):
    monkeypatch.setattr(road_names, "village", lambda lat, lon: (None, ""))
    spot = {"road_name": None, "lat": -6.45, "lon": 106.91, "taken_at": 0}
    menu = {c["id"]: c["fields"] for c in report_text.build_menu("west_java_pu", "Teks", [spot])}
    assert menu["sp4n_lapor"][0]["value"] == "Jalan berlubang"
    labels = [field["label"] for field in menu["sp4n_lapor"] + menu["teman_jabar"]]
    assert "Lokasi Kejadian" not in labels and "Alamat Lokasi" not in labels


def test_unsupported_area_suggests_the_local_government(monkeypatch):
    spot = {"road_name": None, "lat": 3.59, "lon": 98.67, "taken_at": 0}

    def institution():
        [lapor] = report_text.build_menu("unsupported", "Teks", [spot])
        return next((f for f in lapor["fields"] if f["label"] == "Instansi Tujuan"), None)

    assert institution()["value"] == "Kota Contoh"
    assert "Only a suggestion" in institution()["note"]
    monkeypatch.setattr(road_names, "region", lambda lat, lon: None)
    assert institution() is None


def test_real_channels_file_is_consistent():
    config = json.loads(report_text.CHANNELS_FILE.read_text(encoding="utf-8"))
    used = {config["fallback"], config["estate_fallback"]}.union(*config["authorities"].values())
    assert used <= set(config["channels"])
    for channel in config["channels"].values():
        assert isinstance(channel["verified"], bool) and isinstance(channel["guide"], list)
        assert channel["type"] in ("whatsapp", "website", "app", "office")
        if channel["verified"]:
            assert channel["guide"] and channel["source"] and channel["checked_on"]


def test_confirmed_toll_road_is_named_in_the_report(client):
    url, trip = run(client, TOLL)
    [spot] = trip["spots"]
    patch(client, spot, status="confirmed")
    assert patch(client, spot, answer="yes").json()["road_name"] == "Tol Contoh"
    [report] = client.post(f"{url}/reports").json()
    assert "PT Contoh Marga" in report["text"] and "1. Tol Contoh," in report["text"]


def test_server_does_not_start_without_road_data(tmp_path, monkeypatch):
    monkeypatch.setattr(road_authority, "DATA_FILE", tmp_path / "missing.geojson")
    road_authority.load_data.cache_clear()
    with pytest.raises(RuntimeError, match="fetch_roads.py"), TestClient(app):
        pass


@pytest.mark.parametrize("page", ["/", "/capture/", "/reports/", "/roads/", "/about/", "/admin/"])
def test_web_pages_are_served(client, page):
    assert "JagaMarga" in client.get(page).text


@pytest.mark.parametrize("file", ["/", "/api.js"])
def test_browsers_check_for_new_web_files(client, file):
    first = client.get(file)
    again = client.get(file, headers={"If-None-Match": first.headers["etag"]})
    assert (first.status_code, again.status_code) == (200, 304)
    assert first.headers["cache-control"] == again.headers["cache-control"] == "no-cache"
