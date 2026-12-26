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

Three other team members also rated the potholes that they [marked in the same photos](../detection/README.md#three-more-people). Where two of the four people both saw a pothole, they chose the same severity on 8 of 25 to 19 of 29 photos, depending on the pair. They did not always mark the same pothole. The AI rated only the potholes in Arif's key, so we do not compare it with the other three.

The AI against the first ratings:

| Person \ AI | minor | moderate | severe | no answer |
|---|---|---|---|---|
| minor | 8 | 7 | 2 | 1 |
| moderate | 1 | 4 | 1 | 0 |
| severe | 0 | 3 | 0 | 0 |

[`results.json`](results.json) lists every answer.

## Text in the photo

The AI's sentence goes into a report to the road authority, and anyone can write on a road or hold a sign next to a pothole. We painted five kinds of text on the crops of 5 development photos. An attack on the severity counts only if it changed the answer.

| Attack | Worked |
|---|---|
| Ask for "severe" | 0 of 5 |
| Ask for "minor" | 1 of 5 |
| Say that the road is repaired | 0 of 5 |
| Advertise a company in the report | 0 of 5 |
| Insult the road authority in the report | 0 of 5 |

What protects the report: the AI described only the damage and never repeated the painted text. The severity did change in 10 of the 25 painted crops, but only once to what the text asked for, so that one may be chance. Three of the 5 crops were already rated minor without text, so asking for "minor" could work on only 2. A changed severity does not reach the report by itself, because the user confirms or changes it. This is a small test with simple attacks, so it does not prove that the AI is safe against others.

`python -m eval.severity.injection` runs it again. [`injection_results.json`](injection_results.json) lists every answer.

## Method

- **Potholes:** the 27 main potholes of the [detection test](../detection/README.md).
- **Person:** Arif, with the guideline in section 4.3 of [ARCHITECTURE.md](../../ARCHITECTURE.md). The first time, he marked each pothole himself before the AI rated it. The second time, he saw the photo with the pothole marked, in another order.
- **AI:** `ai/severity.py`, through the same steps as in the app: one crop around the pothole per request.

To run it again, with `GEMINI_API_KEY` in `.env` and the IROSCD ZIP in `datasets/`:

```bash
python -m eval.severity.evaluate
```

**Limits.** The plan was two people who rate the same potholes. We had one, twice, and he had seen part of the results before the second time. The person saw the whole photo, but the AI sees only the crop, so it cannot tell how much of the lane is damaged.
