"""Run the photo flow against a running server.

    python scripts/smoke_test.py [http://127.0.0.1:8000] [photo.jpg]

Without a photo it sends a plain grey one, on which the AI finds nothing. It then marks a
pothole by hand, like a user would.

It leaves one confirmed test spot on that server's public map, so use a local server.
Nothing is sent to any authority.
"""

import io
import sys
import time
from pathlib import Path

import httpx
from PIL import Image


def main(base_url: str, photo_file: str | None = None) -> None:
    now = int(time.time() * 1000)
    if photo_file:
        photo = Path(photo_file).read_bytes()
    else:
        buffer = io.BytesIO()
        Image.new("RGB", (960, 720), "gray").save(buffer, "JPEG")
        photo = buffer.getvalue()

    with httpx.Client(base_url=base_url, timeout=30) as client:

        def call(method: str, path: str, **kwargs):
            response = client.request(method, path, **kwargs)
            print(f"{response.status_code} {method} {path}")
            response.raise_for_status()
            return response

        trip = call("POST", "/api/trips", json={"mode": "photo"}).json()
        client.headers["X-Trip-Token"] = trip["token"]
        url = f"/api/trips/{trip['trip_id']}"

        files = [("photos", ("photo.jpg", photo, "image/jpeg"))]
        call("POST", f"{url}/photos", files=files, data={"taken_at": [now]})
        track = [{"t": now, "lat": -6.39648, "lon": 106.93845, "accuracy_m": 9}]
        call("POST", f"{url}/analyze", json={"track": track})

        for _ in range(60):
            result = call("GET", url).json()
            if result["status"] != "analyzing":
                break
            time.sleep(0.5)
        if result["status"] != "ready":
            sys.exit(f"Analysis ended as: {result['status']}")

        print(f"   the AI found {len(result['spots'])} spot(s)")
        if result["spots"]:
            spot = result["spots"][0]
        else:
            body = {
                "photo_id": result["photos"][0]["id"],
                "box": [0.4, 0.5, 0.2, 0.2],
                "severity_final": "moderate",
            }
            spot = call("POST", f"{url}/spots", json=body).json()
        while spot["authority"]["question"]:
            print("   question:", spot["authority"]["question"]["text"], "-> yes")
            spot = call("PATCH", f"/api/spots/{spot['id']}", json={"answer": "yes"}).json()
        # Sent with a severity, so this also works without a Gemini key.
        confirmed = {"status": "confirmed", "severity_final": "moderate"}
        call("PATCH", f"/api/spots/{spot['id']}", json=confirmed)

        report = call("POST", f"{url}/reports").json()[0]
        call("PATCH", f"/api/reports/{report['id']}", json={"status": "sent", "ticket": "TEST"})
        call("GET", f"/api/photos/{spot['photo_id']}")
        on_map = [item["id"] for item in call("GET", "/api/map").json()]
        if spot["id"] not in on_map:
            sys.exit("The confirmed spot is missing from the map")

    print(f"\n{report['text']}\n\nSmoke test passed.")


if __name__ == "__main__":
    main(*(sys.argv[1:3] or ["http://127.0.0.1:8000"]))
