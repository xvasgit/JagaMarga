"""Data contract shared by all parts. See section 6 of ARCHITECTURE.md.

Announce every change in the team chat before merging it.
"""

from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Mode = Literal["photo", "video"]
TripStatus = Literal["uploading", "analyzing", "ready", "failed"]
Severity = Literal["minor", "moderate", "severe"]
SpotStatus = Literal["pending", "confirmed", "rejected"]
Certainty = Literal["matched", "inferred", "uncertain"]
Level = Literal["toll", "national", "provincial", "city", "regency", "estate"]
Answer = Literal["yes", "no", "unknown"]

Unit = Annotated[float, Field(ge=0, le=1)]
Lat = Annotated[float, Field(ge=-90, le=90)]
Lon = Annotated[float, Field(ge=-180, le=180)]


class Input(BaseModel):
    """Reject unknown fields, so a typo in the web app fails loudly."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


# --- Requests ---


class TripCreate(Input):
    mode: Mode


class TrackPoint(Input):
    t: int = Field(ge=0, description="Epoch milliseconds")
    lat: Lat
    lon: Lon
    accuracy_m: float = Field(ge=0)


class AnalyzeRequest(Input):
    track: list[TrackPoint] = Field(max_length=2000)


class SpotCreate(Input):
    photo_id: str
    box: tuple[Unit, Unit, Unit, Unit]
    severity_final: Severity

    @model_validator(mode="after")
    def box_inside_image(self):
        x, y, w, h = self.box
        if w <= 0 or h <= 0 or x + w > 1.000001 or y + h > 1.000001:
            raise ValueError("box must be [x, y, width, height] inside the image")
        return self


class SpotPatch(Input):
    status: SpotStatus | None = None
    severity_final: Severity | None = None
    lat: Lat | None = None
    lon: Lon | None = None
    answer: Answer | None = None

    @model_validator(mode="after")
    def valid_combination(self):
        if (self.lat is None) != (self.lon is None):
            raise ValueError("lat and lon must be sent together")
        if self.lat is not None and self.answer is not None:
            raise ValueError("move the pin first, then answer the new question")
        return self


class ReportPatch(Input):
    status: Literal["draft", "sent"] | None = None
    ticket: str | None = Field(default=None, max_length=100)


# --- Responses ---


class TripCreated(BaseModel):
    trip_id: str
    token: str


class PhotosCreated(BaseModel):
    photo_ids: list[str]


class AnalyzeStarted(BaseModel):
    status: TripStatus


class Box(BaseModel):
    box: tuple[Unit, Unit, Unit, Unit]
    confidence: float | None


class Question(BaseModel):
    type: Literal["on_toll", "on_road"]
    text: str


class Authority(BaseModel):
    """While `question` is set, `id`, `name`, `level` and `certainty` are null."""

    id: str | None
    name: str | None
    level: Level | None
    certainty: Certainty | None
    reason: str
    question: Question | None


class Photo(BaseModel):
    id: str
    taken_at: int
    lat: float | None
    lon: float | None
    accuracy_m: float | None


class Spot(BaseModel):
    id: str
    photo_id: str
    source: Literal["ai", "user"]
    boxes: list[Box]
    lat: float | None
    lon: float | None
    accuracy_m: float | None
    road_name: str | None
    severity_ai: Severity | None
    severity_final: Severity | None
    description: str | None
    status: SpotStatus
    authority: Authority | None = Field(description="Null until the spot has a location")


class SpotDeleted(BaseModel):
    trip_deleted: bool = Field(description="True if no photo was left, so the trip is gone too")


class Trip(BaseModel):
    id: str
    mode: Mode
    status: TripStatus
    photos: list[Photo]
    spots: list[Spot]


class FormField(BaseModel):
    """One field of the form on the channel's website, ready to copy."""

    label: str
    value: str
    note: str | None


class Channel(BaseModel):
    id: str
    name: str
    type: Literal["whatsapp", "website", "app", "office"]
    url: str | None = Field(description="For WhatsApp, the chat with the report text filled in")
    guide: list[str]
    fields: list[FormField]


class Report(BaseModel):
    id: str
    trip_id: str
    authority: Authority
    channel_id: str
    text: str
    guide: list[str]
    channels: list[Channel] = Field(description="Best one first")
    status: Literal["draft", "sent"]
    ticket: str | None
    spot_ids: list[str]


class MapSpot(BaseModel):
    id: str
    lat: float
    lon: float
    road_name: str | None
    severity: Severity
    authority_name: str | None
    ai_confirmed: bool = Field(description="False if only the reporter saw the damage")
    crop: str | None = Field(
        description="Small JPEG of the pothole area, as a data URL. Null if not ai_confirmed"
    )
