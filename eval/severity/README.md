# Severity test

Does the AI suggest the same severity as a person?

## Result

**The AI and the person chose the same severity for 12 of 27 potholes.** Always answering "minor" would have matched 18 of 27, because most of these potholes are small.

| Person \ AI | minor | moderate | severe | no answer |
|---|---|---|---|---|
| minor | 8 | 7 | 2 | 1 |
| moderate | 1 | 4 | 1 | 0 |
| severe | 0 | 3 | 0 | 0 |

When they differ, the AI chose a lower severity 4 times and a higher one 10 times. The user confirms or changes every suggestion before it goes into a report.

[`results.json`](results.json) lists every answer.

## Method

- **Potholes:** the 27 main potholes of the [detection test](../detection/README.md).
- **Person:** Arif rated each pothole with the guideline in section 4.3 of [ARCHITECTURE.md](../../ARCHITECTURE.md), before the AI rated it.
- **AI:** `ai/severity.py`, through the same steps as in the app: one crop around the pothole per request.

To run it again, with `GEMINI_API_KEY` in `.env` and the IROSCD ZIP in `datasets/`:

    python -m eval.severity.evaluate

**Limits.** One person rated the potholes, and another person may disagree. The person saw the whole photo, but the AI sees only the crop, so it cannot tell how much of the lane is damaged.
