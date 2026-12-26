"""Find potholes in one photo with our own YOLO11n model. Owner: Arif."""

from functools import cache
from pathlib import Path

import numpy as np
import onnxruntime
from PIL import Image, ImageOps

MODEL = Path(__file__).parent / "models" / "best.onnx"
CONFIDENCE = 0.25  # chosen on the validation photos, not on the test photos


@cache
def load_model() -> onnxruntime.InferenceSession:
    return onnxruntime.InferenceSession(MODEL, providers=["CPUExecutionProvider"])


def detect(image_path: str) -> list[dict]:
    """Return [{"box": [x, y, w, h], "confidence": 0.82}, ...], or [] if nothing is found.

    Boxes go from 0 to 1, measured from the top left corner of the photo.
    """
    model = load_model()
    model_input = model.get_inputs()[0]
    size = model_input.shape[2]
    with Image.open(image_path) as image:
        # Stretched to a square, not padded, because the training photos were stretched too.
        image = ImageOps.exif_transpose(image).convert("RGB").resize((size, size))
    pixels = np.asarray(image, dtype=np.float32).transpose(2, 0, 1)[None] / 255
    [[rows]] = model.run(None, {model_input.name: pixels})

    potholes = []
    for *corners, confidence, _ in rows.tolist():
        if confidence >= CONFIDENCE:
            # The model may place a corner just outside the photo, which the API rejects.
            left, top, right, bottom = (min(max(value / size, 0.0), 1.0) for value in corners)
            box = [left, top, right - left, bottom - top]
            potholes.append({"box": box, "confidence": confidence})
    return potholes
