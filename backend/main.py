"""HTTP API. Addresses and shapes follow section 6 of ARCHITECTURE.md."""

import base64
import io
import os
import secrets
from contextlib import asynccontextmanager
from typing import Annotated

from fastapi import (
    BackgroundTasks,
    Depends,
    FastAPI,
    File,
    Form,
    Header,
    HTTPException,
    UploadFile,
)
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from PIL import Image

from authority.report_text import build_menu
from authority.road_authority import decide, load_data, road_name
from backend import ROOT, db, limits, pipeline
from backend import schemas as s

MAX_BATCH = 10
MAX_PHOTOS = 180
MAX_MARKS = 30
MAX_BYTES = 3 * 1024 * 1024
MAX_PIXELS = 25_000_000
MAP_LIMIT = 200
MIN_ADMIN_KEY = 16


@asynccontextmanager
async def lifespan(_: FastAPI):
    load_data()  # Stop here with a clear message if the road data is missing.
    db.init()
    yield


app = FastAPI(title="JagaMarga API", lifespan=lifespan)

Token = Annotated[str | None, Header(alias="X-Trip-Token")]
AdminKey = Annotated[str | None, Header(alias="X-Admin-Key")]


def owned(conn, table: str, row_id: str, token: str | None) -> tuple[dict, dict]:
    """Return (row, trip). A wrong token looks the same as a missing row."""
    if not token:
        raise HTTPException(401, "X-Trip-Token header is required")
    row = db.get(conn, table, row_id)
    trip = row if table == "trips" else row and db.get(conn, "trips", row["trip_id"])
    if not trip or not secrets.compare_digest(trip["token"].encode(), token.encode()):
        raise HTTPException(404, "Not found")
    return row, trip


def require_admin(key: str | None) -> None:
    expected = os.environ.get("ADMIN_KEY", "").strip()
    if len(expected) < MIN_ADMIN_KEY:  # A short key could be guessed
        raise HTTPException(503, f"Set ADMIN_KEY in .env, with {MIN_ADMIN_KEY} characters or more")
    if not key or not secrets.compare_digest(key.encode(), expected.encode()):
        raise HTTPException(401, "Wrong admin key")


def require_analyzed(trip: dict) -> None:
    if trip["status"] not in ("ready", "failed"):
        raise HTTPException(409, "Wait until the analysis is finished")


def read_jpeg(upload: UploadFile) -> bytes:
    content = upload.file.read(MAX_BYTES + 1)
    if len(content) > MAX_BYTES:
        raise HTTPException(413, "Each photo must be 3 MB or smaller")
    try:
        with Image.open(io.BytesIO(content), formats=["JPEG"]) as image:
            if image.width * image.height > MAX_PIXELS:
                raise HTTPException(413, "The photo has too many pixels")
            image.load()
    except (OSError, SyntaxError, Image.DecompressionBombError):
        raise HTTPException(415, "Only valid JPEG photos are accepted") from None
    return content


def load_report(conn, report_id: str) -> tuple[dict, list[dict]]:
    """Return (report, its spots)."""
    report = db.get(conn, "reports", report_id)
    times = {p["id"]: p["taken_at"] for p in db.for_trip(conn, "photos", report["trip_id"])}
    spots = db.for_trip(conn, "spots", report["trip_id"])
    mine = [{**x, "taken_at": times[x["photo_id"]]} for x in spots if x["report_id"] == report_id]
    return report, mine


def erase_spots(conn, trip_id: str, spot_ids: set[str]) -> bool:
    """Delete spots for good, with their crops and every photo that no other spot needs.

    Without photos, the trip is deleted as well. Return whether that happened.
    """
    spots = db.for_trip(conn, "spots", trip_id)
    # A dismissed spot is no reason to keep a photo.
    needed = {x["photo_id"] for x in spots if x["id"] not in spot_ids and x["status"] != "rejected"}
    unused = {x["photo_id"] for x in spots if x["id"] in spot_ids} - needed
    files = []
    for x in spots:
        if x["id"] in spot_ids or x["photo_id"] in unused:
            files.append(db.crop_path(x["id"]))
            db.delete(conn, "spots", x["id"])
    for photo_id in unused:
        files.append(db.photo_path(db.get(conn, "photos", photo_id)["file"]))
        db.delete(conn, "photos", photo_id)
    trip_deleted = not db.for_trip(conn, "photos", trip_id)
    if trip_deleted:
        for report in db.for_trip(conn, "reports", trip_id):
            db.delete(conn, "reports", report["id"])
        db.delete(conn, "trips", trip_id)
    # Inside the transaction: if a file cannot be deleted, the user can try again.
    for file in files:
        file.unlink(missing_ok=True)
    return trip_deleted


def report_out(report: dict, spots: list[dict]) -> dict:
    """Call this after the transaction: it may wait for OpenStreetMap."""
    channels = build_menu(report["authority"]["id"], report["text"], spots)
    return {**report, "spot_ids": [x["id"] for x in spots], "channels": channels}


@app.post(
    "/api/trips",
    response_model=s.TripCreated,
    status_code=201,
    dependencies=[Depends(limits.count_trip)],
)
def create_trip(body: s.TripCreate):
    trip = {"id": db.new_id("t"), "token": secrets.token_urlsafe(32), "mode": body.mode}
    with db.connect() as conn:
        db.insert(conn, "trips", trip)
    return {"trip_id": trip["id"], "token": trip["token"]}


@app.post("/api/trips/{trip_id}/photos", response_model=s.PhotosCreated, status_code=201)
def add_photos(
    trip_id: str,
    photos: Annotated[list[UploadFile], File()],
    taken_at: Annotated[list[int], Form()],
    token: Token = None,
):
    """Multipart form: repeat `photos` and `taken_at` (epoch ms) in the same order."""
    with db.connect() as conn:
        owned(conn, "trips", trip_id, token)
    if len(photos) > MAX_BATCH:
        raise HTTPException(413, f"Send at most {MAX_BATCH} photos at a time")
    if len(photos) != len(taken_at) or min(taken_at) < 0:
        raise HTTPException(422, "Send one valid taken_at for each photo")

    contents = [read_jpeg(upload) for upload in photos]
    rows = []
    for time in taken_at:
        photo_id = db.new_id("p")
        rows.append(
            {"id": photo_id, "trip_id": trip_id, "file": f"{photo_id}.jpg", "taken_at": time}
        )
    try:
        for row, content in zip(rows, contents, strict=True):
            db.photo_path(row["file"]).write_bytes(content)
        with db.connect() as conn:
            for row in rows:
                db.insert(conn, "photos", row)
            # Checked after the insert, inside the transaction, so parallel uploads cannot pass.
            if db.get(conn, "trips", trip_id)["status"] != "uploading":
                raise HTTPException(409, "This trip no longer accepts photos")
            if len(db.for_trip(conn, "photos", trip_id)) > MAX_PHOTOS:
                raise HTTPException(413, f"A trip can hold at most {MAX_PHOTOS} photos")
    except Exception:
        for row in rows:
            db.photo_path(row["file"]).unlink(missing_ok=True)
        raise
    return {"photo_ids": [row["id"] for row in rows]}


@app.post("/api/trips/{trip_id}/analyze", response_model=s.AnalyzeStarted, status_code=202)
def analyze(
    trip_id: str, body: s.AnalyzeRequest, background: BackgroundTasks, token: Token = None
):
    with db.connect() as conn:
        trip, _ = owned(conn, "trips", trip_id, token)
        # A retry sends no track. Keep the first one, or the photos would lose their position.
        track = [point.model_dump() for point in body.track] or trip["track"]
        photos = db.for_trip(conn, "photos", trip_id)
        if not photos:
            raise HTTPException(409, "Upload at least one photo first")
        if not db.start_analysis(conn, trip_id, track):
            raise HTTPException(409, "The analysis is already running or finished")
        # Saved before the analysis, so the user can still mark potholes if it fails.
        for photo in photos:
            db.update(conn, "photos", photo["id"], pipeline.locate(track, photo["taken_at"]))
    background.add_task(pipeline.analyze_trip, trip_id)
    return {"status": "analyzing"}


@app.get("/api/trips/{trip_id}", response_model=s.Trip)
def get_trip(trip_id: str, token: Token = None):
    with db.connect() as conn:
        trip, _ = owned(conn, "trips", trip_id, token)
        return {
            **trip,
            "photos": db.for_trip(conn, "photos", trip_id),
            "spots": db.for_trip(conn, "spots", trip_id),
        }


@app.post("/api/trips/{trip_id}/spots", response_model=s.Spot, status_code=201)
def add_spot(trip_id: str, body: s.SpotCreate, token: Token = None):
    """The user marks a pothole the detector missed. The LLM checks it, but the user decides."""
    with db.connect() as conn:
        trip, _ = owned(conn, "trips", trip_id, token)
        require_analyzed(trip)
        photo = db.get(conn, "photos", body.photo_id)
        marks = [x for x in db.for_trip(conn, "spots", trip_id) if x["source"] == "user"]
    if len(marks) >= MAX_MARKS:  # Each mark costs one LLM request
        raise HTTPException(429, f"A trip can hold at most {MAX_MARKS} marks by hand")
    if not photo or photo["trip_id"] != trip_id:
        raise HTTPException(404, "Photo not found in this trip")

    spot_id = db.new_id("s")
    boxes = [{"box": list(body.box), "confidence": None}]
    severity, description = pipeline.safe_assess(pipeline.make_crop(photo["file"], boxes, spot_id))
    spot = {
        "id": spot_id,
        "trip_id": trip_id,
        "photo_id": photo["id"],
        "source": "user",
        "boxes": boxes,
        "severity_ai": severity,
        "severity_final": body.severity_final,
        "description": description,
        "status": "confirmed",
        **pipeline.place(photo["lat"], photo["lon"], photo["accuracy_m"]),
    }
    with db.connect() as conn:
        db.insert(conn, "spots", spot)
        db.delete_drafts(conn, trip_id)
        return db.get(conn, "spots", spot_id)


@app.patch("/api/spots/{spot_id}", response_model=s.Spot)
def patch_spot(spot_id: str, body: s.SpotPatch, token: Token = None):
    with db.connect() as conn:
        spot, trip = owned(conn, "spots", spot_id, token)
        report = spot["report_id"] and db.get(conn, "reports", spot["report_id"])
    if report and report["status"] == "sent":
        raise HTTPException(409, "This spot is in a report that was already sent")

    changes: dict = {}
    if body.lat is not None:
        # A pin placed by hand has no GPS error.
        changes |= pipeline.place(body.lat, body.lon, 0)
    if body.answer is not None:
        question = (spot["authority"] or {}).get("question")
        if not question:
            raise HTTPException(409, "This spot has no open question")
        answers = {**spot["answers"], question["type"]: body.answer}
        changes["answers"] = answers
        changes["authority"] = decide(spot["lat"], spot["lon"], spot["accuracy_m"], answers)
        changes["road_name"] = road_name(spot["lat"], spot["lon"], answers)
    if body.severity_final is not None:
        changes["severity_final"] = body.severity_final
    if body.status is not None:
        changes["status"] = body.status
    if body.status == "confirmed":
        severity = body.severity_final or spot["severity_final"] or spot["severity_ai"]
        if severity is None:
            raise HTTPException(409, "Choose a severity before confirming")
        changes["severity_final"] = severity

    with db.connect() as conn:
        if changes:
            db.update(conn, "spots", spot_id, changes)
            db.delete_drafts(conn, trip["id"])
        return db.get(conn, "spots", spot_id)


@app.delete("/api/spots/{spot_id}", response_model=s.Deleted)
def delete_spot(spot_id: str, token: Token = None):
    """Delete a spot for good, with its crop, its photo and the draft reports of the trip.

    The photo stays while another spot needs it. Without photos, the trip is deleted as well.
    """
    with db.connect() as conn:
        spot, trip = owned(conn, "spots", spot_id, token)
        require_analyzed(trip)
        report = spot["report_id"] and db.get(conn, "reports", spot["report_id"])
        if report and report["status"] == "sent":
            raise HTTPException(409, "This spot is in a report that was already sent")
        db.delete_drafts(conn, trip["id"])
        trip_deleted = erase_spots(conn, trip["id"], {spot_id})
    return {"trip_deleted": trip_deleted}


@app.post("/api/trips/{trip_id}/reports", response_model=list[s.Report], status_code=201)
def create_reports(trip_id: str, token: Token = None):
    """Rebuild all drafts from the confirmed spots. Sent reports are left alone."""
    with db.connect() as conn:
        trip, _ = owned(conn, "trips", trip_id, token)
        require_analyzed(trip)
        db.delete_drafts(conn, trip_id)
        spots = [
            x
            for x in db.for_trip(conn, "spots", trip_id)
            if x["status"] == "confirmed" and x["report_id"] is None
        ]
        if not spots:
            raise HTTPException(409, "Confirm at least one spot that was not reported yet")
        open_ids = [x["id"] for x in spots if not (x["authority"] or {}).get("id")]
        if open_ids:
            raise HTTPException(
                409, f"Set a location or answer the question first: {', '.join(open_ids)}"
            )
        photos = {p["id"]: p for p in db.for_trip(conn, "photos", trip_id)}
        reports = []
        for values, spot_ids in pipeline.draft_reports(spots, photos):
            db.insert(conn, "reports", {**values, "trip_id": trip_id})
            for spot_id in spot_ids:
                db.update(conn, "spots", spot_id, {"report_id": values["id"]})
            reports.append(load_report(conn, values["id"]))
    return [report_out(*report) for report in reports]


@app.patch("/api/reports/{report_id}", response_model=s.Report)
def patch_report(report_id: str, body: s.ReportPatch, token: Token = None):
    """Record what the user did. This never sends anything."""
    with db.connect() as conn:
        owned(conn, "reports", report_id, token)
        db.update(conn, "reports", report_id, body.model_dump(exclude_none=True))
        report = load_report(conn, report_id)
    return report_out(*report)


@app.delete("/api/reports/{report_id}", response_model=s.Deleted)
def delete_report(report_id: str, token: Token = None):
    """Delete a sent report with its spots and photos. The authority keeps what it received."""
    with db.connect() as conn:
        report, trip = owned(conn, "reports", report_id, token)
        require_analyzed(trip)
        if report["status"] != "sent":
            raise HTTPException(409, "This report is a draft. Delete its spots instead")
        spots = db.for_trip(conn, "spots", trip["id"])
        trip_deleted = erase_spots(
            conn, trip["id"], {x["id"] for x in spots if x["report_id"] == report_id}
        )
        db.delete(conn, "reports", report_id)
    return {"trip_deleted": trip_deleted}


@app.get("/api/admin", status_code=204)
def check_admin(key: AdminKey = None):
    """Lets /admin/ refuse a wrong key before it shows any buttons."""
    require_admin(key)


@app.delete("/api/admin/spots/{spot_id}", response_model=s.Deleted)
def admin_delete_spot(spot_id: str, key: AdminKey = None):
    """Remove any spot, such as a false report, also after its report was sent."""
    require_admin(key)
    with db.connect() as conn:
        spot = db.get(conn, "spots", spot_id)
        if not spot:
            raise HTTPException(404, "Not found")
        require_analyzed(db.get(conn, "trips", spot["trip_id"]))
        db.delete_drafts(conn, spot["trip_id"])
        trip_deleted = erase_spots(conn, spot["trip_id"], {spot_id})
        left = db.for_trip(conn, "spots", spot["trip_id"])
        if spot["report_id"] and all(x["report_id"] != spot["report_id"] for x in left):
            db.delete(conn, "reports", spot["report_id"])
    return {"trip_deleted": trip_deleted}


@app.get("/api/photos/{photo_id}", response_class=FileResponse)
def get_photo(photo_id: str, token: Token = None):
    with db.connect() as conn:
        photo, _ = owned(conn, "photos", photo_id, token)
    return FileResponse(
        db.photo_path(photo["file"]),
        media_type="image/jpeg",
        headers={"Cache-Control": "private, no-store"},
    )


@app.get("/api/map", response_model=list[s.MapSpot])
def get_map():
    """Public. Never add full photos, tokens or trip ids here."""
    with db.connect() as conn:
        spots = db.public_spots(conn, MAP_LIMIT)
    result = []
    for spot in spots:
        # A photo that shows no damage can show anything, such as a room. Keep it private.
        seen = spot["source"] == "ai" or spot["severity_ai"] is not None
        path = db.crop_path(spot["id"])
        crop = base64.b64encode(path.read_bytes()).decode() if seen and path.exists() else None
        result.append(
            {
                "id": spot["id"],
                "lat": spot["lat"],
                "lon": spot["lon"],
                "road_name": spot["road_name"],
                "severity": spot["severity_final"],
                "authority_name": spot["authority"]["name"],
                "ai_confirmed": seen,
                "crop": crop and f"data:image/jpeg;base64,{crop}",
            }
        )
    return result


class WebFiles(StaticFiles):
    """Browsers must ask for a newer version each time. Unchanged files are not sent again.

    Without this, a browser can mix old and new scripts after an update, and the page breaks.
    """

    def file_response(self, *args, **kwargs):
        response = super().file_response(*args, **kwargs)
        response.headers["Cache-Control"] = "no-cache"
        return response


# Keep this last: it catches every address that is not part of the API.
app.mount("/", WebFiles(directory=ROOT / "web", html=True), name="web")
