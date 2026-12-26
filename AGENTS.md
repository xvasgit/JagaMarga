# Instructions for coding agents

JagaMarga is a mobile web app for reporting potholes. Read [ARCHITECTURE.md](ARCHITECTURE.md) before changing code, and [PLAN.md](PLAN.md) for current tasks.

## Commands

Run from the repo root, with the virtual environment active.

```bash
pip install -r requirements-dev.txt      # install
python scripts/fetch_roads.py            # download the road data, once
uvicorn backend.main:app --reload        # start the server on port 8000
python -m pytest                         # run all tests
python scripts/smoke_test.py             # full photo flow against the running server
```

Run the tests before you say a change works. Run the smoke test too if you changed the API or the pipeline.

## Language

- Everything in this repo is in English: code, comments, docs, commit messages and app text.
- **Exceptions:** the report text and the severity `description` are in Indonesian, because Indonesian officials read them. Official names of authorities, roads and channels are not translated.

## Ownership

Stay inside the folders of the person you work for. Ask before editing another owner's files.

| Owner | Files |
|---|---|
| Arif (AI) | `ai/`, `eval/detection/`, `eval/severity/` |
| Adit (Backend) | `backend/`, `scripts/`, `tests/`, code in `authority/` |
| Mike (Web) | `web/` |
| Razqa (Testing and channels) | `authority/channels.json`, `eval/authority/`, `eval/field/` |

## Rules

1. **Keep the contract.** Section 6 of `ARCHITECTURE.md` and `backend/schemas.py` must match. The team must agree before either changes.
2. **Keep the roles.** AI only detects, suggests a severity and writes one sentence. Code decides the authority and the channel. The user confirms and sends.
3. **Never send a report automatically,** and never send test reports to an authority.
4. **The flow must survive AI failure.** Without the LLM, the user picks the severity. Without a detection, the user marks the pothole.
5. **Never invent results.** Do not write accuracy numbers that were not measured, or set `verified` to `true` for a contact nobody checked.
6. **Label placeholders.** Mark fake answers with `PLACEHOLDER` in the docstring. When you replace one, remove the label and update the status table in `README.md`.
7. **Protect secrets and private data.** Keys belong in `.env` only. Do not commit user photos, databases or raw road data. Full photos and tokens must never reach the public map or the LLM.
8. **Do not commit or push** unless the person you work for asks.

## Conventions

- Python 3.11 or newer. Plain functions, standard library first. Pin new packages in `requirements.txt`.
- The web app is plain HTML and JavaScript modules, with no build step. Call the API through `web/api.js` only.
- Times are epoch milliseconds in UTC. Reports show WIB (UTC+7).
- Boxes are `[x, y, width, height]`, from 0 to 1, measured from the top left of the image.
- Add a test for each new rule or fixed bug.
