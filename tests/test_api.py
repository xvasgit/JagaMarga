import io

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from authority import report_text
from backend import db, pipeline
from backend.main import app

T0 = 1_798_160_400_000  # An arbitrary moment, in epoch ms
MONAS = (-6.1754, 106.8272)
DEPOK = (-6.40, 106.82)
TOLL = (-6.2921, 106.8)
JUANDA = (-6.37935, 106.84923)
BANDUNG = (-6.9175, 107.6191)


def jpeg(color="gray", size=(960, 720)) -> bytes:
    buffer = io.BytesIO()
    Image.new("RGB", size, color).save(buffer, "JPEG")
    return buffer.getvalue()


@pytest.fixture
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATA_DIR", str(tmp_path))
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
    url, trip = run(client, MONAS, DEPOK, MONAS)
    for spot in trip["spots"]:
        patch(client, spot, status="confirmed")
    reports = client.post(f"{url}/reports").json()
    assert {r["authority"]["id"]: len(r["spot_ids"]) for r in reports} == {
        "dki_bina_marga": 2,
        "depok_pu": 1,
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
    assert spot["source"] == "user" and spot["severity_ai"] is None
    assert spot["boxes"][0]["confidence"] is None
    [report] = client.post(f"{url}/reports").json()
    assert report_text.DEFAULT_DESCRIPTION in report["text"]


@pytest.mark.parametrize(
    ("place", "answer", "authority_id", "certainty"),
    [
        (TOLL, "yes", "toll_demo", "matched"),
        (TOLL, "no", "dki_bina_marga", "matched"),
        (TOLL, "unknown", "dki_bina_marga", "uncertain"),
        (JUANDA, "yes", "national_pu", "matched"),
        (JUANDA, "no", "depok_pu", "inferred"),
        (JUANDA, "unknown", "national_pu", "uncertain"),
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


def test_public_map_exposes_only_safe_fields(client):
    _, trip = run(client, MONAS)
    patch(client, trip["spots"][0], status="confirmed")
    del client.headers["X-Trip-Token"]
    [item] = client.get("/api/map").json()
    assert set(item) == {
        "id", "lat", "lon", "road_name", "severity", "authority_name", "crop",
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


def test_verified_channel_is_preferred(tmp_path, monkeypatch):
    assert report_text.pick_channel("dki_bina_marga")[0] == "sp4n_lapor"
    text = report_text.CHANNELS_FILE.read_text(encoding="utf-8")
    changed = tmp_path / "channels.json"
    changed.write_text(text.replace('"verified": false', '"verified": true'), encoding="utf-8")
    monkeypatch.setattr(report_text, "CHANNELS_FILE", changed)
    assert report_text.pick_channel("dki_bina_marga")[0] == "dki_hotline"


def test_web_page_is_served(client):
    assert "JagaMarga" in client.get("/").text
