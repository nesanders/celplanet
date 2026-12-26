"""Packs the world's bigger runways into public/globe/runways.bin, for the planes (src/geo/aero.ts).

  curl -O https://davidmegginson.github.io/ourairports-data/airports.csv
  curl -O https://davidmegginson.github.io/ourairports-data/runways.csv
  python3 tools/build_airports.py airports.csv runways.csv

Source: OurAirports (public domain). Kept: every open runway of 1000 m or more, with both ends
surveyed, at a large or medium airport, or a small one with scheduled flights.
Each record is 22 bytes, little-endian: lat, lon of one end and then the other (int32, 1e-6 deg),
the metres either threshold is set in from its end (2 x uint16), width in metres (uint8), and a
byte of flags (1 large airport, 2 scheduled flights, 4 not paved). Sorted by latitude.
"""
import csv
import re
import struct
import sys
from pathlib import Path

airports = {a["id"]: a for a in csv.DictReader(open(sys.argv[1], encoding="utf-8"))}
num = lambda v: float(v) if v else 0.0
out = []
for r in csv.DictReader(open(sys.argv[2], encoding="utf-8")):
    a = airports.get(r["airport_ref"])
    if not a or r["closed"] == "1" or a["type"] not in ("large_airport", "medium_airport", "small_airport"):
        continue
    if a["type"] == "small_airport" and a["scheduled_service"] != "yes":
        continue
    if not (r["le_latitude_deg"] and r["he_latitude_deg"] and r["le_longitude_deg"] and r["he_longitude_deg"]):
        continue
    ends = [float(r[k]) for k in ("le_latitude_deg", "le_longitude_deg", "he_latitude_deg", "he_longitude_deg")]
    # (a slip in the source: ends that aren't about as far apart as the runway is long)
    from math import cos, hypot, radians
    metres = hypot((ends[2] - ends[0]) * 111320, (ends[3] - ends[1]) * 111320 * cos(radians(ends[0])))
    length = num(r["length_ft"]) * 0.3048
    if metres < 1000 or metres > 6000 or (length and abs(metres - length) > max(250, length * 0.15)):
        continue
    soft = not re.search(r"asp|con|pem|bit|tar|pav|mac", r["surface"], re.I)
    flags = (a["type"] == "large_airport") | (a["scheduled_service"] == "yes") << 1 | soft << 2
    width = round(num(r["width_ft"]) * 0.3048) or 45
    disp = [min(1500, round(num(r[k]) * 0.3048)) for k in ("le_displaced_threshold_ft", "he_displaced_threshold_ft")]
    out.append(struct.pack("<4i2H2B", *(round(v * 1e6) for v in ends), *disp, max(15, min(90, width)), flags))
out.sort(key=lambda b: struct.unpack_from("<i", b)[0])
Path(__file__).resolve().parent.parent.joinpath("public/globe/runways.bin").write_bytes(b"".join(out))
print(len(out), "runways,", sum(map(len, out)) // 1024, "KB")
