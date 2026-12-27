# JagaMarga

[![Two phone screens: the AI marks a pothole in a photo, and the finished report to the ministry](docs/images/hero.jpg)](https://jagamarga-production.up.railway.app)

**Photograph a damaged road. Get a report ready to send to the authority that manages it.**

[**Open the app**](https://jagamarga-production.up.railway.app) · [**Watch the demo**](https://www.youtube.com/watch?v=WgqvAo1KtTQ) (2:17) · [How it works](#how-it-works) · [Results](#results) · [Run it yourself](#run-it)

JagaMarga is a mobile web app for reporting potholes. AI finds the potholes in a photo or a short video, code works out which authority manages the road, and the user sends the report through the official channel.

Built for ForgeHacks December 2026, track **AI for Social Good**.

## Why

Indonesia has official channels for road complaints. But people must report potholes one by one, and often do not know who manages the road: a toll operator, the ministry, the province or the local government. One road can even change manager along the way.

JagaMarga is made for motorcyclists and drivers who pass the same damaged roads every day. It writes a separate report for each authority, and gives a reason that can be checked.

## What it does

1. **Capture.** Take a photo or a video with the phone's camera, or upload one. The app uses up to 90 seconds of a video. The phone's GPS gives the location, and the user can place or move the pin.
2. **Review.** AI marks the potholes and suggests a severity. The user confirms, corrects, or marks a pothole that the AI missed.
3. **Find the authority.** If the location is not clear enough, the app asks something the user can see, such as "Is the pothole inside the toll road?"
4. **Report.** Each authority gets its own report in Indonesian, with map links. "Report via…" opens WhatsApp with the text filled in, or prepares each field of SP4N-LAPOR and Teman Jabar for copying.
5. **Share.** Confirmed potholes appear on a public map.

**The app never sends a report by itself.**

![Steps 2 to 4 on a phone: the AI marks a pothole, the app asks whether it is on the main road, and the report opens in WhatsApp](docs/images/flow.jpg)

*Steps 2 to 4 of a real run on an Android phone, 27 December 2026. We did not send the report.*

### One answer changes the authority

GPS can be a few metres off, enough to mix up a main road and the street next to it. So the app asks, and the answer decides who gets the report:

![The answer Yes leads to the Ministry of Public Works, and No leads to the Bogor Regency public works office](docs/images/answer.jpg)

*"Kementerian PU" is the Ministry of Public Works. "Dinas PUPR Kabupaten Bogor" is the public works office of Bogor Regency. The "No" result is from a second run on a computer, at the same place.*

### A public map

![The public map with confirmed potholes, and one opened spot with its severity, authority and photo](docs/images/map.jpg)

*Every spot was confirmed by the person who reported it, not checked on site.*

### Try it

Open the [app](https://jagamarga-production.up.railway.app) on a phone, tap **Report a Pothole**, and allow the camera and the precise location. On a computer, tap **Try with a Sample** on the report page. It uses our photo of a real pothole and the place where it was taken, so you can try it from any country. You can also upload a road photo or video and place the pin yourself. There is nothing to install and no account to create.

Confirmed potholes are public, with their exact location. Please do not send test reports to the authorities.

## How it works

> **AI sees and writes. Code decides the authority and the channel. The user confirms and sends.**

```mermaid
flowchart LR
  A["Photo or video<br/>+ location"] --> B["YOLO11n<br/>finds potholes"]
  B --> C["Gemini Flash-Lite<br/>suggests severity,<br/>describes damage"]
  C --> D{{"User confirms<br/>or corrects"}}
  D --> E["Road data + rules<br/>decide the authority"]
  E --> F["One report<br/>per authority"]
  F --> G{{"User sends it"}}
```

| Part | How |
|---|---|
| Detection | Our own YOLO11n model, trained on public pothole photos. Runs on the server's CPU with ONNX Runtime |
| Severity and description | Gemini Flash-Lite sees only a small crop around the pothole. Code rejects invalid answers. Without Gemini the app still works, and the user chooses the severity |
| Road authority | Plain Python rules on road data from Bina Marga and OpenStreetMap. **No language model is involved**, so every answer has a reason that can be checked |
| App | FastAPI, SQLite, plain JavaScript and Leaflet |

[ARCHITECTURE.md](ARCHITECTURE.md) has the full design.

## Results

We report the weak numbers too.

| Test | Result |
|---|---|
| Right road authority, compared with official documents | **26 of 27** ([method](eval/authority/README.md)) |
| Main pothole found, on photos kept out of training | **14 of 27** ([method](eval/detection/README.md)) |
| Wrong box on a photo without a pothole | 3 of 13 |
| AI chose the same severity as a person | **12 of 27** ([method](eval/severity/README.md)) |
| The same person, rating the same potholes twice | 13 of 27 |
| Real potholes on the road, from capture to report | 2 of 2 ([method and screenshots](eval/field/README.md)) |

How to read this:

- **26 of 27 is a best case.** Every test point lies exactly on the road, and every question is answered correctly. 13 of the points are ordinary roads in Jakarta, where the answer is easy. The one wrong answer may be a mistake in our key, but we count it as wrong.
- **Two real potholes are too few** to give a success rate. Both were in Jakarta Selatan, on one Android phone.
- **The detector misses about half of the potholes**, mostly small and distant ones. So marking a pothole by hand is a main part of the app.
- **One photo is not enough to rate a pothole reliably, even for a person.** So the severity is only a suggestion, and the report calls it an estimate.

## Limits

- **Where it works.** Potholes can be reported anywhere, and the working MVP is tested in Jakarta and West Java (Jawa Barat). The road authority is only known in [the areas and roads we have data for](ARCHITECTURE.md#1-decisions). Elsewhere the app says that it is unknown, suggests the city or regency, and prepares the report for SP4N-LAPOR, the national complaint channel.
- **Local roads.** The public list of local roads in our test area does not say who manages each one, so those results are labelled "Probably".
- **Channels.** The contacts were seen at official sources, but no report was sent to test them. Call centers of five toll operators are collected but not confirmed, so the app still sends toll road reports to SP4N-LAPOR.
- **Videos.** A video gets only one location: where the phone is when the user taps Analyze. Potholes later than 10 seconds into the video need a pin placed by hand, and the earlier ones need a check. The field test with video was done before this version.
- **False reports.** New trips are limited per day and the team can remove false spots, but nobody checks spots before they appear.

## Privacy

- **Only the reporter can open the full photos.** The public map shows a small crop, the exact location and the authority.
- **Photos without confirmed damage stay private.** If a pothole was marked by hand and the AI did not confirm it, the map shows the spot only after its report is marked as sent, and never its photo.
- **Reporters can delete their data.** "Remove Spot" and "Delete Report" remove the spot, its report and every photo that no other spot needs. This does not withdraw what an authority already received.
- **Gemini gets only the crop.** Google may use content sent through the free Gemini tier to improve its products.
- **OpenStreetMap gets only the coordinates**, to find the road name.
- **The team can remove any spot** at `/admin/`, with `ADMIN_KEY` from `.env`.

## Run it

You need Python 3.11 or newer. Run all commands from the repo root.

**Windows (PowerShell)**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
python scripts/fetch_roads.py
Copy-Item .env.example .env
uvicorn backend.main:app --reload
```

**macOS or Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
python scripts/fetch_roads.py
cp .env.example .env
uvicorn backend.main:app --reload
```

`fetch_roads.py` downloads the road data once. It is not in this repo because its licence is not stated. The server does not start without it.

Then open:

- <http://127.0.0.1:8000> for the web app. It opens on the public map; **Report a Pothole** starts a report
- <http://127.0.0.1:8000/docs> for the API documentation

The app runs without an API key, but then it suggests no severity. To get suggestions, put a [Google AI Studio](https://aistudio.google.com/apikey) key in `.env`.

### Check that it works

```bash
python -m pytest
python scripts/smoke_test.py
```

The smoke test needs the server to be running. It goes from a photo to a report marked as sent, without sending anything.

<details>
<summary><strong>Test your own copy on a phone</strong></summary>

The camera, GPS and wake lock only work over HTTPS. A [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) gives your laptop a temporary HTTPS address, without an account.

1. Install cloudflared once, then open a new terminal. On Windows: `winget install --id Cloudflare.cloudflared`
2. Start the server: `uvicorn backend.main:app`
3. In a second terminal: `cloudflared tunnel --url http://127.0.0.1:8000`
4. Open the printed `https://....trycloudflare.com` address on the phone, in Chrome or Safari. Allow the camera and the precise location.

Keep both terminals open and the laptop awake. The address changes every time the tunnel starts. Anyone with the address can reach your server, so press Ctrl+C in both terminals when you are done.

If the tunnel does not connect, add `--protocol http2` to the command in step 3.

</details>

## Put it online

<details>
<summary><strong>Host your own copy, for example on Railway</strong></summary>

The [Dockerfile](Dockerfile) runs the whole app, so any host that builds Dockerfiles and offers a persistent disk works. For example on [Railway](https://railway.com):

1. Create a project from this GitHub repo and choose the `main` branch.
2. Add a volume to the service, mounted at `/data`. Without it, every update deletes all reports and photos.
3. Set the variables `DATA_DIR=/data`, `GEMINI_API_KEY` and `ADMIN_KEY`. Never put them in Git.
4. Generate a public domain in the network settings, then open it on a phone.

The build downloads the road data. Run only one copy of the app, because the database is a file.

A public address can be used by anyone. New trips are limited per day: 50 for one internet address and 500 in total. Change this with `TRIPS_PER_ADDRESS` and `TRIPS_PER_DAY`. The limits start from zero after a restart. On a host whose proxy does not overwrite `X-Real-IP`, visitors can avoid the limit per address, but not the total.

</details>

## Repository

```text
backend/      API, database, data contract, pipeline
ai/           detection, grouping, severity
authority/    road authority rules, report text, channels
web/          web app, served by the backend: one folder per page
scripts/      road data download, smoke test
eval/         evaluation results
docs/         images for this README
tests/        automated tests
```

- [ARCHITECTURE.md](ARCHITECTURE.md): how the system works, and the data contract
- [PLAN.md](PLAN.md): who does what, and by when
- [AGENTS.md](AGENTS.md): rules for AI coding agents, useful for people too

## Team

| Person | Role |
|---|---|
| Arif | AI: detection, grouping, severity and their evaluation |
| Adit | Backend: API, road authority, reports, hosting |
| Mike | Web app |
| Razqa | Reporting channels and testing on the road |

We used AI coding assistants. Commits written with Claude name it as co-author.

## Data sources

- Roads: Kementerian PU, Direktorat Jenderal Bina Marga
- Jakarta boundary: Jakarta Satu
- Gunung Putri boundary, `extra_roads.geojson` and road names: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL

## License

[AGPL-3.0](LICENSE). The detector is YOLO11 by Ultralytics, which uses the same license. It was trained on public photos; [the training notebook](ai/train_yolo11n.ipynb) lists the datasets and their licenses.
