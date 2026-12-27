# Field test

Does a real pothole on the road become a report that is ready to send?

## Result

| Pothole | Mode | Marked by the AI | Location | Authority | Report page reached |
|---|---|---|---|---|---|
| Jalan Raya Kebayoran Lama, Jakarta Selatan | Photo and video | Yes | Accurate | Dinas Bina Marga DKI Jakarta, correct | Yes |
| Jalan Rawa Simprug IV, Jakarta Selatan | Photo and video | Yes | Accurate | Dinas Bina Marga DKI Jakarta, correct | Yes |

- **2 of 2 potholes became a report, in both modes.** The tester did not have to mark a pothole by hand.
- **Video:** the app showed one spot for each recorded pothole, so none was counted twice.
- **Severity:** the AI suggested a severity every time, and the tester accepted it.
- **Problems:** none.

[`results.json`](results.json) lists the outcome for each pothole.

## Screenshots

From another run at Jalan Rawa Simprug IV, later on the same day. Not part of the result above.

**1. Record the road**

![Record](image/01-capture.jpeg)

**2. The AI marks the damage** (the box at the top right is wrong: it shows the edge of the road)

![Detect](image/02-detection.jpeg)

**3. The app finds the authority**

![Authority](image/03-authority.jpeg)

**4. The user picks a channel**

![Report](image/04-report.jpeg)


## Method

- **When and who:** Razqa, on 27 December 2026.
- **Phone:** Android with Chrome.
- **Steps:** at each pothole, the tester went from capture to the report page, once in photo mode and once in video mode.
- **Checked by the tester:** whether the AI marked the pothole, whether the location was right, and whether the authority was right. Both roads are on the list of roads managed by DKI Jakarta (Kepgub DKI 312/2022, see the [authority test](../authority/README.md)).

**Limits.** The plan was 10 to 20 potholes in Jakarta Selatan and Gunung Putri, on Android and iPhone. We tested only 2, both in Jakarta Selatan, on Android with Chrome. Nothing was tested in the field on an iPhone, in Gunung Putri, or on a toll, national or provincial road in West Java. Two potholes are too few to give a success rate, and the [detection test](../detection/README.md) shows that the AI does miss potholes. The tester judged the location by eye and saw the AI's suggestions before accepting them. The severity levels and the location error in metres were not written down. No report was sent to an authority during the test, so sending is not covered.
