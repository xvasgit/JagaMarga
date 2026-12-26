# Detection test

Does the app mark the pothole on Indonesian roads that the model was not trained on?

## Result

| Model | Trained on | Main pothole found | Wrong box on a road without a pothole |
|---|---|---|---|
| `yolo11n-v1` | Photos from inside a car | 7 of 27 (26%) | 1 of 13 |
| **`yolo11n-v2`**, used in the app | The same, plus close-up photos | **14 of 27 (52%)** | 3 of 13 |

- **The sample is small.** With 27 potholes, the real share for `yolo11n-v2` lies somewhere between 34% and 69% (95% confidence).
- **Small and distant potholes are the weak point.** Of the 12 potholes that cover less than 1% of the photo, 4 were found. Of the 15 larger ones, 10 were found.
- **Potholes rated minor are not the only ones missed.** The 8 photos without any box all show a pothole that was first rated minor, but the same person rated 5 of them moderate [the second time](../severity/README.md). We saw this afterwards; it is not part of the rule below.
- **Speed:** 32 ms per photo on a laptop CPU (AMD Ryzen 9 9955HX).

This is why users can always mark a pothole themselves.

[`results.json`](results.json) lists the outcome for every photo.

## Method

- **Photos:** 40 phone photos from [IROSCD](https://data.mendeley.com/datasets/ftcrvjz92c/1) (Haryono et al., Indonesian roads, CC BY 4.0), picked at random: 30 from its "damaged" folder and 10 from "normal". They are shrunk to 960 px wide, like the photos in the app.
- **Key:** Arif marked the main pothole in each photo by eye, before he saw what the model marked. 27 photos have one. The other 13 have none; some of them show only cracks.
- **Found** means that one of the model's boxes covers the marked pothole well: the area they share is at least half of the area they cover together (IoU of 0.5).
- **Fixed in advance:** the model (`yolo11n-v2`), its confidence of 0.25 and the overlap of 0.5 were chosen before anyone looked at these photos.
- **Kept apart:** no test photo was used for training. Training also leaves out photos numbered within 5 of a test photo, because those can show the same street.

To run it again, put the IROSCD ZIP in `datasets/` and run this from the repo root:

```bash
python -m eval.detection.evaluate test
```

**Limits.** One person made the key for the official result. Only the main pothole in a photo is checked, so other boxes in the same photo count neither for nor against the model. We looked at the missed potholes before we trained the next model, so later models may score slightly too well here.

## Three more people

Three other team members marked the same 40 photos on a page that hid the model's boxes. The model, its confidence and the overlap of 0.5 stayed the same. The official result stays the one from Arif's key, whatever came out here.

| Person | Main pothole found | Wrong box | No box at all, although the person saw a pothole | Center of a box inside the mark (by chance) | Typical mark, share of the photo |
|---|---|---|---|---|---|
| Arif | 14 of 27 | 3 of 13 | 8 of 27 | 15 (1.6) | 1.2% |
| A | 0 of 31 | 2 of 9 | 11 of 31 | 16 (10.2) | 12.4% |
| B | 6 of 26 | 4 of 14 | 8 of 26 | 15 (4.4) | 4.5% |
| C | 0 of 31 | 3 of 9 | 12 of 31 | 17 (11.4) | 20.9% |

- **The low numbers for A and C mostly show how they marked, not how the model did.** They drew a wide area around the damage. A box that fits one pothole cannot cover half of such an area. Our page did not ask for a tight box, which was our mistake.
- **For every person, the model gave no box at all on 30% to 39% of the photos with a pothole.** This number does not depend on how the mark was drawn, so it is the clearest sign of what the model misses.
- **The center of a box** is a looser check that we added after we saw these results. "By chance" is the average when every photo gets the model's boxes from another photo. For A and C, wide marks explain most of the hits, so their numbers say little.
- **People do not always agree that there is a pothole.** Two people gave the same answer on 31 to 36 of the 40 photos.

[`raters.json`](raters.json) holds their marks. To run it again:

```bash
python -m eval.detection.raters
```

## Choosing between models

Models are compared on 101 other IROSCD photos, so the test photos play no part in the choice. These photos are not used for training either. Claude, an AI assistant, made this key by eye without seeing any model's boxes. Arif then checked the 40 potholes in it and removed 6 that were not potholes. No person has checked the 67 photos without a pothole, so these numbers only serve to compare models.

**Score** = share of potholes found, minus share of photos without a pothole that still got a box.

We wrote this rule down before training `yolo11n-v3`: the app keeps its model and confidence, unless another combination scores at least 0.05 higher. If two new ones are within 0.05 of each other, the faster one wins.

| Model | Confidence | Found | Wrong box | Score |
|---|---|---|---|---|
| `yolo11n-v1` | 0.25 | 4 of 34 | 7 of 67 | 0.01 |
| **`yolo11n-v2`**, used in the app | 0.25 | 29 of 34 | 11 of 67 | 0.69 |
| `yolo11n-v2` | 0.35 | 27 of 34 | 10 of 67 | 0.64 |
| `yolo11n-v2` | 0.45 | 25 of 34 | 7 of 67 | 0.63 |
| `yolo11n-v3` | 0.25 | 26 of 34 | 9 of 67 | 0.63 |
| `yolo11n-v3` | 0.35 | 25 of 34 | 6 of 67 | 0.65 |
| `yolo11n-v3` | 0.45 | 23 of 34 | 5 of 67 | 0.60 |
| `yolo11n-v3-960` | 0.25 | 29 of 34 | 9 of 67 | 0.72 |
| `yolo11n-v3-960` | 0.35 | 28 of 34 | 8 of 67 | 0.70 |
| `yolo11n-v3-960` | 0.45 | 25 of 34 | 8 of 67 | 0.62 |

Neither `yolo11n-v3` (640 px) nor `yolo11n-v3-960` (960 px), both also trained on IROSCD photos, is better by this rule: the best new score is only 0.03 higher, so the app keeps `yolo11n-v2`. The choice was the same before the 6 photos were removed.

```bash
python -m eval.detection.evaluate dev ai/models/best.onnx runs/yolo11n-v3/weights/best.onnx
```
