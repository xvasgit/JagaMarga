# JagaMarga

> Working title. The final product name is not decided yet.

JagaMarga is a mobile web app for reporting potholes in Jakarta, Depok and Bekasi. Users photograph or record a damaged road. The app finds the potholes, works out which authority manages the road, and prepares a report that users send themselves through the official channel.

Built for ForgeHacks December 2026, track **AI for Social Good**.

## Why

Official complaint channels exist, but people must report potholes one by one and often do not know who manages the road. A single road can change manager along the way. JagaMarga turns one trip into a separate report for each authority, with a reason that can be checked.

**Principle:** AI sees and writes. Code decides the authority and the channel. The user confirms and sends.

## Status

This is the project skeleton. The whole photo flow runs, but several parts return **placeholder answers** with the right shape.

| Part | State |
|---|---|
| API, database, photo storage, trip tokens | Working |
| Photo position from the GPS track | Working |
| Report text and channel choice | Working, but no channel is verified yet |
| Pothole detection (`ai/detector.py`) | Works with our own YOLO11n model. It found the main pothole in 14 of 27 [test photos](eval/detection/README.md); small and distant ones are often missed |
| Grouping (`ai/grouping.py`) | Works for photos and recordings. **Not tested yet** on a real recording |
| Severity (`ai/severity.py`) | Works with Gemini Flash-Lite. It chose the same severity as a person for 12 of 27 [test potholes](eval/severity/README.md). The same person, rating them twice, agreed with himself for 13 |
| Road authority and road name (`authority/road_authority.py`) | **Placeholder**: not based on road data |
| Web app (`web/`) | API client and a status page only |
| Accuracy | [Detection](eval/detection/README.md) and [severity](eval/severity/README.md) are measured. The rest is **not measured yet** |

Do not send reports made by this version to any authority.

## Run it

You need Python 3.11 or newer. Run all commands from the repo root.

**Windows (PowerShell)**

```powershell
python -m venv .venv
.venv\Scripts\Activate.ps1
pip install -r requirements-dev.txt
Copy-Item .env.example .env
uvicorn backend.main:app --reload
```

**macOS or Linux**

```bash
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements-dev.txt
cp .env.example .env
uvicorn backend.main:app --reload
```

Then open:

- <http://127.0.0.1:8000> for the web page
- <http://127.0.0.1:8000/docs> for the API documentation

The app runs without an API key, but then it suggests no severity. To get suggestions, put a [Google AI Studio](https://aistudio.google.com/apikey) key in `.env`.

### Check that it works

```bash
python -m pytest
python scripts/smoke_test.py
```

The smoke test needs the server to be running. It goes from a photo to a report marked as sent, without sending anything.

### Test on a phone

The camera, GPS and wake lock only work over HTTPS. With [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/do-more-with-tunnels/trycloudflare/) installed:

```bash
cloudflared tunnel --url http://localhost:8000
```

Anyone with the printed address can reach your server while the tunnel is running.

## Repository

```text
backend/      API, database, data contract, pipeline
ai/           detection, grouping, severity
authority/    road authority rules, report text, channels
web/          web app, served by the backend
scripts/      smoke test; the road data download will go here
eval/         evaluation results
tests/        automated tests
```

- [ARCHITECTURE.md](ARCHITECTURE.md): how the system works, and the data contract
- [PLAN.md](PLAN.md): who does what, and by when
- [AGENTS.md](AGENTS.md): rules for AI coding agents, useful for people too

## Privacy

- Only the person who made a trip can open its full photos.
- The public map shows a small crop around each confirmed pothole, its location and its authority.
- Only that crop is sent to the LLM, to suggest a severity. Google may use content sent through the free Gemini tier to improve its products.

## License

[AGPL-3.0](LICENSE). The detector is YOLO11 by Ultralytics, which uses the same license. It was trained on public photos; [the training notebook](ai/train_yolo11n.ipynb) lists the datasets and their licenses.
