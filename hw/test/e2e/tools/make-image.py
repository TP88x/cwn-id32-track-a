#!/usr/bin/env python3
"""Create one test fixture image with Pillow (used by test/e2e/helpers.ts).

usage: make-image.py OUT W H [--format jpeg|png|gif|bmp] [--progressive] [--pad-to BYTES] [--gray 128]
  * JPEG quality 90 · flat gray · --pad-to inserts a COM segment right after SOI so the
    file is exactly BYTES long while SOF still follows (tests G2 boundaries).
"""
import argparse, io, os, struct, sys
from PIL import Image

ap = argparse.ArgumentParser()
ap.add_argument("out"); ap.add_argument("w", type=int); ap.add_argument("h", type=int)
ap.add_argument("--format", default="jpeg", choices=["jpeg", "png", "gif", "bmp"])
ap.add_argument("--progressive", action="store_true")
ap.add_argument("--pad-to", type=int, default=0)
ap.add_argument("--gray", type=int, default=128)
a = ap.parse_args()

img = Image.new("RGB", (a.w, a.h), (a.gray, a.gray, a.gray))
buf = io.BytesIO()
if a.format == "jpeg":
    img.save(buf, "JPEG", quality=90, progressive=a.progressive)
elif a.format == "png":
    img.save(buf, "PNG")
elif a.format == "gif":
    img.convert("P").save(buf, "GIF")
else:
    img.save(buf, "BMP")
data = buf.getvalue()

if a.pad_to:
    if a.format != "jpeg":
        sys.exit("--pad-to only for jpeg")
    need = a.pad_to - len(data)
    segs = []
    while need > 0:
        # one COM segment = 2 (marker) + 2 (len) + payload (len field max 65535 incl. itself)
        if need < 4:
            sys.exit(f"cannot pad by {need} bytes")
        take = min(need, 65537)
        if need - take in (1, 2, 3):
            take -= 4
        payload = take - 4
        segs.append(b"\xff\xfe" + struct.pack(">H", payload + 2) + b"\x00" * payload)
        need -= take
    data = data[:2] + b"".join(segs) + data[2:]
    assert len(data) == a.pad_to, (len(data), a.pad_to)

os.makedirs(os.path.dirname(os.path.abspath(a.out)), exist_ok=True)
with open(a.out, "wb") as f:
    f.write(data)
print(f"{a.out} {a.w}x{a.h} {len(data)}B")
