"""Build the report for one authority. Owner: Adit.

The report text is Indonesian on purpose: Indonesian officials read it.
The guide is English, like the rest of the app.
"""

import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

CHANNELS_FILE = Path(__file__).with_name("channels.json")
WIB = timezone(timedelta(hours=7))
SEVERITY_ID = {"minor": "ringan", "moderate": "sedang", "severe": "berat"}
MONTHS_ID = (
    "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember"
).split()
DEFAULT_DESCRIPTION = "Terdapat lubang pada permukaan jalan."


def build_report(authority: dict, spots: list[dict]) -> dict:
    """Return {"channel_id": str, "text": str, "guide": list[str]}.

    Each spot has the fields of section 6.2 plus "taken_at" in epoch milliseconds.
    """
    channel_id, channel = pick_channel(authority["id"])
    lines = [
        f"Yth. {authority['name']},",
        f"Saya melaporkan jalan berlubang di {len(spots)} titik:",
        "",
    ]
    for number, spot in enumerate(spots, 1):
        road = spot["road_name"] or "Nama jalan tidak diketahui"
        severity = SEVERITY_ID[spot["severity_final"]]
        lines += [
            f"{number}. {road}, https://maps.google.com/?q={spot['lat']:.5f},{spot['lon']:.5f}",
            f"   Perkiraan keparahan: {severity}, dikonfirmasi pelapor.",
            f"   {spot['description'] or DEFAULT_DESCRIPTION}",
        ]
    lines += [
        "",
        f"Waktu pengambilan: {format_time(min(s['taken_at'] for s in spots))}. Foto terlampir.",
        "Mohon ditindaklanjuti. Terima kasih.",
    ]
    return {"channel_id": channel_id, "text": "\n".join(lines), "guide": channel["guide"]}


def pick_channel(authority_id: str) -> tuple[str, dict]:
    """Use the authority's first verified channel, otherwise the fallback for all areas."""
    config = json.loads(CHANNELS_FILE.read_text(encoding="utf-8"))
    for channel_id in config["authorities"].get(authority_id, []):
        if config["channels"][channel_id]["verified"]:
            return channel_id, config["channels"][channel_id]
    return config["fallback"], config["channels"][config["fallback"]]


def format_time(epoch_ms: int) -> str:
    time = datetime.fromtimestamp(epoch_ms / 1000, WIB)
    return f"{time.day} {MONTHS_ID[time.month - 1]} {time.year}, {time:%H.%M} WIB"
