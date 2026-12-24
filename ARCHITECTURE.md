# Architecture

ForgeHacks December 2026, track AI for Social Good. Team: Adit, Arif, Mike, Razqa. Tasks are in [PLAN.md](PLAN.md).

This document describes the **target design**. The status table in [README.md](README.md#status) shows which parts are still placeholders.

## 1. Decisions

**Principle:** AI sees and writes. Code decides the authority and the channel. The user confirms and sends.

| Topic | Decision |
|---|---|
| Input | Take a photo **or record** directly in the web app |
| Location | Phone GPS at the moment of capture |
| Recording | Saved as **2 frames per second**, not as a video file |
| Coverage | **Jakarta, Kota Depok and Kota Bekasi** |
| Severity | AI suggests, the user confirms or changes |
| Nothing detected | The user marks the pothole, and the flow continues |
| Questions | The user is asked only what they can see, such as "Is the pothole inside the toll road?" |
| Unit of data | A **damage spot**, which can contain several potholes. There is no priority score |
| Output | A report ready to send, with a guide for the channel |

**Why frames instead of video?** Video formats differ between browsers, the files are large, and GPS is stored separately. With frames, photos and recordings follow the same path.

**Why Depok and Bekasi?** In Jakarta there are practically two options: a toll operator or Dinas Bina Marga DKI. In Depok and Bekasi, national, provincial and city roads are mixed. In the official data, Jalan Margonda Raya in Depok has **different managers on different sections**: from Jalan Juanda to Jalan Arif Rahman Hakim (about 1.6 km) it is a national road, but its northern part is not.

## 2. System map

```mermaid
flowchart TD
  A["WEB: Capture or Record<br/>camera + GPS"] -->|"1. photos + GPS track"| Y["detector.py<br/>YOLO finds potholes"]
  Y -->|"2. pothole boxes"| G["grouping.py<br/>merge into damage spots"]
  G -->|"3. damage spots"| S["severity.py<br/>suggest severity + description"]
  S -->|"4. spots + severity"| R["road_authority.py<br/>decide the authority"]
  R -->|"5. spots + authority"| B["WEB: Review<br/>confirm, change, mark"]
  B -->|"6. confirmed spots"| T["report_text.py<br/>build reports"]
  T -->|"7. one report per authority"| C["WEB: Report<br/>send or follow the guide"]
  S -.->|"crop"| L["LLM API<br/>may fail"]
  J[("road data")] --> R
  K[("channels.json")] --> T
  classDef web fill:#e3f1e3,stroke:#2f7d32,color:#111
  classDef ai fill:#ffe9cc,stroke:#b86e00,color:#111
  classDef au fill:#eee6f5,stroke:#6b4a96,color:#111
  class A,B,C web
  class Y,G,S,L ai
  class R,T,J,K au
```

Green is web, orange is AI, purple is authority and channels. The backend connects them: `pipeline.py` runs steps 1 to 5 and builds the reports, `main.py` exposes the API, and `db.py` stores data in SQLite and photos in a folder. Confirmed spots also appear on the public map.

## 3. User flow

| # | Step | What happens | If something goes wrong |
|---|---|---|---|
| 1 | Open the app, allow camera and location | The app shows GPS accuracy | Location denied: the user places a pin |
| 2 | **Take Photo** or **Record Trip** | Photo: 1 image. Recording: 2 frames per second, 90 seconds at most | Screen locks: recording stops, existing frames are used |
| 3 | Wait for the analysis | Potholes are detected and merged into spots | Nothing found or analysis failed: go to "Mark it yourself" |
| 4 | Review each spot | **Correct**, **Change severity** or **Not a pothole** | LLM failed: severity is empty and the user chooses |
| 5 | Mark it yourself (optional) | The user taps the pothole and chooses a severity | - |
| 6 | Answer a location question (if needed) | "Inside the toll road?" or "On Jalan Ir. H. Juanda?" | "I don't know": labelled `uncertain` |
| 7 | View the reports | One report per authority | - |
| 8 | Send | Share to WhatsApp, or copy the text and follow the guide | Sharing not supported: download the photo and open WhatsApp |
| 9 | Tap **Mark as sent** | Status and ticket number are saved | - |

**Safety:** the user starts recording before driving, with the phone in a holder. Nothing needs to be touched while driving. Review happens after stopping.

## 4. Rules

All numbers here are **starting values** and may change after testing.

### 4.1 Camera and GPS
- Camera, GPS and wake lock need **HTTPS**. Opening `http://192.168...` on a phone does not work.
- Photos are JPEG, 960 px wide, 2 per second. At 30 km/h that is about 4 m between frames.
- The web app records the GPS `track` separately. The backend interpolates each photo's position from its capture time.
- If the nearest GPS point is more than 10 seconds away, the photo has no position and the user places a pin.

| GPS accuracy | Action |
|---|---|
| ≤ 15 m | Continue |
| 15-50 m | Show a map and ask the user to check the pin |
| > 50 m or none | The user must place the pin |

### 4.2 Detection and grouping
- YOLO11n with one class, `pothole`, running on ONNX Runtime on the CPU.
- **Photo mode:** one photo is one spot, even with several potholes.
- **Video mode:** consecutive detections are merged while the gap is ≤ 1.5 seconds and the distance is ≤ 15 m from the first one.
- The frame shown is the one with the largest box. The spot uses that frame's position.
- Reports from different people are **not** merged.

### 4.3 Severity
One LLM call per spot, not per photo. Only the **crop around the pothole** is sent. The answer is JSON with `severity` and `description`.

| Value | In the report | Guideline, the same for AI and users |
|---|---|---|
| `minor` | ringan | Small and easy to avoid |
| `moderate` | sedang | Clearly visible; riders need to slow down or move aside |
| `severe` | berat | Large or fills the lane; hard to avoid |

- This is our own definition, **not an official standard**. The report calls it an estimate confirmed by the reporter.
- Code rejects any other value, and any description containing digits. A template sentence replaces it.
- The answers of the AI and the user are stored separately (`severity_ai`, `severity_final`).

### 4.4 Deciding the authority

```mermaid
flowchart TD
  P["GPS point"] --> W{"In Jakarta, Depok<br/>or Bekasi?"}
  W -->|no| X["Not supported<br/>refer to SP4N-LAPOR"]
  W -->|yes| T{"≤ 30 m from<br/>a toll road?"}
  T -->|yes| Q1{{"Ask: inside the toll road?"}}
  Q1 -->|yes| TOL["Operator of that toll road"]
  Q1 -->|no| D
  T -->|no| D{"In DKI Jakarta?"}
  D -->|yes| DKI["Dinas Bina Marga DKI Jakarta"]
  D -->|no| N{"≤ 20 m from a national<br/>or provincial road?"}
  N -->|yes| Q2{{"Ask: on this road?"}}
  Q2 -->|yes| NP["Kementerian PU or<br/>Dinas PU Provinsi Jawa Barat"]
  Q2 -->|no| K
  N -->|no| K["Public works office<br/>of the city"]
```

- If GPS accuracy is worse than 30 m or 20 m, that accuracy becomes the distance limit.
- Users are **never asked who manages the road**, only what they can see.
- Road names in questions come from OpenStreetMap (Nominatim), because official names are sometimes section codes.
- "I don't know" about the toll road counts as **not on the toll road**. For "on this road?", the nearest road's manager is used. Both are labelled `uncertain`.

| `certainty` | Meaning | Display |
|---|---|---|
| `matched` | Matches official data or rules | "Managed by: ..." |
| `inferred` | Not a toll, national or provincial road, so probably a city road | "Probably: ..." |
| `uncertain` | The user answered "I don't know", GPS accuracy is worse than 50 m, or the area is not supported | "To be checked by the authority" |

When spots in one report differ, the report uses the least certain value.

**Checked on 23 December 2026**

| Finding | Evidence |
|---|---|
| Toll, national and provincial road data can be downloaded | [Bina Marga map server](https://gisportal.binamarga.pu.go.id/arcgis/rest/services): `Tol/Jalan_Tol_Operasi`, `Jalan/Road_Network_National`, `Jalan/Jalan_Daerah` |
| DKI Jakarta has no national roads other than toll roads. The map data has only about 0.2 km of fragments at the border | [2025 national road condition book](https://data.pu.go.id/sites/default/files/Buku%20Kondisi%20Jalan%20Nasional%202025%20S-1.pdf) does not list DKI Jakarta |
| Other roads in DKI Jakarta are provincial roads | Same book, road classification table |
| Official lines match OSM roads | 18 random points in Depok and Bekasi all fell on main roads; some names differed |
| Data for the three areas can be reduced to about 430 KB | 2,000 points were processed in 0.2 seconds |

**Limits of the data**
- There is no **city** road data for Depok and Bekasi. Results there come from elimination, so private and housing estate roads can be wrong.
- Tangerang and Tangerang Selatan are excluded, because the server has no provincial road data for Banten.
- National data follows a 2022 decree. Road status can change.
- The license of the map data is not stated. The repo stores the **download script** and names the source, not the data.

### 4.5 Reports and channels
Code picks the channel from `channels.json`: the authority's first channel with `verified: true`, otherwise SP4N-LAPOR. The report is a template, and the AI contributes only the description.

| Authority | Main channel | Method | Contact status |
|---|---|---|---|
| Dinas Bina Marga DKI Jakarta | WhatsApp or phone 021-3844444 | Share text and photo | [City news, Jan 2026](https://www.beritajakarta.id/en/read/61700/reporting-potholes-just-got-easier-with-jakartas-new-hotline); **needs a call** |
| Dinas Bina Marga DKI Jakarta (backup) | JAKI | Copy text, follow guide | Guide not written yet |
| Kementerian PU | [SP4N-LAPOR](https://www.lapor.go.id) | Copy text, follow guide | Official website |
| Dinas PU Provinsi Jawa Barat | [Teman Jabar](https://temanjabar.jabarprov.go.id) or SP4N-LAPOR | Copy text, follow guide | Not checked |
| Dinas PU Kota Depok and Bekasi | SP4N-LAPOR | Copy text, follow guide | No direct contact found |
| Toll operators | Operator call center | Show the number | Not checked |

- The **Share** button (Web Share) can include photos and text, but the user chooses the contact.
- A `wa.me` link opens a chat with text, but without photos.
- **The system never sends anything by itself.** There are no bots for JAKI or LAPOR.

Example report. It is in Indonesian because Indonesian officials read it:

```text
Yth. Dinas Bina Marga DKI Jakarta,
Saya melaporkan jalan berlubang di 1 titik:

1. Jalan Contoh, https://maps.google.com/?q=-6.22970,106.82950
   Perkiraan keparahan: sedang, dikonfirmasi pelapor.
   Lubang terlihat di jalur kiri dan permukaannya terkelupas.

Waktu pengambilan: 25 Desember 2026, 08.15 WIB. Foto terlampir.
Mohon ditindaklanjuti. Terima kasih.
```

### 4.6 Privacy and security
- Only the owner can open full photos. The public map and the LLM get only the **crop around the pothole**, 320 px at most and without EXIF data.
- Known limit: if a user marks almost the whole photo, the crop shows almost the whole photo.
- Each trip has a random `token`, stored on the phone. Without it, the trip cannot be read or changed.
- The free Gemini tier [uses submitted content to improve Google products](https://aistudio.google.com/docs/pricing). The app and the README must say so.
- Upload limits: JPEG only, 3 MB per photo, 10 photos per request, 180 photos per trip.
- API keys stay in the backend's `.env`, never in web code or on GitHub.

## 5. Stored data

```mermaid
erDiagram
  trips ||--o{ photos : contains
  trips ||--o{ spots : produces
  trips ||--o{ reports : has
  photos ||--o{ spots : "best frame"
  reports |o--o{ spots : includes
  trips {
    text id
    text token
    text mode "photo, video"
    text status "uploading, analyzing, ready, failed"
    json track "GPS track"
  }
  photos {
    text id
    text trip_id
    text file
    int taken_at "epoch ms"
    real lat
    real lon
    real accuracy_m
  }
  spots {
    text id
    text trip_id
    text photo_id
    text report_id
    text source "ai, user"
    json boxes
    real lat
    real lon
    real accuracy_m
    text road_name
    text severity_ai
    text severity_final
    text description
    text status "pending, confirmed, rejected"
    json answers
    json authority
  }
  reports {
    text id
    text trip_id
    json authority
    text channel_id
    text text
    json guide
    text status "draft, sent"
    text ticket
  }
```

## 6. Data contract

This lets four people work at the same time. **Announce every change in the team chat.** The exact types are in `backend/schemas.py`, and a running server shows them at `/docs`.

### 6.1 API

| Address | Send | Receive |
|---|---|---|
| `POST /api/trips` | `mode` | `trip_id`, `token` |
| `POST /api/trips/{id}/photos` | Multipart form: up to 10 `photos`, and one `taken_at` for each in the same order | `photo_ids` |
| `POST /api/trips/{id}/analyze` | `track` | `202`; the analysis runs in the background |
| `GET /api/trips/{id}` | - | `status`, `photos`, `spots` |
| `POST /api/trips/{id}/spots` | `photo_id`, `box`, `severity_final` | New spot with `source: "user"`, already confirmed |
| `PATCH /api/spots/{id}` | Any of `status`, `severity_final`, `lat` + `lon`, `answer` | Updated spot |
| `POST /api/trips/{id}/reports` | - | List of reports, one per authority |
| `PATCH /api/reports/{id}` | Any of `status`, `ticket` | Updated report |
| `GET /api/photos/{id}` | - | Full photo |
| `GET /api/map` | - | Confirmed spots with crops (public) |

Every address except `POST /api/trips` and `GET /api/map` needs the `X-Trip-Token` header. The web app therefore loads photos with `fetch()`, not with `<img src>`. `web/api.js` does this already.

**Behavior**
- `track` is a list of `{ "t": epoch ms, "lat", "lon", "accuracy_m" }`. Send `[]` if there is no GPS.
- Photos can be added only before `analyze`. A `failed` analysis can be started again.
- Confirming a spot without `severity_final` accepts the AI's suggestion. If there is none, the API answers `409`.
- Moving the pin sets `accuracy_m` to 0, clears earlier answers and decides the authority again. A pin and an `answer` cannot be sent together.
- Reports include only confirmed spots. If one has no location or an open question, the API answers `409`.
- Changing or adding a spot deletes the trip's draft reports, so request them again. Spots in a sent report cannot be changed.

| Status | Meaning |
|---|---|
| `401` | The token header is missing |
| `404` | Not found, or the token belongs to another trip |
| `409` | Not possible in the current state; `detail` explains why |
| `413`, `415` | Too large or too many, or not a JPEG |
| `422` | Invalid input |

### 6.2 Example spot

```json
{
  "id": "s_01",
  "photo_id": "p_42",
  "source": "ai",
  "boxes": [{ "box": [0.41, 0.62, 0.18, 0.09], "confidence": 0.82 }],
  "lat": -6.37935,
  "lon": 106.84923,
  "accuracy_m": 9,
  "road_name": "Jalan Ir. H. Juanda",
  "severity_ai": "moderate",
  "severity_final": null,
  "description": "Lubang terlihat di jalur kiri dan permukaannya terkelupas.",
  "status": "pending",
  "authority": {
    "id": "national_pu",
    "name": "Kementerian PU",
    "level": "national",
    "certainty": "matched",
    "reason": "Matches national road data",
    "question": null
  }
}
```

- `box` is `[x, y, width, height]`, from 0 to 1, measured from the top left of the image.
- If `source` is `user`, then `severity_ai` and `confidence` are `null`.
- `authority` is `null` until the spot has a location.
- If a question is needed, `question` is `{ "type": "on_toll", "text": "Is the pothole inside the toll road?" }`, and `id`, `name`, `level` and `certainty` are `null`. The other type is `on_road`.
- `answer` is `yes`, `no` or `unknown`.
- `level` is `toll`, `national`, `provincial`, `city`, or `null` for unsupported areas.

| `authority.id` | Authority |
|---|---|
| `dki_bina_marga` | Dinas Bina Marga DKI Jakarta |
| `national_pu` | Kementerian PU |
| `west_java_pu` | Dinas PU Provinsi Jawa Barat |
| `depok_pu`, `bekasi_pu` | Public works offices of Depok and Bekasi |
| `toll_<operator>` | Toll road operator. The placeholder uses `toll_demo` |
| `unsupported` | Outside the covered area |

### 6.3 Functions between parts

```python
# ai/detector.py
def detect(image_path: str) -> list[dict]:
    """[{"box": [x, y, w, h], "confidence": 0.82}, ...]"""

# ai/grouping.py
def group(detections: list[dict], mode: str) -> list[dict]:
    """In:  [{"photo_id", "taken_at", "lat", "lon", "boxes"}, ...]
    Out: [{"photo_id", "lat", "lon", "boxes"}, ...]"""

# ai/severity.py
def assess(crop_path: str) -> dict:
    """{"severity": "moderate" | None, "description": str | None}"""

# authority/road_authority.py
def decide(lat: float, lon: float, accuracy_m: float, answers: dict) -> dict:
    """The "authority" object of 6.2. answers: {"on_toll": "yes" | "no" | "unknown", ...}"""

def road_name(lat: float, lon: float) -> str | None:
    """Name shown to the user and used in the report"""

# authority/report_text.py
def build_report(authority: dict, spots: list[dict]) -> dict:
    """{"channel_id": str, "text": str, "guide": list[str]}"""
```

## 7. Repository

One folder, one owner, so Git conflicts are rare. The exception is `authority/`: Adit owns the code and Razqa owns `channels.json`. Files marked `*` do not exist yet.

```text
backend/      main.py, db.py, schemas.py, pipeline.py
ai/           detector.py, grouping.py, severity.py, models/best.onnx
authority/    road_authority.py, report_text.py, channels.json, data/
web/          index.html, api.js, capture.js*, review.js*, report.js*, map.js*, sample/
scripts/      smoke_test.py, fetch_roads.py*
eval/         detection/, severity/, authority/, field/
tests/        test_api.py
```

## 8. Technology

| Part | Choice | Notes |
|---|---|---|
| Web | HTML, JavaScript, Leaflet | English app, Indonesian reports |
| Backend | Python, FastAPI, SQLite | |
| Detection | YOLO11n exported to ONNX | [AGPL-3.0](https://docs.ultralytics.com/models/yolo11/) |
| Training data | Road Damage Indonesia, Pothole and Potholes | MIT, ODbL 1.0 and CC BY 4.0. Links are in [the training notebook](ai/train_yolo11n.ipynb) |
| Test data | 40 phone photos from [IROSCD](https://data.mendeley.com/datasets/ftcrvjz92c/1) | CC BY 4.0. Details are in [eval/detection](eval/detection/README.md) |
| Image LLM | Gemini Flash-Lite, free tier | Two models, each with 15 requests per minute and 500 per day (seen on 23 December 2026). All calls go through `severity.py`, so it is easy to replace |
| Road authority | Shapely and Bina Marga data | Tried in a prototype |
| Road names | Nominatim | [At most 1 request per second](https://operations.osmfoundation.org/policies/nominatim/); results must be cached |
| HTTPS for testing | [Cloudflare Quick Tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) | No account; the address changes on every start |

**Hosting for the judges is not decided.** ForgeHacks only recommends a deployment link. Render's free tier offers [0.1 CPU and 512 MB](https://render.com/docs/free), probably too slow for recordings. Docker on Hugging Face Spaces now [needs a paid plan](https://huggingface.co/docs/hub/spaces-overview). The app must stay easy to run from the README.

## 9. Evaluation

| Tested | Method | Reported |
|---|---|---|
| Detection | Local photos **not used for training** | Potholes found, missed, wrongly marked |
| Severity | One person rates 27 potholes twice, 8 hours apart. The plan was 2 people and 30 photos | How often the AI agrees with the person, and the person with himself |
| Authority | 30 points, answers taken from decrees, not from the map data | Correct, wrong, uncertain |
| Full flow | 10-20 real potholes | How many become a report |

Authority answers come from [Kepgub DKI 312/2022](https://jdih.jakarta.go.id/dokumen/detail/145) for Jakarta and SK Menteri PUPR 1688/KPTS/M/2022 for national roads.

The share of users who tap "Correct" is **not** an accuracy measure, because they have already seen the AI's answer.

## 10. Out of scope for the hackathon

- Login and an Android app
- Live detection while driving, and CCTV
- Uploading videos from the gallery or a dashcam
- Pothole size or depth
- Sending without the user's approval
- Merging reports from different people
- Repair status from the authorities
