"""Phase `train` (M2): fine-tune yolo11s.pt on car / bus / truck, then pick checkpoint + conf_threshold on validation.

    echo train > ~/hw/PHASE
    python ai/train/train.py                      # GPU 0 (track A default) · results -> ~/hw/results/train
    python ai/train/train.py --gpus 2             # DDP on GPU 0,1 (record gpus=2 in train-config.json)
    python ai/train/train.py --smoke              # CPU · 1 epoch · 8 images · results -> ai/train/.smoke/ (run prepare_data.py --limit 8 first)

Inputs   <data>/data.yaml from prepare_data.py (default ~/hw/data/vehicles-q0x2v)
Outputs  (--out, default ~/hw/results/train, written while the run is going)
    train-config.json   README "รูปแบบของไฟล์ผล" keys + extras (optimizer, iou, max_det, selection ...)
    train-log.csv       tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb      one row per optimizer step
    val-log.csv         tag,ts_utc,epoch,step,val_loss,val_metric           one row per epoch (val_metric = mAP50)
    conf-sweep.csv      tag,ts_utc,checkpoint,conf,status_agreement,wape_car,wape_bus,wape_truck,matches,n
    curves.png          loss per step / per epoch · val mAP50 · validation status_agreement vs conf
    model-card.json     tag · base_model · train_seconds · best_epoch · files[{name, sha256, bytes}] + extras
    weights/best.pt     the selected checkpoint (Release asset)
Ultralytics run dirs (last.pt, epoch plots) go to --runs-dir (default ~/hw/runs), not under results/.

Rules followed
- seed = SEED (1980126940) for python / numpy / torch / ultralytics (seed=, deterministic=True).
- The whole script stops itself before --budget-min (55) minutes: after every epoch the epoch plan is
  shrunk so training ends --reserve-min before the budget (room for checkpoint/threshold selection);
  a hard stop between batches backs it up. ultralytics `time=` is not used.
- Checkpoint and conf_threshold are chosen on the validation split only: best.pt (ultralytics, max
  mAP50-95 on val) vs last.pt, conf in [0.10, 0.90] step 0.01, maximising status_agreement
  (problem 01 section 6, R1-R3 + G7) then lowest total absolute count error, then the lower conf.
"""
from __future__ import annotations

import argparse
import csv
import json
import os
import platform
import shutil
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

from common import (
    CLASS_NAMES,
    DATASET,
    DATASET_REVISION,
    DEFAULT_DATA,
    DEFAULT_OUT,
    DEFAULT_RUNS,
    HW_HOME,
    SEED,
    SMOKE_DATA,
    SMOKE_OUT,
    SMOKE_ROOT,
    SMOKE_RUNS,
    TAG,
    check_tag,
    log,
    pct_1dp,
    seed_everything,
    sha256_file,
    status_of,
    utc_now,
    write_json,
)

BASE_MODEL = "yolo11s.pt"
PREDICT_IOU = 0.7  # ultralytics predict default; serving must use the same NMS settings
PREDICT_MAX_DET = 300
IMG_EXTS = {".jpg", ".jpeg", ".png"}


def parse_args() -> argparse.Namespace:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--smoke", action="store_true", help="CPU · 1 epoch · 8 images · results under ai/train/.smoke/")
    ap.add_argument("--data", help=f"dataset dir with data.yaml (default {DEFAULT_DATA}; smoke: {SMOKE_DATA})")
    ap.add_argument("--out", help=f"result dir (default {DEFAULT_OUT}; smoke: {SMOKE_OUT})")
    ap.add_argument("--runs-dir", help=f"ultralytics project dir (default {DEFAULT_RUNS}; smoke: {SMOKE_RUNS})")
    ap.add_argument("--model", help=f"base weights (default ~/hw/models/{BASE_MODEL}; smoke: ai/train/.smoke/models/; auto-downloaded)")
    ap.add_argument("--gpus", type=int, choices=(1, 2), default=1, help="1 = GPU 0 · 2 = DDP on GPU 0,1")
    ap.add_argument("--device", help="override device (e.g. cpu, 0, 0,1); default from --gpus / --smoke")
    ap.add_argument("--epochs", type=int, default=40, help="planned epochs (shrunk automatically to fit the budget)")
    ap.add_argument("--imgsz", type=int, default=640)
    ap.add_argument("--batch", type=int, default=32, help="total batch size (split across GPUs in DDP)")
    ap.add_argument("--nbs", type=int, default=64, help="nominal batch size for gradient accumulation")
    ap.add_argument("--workers", type=int, default=8)
    ap.add_argument("--optimizer", default="auto", help="ultralytics optimizer (auto -> AdamW lr 0.001429 for 3 classes)")
    ap.add_argument("--lr0", type=float, help="initial lr (ignored by optimizer=auto)")
    ap.add_argument("--patience", type=int, default=100)
    ap.add_argument("--close-mosaic", type=int, default=10)
    ap.add_argument("--cache", choices=("false", "ram", "disk"), default="false", help="image cache (ram is not deterministic)")
    ap.add_argument("--plots", action="store_true", help="let ultralytics write its own plots into the run dir")
    ap.add_argument("--max-images", type=int, help="use only the first N images of train and of val")
    ap.add_argument("--budget-min", type=float, default=55.0, help="hard wall-clock budget for the whole script")
    ap.add_argument("--reserve-min", type=float, default=5.0, help="minutes kept for final val + selection + files")
    ap.add_argument("--conf-grid", default="0.10,0.90,0.01", help="min,max,step of the conf_threshold sweep")
    ap.add_argument("--name", default="roadcount-yolo11s", help="ultralytics run name prefix")
    args = ap.parse_args()
    if args.smoke:
        args.device = args.device or "cpu"
        args.epochs = 1
        args.max_images = args.max_images or 8
        args.batch, args.nbs = 4, 4  # 2 optimizer steps on 8 images so per-step logging is exercised
        args.workers = 0
        args.budget_min, args.reserve_min = min(args.budget_min, 20.0), 3.0
    return args


def resolve_paths(args) -> tuple[Path, Path, Path]:
    data = Path(args.data).expanduser() if args.data else (SMOKE_DATA if args.smoke else DEFAULT_DATA)
    out = Path(args.out).expanduser() if args.out else (SMOKE_OUT if args.smoke else DEFAULT_OUT)
    runs = Path(args.runs_dir).expanduser() if args.runs_dir else (SMOKE_RUNS if args.smoke else DEFAULT_RUNS)
    return data.resolve(), out.resolve(), runs.resolve()


def list_images(folder: Path) -> list[Path]:
    return sorted(p for p in folder.iterdir() if p.suffix.lower() in IMG_EXTS)


def read_counts(label_file: Path) -> list[int]:
    counts = [0] * len(CLASS_NAMES)
    if label_file.exists():
        for line in label_file.read_text().splitlines():
            if line.strip():
                counts[int(line.split()[0])] += 1
    return counts


def build_data_yaml(data: Path, run_dir: Path, max_images: int | None) -> tuple[Path, list[Path], list[Path]]:
    """data.yaml for ultralytics. With max_images, train/val become text lists of the first N images."""
    import yaml

    src = yaml.safe_load((data / "data.yaml").read_text())
    names = src["names"]
    names = [names[i] for i in sorted(names)] if isinstance(names, dict) else list(names)
    if names != CLASS_NAMES:
        sys.exit(f"[{TAG}] {data / 'data.yaml'} names {names} != {CLASS_NAMES}")
    train_imgs, val_imgs = list_images(data / "images" / "train"), list_images(data / "images" / "val")
    if max_images:
        train_imgs, val_imgs = train_imgs[:max_images], val_imgs[:max_images]
    if not train_imgs or not val_imgs:
        sys.exit(f"[{TAG}] no images under {data}/images/{{train,val}}; run prepare_data.py first")
    run_dir.mkdir(parents=True, exist_ok=True)
    cfg = {"path": str(data), "names": dict(enumerate(CLASS_NAMES))}
    if max_images:
        for split, imgs in (("train", train_imgs), ("val", val_imgs)):
            lst = run_dir / f"{split}-list.txt"
            lst.write_text("".join(f"{p}\n" for p in imgs))
            cfg[split] = str(lst)
    else:
        cfg["train"], cfg["val"] = "images/train", "images/val"
    path = run_dir / "data.yaml"
    path.write_text(yaml.safe_dump(cfg, sort_keys=False))
    return path, train_imgs, val_imgs


# ---------------------------------------------------------------------------------------------- selection
def predict_boxes(weights: Path, images: list[Path], imgsz: int, device: str, conf_min: float) -> list[list[tuple[int, float]]]:
    """[(cls, conf), ...] per image for every box with conf >= conf_min (one predict pass per checkpoint)."""
    from ultralytics import YOLO

    model = YOLO(str(weights))
    out = []
    for i in range(0, len(images), 64):
        chunk = [str(p) for p in images[i : i + 64]]
        for r in model.predict(chunk, imgsz=imgsz, conf=conf_min, iou=PREDICT_IOU, max_det=PREDICT_MAX_DET,
                               device=device, batch=16, verbose=False, stream=True):
            cls = r.boxes.cls.int().tolist() if r.boxes is not None else []
            conf = r.boxes.conf.float().tolist() if r.boxes is not None else []
            out.append(list(zip(cls, conf)))
    return out


def sweep(boxes: list[list[tuple[int, float]]], gt: list[list[int]], grid: list[float]) -> list[dict]:
    """status_agreement and WAPE per class (problem 01 section 6) for every conf in grid."""
    n = len(gt)
    gt_status = [status_of(*g) for g in gt]
    gt_sum = [sum(g[c] for g in gt) for c in range(3)]
    rows = []
    for t in grid:
        matches, abs_err = 0, [0, 0, 0]
        for img_boxes, g, gs in zip(boxes, gt, gt_status):
            counts = [0, 0, 0]
            for cls, conf in img_boxes:
                if conf >= t:
                    counts[cls] += 1
            matches += status_of(*counts) == gs
            for c in range(3):
                abs_err[c] += abs(counts[c] - g[c])
        rows.append(
            {
                "conf": t,
                "matches": matches,
                "n": n,
                "status_agreement": pct_1dp(matches, n),
                "wape_car": pct_1dp(abs_err[0], gt_sum[0]),
                "wape_bus": pct_1dp(abs_err[1], gt_sum[1]),
                "wape_truck": pct_1dp(abs_err[2], gt_sum[2]),
                "abs_err_total": sum(abs_err),
            }
        )
    return rows


def pick(rows: list[dict]) -> dict:
    return min(rows, key=lambda r: (-r["matches"], r["abs_err_total"], r["conf"]))


def conf_grid(spec: str) -> list[float]:
    lo, hi, step = (float(x) for x in spec.split(","))
    n = int(round((hi - lo) / step))
    return [round(lo + i * step, 4) for i in range(n + 1)]


# ---------------------------------------------------------------------------------------------- curves.png
def plot_curves(out: Path, sweep_rows: dict[str, list[dict]], chosen: dict) -> None:
    import matplotlib

    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    from matplotlib.ticker import MaxNLocator

    def read_csv(name):
        with open(out / name, newline="", encoding="utf-8") as f:
            return list(csv.DictReader(f))

    tl, vl = read_csv("train-log.csv"), read_csv("val-log.csv")
    surface, ink, ink2, grid = "#ffffff", "#191919", "#666666", "#e6e6e6"
    s1, s2 = "#257de0", "#f47230"  # categorical slots 1-2 (dataviz reference palette, validated pair)
    plt.rcParams.update({"font.size": 9, "axes.edgecolor": grid, "axes.labelcolor": ink2, "xtick.color": ink2,
                         "ytick.color": ink2, "text.color": ink, "axes.titlecolor": ink, "axes.titlesize": 10})
    fig, axes = plt.subplots(1, 3, figsize=(15, 4.2), dpi=110, facecolor=surface)
    for ax in axes[:2]:  # step / epoch axes are integers; the conf axis is not
        ax.xaxis.set_major_locator(MaxNLocator(integer=True))
    for ax in axes:
        ax.set_facecolor(surface)
        ax.grid(True, color=grid, linewidth=1, linestyle="-")
        ax.set_axisbelow(True)
        for side in ("top", "right"):
            ax.spines[side].set_visible(False)

    ax = axes[0]
    steps = [int(r["step"]) for r in tl]
    loss = [float(r["train_loss"]) for r in tl]
    if steps:
        k = max(1, len(loss) // 50)
        smooth = [sum(loss[max(0, i - k + 1) : i + 1]) / len(loss[max(0, i - k + 1) : i + 1]) for i in range(len(loss))]
        ax.plot(steps, loss, color=s1, alpha=0.25, linewidth=1)
        ax.plot(steps, smooth, color=s1, linewidth=2, solid_capstyle="round", label="train loss (per step" + (f", mean of {k}" if k > 1 else "") + ")")
    dots = dict(marker="o", markersize=7, markeredgecolor=surface, markeredgewidth=2) if len(vl) <= 15 else {}
    if vl:
        ax.plot([int(r["step"]) for r in vl], [float(r["val_loss"]) for r in vl], color=s2, linewidth=2,
                label="val loss (per epoch)", **dots)
    ax.set_title("Loss (box + cls + dfl)", loc="left")
    ax.set_xlabel("optimizer step")
    if steps and max(steps) <= 12:
        ax.set_xlim(0.5, max(steps) + 0.5)
        ax.set_xticks(range(1, max(steps) + 1))
    ax.legend(frameon=False, fontsize=8)

    ax = axes[1]
    ep = [int(r["epoch"]) for r in vl if r["val_metric"]]
    mp = [float(r["val_metric"]) for r in vl if r["val_metric"]]
    ax.plot(ep, mp, color=s1, linewidth=2, **dots)
    if mp:
        ax.annotate(f"{mp[-1]:.3f}", (ep[-1], mp[-1]), textcoords="offset points", xytext=(6, 0), va="center", color=ink)
    ax.set_title("Validation mAP50 per epoch", loc="left")
    ax.set_xlabel("epoch")
    ax.set_ylim(0, 1)
    if ep and max(ep) <= 12:
        ax.set_xlim(0.5, max(ep) + 0.5)
        ax.set_xticks(range(1, max(ep) + 1))

    ax = axes[2]
    for (name, rows), color, z in zip(sweep_rows.items(), (s1, s2), (3, 2)):  # best.pt drawn on top
        ax.plot([r["conf"] for r in rows], [r["status_agreement"] for r in rows], color=color, linewidth=2, label=name, zorder=z)
    ax.axvline(chosen["conf"], color=ink2, linewidth=1.5, linestyle=(0, (6, 4)))
    right = chosen["conf"] > 0.5  # keep the label inside the panel
    ax.annotate(f"conf_threshold {chosen['conf']:.2f} · {chosen['status_agreement']:.1f}% ({chosen['checkpoint']})",
                (chosen["conf"], 4), textcoords="offset points", xytext=(-5 if right else 5, 0),
                ha="right" if right else "left", color=ink2, fontsize=8)
    ax.set_title("Validation status_agreement vs conf", loc="left")
    ax.set_xlabel("conf_threshold")
    ax.set_ylabel("%")
    ax.set_ylim(0, 100)
    if len(sweep_rows) > 1:
        ax.legend(frameon=False, fontsize=8, loc="lower left")

    fig.suptitle(f"{TAG} · {BASE_MODEL} fine-tune · car / bus / truck", x=0.01, ha="left", fontsize=11, color=ink)
    fig.tight_layout()
    tmp = out / "curves.png.tmp.png"
    fig.savefig(tmp, facecolor=surface)
    plt.close(fig)
    os.replace(tmp, out / "curves.png")


# ---------------------------------------------------------------------------------------------- main
def main() -> None:
    t0 = time.time()
    args = parse_args()
    check_tag()
    deadline = t0 + args.budget_min * 60
    train_deadline = deadline - args.reserve_min * 60
    data, out, runs = resolve_paths(args)
    if not (data / "data.yaml").is_file():
        hint = "python ai/train/prepare_data.py --limit 8" if args.smoke else "python ai/train/prepare_data.py"
        sys.exit(f"[{TAG}] {data / 'data.yaml'} not found; run `{hint}` first (or pass --data)")
    if not args.smoke and (HW_HOME / "PHASE").is_file() and (HW_HOME / "PHASE").read_text().strip() != "train":
        log(f"WARNING ~/hw/PHASE is {(HW_HOME / 'PHASE').read_text().strip()!r}, expected 'train' (K5: logs must fall inside the train phase)")

    os.environ.setdefault("CUBLAS_WORKSPACE_CONFIG", ":4096:8")  # deterministic cuBLAS
    seed_everything(SEED)
    import torch
    import ultralytics
    from ultralytics import YOLO

    device = args.device or ("0" if args.gpus == 1 else "0,1")
    gpus = 0 if device == "cpu" else len(device.split(","))
    if gpus and (not torch.cuda.is_available() or torch.cuda.device_count() < gpus):
        sys.exit(f"[{TAG}] device={device} needs {gpus} CUDA GPU(s), found "
                 f"{torch.cuda.device_count() if torch.cuda.is_available() else 0} (use --smoke or --device cpu)")
    if gpus > 1:
        # DDP workers rebuild sys.path from this process; make sure ai/train (common, train_callbacks) is on it
        here = str(Path(__file__).resolve().parent)
        os.environ["PYTHONPATH"] = os.pathsep.join([here, *filter(None, [os.environ.get("PYTHONPATH")])])

    base_weights = Path(args.model).expanduser() if args.model else (SMOKE_ROOT if args.smoke else HW_HOME) / "models" / BASE_MODEL
    if base_weights.name != BASE_MODEL:
        log(f"WARNING base weights {base_weights.name} is not {BASE_MODEL} (problem 01 section 3)")
    base_weights.parent.mkdir(parents=True, exist_ok=True)
    run_name = f"{args.name}-{datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%SZ')}" + ("-smoke" if args.smoke else "")
    run_dir = runs / run_name
    data_yaml, train_imgs, val_imgs = build_data_yaml(data, run_dir, args.max_images)
    out.mkdir(parents=True, exist_ok=True)
    (out / "weights").mkdir(exist_ok=True)

    from train_callbacks import RunLogger, init_logs

    config_path = out / "train-config.json"
    started = utc_now()
    config = {
        "tag": TAG,
        "base_model": BASE_MODEL,
        "method": "finetune",
        "seed": SEED,
        "epochs": args.epochs,
        "epochs_planned": args.epochs,
        "batch_size": args.batch,
        "learning_rate": args.lr0,
        "optimizer": args.optimizer,
        "image_size": args.imgsz,
        "gpus": max(gpus, 1) if gpus else 0,
        "device": device,
        "conf_threshold": None,
        "selected_checkpoint": None,
        "classes": CLASS_NAMES,
        "dataset": {"name": DATASET, "revision": DATASET_REVISION, "train": "train", "val": "validation",
                    "train_images": len(train_imgs), "val_images": len(val_imgs)},
        "predict": {"iou": PREDICT_IOU, "max_det": PREDICT_MAX_DET, "agnostic_nms": False},
        "nbs": args.nbs,
        "workers": args.workers,
        "patience": args.patience,
        "close_mosaic": args.close_mosaic,
        "cache": args.cache,
        "deterministic": True,
        "amp": gpus > 0,
        "conf_grid": args.conf_grid,
        "budget_minutes": args.budget_min,
        "reserve_minutes": args.reserve_min,
        "smoke": args.smoke,
        "run_dir": str(run_dir),
        "started_utc": started,
        "finished_utc": None,
        "status": "training",
        "versions": {"python": platform.python_version(), "torch": torch.__version__, "ultralytics": ultralytics.__version__},
    }
    write_json(config_path, config)
    init_logs(out)
    state_path = run_dir / "rc_state.json"
    logger = RunLogger(out, state_path, config_path, train_deadline, args.epochs)

    log(f"train start mode={'SMOKE' if args.smoke else 'FULL'} device={device} epochs<={args.epochs} imgsz={args.imgsz} "
        f"batch={args.batch} train={len(train_imgs)} val={len(val_imgs)} budget={args.budget_min}min out={out}")
    model = YOLO(str(base_weights))  # ultralytics downloads the COCO weights to this path when missing
    logger.register(model)
    train_kwargs = dict(
        data=str(data_yaml), epochs=args.epochs, imgsz=args.imgsz, batch=args.batch, nbs=args.nbs,
        workers=args.workers, device=device, seed=SEED, deterministic=True, optimizer=args.optimizer,
        patience=args.patience, close_mosaic=args.close_mosaic, cache=False if args.cache == "false" else args.cache,
        plots=args.plots, val=True, project=str(runs), name=run_name, exist_ok=True, verbose=True,
    )
    if args.lr0 is not None:
        train_kwargs["lr0"] = args.lr0
    t_train = time.time()
    model.train(**train_kwargs)
    train_seconds = round(time.time() - t_train, 1)
    if base_weights.exists():
        config_now = json.loads(config_path.read_text())
        config_now["base_model_sha256"] = sha256_file(base_weights)
        write_json(config_path, config_now)
    log(f"training finished in {train_seconds:.0f}s")

    # ---------------------------------------------------------------- choose checkpoint + conf on validation
    state = json.loads(state_path.read_text()) if state_path.exists() else {}
    wdir = run_dir / "weights"
    candidates = [(n, wdir / n) for n in ("best.pt", "last.pt") if (wdir / n).exists()]
    if not candidates:
        sys.exit(f"[{TAG}] no checkpoint in {wdir}")
    gt = [read_counts(Path(str(p.with_suffix(".txt")).replace(f"{os.sep}images{os.sep}", f"{os.sep}labels{os.sep}"))) for p in val_imgs]
    grid = conf_grid(args.conf_grid)
    predict_device = "cpu" if device == "cpu" else device.split(",")[0]
    sweeps, picks = {}, {}
    for name, path in candidates:
        if name != "best.pt" and time.time() > deadline - 90:
            log(f"skip {name} in selection: budget nearly used")
            continue
        boxes = predict_boxes(path, val_imgs, args.imgsz, predict_device, min(grid))
        sweeps[name] = sweep(boxes, gt, grid)
        picks[name] = pick(sweeps[name])
        log(f"{name}: best conf={picks[name]['conf']:.2f} status_agreement={picks[name]['status_agreement']} "
            f"({picks[name]['matches']}/{picks[name]['n']})")
    sel_name = min(picks, key=lambda n: (-picks[n]["matches"], picks[n]["abs_err_total"], n != "best.pt"))
    chosen = {**picks[sel_name], "checkpoint": sel_name}
    epochs_done = state.get("epochs_done") or len(state.get("history", [])) or args.epochs
    sel_epoch = state.get("best_epoch") if sel_name == "best.pt" else epochs_done
    sel_epoch = sel_epoch or epochs_done

    best_pt = out / "weights" / "best.pt"
    shutil.copy2(wdir / sel_name, best_pt)
    with open(out / "conf-sweep.csv", "w", newline="", encoding="utf-8") as f:
        w = csv.writer(f)
        w.writerow(["tag", "ts_utc", "checkpoint", "conf", "status_agreement", "wape_car", "wape_bus", "wape_truck", "matches", "n"])
        ts = utc_now()
        for name, rows in sweeps.items():
            for r in rows:
                w.writerow([TAG, ts, name, f"{r['conf']:.2f}", r["status_agreement"], r["wape_car"], r["wape_bus"], r["wape_truck"], r["matches"], r["n"]])
    plot_curves(out, sweeps, chosen)

    # ---------------------------------------------------------------- final config + model card
    finished = utc_now()
    config = json.loads(config_path.read_text())
    config.update(
        {
            "epochs": epochs_done,
            "conf_threshold": chosen["conf"],
            "selected_checkpoint": f"{sel_name}@epoch{sel_epoch}",
            "selection": {
                "split": "validation",
                "rule": "max status_agreement (R1-R3+G7) over checkpoints x conf grid; tie -> lower total |count error| -> best.pt -> lower conf",
                "checkpoint": sel_name,
                "epoch": sel_epoch,
                "status_agreement": chosen["status_agreement"],
                "wape": {"car": chosen["wape_car"], "bus": chosen["wape_bus"], "truck": chosen["wape_truck"]},
                "candidates": {n: {"conf": p["conf"], "status_agreement": p["status_agreement"], "matches": p["matches"], "n": p["n"]} for n, p in picks.items()},
            },
            "best_epoch_by_map50_95": state.get("best_epoch"),
            "budget_events": state.get("budget_events", []),
            "train_seconds": train_seconds,
            "finished_utc": finished,
            "status": "done",
        }
    )
    write_json(config_path, config)
    final_val = state.get("final_val") or {}
    last_hist = next((h for h in state.get("history", []) if h["epoch"] == sel_epoch), {})
    card = {
        "tag": TAG,
        "base_model": BASE_MODEL,
        "train_seconds": train_seconds,
        "best_epoch": sel_epoch,
        "files": [{"name": "best.pt", "sha256": sha256_file(best_pt), "bytes": best_pt.stat().st_size}],
        "method": "finetune",
        "classes": CLASS_NAMES,
        "image_size": args.imgsz,
        "conf_threshold": chosen["conf"],
        "selected_checkpoint": config["selected_checkpoint"],
        "seed": SEED,
        "dataset": f"{DATASET}@{DATASET_REVISION} (train {len(train_imgs)} · validation {len(val_imgs)} · test not used)",
        "validation": {
            "status_agreement": chosen["status_agreement"],
            "wape_car": chosen["wape_car"],
            "wape_bus": chosen["wape_bus"],
            "wape_truck": chosen["wape_truck"],
            "mAP50": last_hist.get("mAP50", final_val.get("metrics/mAP50(B)")),
            "mAP50_95": last_hist.get("mAP50_95", final_val.get("metrics/mAP50-95(B)")),
        },
        "smoke": args.smoke,
        "created_utc": finished,
    }
    write_json(out / "model-card.json", card)
    total = time.time() - t0
    log(f"done in {total / 60:.1f} min (budget {args.budget_min}) · {config['selected_checkpoint']} conf={chosen['conf']:.2f} "
        f"val status_agreement={chosen['status_agreement']} · {best_pt}")
    if total > args.budget_min * 60:
        log("WARNING script exceeded its budget")


if __name__ == "__main__":
    main()
