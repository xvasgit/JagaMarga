"""Find potholes in one photo. Owner: Arif."""

from PIL import Image


def detect(image_path: str) -> list[dict]:
    """Return [{"box": [x, y, w, h], "confidence": 0.82}, ...], or [] if nothing is found.

    PLACEHOLDER: always returns the same box, whatever the photo shows. A nearly black
    photo (cover the camera) returns [], so the "mark it yourself" flow can be tried.
    """
    with Image.open(image_path) as image:
        brightest = image.convert("L").getextrema()[1]
    if brightest < 40:
        return []
    return [{"box": [0.41, 0.62, 0.18, 0.09], "confidence": 0.82}]
