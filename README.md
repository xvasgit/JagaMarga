# JagaMarga

JagaMarga is a mobile web app for reporting potholes. Users photograph or record a damaged road. The app finds the potholes, works out which authority manages the road, and prepares a report that users send themselves through the official channel.

**Where it works:** the working MVP is tested in Jakarta and West Java (Jawa Barat). Photos, detection and reports do not depend on the place, but the road authority is only known where we have road data: [these areas and roads](ARCHITECTURE.md#1-decisions). Elsewhere the app says that the authority is unknown, suggests the city or regency, and prepares the report for SP4N-LAPOR, the national complaint channel.

Built for ForgeHacks December 2026, track **AI for Social Good**.

## Why

Official complaint channels exist, but people must report potholes one by one and often do not know who manages the road. A single road can change manager along the way. JagaMarga turns one trip into a separate report for each authority, with a reason that can be checked.

**Principle:** AI sees and writes. Code decides the authority and the channel. The user confirms and sends.

## Status

The whole photo flow runs, from capture to a report that is ready to send.

| Part | State |
|---|---|
| API, database, photo storage, trip tokens | Working |
| Photo position from the GPS track | Working |
| Report text and channel choice | Working. The "Report via…" menu opens WhatsApp with the text filled in, or prepares each field of SP4N-LAPOR and Teman Jabar for copying. The contacts were seen at official sources, but **no report was sent to test them** |
| Pothole detection (`ai/detector.py`) | Works with our own YOLO11n model. It found the main pothole in 14 of 27 [test photos](eval/detection/README.md); small and distant ones are often missed |
| Grouping (`ai/grouping.py`) | Works for photos and recordings. **Not tested yet** on a real recording |
| Severity (`ai/severity.py`) | Works with Gemini Flash-Lite. It chose the same severity as a person for 12 of 27 [test potholes](eval/severity/README.md). The same person, rating them twice, agreed with himself for 13 |
| Road authority (`authority/road_authority.py`) | Works with official road data. Rawa Buntu-Ciater Barat and the two estates are not in that data, so their result is marked as probable. **Accuracy not measured yet** |
| Road names (`authority/road_names.py`) | Works with OpenStreetMap. Some roads have no name there |
| Web app (`web/`) | Five pages: map, Capture, My Reports, Public and About. The photo flow works in a desktop browser and was completed on one phone, but **not yet with a photo of a real road** taken on that phone. The sample photo is still missing |
| Accuracy | [Detection](eval/detection/README.md) and [severity](eval/severity/README.md) are measured. The rest is **not measured yet** |

Do not send reports made by this version to any authority.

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

### Test on a phone

The camera, GPS and wake lock only work over HTTPS. A [Cloudflare quick tunnel](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) gives your laptop a temporary HTTPS address, without an account.

1. Install cloudflared once, then open a new terminal. On Windows: `winget install --id Cloudflare.cloudflared`
2. Start the server: `uvicorn backend.main:app`
3. In a second terminal: `cloudflared tunnel --url http://127.0.0.1:8000`
4. Open the printed `https://....trycloudflare.com` address on the phone, in Chrome or Safari. Allow the camera and the precise location.

Keep both terminals open and the laptop awake. The address changes every time the tunnel starts. Anyone with the address can reach your server, so press Ctrl+C in both terminals when you are done.

If the tunnel does not connect, add `--protocol http2` to the command in step 3.

## Put it online

The [Dockerfile](Dockerfile) runs the whole app, so any host that builds Dockerfiles and offers a persistent disk works. For example on [Railway](https://railway.com):

1. Create a project from this GitHub repo and choose the `main` branch.
2. Add a volume to the service, mounted at `/data`. Without it, every update deletes all reports and photos.
3. Set the variables `DATA_DIR=/data`, `GEMINI_API_KEY` and `ADMIN_KEY`. Never put them in Git.
4. Generate a public domain in the network settings, then open it on a phone.

The build downloads the road data. Run only one copy of the app, because the database is a file.

A public address can be used by anyone. New trips are limited per day: 50 for one internet address and 500 in total. Change this with `TRIPS_PER_ADDRESS` and `TRIPS_PER_DAY`. The limits start from zero after a restart. On a host whose proxy does not overwrite `X-Real-IP`, visitors can avoid the limit per address, but not the total.

## Repository

```text
backend/      API, database, data contract, pipeline
ai/           detection, grouping, severity
authority/    road authority rules, report text, channels
web/          web app, served by the backend: one folder per page
scripts/      road data download, smoke test
eval/         evaluation results
tests/        automated tests
```

- [ARCHITECTURE.md](ARCHITECTURE.md): how the system works, and the data contract
- [PLAN.md](PLAN.md): who does what, and by when
- [AGENTS.md](AGENTS.md): rules for AI coding agents, useful for people too

## Privacy

- Only the person who made a trip can open its full photos.
- The public map shows a small crop around each confirmed pothole, its location and its authority. If the AI saw no damage in a pothole marked by hand, its photo is never public, and the map shows the spot only after its report was sent.
- **Remove Spot** deletes a spot with its photo and draft report from the server. **Delete Report** does the same for a sent report, also for earlier reports on the same phone. It does not withdraw what an authority already received.
- The team can remove any spot, such as a false report, at `/admin/`. This needs `ADMIN_KEY` in `.env`.
- The coordinates of a spot are sent to Nominatim (OpenStreetMap) to find the road name. Nothing else is sent with them.
- Only that crop is sent to the LLM, to suggest a severity. This includes potholes marked by hand. Google may use content sent through the free Gemini tier to improve its products.

## Data sources

- Roads: Kementerian PU, Direktorat Jenderal Bina Marga
- Jakarta boundary: Jakarta Satu
- Gunung Putri boundary, `extra_roads.geojson` and road names: © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors, ODbL

## License

[AGPL-3.0](LICENSE). The detector is YOLO11 by Ultralytics, which uses the same license. It was trained on public photos; [the training notebook](ai/train_yolo11n.ipynb) lists the datasets and their licenses.
