# Plan

From Wednesday 23 Dec to **Friday 25 Dec 2026, 23:59 WIB**, when features are frozen. The video, final README and Devpost page come after that.

- Internal submission target: 27 Dec, 18:00 WIB
- ForgeHacks deadline: **28 Dec, 00:00 WIB** (27 Dec, 12:00 ET)

**Coverage changed on 26 Dec:** Jakarta and Gunung Putri (Kabupaten Bogor) instead of Jakarta, Depok and Bekasi. Testing and the demo focus on Jakarta Selatan and Gunung Putri. Also covered: three single roads (Jalan Transyogi / Alternatif Cibubur, Lembang-Ciater-Subang, and Rawa Buntu-Ciater Barat in Tangerang Selatan) and two housing estates (De Latinos and Legenda Wisata).

**Web app changed on 27 Dec:** five pages instead of one: map, Capture, My Reports, Public and About. They are listed in [section 3 of the architecture](ARCHITECTURE.md#3-user-flow).

Technical reference: [ARCHITECTURE.md](ARCHITECTURE.md).

## Roles

| Role | Person | Result |
|---|---|---|
| **AI** | Arif | Photos go in; damage spots and severity suggestions come out |
| **Backend** | Adit | The API works, the road authority is decided, all parts connect |
| **Web** | Mike | Camera, GPS, review, marking, sending and map work on a phone |
| **Testing and channels** | Razqa | Contacts are verified and the app is tested on the road |

File ownership is listed in [AGENTS.md](AGENTS.md#ownership).

## Stage 1: Wednesday 23 Dec, until 23:00

**Goal: all parts connect using placeholder answers, and the biggest risks are tested.**

**Everyone**
- [x] Approve the open proposals and the data contract
- [ ] Create the GitHub repo (private for now) and invite everyone
- [x] Create the folder structure, with `.gitignore` before the first commit

**Arif**
- [x] Check the "Road Damage Indonesia" dataset on Roboflow: license, image count, classes. If unclear, use RDD2022
- [x] Placeholder `detect()`, `group()` and `assess()` (created with the skeleton)
- [x] Start training YOLO11n, pothole class only (on a laptop GPU instead of Google Colab)
- [x] Send 3 photos to the free Gemini tier and note the quota
- [x] **21:00:** show detections on 10 photos of Indonesian roads (replaced by the 40 photos in `eval/detection/`)

**Adit**
- [x] `schemas.py`, following section 6 of the architecture
- [x] `main.py` with every API address
- [x] `db.py` and photo storage
- [x] Placeholder `decide()` and working `build_report()`
- [ ] Start a Cloudflare Quick Tunnel and share the HTTPS address

**Mike**
- [ ] Test the camera, GPS and wake lock on **one Android phone and one iPhone** over HTTPS
- [x] `capture.js`: take one photo with its GPS accuracy and send it to the API
- [x] Outline three pages: Capture, Review, Report

**Razqa**
- [ ] Call 021-3844444 before the holiday: is it active, does it accept WhatsApp, what does it ask for?
- [ ] Start the channel research below, Jakarta first
- [ ] Collect 10 pothole photos for the 21:00 check

**Decision at 21:00**

| Result on 10 photos | Next step |
|---|---|
| Most potholes are found | Continue as planned |
| Many are missed | Arif retrains with other data. Others continue, because users can mark potholes themselves |
| Camera or GPS fails on one phone | Adit and Mike fix this before anything else |

## Stage 2: Thursday 24 Dec, until 21:00

**Goal: the photo flow is complete, from capture to a report ready to send.**

**Arif**
- [x] Real `detector.py` with the ONNX model (32 ms per photo on Arif's laptop, not measured on Adit's)
- [x] Real `severity.py`: JSON answer, reject invalid answers
- [x] `grouping.py` for photos: one photo is one spot
- [x] Prepare test photos that are separate from the training data

**Adit**
- [x] `pipeline.py`: detection, spots, severity, authority
- [x] `fetch_roads.py` and real `road_authority.py`, with reasons and certainty
- [x] Road names from Nominatim, cached, at most 1 request per second
- [x] `report_text.py`: one report per authority, using `channels.json`
- [x] Trip tokens, upload limits, crops for the public map
- [x] Photo position from the GPS track
- [ ] Replace placeholders one by one as Arif's and Razqa's parts arrive

**Mike**
- [x] Review page: Correct, Change severity, Not a pothole
- [x] **Mark it yourself:** tap the pothole in the photo and choose a severity
- [x] Map for moving the pin, plus the "inside the toll road?" and "on this road?" questions
- [x] Report page: "Report via…" menu, Share, Copy, guide, Mark as sent

**Razqa**
- [ ] Finish the channel research and fill in `channels.json`
- [ ] Write step-by-step guides for JAKI, SP4N-LAPOR and Teman Jabar
- [ ] Prepare 30 test points in Jakarta Selatan and Gunung Putri, with answers taken from the official decrees

**Check at 21:00:** someone other than Mike completes the photo flow on their own phone, without help. If it fails, **video mode waits** until the photo flow works.

## Stage 3: Friday 25 Dec, until 23:59

**Goal: video mode works, the app is tested on real roads, then features are frozen.**

**Morning (07:00-11:00): field test of the photo flow, led by Razqa with Mike**
- [ ] Visit 10-20 potholes, covering Jakarta Selatan and Gunung Putri if possible
- [ ] For each one, note: detected? location right? authority right? problems?
- [ ] Record the screen and the road for the demo video
- [ ] Stop somewhere safe. The person holding the phone is not the driver

**Afternoon (11:00-18:00)**
- [x] **Arif:** `grouping.py` for recordings; detection results; severity test (one rater, twice, instead of 2 raters); tune the threshold on photos that are **not** test photos
- [ ] **Arif:** try `grouping.py` on a real recording, once video mode works
- [ ] **Adit:** limit the analysis time; fix problems found in the field
- [ ] **Mike:** video mode with 2 frames per second, 90 seconds at most, screen kept on, gradual upload; public map
- [ ] **Razqa:** run the 30 authority test points; test recording on the road; save all results in `eval/`

**Evening (18:00-23:59)**
- [ ] **Mike and Adit:** "Try with a sample" button (1 photo and 1 recording), so judges abroad can try the app
- [ ] **Arif and Razqa:** write the test results as they are, including failures
- [ ] **Adit:** install from zero on another laptop, following the README
- [ ] **Razqa:** go through the whole flow again on Android and iPhone
- [ ] **23:59:** feature freeze. Only bug fixes after this

## Channel research (Razqa)

Target: Jakarta by Thursday 12:00, the rest by Thursday 17:00. **None of these starting points is confirmed yet.**

| Authority | Starting point | To find out |
|---|---|---|
| Dinas Bina Marga DKI Jakarta | 021-3844444, JAKI | Is the number active? Does it accept photos on WhatsApp? |
| Pemprov DKI Jakarta | `dki@jakarta.go.id`, WhatsApp 0811-1272-206 | Does it still accept road damage reports? |
| Kementerian PU (national roads) | SP4N-LAPOR, Jalan Kita, call center 158 | Which channel accepts public reports? |
| Dinas Bina Marga dan Penataan Ruang Provinsi Jawa Barat | Teman Jabar, Sapawarga | Answered on 26 Dec for Teman Jabar: login needed (Google works); asks for name, email, phone and KTP number; one pin on the map; photo and video. Still open: does it give a ticket number? |
| Dinas PUPR Kabupaten Bogor (`bogor_pu`) | None | Official website and social media, then phone |
| City of Tangerang Selatan (`south_tangerang_pu`) | Instagram `@dsdabmbk`, seen in the news | Is there a WhatsApp number or form? Is Rawa Buntu-Ciater Barat a city road? |
| Housing estates (`estate_de_latinos`, `estate_legenda_wisata`) | BSD City and Legenda Wisata management, OneSmile app | Contact for road damage. Were the roads handed over to the government? |
| Toll operators | Jasa Marga 133 | Call centers of the operators in the test areas: `toll_jasa_marga`, `toll_hutama_karya`, `toll_citra_waspphutowa`, `toll_marga_lingkar_jakarta`, `toll_cimanggis_cibitung_tollways` |
| Fallback for all areas | SP4N-LAPOR (website, SMS 1708) | Required fields and photo size limit |

For each authority, note every reporting option, whether it needs an account, what it accepts (photo, location link, several spots), which personal data it asks for, whether it gives a ticket number, and the official source with the date and method of checking.

**Choose one main channel and one backup.** Prefer direct photo and text (WhatsApp or email), then a form without an account, then an app or website with an account.

**Rules**
- Take contacts from official websites or accounts, not only from news or blogs.
- Calling to ask is fine. Do not send false reports.
- If something cannot be confirmed, keep `verified` as `false`. The app then uses SP4N-LAPOR.
- Do not register or enter a national ID number just to try a service.

## Who is waiting for whom

| Needed | From | For | Deadline |
|---|---|---|---|
| HTTPS address and placeholder API | Adit | Mike | Wed 20:00 |
| First ONNX model | Arif | Adit | Thu 12:00 |
| Jakarta contacts and instructions | Razqa | Adit, Mike | Thu 12:00 |
| Complete `channels.json` and guides | Razqa | Adit, Mike | Thu 17:00 |
| Real `road_authority.py` | Adit | Razqa, for testing | Thu 17:00 |
| Video mode sending frames and GPS track | Mike | Adit, Arif | Fri 14:00 |

## If time runs out

Cut from the top:
1. Public map
2. The "on this road?" question (label the result `uncertain` instead)
3. AI severity suggestions (the user chooses)
4. Video mode

**Never cut:** photo and GPS capture, detection, marking by hand, the authority decision, and the report ready to send.

## Done means

- [ ] The photo flow works on one Android phone and one iPhone
- [ ] A photo with no detection can still become a report
- [ ] One recording produces a separate report per authority, or video mode is officially postponed
- [ ] The app works with the LLM turned off
- [ ] Every contact in `channels.json` has a source and a check date
- [ ] Detection, severity and authority results are written in `eval/`
- [ ] "Try with a sample" works on a laptop
- [ ] No `.env` file or API key is in the Git history

## Before judging

- [ ] Make the repo public, or share it with team@forgehacks.dev
- [ ] Decide on hosting for the judges
- [ ] Update the README status table and add the real test results

## Working rules

- One branch per person, merged into `main` at least twice a day.
- Change the data contract only after announcing it in the team chat.
- Post a short update at 12:00 and 21:00: what is done, what is blocked.
- Blocked for more than 30 minutes: ask for help.
- During tests, send reports to the team's own numbers only.
