"""Build the report for one authority. Owner: Adit.

The report text is Indonesian on purpose: Indonesian officials read it.
The guide is English, like the rest of the app.
"""

import json
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import quote

from authority import road_names

CHANNELS_FILE = Path(__file__).with_name("channels.json")
WIB = timezone(timedelta(hours=7))
SEVERITY_ID = {"minor": "ringan", "moderate": "sedang", "severe": "berat"}
MONTHS_ID = (
    "Januari Februari Maret April Mei Juni Juli Agustus September Oktober November Desember"
).split()
DEFAULT_DESCRIPTION = "Terdapat kerusakan pada permukaan jalan."


def build_report(authority: dict, spots: list[dict]) -> dict:
    """Return {"channel_id": str, "text": str, "guide": list[str]}.

    Each spot has the fields of section 6.2 plus "taken_at" in epoch milliseconds.
    """
    channel_id, channel = channels_for(authority["id"])[0]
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


def channels_for(authority_id: str) -> list[tuple[str, dict]]:
    """All channels the user can choose from, best one first.

    First the verified channels of this authority, then the fallback. SP4N-LAPOR only reaches
    the government, so housing estates have their own fallback.
    """
    config = _config()
    ids = config["authorities"].get(authority_id, [])
    verified = [channel_id for channel_id in ids if config["channels"][channel_id]["verified"]]
    is_estate = authority_id.startswith("estate_")
    fallback = config["estate_fallback" if is_estate else "fallback"]
    return [(i, config["channels"][i]) for i in dict.fromkeys([*verified, fallback])]


def build_menu(authority_id: str, text: str, spots: list[dict]) -> list[dict]:
    """The "channels" of a report: how to open each one and what to copy into its form.

    May ask OpenStreetMap for the village name, so do not call it inside a transaction.
    """
    forms = {"sp4n_lapor": _lapor_fields, "teman_jabar": _teman_jabar_fields}
    menu = []
    for channel_id, channel in channels_for(authority_id):
        form = forms.get(channel_id)
        menu.append(
            {
                "id": channel_id,
                "name": channel["name"],
                "type": channel["type"],
                "url": _url(channel, text),
                "guide": channel["guide"],
                "fields": form(authority_id, text, spots) if form else [],
            }
        )
    return menu


def _config() -> dict:
    return json.loads(CHANNELS_FILE.read_text(encoding="utf-8"))


def _url(channel: dict, text: str) -> str | None:
    contact = channel["contact"]
    if channel["type"] == "whatsapp":
        number = re.sub(r"^0", "62", re.sub(r"\D", "", contact))
        return f"https://wa.me/{number}?text={quote(text)}"
    return contact if contact and contact.startswith("https://") else None


def _field(label: str, value: str, note: str | None = None) -> dict:
    return {"label": label, "value": value, "note": note}


def _lapor_fields(authority_id: str, text: str, spots: list[dict]) -> list[dict]:
    """The form on lapor.go.id, in the same order. Labels as seen on 26 December 2026."""
    village, within = road_names.village(spots[0]["lat"], spots[0]["lon"])
    first_day = datetime.fromtimestamp(min(s["taken_at"] for s in spots) / 1000, WIB)
    fields = [
        _field("Judul Laporan", _title(spots, village)),
        _field("Isi Laporan", text),
        _field("Tanggal Kejadian", f"{first_day:%d-%m-%Y}", "Choose this date."),
    ]
    if village:
        note = f"Search, then choose the one in {within}." if within else "Search, then choose it."
        if len(spots) > 1:
            note += " This is the first spot. The report text lists them all."
        fields.append(_field("Lokasi Kejadian", village, note))
    institution = _config()["lapor_institutions"].get(authority_id)
    note = "Search, then choose it. Optional."
    if authority_id == "unsupported":
        institution = road_names.region(spots[0]["lat"], spots[0]["lon"])
        note = (
            "Only a suggestion: we do not know who manages this road. It can also belong to the "
            "province or the ministry. Search, then choose the city (Kota) or regency "
            "(Kabupaten), or leave it empty."
        )
    if institution:
        fields.append(_field("Instansi Tujuan", institution, note))
    path = "Pekerjaan Umum dan Penataan Ruang > Infrastruktur Jalan > Jalan Berlubang"
    note = f"Choose {path}. If you cannot find it, search Infrastruktur."
    return [*fields, _field("Kategori Laporan", "Jalan Berlubang", note)]


def _teman_jabar_fields(_: str, text: str, spots: list[dict]) -> list[dict]:
    """The form on temanjabar.jabarprov.go.id. Labels as seen on 26 December 2026."""
    spot = spots[0]
    village, within = road_names.village(spot["lat"], spot["lon"])
    address = ", ".join(filter(None, [spot["road_name"], village, within]))
    check = "The pin sets this. Use it to check that the pin is in the right place."
    fields = [
        _field("Latitude", f"{spot['lat']:.5f}", check),
        _field("Longitude", f"{spot['lon']:.5f}", check),
    ]
    if address:
        fields.append(_field("Alamat Lokasi", address))
    return [*fields, _field("Keterangan", text)]


def _title(spots: list[dict], village: str | None) -> str:
    roads = {spot["road_name"] for spot in spots}
    road = roads.pop() if len(roads) == 1 else None
    count = f"{len(spots)} titik jalan" if len(spots) > 1 else "Jalan"
    place = road or village
    return f"{count} berlubang di {place}" if place else f"{count} berlubang"


def format_time(epoch_ms: int) -> str:
    time = datetime.fromtimestamp(epoch_ms / 1000, WIB)
    return f"{time.day} {MONTHS_ID[time.month - 1]} {time.year}, {time:%H.%M} WIB"
