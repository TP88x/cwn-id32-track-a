"""Phase `setup` (M1): download Francesco/vehicles-q0x2v (train + validation only) and convert to YOLO format.

    echo setup > ~/hw/PHASE
    python ai/train/prepare_data.py                 # full: 2,634 train + 458 val -> ~/hw/data, ~/hw/results/train
    python ai/train/prepare_data.py --limit 8       # smoke: 8 + 8 images -> ai/train/.smoke/ (never ~/hw/results)

What it does
- Downloads ONLY data/train-*.parquet and data/validation-*.parquet at a pinned revision. The test
  parquet is never requested (problem 01 section 2: split `test` is forbidden).
- Maps objects.category -> car/bus/truck with class-map.json (block B08). Category 0 'vehicles' is
  dropped (ignore list). Any category outside the map stops the run (on_unknown_category = error).
- Writes the original image bytes unchanged, so sha256 in split.json = sha256 of the dataset file (K6).
- Outputs
    <data>/images/{train,val}/<id>.jpg · <data>/labels/{train,val}/<id>.txt · <data>/data.yaml · <data>/index.csv
    <out>/split.json · <out>/DATA-CARD.md · <out>/class-map.json
  id = "<split>_<hf image_id:04d>", e.g. train_0012, val_0364.
"""
from __future__ import annotations

import argparse
import csv
import io
import re
import shutil
import statistics
import sys
from collections import Counter
from pathlib import Path

from common import (
    CLASS_NAMES,
    DATASET,
    DATASET_REVISION,
    DEFAULT_DATA,
    DEFAULT_OUT,
    EXPECTED_IMAGES,
    FORBIDDEN_SPLIT,
    HF_SPLITS,
    HW_HOME,
    SEED,
    SMOKE_DATA,
    SMOKE_OUT,
    TAG,
    check_tag,
    load_class_map,
    log,
    pct_1dp,
    sha256_bytes,
    sha256_file,
    status_of,
    utc_now,
    write_json,
    write_text,
)

DATA_MARKER = ".roadcount-data"  # only directories carrying this marker are ever wiped


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--out", help=f"result dir (default {DEFAULT_OUT}; with --limit: {SMOKE_OUT})")
    ap.add_argument("--data", help=f"YOLO dataset dir (default {DEFAULT_DATA}; with --limit: {SMOKE_DATA})")
    ap.add_argument("--class-map", help="class-map.json or B08 answer .md (default: ai/train/class-map.json, then B08.md)")
    ap.add_argument("--revision", default=DATASET_REVISION, help="HF dataset revision (default: pinned commit)")
    ap.add_argument("--limit", type=int, help="smoke mode: keep only the first N images (by image_id) of each split")
    ap.add_argument("--hf-cache", help="huggingface_hub cache dir (default: HF_HOME / ~/.cache/huggingface)")
    return ap.parse_args()


def warn_phase(expected: str) -> None:
    phase_file = HW_HOME / "PHASE"
    if phase_file.is_file():
        phase = phase_file.read_text().strip()
        if phase != expected:
            log(f"WARNING ~/hw/PHASE is {phase!r}, expected {expected!r} for this step")


def download_parquets(revision: str, cache_dir: str | None) -> dict[str, dict]:
    """Download the train and validation parquet files only. Returns {hf_split: {path, repo_file, sha256, bytes}}."""
    from huggingface_hub import hf_hub_download, list_repo_files

    files = list_repo_files(DATASET, repo_type="dataset", revision=revision)
    out = {}
    for hf_split, _ in HF_SPLITS:
        matches = [f for f in files if re.fullmatch(rf"data/{hf_split}-\d{{5}}-of-\d{{5}}(-[0-9a-f]+)?\.parquet", f)]
        if len(matches) != 1:
            sys.exit(f"[{TAG}] expected exactly one parquet for split {hf_split!r}, found {matches}")
        repo_file = matches[0]
        assert FORBIDDEN_SPLIT not in Path(repo_file).name, repo_file  # never touch the test split
        log(f"download {DATASET}@{revision[:12]} {repo_file}")
        path = Path(hf_hub_download(DATASET, repo_file, repo_type="dataset", revision=revision, cache_dir=cache_dir))
        out[hf_split] = {"path": path, "repo_file": repo_file, "sha256": sha256_file(path), "bytes": path.stat().st_size}
    return out


def prepare_data_dir(data: Path) -> None:
    """Create (or safely reset) the dataset dir. Refuses to wipe a non-empty dir we did not create."""
    if data.exists() and any(data.iterdir()) and not (data / DATA_MARKER).exists():
        sys.exit(f"[{TAG}] {data} is not empty and has no {DATA_MARKER} marker; pass another --data")
    data.mkdir(parents=True, exist_ok=True)
    (data / DATA_MARKER).write_text(f"{TAG} {DATASET}\n")
    for sub in ("images", "labels"):
        for _, short in HF_SPLITS:
            d = data / sub / short
            if d.exists():
                shutil.rmtree(d)
            d.mkdir(parents=True)
        for cache in (data / sub).glob("*.cache"):  # ultralytics label caches from a previous conversion
            cache.unlink()


def convert_split(parquet: Path, hf_split: str, short: str, data: Path, mapping: dict, ignore: set, limit: int | None):
    """Convert one split. Returns (split entries, per-image rows, stats dict)."""
    import pyarrow.parquet as pq
    from PIL import Image

    table = pq.read_table(parquet, columns=["image_id", "image", "width", "height", "objects"])
    image_ids = table.column("image_id").to_pylist()
    if len(set(image_ids)) != len(image_ids):
        sys.exit(f"[{TAG}] duplicate image_id inside split {hf_split}")
    order = sorted(range(len(image_ids)), key=lambda i: image_ids[i])
    if limit is not None:
        order = order[:limit]
    table = table.take(order)

    entries, rows = [], []
    st = {
        "rows_in_parquet": len(image_ids),
        "images": 0,
        "boxes_by_class": Counter(),
        "boxes_by_category": Counter(),
        "ignored_by_category": Counter(),
        "clipped": 0,
        "degenerate_dropped": 0,
        "size_mismatch": 0,
        "sizes": Counter(),
        "formats": Counter(),
    }
    for batch in table.to_batches(max_chunksize=64):
        for row in batch.to_pylist():
            img_bytes = row["image"]["bytes"]
            with Image.open(io.BytesIO(img_bytes)) as im:
                fmt, (w, h) = im.format, im.size
            ext = {"JPEG": ".jpg", "PNG": ".png"}.get(fmt)
            if ext is None:
                sys.exit(f"[{TAG}] {hf_split} image_id={row['image_id']}: unsupported format {fmt}")
            if (w, h) != (row["width"], row["height"]):
                st["size_mismatch"] += 1  # trust the real image size, not the column
            iid = f"{short}_{row['image_id']:04d}"
            objs = row["objects"] or {}
            lines, counts = [], [0, 0, 0]
            for bbox, cat in zip(objs.get("bbox") or [], objs.get("category") or []):
                st["boxes_by_category"][cat] += 1
                if cat in ignore:
                    st["ignored_by_category"][cat] += 1
                    continue
                if cat not in mapping:
                    sys.exit(f"[{TAG}] {iid}: category {cat} not in class map (on_unknown_category=error)")
                cls = mapping[cat]
                x, y, bw, bh = (float(v) for v in bbox)  # COCO [x_min, y_min, width, height] in pixels
                x1, y1, x2, y2 = max(0.0, x), max(0.0, y), min(float(w), x + bw), min(float(h), y + bh)
                if (x1, y1, x2, y2) != (x, y, x + bw, y + bh):
                    st["clipped"] += 1
                if x2 - x1 <= 0 or y2 - y1 <= 0:
                    st["degenerate_dropped"] += 1
                    continue
                cx, cy, nw, nh = (x1 + x2) / 2 / w, (y1 + y2) / 2 / h, (x2 - x1) / w, (y2 - y1) / h
                lines.append(f"{cls} {cx:.6f} {cy:.6f} {nw:.6f} {nh:.6f}")
                counts[cls] += 1
                st["boxes_by_class"][cls] += 1
            (data / "images" / short / f"{iid}{ext}").write_bytes(img_bytes)
            (data / "labels" / short / f"{iid}.txt").write_text("\n".join(lines) + ("\n" if lines else ""))
            digest = sha256_bytes(img_bytes)
            entries.append({"id": iid, "sha256": digest})
            rows.append(
                {
                    "id": iid,
                    "split": short,
                    "hf_image_id": row["image_id"],
                    "hf_file": row["image"].get("path") or "",
                    "sha256": digest,
                    "width": w,
                    "height": h,
                    "car": counts[0],
                    "bus": counts[1],
                    "truck": counts[2],
                    "status": status_of(*counts),
                }
            )
            st["images"] += 1
            st["sizes"][f"{w}x{h}"] += 1
            st["formats"][fmt] += 1
    return entries, rows, st


def fmt_int(n: int) -> str:
    return f"{n:,}"


def data_card(meta: dict, stats: dict, rows: dict, raw_map: dict, dup: dict, smoke: bool) -> str:
    names = raw_map.get("hf_category_names", {})
    L = []
    L.append("# DATA-CARD · RoadCount (โจทย์ 1 · แทร็ก A)")
    L.append("")
    L.append(f"- tag: `{TAG}` · seed: `{SEED}` · สร้างเมื่อ (UTC): `{meta['generated_utc']}`")
    if smoke:
        L.append(f"- **โหมด SMOKE (`--limit {meta['limit']}`)** · ใช้ทดสอบสคริปต์เท่านั้น ไม่ใช่ไฟล์สำหรับส่ง")
    L.append(f"- สร้างโดย `ai/train/prepare_data.py` · class map จาก `{meta['class_map_source']}`")
    L.append("")
    L.append("## 1. แหล่งข้อมูล")
    L.append("")
    L.append(f"- Dataset: [`{DATASET}`](https://huggingface.co/datasets/{DATASET}) · revision `{meta['revision']}` · license: cc (ตาม dataset card)")
    L.append("- ดาวน์โหลดเฉพาะ 2 ไฟล์ด้านล่าง · **split `test` ไม่ถูกดาวน์โหลดและไม่ถูกอ่าน** (ห้ามใช้ตามโจทย์ข้อ 1 หัวข้อ 2)")
    L.append("")
    L.append("| split | ไฟล์ใน repo | bytes | sha256 |")
    L.append("|---|---|---:|---|")
    for hf_split, short in HF_SPLITS:
        p = meta["parquet"][hf_split]
        L.append(f"| `{hf_split}` | `{p['repo_file']}` | {fmt_int(p['bytes'])} | `{p['sha256']}` |")
    L.append("")
    L.append("## 2. การแปลงเฉลย 12 ชนิด → 3 คลาส")
    L.append("")
    L.append("กรอบในคอลัมน์ `objects.bbox` เป็นรูปแบบ COCO `[x, y, w, h]` (พิกเซล) แปลงเป็น YOLO `cls cx cy w h` (0–1)")
    L.append("")
    L.append("| คลาส | เลขคลาสตอนเทรน | เลข `category` (ชื่อใน HF) |")
    L.append("|---|---:|---|")
    for ci, cname in enumerate(CLASS_NAMES):
        cats = sorted(c for c, k in meta["mapping"].items() if k == ci)
        L.append(f"| `{cname}` | {ci} | " + " · ".join(f"{c} ({names.get(str(c), '?')})" for c in cats) + " |")
    for c in sorted(meta["ignore"]):
        L.append(f"| — (ไม่นับ) | — | {c} ({names.get(str(c), '?')}) · ตัดทิ้ง: {raw_map.get('ignore_reason', {}).get(str(c), 'ignore list')} |")
    L.append("")
    L.append("## 3. จำนวนรายการ")
    L.append("")
    L.append("| split | ภาพ | ภาพที่โจทย์กำหนด | ตรง | กรอบ `car` | กรอบ `bus` | กรอบ `truck` | กรอบรวม | ภาพที่ไม่มีรถ | เฉลี่ยคัน/ภาพ | มัธยฐาน | มากสุด |")
    L.append("|---|---:|---:|:---:|---:|---:|---:|---:|---:|---:|---:|---:|")
    for _, short in HF_SPLITS:
        st, rs = stats[short], rows[short]
        per_img = [r["car"] + r["bus"] + r["truck"] for r in rs] or [0]
        bc = st["boxes_by_class"]
        exp = EXPECTED_IMAGES[short]
        ok = "✓" if st["images"] == exp else ("— (smoke)" if smoke else "✗")
        L.append(
            f"| `{short}` | {fmt_int(st['images'])} | {fmt_int(exp)} | {ok} | {fmt_int(bc[0])} | {fmt_int(bc[1])} | {fmt_int(bc[2])} "
            f"| {fmt_int(sum(bc.values()))} | {sum(1 for n in per_img if n == 0) if rs else 0} | {statistics.mean(per_img):.2f} "
            f"| {statistics.median(per_img):g} | {max(per_img)} |"
        )
    L.append("")
    L.append("สัดส่วนกรอบต่อคลาส (% ของกรอบทั้งหมดใน split):")
    L.append("")
    for _, short in HF_SPLITS:
        bc = stats[short]["boxes_by_class"]
        tot = sum(bc.values())
        L.append(f"- `{short}`: " + " · ".join(f"{CLASS_NAMES[i]} {pct_1dp(bc[i], tot)}%" for i in range(3)))
    L.append("")
    L.append("### 3.1 จำนวนกรอบตามเลข `category` ดิบ")
    L.append("")
    cats = sorted({c for _, s in HF_SPLITS for c in stats[s]["boxes_by_category"]} | set(meta["mapping"]) | set(meta["ignore"]))
    L.append("| category | ชื่อใน HF | คลาส | " + " | ".join(f"`{s}`" for _, s in HF_SPLITS) + " |")
    L.append("|---:|---|---|" + "---:|" * len(HF_SPLITS))
    for c in cats:
        cls = CLASS_NAMES[meta["mapping"][c]] if c in meta["mapping"] else "ไม่นับ"
        L.append(f"| {c} | {names.get(str(c), '?')} | {cls} | " + " | ".join(fmt_int(stats[s]["boxes_by_category"][c]) for _, s in HF_SPLITS) + " |")
    L.append("")
    L.append("## 4. การกระจายสถานะจากเฉลย (R1–R3 + G7 · ไม่ใช้ R4)")
    L.append("")
    L.append("ใช้ดูว่า `status_agreement` ของโมเดลเทียบกับการตอบสถานะเดียวทุกภาพได้เท่าไร")
    L.append("")
    L.append("| split | `OK` | `WARN` | `ALERT` | T ≤ 15 | 16 ≤ T ≤ 30 | T ≥ 31 | `truck` ≥ 8 | H > 40% ของ T (T ≥ 1) |")
    L.append("|---|---:|---:|---:|---:|---:|---:|---:|---:|")
    for _, short in HF_SPLITS:
        rs = rows[short]
        n = len(rs)
        sc = Counter(r["status"] for r in rs)
        tot = [r["car"] + r["bus"] + r["truck"] for r in rs]
        heavy = sum(1 for r, t in zip(rs, tot) if t >= 1 and (r["bus"] + r["truck"]) * 100 > 40 * t)

        def cell(k: int) -> str:
            return f"{k} ({pct_1dp(k, n)}%)"

        L.append(
            f"| `{short}` | {cell(sc['OK'])} | {cell(sc['WARN'])} | {cell(sc['ALERT'])} | {cell(sum(t <= 15 for t in tot))} "
            f"| {cell(sum(16 <= t <= 30 for t in tot))} | {cell(sum(t >= 31 for t in tot))} | {cell(sum(r['truck'] >= 8 for r in rs))} | {cell(heavy)} |"
        )
    L.append("")
    L.append("## 5. คุณภาพและการทำความสะอาด")
    L.append("")
    L.append("| split | ขนาดภาพ | รูปแบบไฟล์ | กรอบที่ถูกตัดขอบให้อยู่ในภาพ | กรอบพื้นที่ 0 ที่ตัดทิ้ง | กรอบ category ที่ไม่นับ | ขนาดจริงไม่ตรงคอลัมน์ width/height |")
    L.append("|---|---|---|---:|---:|---:|---:|")
    for _, short in HF_SPLITS:
        st = stats[short]
        sizes = " · ".join(f"{k} × {v}" for k, v in st["sizes"].most_common())
        fmts = " · ".join(f"{k} {v}" for k, v in st["formats"].most_common())
        L.append(
            f"| `{short}` | {sizes} | {fmts} | {st['clipped']} | {st['degenerate_dropped']} | {sum(st['ignored_by_category'].values())} | {st['size_mismatch']} |"
        )
    L.append("")
    L.append(
        f"- ภาพซ้ำ (sha256 เดียวกัน) ภายใน `train`: {dup['train']} · ภายใน `val`: {dup['val']} · "
        f"ข้าม `train` ↔ `val`: {dup['cross']}"
    )
    L.append("- ไม่ได้สุ่มแบ่งข้อมูลใหม่: ใช้ split `train` และ `validation` ของ Dataset ทั้งชุดตามโจทย์ (seed ใช้กับการเทรน)")
    L.append("- ค่าเฉลี่ย 13.9 คัน/ภาพ ในโจทย์ไม่ตรงกับ split ใด (น่าจะรวม split `test`) จึงไม่ใช้เป็นค่าตรวจ")
    L.append("")
    L.append("## 6. ไฟล์ที่สร้าง")
    L.append("")
    L.append(f"- `split.json`: `train` {len(rows['train'])} รายการ · `val` {len(rows['val'])} รายการ ของ `{{id, sha256}}` (sha256 ของไฟล์ภาพตามที่อยู่ใน Dataset ไม่แปลงภาพ)")
    L.append("- `id` = `<split>_<image_id 4 หลัก>` เช่น `train_0012` · `val_0364` (`image_id` ของ HF ไม่ซ้ำภายใน split)")
    L.append("- `class-map.json`: ตารางแปลงที่ใช้จริง (สำเนาจากผลของบล็อก B08)")
    L.append(f"- ชุดข้อมูล YOLO: `{meta['data_dir']}` (`images/{{train,val}}` · `labels/{{train,val}}` · `data.yaml` · `index.csv`) ไม่ commit")
    L.append("")
    return "\n".join(L)


def main() -> None:
    args = parse_args()
    check_tag()
    smoke = args.limit is not None
    if smoke and args.limit < 1:
        sys.exit("--limit must be >= 1")
    out = Path(args.out).expanduser() if args.out else (SMOKE_OUT if smoke else DEFAULT_OUT)
    data = Path(args.data).expanduser() if args.data else (SMOKE_DATA if smoke else DEFAULT_DATA)
    out, data = out.resolve(), data.resolve()
    if not smoke:
        warn_phase("setup")
    log(f"prepare_data mode={'SMOKE limit=' + str(args.limit) if smoke else 'FULL'} out={out} data={data}")

    raw_map, mapping, ignore, cm_path = load_class_map(args.class_map)
    log(f"class map {cm_path}: {len(mapping)} categories -> {CLASS_NAMES}, ignore {sorted(ignore)}")

    parquets = download_parquets(args.revision, args.hf_cache)
    prepare_data_dir(data)

    split_json, rows, stats = {}, {}, {}
    for hf_split, short in HF_SPLITS:
        entries, rs, st = convert_split(parquets[hf_split]["path"], hf_split, short, data, mapping, ignore, args.limit)
        split_json[short], rows[short], stats[short] = entries, rs, st
        bc = st["boxes_by_class"]
        log(f"{hf_split}: {st['images']} images · boxes car={bc[0]} bus={bc[1]} truck={bc[2]} · ignored={sum(st['ignored_by_category'].values())}")

    if not smoke:
        bad = {s: len(split_json[s]) for s in EXPECTED_IMAGES if len(split_json[s]) != EXPECTED_IMAGES[s]}
        if bad:
            sys.exit(f"[{TAG}] image counts {bad} != expected {EXPECTED_IMAGES}; split.json NOT written")

    sha_train = Counter(e["sha256"] for e in split_json["train"])
    sha_val = Counter(e["sha256"] for e in split_json["val"])
    dup = {
        "train": sum(v - 1 for v in sha_train.values() if v > 1),
        "val": sum(v - 1 for v in sha_val.values() if v > 1),
        "cross": len(set(sha_train) & set(sha_val)),
    }
    if dup["cross"]:
        log(f"WARNING {dup['cross']} identical images appear in both train and val")

    # dataset side (not under results/)
    write_text(
        data / "data.yaml",
        f"# {TAG} · {DATASET}@{args.revision} · generated by ai/train/prepare_data.py\n"
        f"path: {data}\ntrain: images/train\nval: images/val\nnc: {len(CLASS_NAMES)}\n"
        "names:\n" + "".join(f"  {i}: {n}\n" for i, n in enumerate(CLASS_NAMES)),
    )
    with open(data / "index.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=["tag", *rows["train"][0].keys()] if rows["train"] else ["tag", "id"])
        w.writeheader()
        for short in ("train", "val"):
            for r in rows[short]:
                w.writerow({"tag": TAG, **r})

    # result side
    meta = {
        "generated_utc": utc_now(),
        "limit": args.limit,
        "revision": args.revision,
        "parquet": parquets,
        "mapping": mapping,
        "ignore": ignore,
        "class_map_source": cm_path,
        "data_dir": data,
    }
    write_json(out / "split.json", {"train": split_json["train"], "val": split_json["val"]})
    write_json(out / "class-map.json", raw_map)
    write_text(out / "DATA-CARD.md", data_card(meta, stats, rows, raw_map, dup, smoke))
    log(f"wrote {out / 'split.json'} (train {len(split_json['train'])} · val {len(split_json['val'])}) · DATA-CARD.md · class-map.json")
    log(f"YOLO dataset ready: {data / 'data.yaml'}")


if __name__ == "__main__":
    main()
