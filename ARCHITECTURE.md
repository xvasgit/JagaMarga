# Architecture

ForgeHacks December 2026, track AI for Social Good. Team: Adit, Arif, Mike, Razqa. Tasks are in [PLAN.md](PLAN.md).

This document describes the **target design**. [Results](README.md#results) and [Limits](README.md#limits) in the README show what is measured and what is missing.

## 1. Decisions

**Principle:** AI sees and writes. Code decides the authority and the channel. The user confirms and sends.

| Topic | Decision |
|---|---|
| Input | Take a photo **or record** directly in the web app |
| Location | Phone GPS at the moment of capture |
| Recording | Saved as **2 frames per second**, not as a video file |
| Coverage | Potholes can be reported **anywhere**. The working MVP is tested in **Jakarta and West Java**. The road authority is only decided where we have road data, listed below. Elsewhere it stays unknown and the report goes to SP4N-LAPOR |
| Severity | AI suggests, the user confirms or changes |
| Nothing detected | The user marks the pothole, and the flow continues |
| Questions | The user is asked only what they can see, such as "Is the pothole inside the toll road?" |
| Unit of data | A **damage spot**, which can contain several potholes. There is no priority score |
| Output | A report ready to send, with a guide for the channel |

**Why frames instead of video?** Video formats differ between browsers, the files are large, and GPS is stored separately. With frames, photos and recordings follow the same path.

**Where the authority is known.** Two areas: all of Jakarta except Kepulauan Seribu, and Gunung Putri, a district of Kabupaten Bogor in West Java. In Jakarta there are practically two options: a toll operator or Dinas Bina Marga DKI. Gunung Putri has toll, national, provincial and regency roads close together, so it shows why the authority is hard to guess. Three single roads and two housing estates are added to these areas.

**Single roads (corridors).** Three roads are also covered outside those areas. Only the road itself is covered, up to 50 m from its line, not the cities it passes through.

| Road | Section in the Bina Marga data | Authority |
|---|---|---|
| Jalan Transyogi, also called Alternatif Cibubur | `JLN. TRANS YOGI (DEPOK)`, 9.7 km, from Cibubur to Cileungsi | Kementerian PU (national road) |
| Lembang-Ciater-Subang | `LEMBANG - BTS. SUBANG` and `SUBANG - BTS. BANDUNG/KAB. SUBANG`, 36 km | West Java (provincial road) |
| Jalan Raya Rawa Buntu - Jalan Ciater Barat, Tangerang Selatan | None. The line comes from OpenStreetMap, 2.3 km, from Rawa Buntu station to south of Jalan Tekno Widya | City of Tangerang Selatan, `inferred` |

No road list of Tangerang Selatan was found. The city's own agency [widened Jalan Raya Rawa Buntu](https://berita.tangerangselatankota.go.id/berita/pemkot-tangsel-lebarkan-jalan-raya-rawa-buntu-progres-sudah-capai-99-persen), so it is probably a city road.

**Housing estates.** De Latinos (BSD, Tangerang Selatan) and Legenda Wisata (Gunung Putri). Their roads, including Jalan Legenda Wisata Boulevard, belong to the estate manager until the local government takes them over. Whether that already happened is **not known**, so the result is `inferred`.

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

Green is web, orange is AI, purple is authority and channels. The backend connects them: `pipeline.py` runs steps 1 to 5 and builds the reports, `main.py` exposes the API, and `db.py` stores data in SQLite and photos in a folder. Confirmed spots also appear on the public map (see 4.3 for marks by hand).

## 3. User flow

| # | Step | What happens | If something goes wrong |
|---|---|---|---|
| 1 | Open the app, allow camera and location | The app shows GPS accuracy | Location denied: the user places a pin |
| 2 | **Photo Mode** or **Record Trip** | Both use the phone's own camera, or a file from the gallery. The browser takes 2 frames per second from a video, 90 seconds at most. A video gets one location: where the phone is when the user taps **Analyze Video** | Frames more than 10 seconds from that moment have no location: the user places a pin |
| 3 | Wait for the analysis | Potholes are detected and merged into spots | Nothing found or analysis failed: go to "Mark it yourself" |
| 4 | Review each spot | **Correct**, **Change severity** or **Not a pothole**. **Remove Spot** deletes a confirmed or dismissed spot with its photo and draft report | LLM failed: severity is empty and the user chooses |
| 5 | Mark it yourself (optional) | The user taps the pothole and chooses a severity. The LLM checks the marked area | The LLM sees no damage or fails: a warning, and the photo is never public |
| 6 | Answer a location question (if needed) | "Inside the toll road?" or "On Jalan Transyogi?" | "I don't know": labelled `uncertain` |
| 7 | View the reports | One report per authority | - |
| 8 | Send | Share to WhatsApp, or copy the text and follow the guide | Sharing not supported: download the photo and open WhatsApp |
| 9 | Tap **Mark as sent** | Status and ticket number are saved | - |

**Pages.** The backend serves each page as its own HTML file.

| Address | Page | Steps |
|---|---|---|
| `/` | Public map of confirmed spots, with filters | - |
| `/capture/` | Take a photo, upload one or record a trip | 1-3 |
| `/reports/review/` | Review and mark the spots of the current trip | 4-6 |
| `/reports/` | My Reports: the current trip and reports of earlier trips | 7 |
| `/reports/detail/` | One report: its text, the "Report via…" menu and "Mark as sent" | 7-9 |
| `/roads/` | Public list of confirmed spots, grouped by authority | - |
| `/about/` | How it works, what is covered, test results and team | - |
| `/admin/` | Remove any public spot with the admin key. Not linked from other pages | - |

The map and the list show what reporters confirmed. **Nobody checked these spots on site**, so the pages do not call them verified. The covered areas and channels are also written in the text of these pages: change them there too.

**Safety:** the user starts recording before driving, with the phone in a holder. Nothing needs to be touched while driving. Review happens after stopping.

## 4. Rules

All numbers here are **starting values** and may change after testing.

### 4.1 Camera and GPS
- Camera, GPS and wake lock need **HTTPS**. Opening `http://192.168...` on a phone does not work.
- Photos are JPEG, 960 px wide, 2 per second. At 30 km/h that is about 4 m between frames.
- The API accepts a GPS `track` and interpolates each photo's position from its capture time. The web app now sends only one point for a video, because it records with the phone's own camera.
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
- Potholes marked by hand are assessed too. Without an answer from the LLM (no damage seen, unclear photo or an error), the user is warned. The spot can still be reported. The public map shows it only after its report is marked as sent, and **without the photo**, because a photo without damage can show anything, such as a room.

### 4.4 Deciding the authority

```mermaid
flowchart TD
  P["GPS point"] --> W{"In Jakarta, Gunung Putri,<br/>a corridor or an estate?"}
  W -->|no| X["Not supported<br/>refer to SP4N-LAPOR"]
  W -->|yes| T{"≤ 30 m from<br/>a toll road?"}
  T -->|yes| Q1{{"Ask: inside the toll road?"}}
  Q1 -->|yes| TOL["Operator of that toll road"]
  Q1 -->|no| N
  T -->|no| N{"≤ 35 m from a national,<br/>provincial or listed city road?<br/>(50 m in a corridor)"}
  N -->|yes| Q2{{"Ask: on this road?"}}
  Q2 -->|yes| NP["Kementerian PU or<br/>Dinas Bina Marga Jawa Barat<br/>or city of Tangerang Selatan"]
  Q2 -->|no| D
  N -->|no| D{"Which area?"}
  D -->|Jakarta| DKI["Dinas Bina Marga DKI Jakarta"]
  D -->|Gunung Putri| K["Dinas PUPR<br/>Kabupaten Bogor"]
  D -->|corridor| X
  D -->|housing estate| ES["Estate manager"]
```

- If GPS accuracy is worse than 30 m or 35 m, that accuracy becomes the distance limit, up to 50 m.
- The limit for main roads was 20 m. A pin placed by hand for Jalan Transyogi was 26 m from the line in the data and went to the wrong authority without a question.
- Users are **never asked who manages the road**, only what they can see.
- Road names in questions come from OpenStreetMap (Nominatim), because official names are sometimes section codes. The question names the main road itself, not the road nearest to the pin. If the name is unknown, it says "the main road next to this pin".
- After a "yes", the report names the toll or main road. A road the user ruled out is not named.
- "I don't know" about the toll road counts as **not on the toll road**. For "on this road?", the nearest road's manager is used. Both are labelled `uncertain`.

| `certainty` | Meaning | Display |
|---|---|---|
| `matched` | Matches official data or rules | "Managed by: ..." |
| `inferred` | Not in official road data, but probable: a regency road, the listed city road or an estate road | "Probably: ..." |
| `uncertain` | The user answered "I don't know", GPS accuracy is worse than 50 m, or the area is not supported | "To be checked by the authority" |

When spots in one report differ, the report uses the least certain value.

**Checked on 23 December 2026**

| Finding | Evidence |
|---|---|
| Toll, national and provincial road data can be downloaded | [Bina Marga map server](https://gisportal.binamarga.pu.go.id/arcgis/rest/services): `Tol/Jalan_Tol_Operasi`, `Jalan/Road_Network_National`, `Jalan/Jalan_Daerah` |
| DKI Jakarta has no national roads other than toll roads. The map data has only about 0.2 km of fragments at the border, such as the first 140 m of Jalan Transyogi, where the app asks | [2025 national road condition book](https://data.pu.go.id/sites/default/files/Buku%20Kondisi%20Jalan%20Nasional%202025%20S-1.pdf) does not list DKI Jakarta |
| Other roads in DKI Jakarta are provincial roads | Same book, road classification table |
| Data for all covered areas and roads takes about 400 KB | Output of `scripts/fetch_roads.py`, 26 December 2026 |

**Limits of the data**
- There is no **regency** road data for Gunung Putri. Those results come from elimination, so private and housing estate roads can be wrong.
- The Bina Marga server lists Gunung Putri without a shape, so its boundary comes from OpenStreetMap.
- National data follows a 2022 decree. Road status can change.
- The license of the map data is not stated. The repo stores the **download script** and names the source, not the data.

### 4.5 Reports and channels
The report is a template, and the AI contributes only the description. Below it, the **Report via…** menu lists the channels from `channels.json`: first the authority's channels with `verified: true`, then SP4N-LAPOR, which reaches every government office. Housing estates get the estate office instead.

| Authority | Channels, best one first |
|---|---|
| Dinas Bina Marga DKI Jakarta | [WhatsApp 021-3844444](https://binamarga.jakarta.go.id/berita/view/warga-jakarta-kini-bisa-laporkan-masalah-jalan-dan-trotoar-dengan-lebi), [WhatsApp Pemprov DKI](https://crm.jakarta.go.id/kanal-pengaduan), JAKI, SP4N-LAPOR |
| Kementerian PU | [WhatsApp 0815-1000-0158](https://pu.go.id), SP4N-LAPOR |
| Dinas Bina Marga dan Penataan Ruang Provinsi Jawa Barat | [Teman Jabar](https://temanjabar.jabarprov.go.id), SP4N-LAPOR |
| Kabupaten Bogor, Tangerang Selatan, toll operators | SP4N-LAPOR. No contact of their own found yet |
| Housing estates | Estate management office. No contact found yet |

`verified` means that the contact was seen at its official source. **No report was sent to test it.**

| Kind of channel | What the menu does |
|---|---|
| WhatsApp | A `wa.me` link opens the chat with the report text filled in. The user attaches the photo |
| SP4N-LAPOR, Teman Jabar | Shows the fields of their form in the same order, each with a Copy button, and opens the site |
| JAKI | Opens the site and copies the text. JAKI needs a new photo |
| Another app | The phone's share sheet, with text and photo. The user picks the contact |

- SP4N-LAPOR **cannot be filled in by a link** and has no public API that we found. We checked the code of its form on 26 December 2026. Its lists of places, offices and categories are searched by the user, so the menu gives the words to search for.
- The village name comes from OpenStreetMap and can be wrong, for example "BSD City" in De Latinos.
- Outside the covered areas, SP4N-LAPOR gets the city or regency from OpenStreetMap as a **suggested** office. The road can also belong to the province or the ministry, so the authority stays `unsupported` and `uncertain`.
- **The system never sends anything by itself.** There are no bots.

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
| `DELETE /api/spots/{id}` | - | `trip_deleted` |
| `POST /api/trips/{id}/reports` | - | List of reports, one per authority |
| `PATCH /api/reports/{id}` | Any of `status`, `ticket` | Updated report |
| `DELETE /api/reports/{id}` | - | `trip_deleted`. Only for a sent report |
| `GET /api/admin` | `X-Admin-Key` header | `204` if the key is right |
| `DELETE /api/admin/spots/{id}` | `X-Admin-Key` header | `trip_deleted`. Works for every spot |
| `GET /api/photos/{id}` | - | Full photo |
| `GET /api/map` | - | Confirmed spots (public). If the LLM did not see the damage in a mark by hand: only after the report is sent, with `ai_confirmed: false` and no crop |

Every address except `POST /api/trips`, `GET /api/map` and the admin addresses needs the `X-Trip-Token` header. The web app therefore loads photos with `fetch()`, not with `<img src>`. `web/api.js` does this already.

**Behavior**
- `track` is a list of `{ "t": epoch ms, "lat", "lon", "accuracy_m" }`. Send `[]` if there is no GPS. On a retry, `[]` keeps the first track.
- Photos can be added only before `analyze`. A `failed` analysis can be started again.
- Confirming a spot without `severity_final` accepts the AI's suggestion. If there is none, the API answers `409`.
- Moving the pin sets `accuracy_m` to 0, clears earlier answers and decides the authority again. A pin and an `answer` cannot be sent together.
- Deleting a spot also deletes its crop, the trip's draft reports, and its photo if no other spot needs it. If no photo is left, the whole trip is deleted. Spots in a sent report cannot be deleted one by one.
- The reporter can delete a whole sent report, with its spots and the photos that no other spot needs. The authority keeps what it already received. The web app keeps the tokens of earlier trips on the phone for this.
- The admin can delete any spot. The key is `ADMIN_KEY` in `.env`; without a key of 16 characters or more, the admin addresses answer `503`.
- Reports include only confirmed spots. If one has no location or an open question, the API answers `409`.
- Changing or adding a spot deletes the trip's draft reports, so request them again. Spots in a sent report cannot be changed.

| Status | Meaning |
|---|---|
| `401` | The token header is missing, or the admin key is wrong |
| `404` | Not found, or the token belongs to another trip |
| `409` | Not possible in the current state; `detail` explains why |
| `413`, `415` | Too large or too many, or not a JPEG |
| `422` | Invalid input |
| `429` | The daily limit of new trips is reached (50 per internet address, 500 in total), or a trip has 30 marks by hand |

### 6.2 Example spot

```json
{
  "id": "s_01",
  "photo_id": "p_42",
  "source": "ai",
  "boxes": [{ "box": [0.41, 0.62, 0.18, 0.09], "confidence": 0.82 }],
  "lat": -6.37548,
  "lon": 106.90900,
  "accuracy_m": 9,
  "road_name": "Jalan Transyogi",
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
- If `source` is `user`, then `confidence` is `null`. `severity_ai` is `null` when the LLM did not confirm damage.
- `authority` is `null` until the spot has a location.
- If a question is needed, `question` is `{ "type": "on_toll", "text": "Is the pothole inside the toll road?" }`, and `id`, `name`, `level` and `certainty` are `null`. The other type is `on_road`.
- `answer` is `yes`, `no` or `unknown`.
- A report has `channels`, best one first. Each has `id`, `name`, `type` (`whatsapp`, `website`, `app` or `office`), `url`, `guide` and `fields`. A field has a `label`, a `value` to copy and a `note`. `channel_id` and `guide` of the report repeat the first channel.
- `level` is `toll`, `national`, `provincial`, `city`, `regency`, `estate`, or `null` for unsupported areas.

| `authority.id` | Authority |
|---|---|
| `dki_bina_marga` | Dinas Bina Marga DKI Jakarta |
| `national_pu` | Kementerian PU |
| `west_java_pu` | Dinas Bina Marga dan Penataan Ruang Provinsi Jawa Barat |
| `bogor_pu` | Dinas PUPR Kabupaten Bogor |
| `south_tangerang_pu` | Dinas Sumber Daya Air, Bina Marga dan Bina Konstruksi Kota Tangerang Selatan |
| `estate_<name>` | Housing estate manager: `estate_de_latinos` or `estate_legenda_wisata` |
| `toll_<operator>` | Toll road operator, such as `toll_jasa_marga` or `toll_hutama_karya` |
| `unsupported` | Outside the covered areas and roads |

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

def road_name(lat: float, lon: float, answers: dict | None = None) -> str | None:
    """Name shown to the user and used in the report"""

# authority/report_text.py
def build_report(authority: dict, spots: list[dict]) -> dict:
    """{"channel_id": str, "text": str, "guide": list[str]}"""

def build_menu(authority_id: str, text: str, spots: list[dict]) -> list[dict]:
    """The "channels" of a report."""
```

## 7. Repository

One folder, one owner, so Git conflicts are rare. The exception is `authority/`: Adit owns the code and Razqa owns `channels.json`.

```text
backend/      main.py, db.py, schemas.py, pipeline.py, limits.py
ai/           detector.py, grouping.py, severity.py, models/best.onnx
authority/    road_authority.py, road_names.py, report_text.py, channels.json, data/
web/          index.html, home.js, api.js, capture.js, review.js, report.js, map.js, roads.js,
              capture/, reports/, roads/, about/, components/, lib/, styles/, sample/
scripts/      fetch_roads.py, smoke_test.py
eval/         detection/, severity/, authority/, field/
tests/        conftest.py, test_api.py, test_road_authority.py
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
| Road authority | Shapely and Bina Marga data | Downloaded with `scripts/fetch_roads.py` |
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
