# Severity test

Does the AI suggest the same severity as a person? And can text in a photo trick it?

## Result

The same 27 potholes were rated by the AI once and by one person twice, 8 hours apart.

| Compared | Same severity |
|---|---|
| AI and person, first time | 12 of 27 |
| AI and person, second time | 13 of 27 |
| Person, first and second time | 13 of 27 |

- **One photo is not enough to rate a pothole reliably, even for a person.** The AI agrees with the person about as often as the person agrees with himself.
- **So this test cannot show that the AI is good at it.** Always answering "minor" would have matched the first ratings 18 times, and always answering "moderate" the second ratings 19 times.
- **The severity in a report is an estimate.** The app calls it that, and the user confirms or changes every suggestion.

The AI against the first ratings:

| Person \ AI | minor | moderate | severe | no answer |
|---|---|---|---|---|
| minor | 8 | 7 | 2 | 1 |
| moderate | 1 | 4 | 1 | 0 |
| severe | 0 | 3 | 0 | 0 |

[`results.json`](results.json) lists every answer.

## Method

- **Potholes:** the 27 main potholes of the [detection test](../detection/README.md).
- **Person:** Arif, with the guideline in section 4.3 of [ARCHITECTURE.md](../../ARCHITECTURE.md). The first time, he marked each pothole himself before the AI rated it. The second time, he saw the photo with the pothole marked, in another order.
- **AI:** `ai/severity.py`, through the same steps as in the app: one crop around the pothole per request.

To run it again, with `GEMINI_API_KEY` in `.env` and the IROSCD ZIP in `datasets/`:

```bash
python -m eval.severity.evaluate
```

**Limits.** The plan was two people. We had one, twice, and he had seen part of the results before the second time. The person saw the whole photo, but the AI sees only the crop, so it cannot tell how much of the lane is damaged.
