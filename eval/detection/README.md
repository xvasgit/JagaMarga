# Detection test

Does the app mark the pothole on Indonesian roads that the model was not trained on?

## Result

| Model | Trained on | Main pothole found | Wrong box on a road without a pothole |
|---|---|---|---|
| `yolo11n-v1` | Photos from inside a car | 7 of 27 (26%) | 1 of 13 |
| **`yolo11n-v2`**, used in the app | The same, plus close-up photos | **14 of 27 (52%)** | 3 of 13 |

- **The sample is small.** With 27 potholes, the real share for `yolo11n-v2` lies somewhere between 34% and 69% (95% confidence).
- **Small and distant potholes are the weak point.** Of the 12 potholes that cover less than 1% of the photo, 4 were found. Of the 15 larger ones, 10 were found.
- **The 8 photos without any box all show a pothole that was rated minor.** In the 9 photos rated moderate or severe, the model always marked a real pothole, though in 4 of them not the main one, or only part of it. We saw this afterwards; it is not part of the rule below.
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

**Limits.** One person made the key. Only the main pothole in a photo is checked, so other boxes in the same photo count neither for nor against the model. We looked at the missed potholes before we trained the next model, so later models may score slightly too well here.

## Choosing between models

Models are compared on 107 other IROSCD photos, so the test photos play no part in the choice. These photos are not used for training either. Claude, an AI assistant, made this key by eye without seeing any model's boxes. No person has checked it, so these numbers only serve to compare models.

**Score** = share of potholes found, minus share of photos without a pothole that still got a box.

We wrote this rule down before training `yolo11n-v3`: the app keeps its model and confidence, unless another combination scores at least 0.05 higher. If two new ones are within 0.05 of each other, the faster one wins.

| Model | Confidence | Found | Wrong box | Score |
|---|---|---|---|---|
| `yolo11n-v1` | 0.25 | 4 of 40 | 7 of 67 | 0.00 |
| **`yolo11n-v2`**, used in the app | 0.25 | 33 of 40 | 11 of 67 | 0.66 |
| `yolo11n-v2` | 0.35 | 31 of 40 | 10 of 67 | 0.63 |
| `yolo11n-v2` | 0.45 | 28 of 40 | 7 of 67 | 0.60 |
| `yolo11n-v3` | 0.25 | 29 of 40 | 9 of 67 | 0.59 |
| `yolo11n-v3` | 0.35 | 28 of 40 | 6 of 67 | 0.61 |
| `yolo11n-v3` | 0.45 | 26 of 40 | 5 of 67 | 0.58 |
| `yolo11n-v3-960` | 0.25 | 33 of 40 | 9 of 67 | 0.69 |
| `yolo11n-v3-960` | 0.35 | 32 of 40 | 8 of 67 | 0.68 |
| `yolo11n-v3-960` | 0.45 | 28 of 40 | 8 of 67 | 0.58 |

Neither `yolo11n-v3` (640 px) nor `yolo11n-v3-960` (960 px), both also trained on IROSCD photos, is better by this rule: the best new score is only 0.03 higher, so the app keeps `yolo11n-v2`.

```bash
python -m eval.detection.evaluate dev ai/models/best.onnx runs/yolo11n-v3/weights/best.onnx
```
