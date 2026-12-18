"""Ultralytics callbacks for train.py: per-step / per-epoch CSV logs and the wall-clock budget.

Lives in its own importable module so ultralytics' DDP launcher (which cloudpickles trainer.callbacks
and copies sys.path into the worker script) re-imports it by reference in every rank.
Files are opened in append mode per row: nothing unpicklable is held, and every row reaches the disk
while the phase is still `train` (recorder.py hashes ~/hw/results while it runs).

train-log.csv  tag,ts_utc,step,epoch,train_loss,lr,gpu_mem_mb     1 row per optimizer step (rank 0)
val-log.csv    tag,ts_utc,epoch,step,val_loss,val_metric          1 row per epoch, val_metric = mAP50
               train_loss / val_loss = box + cls + dfl (per-image means, same scale on both files)
"""
from __future__ import annotations

import csv
import json
import os
import time
from pathlib import Path

from common import TAG, log, utc_now, write_json

TRAIN_LOG_HEADER = ["tag", "ts_utc", "step", "epoch", "train_loss", "lr", "gpu_mem_mb"]
VAL_LOG_HEADER = ["tag", "ts_utc", "epoch", "step", "val_loss", "val_metric"]
SAFETY = 1.10  # epoch-time safety factor for the budget projection


def _rank() -> int:
    return int(os.environ.get("RANK", -1))


def _main_rank() -> bool:
    return _rank() in (-1, 0)


def _loss_total(loss_items) -> float | None:
    if loss_items is None:
        return None
    values = loss_items.values() if isinstance(loss_items, dict) else loss_items
    return float(sum(float(v) for v in values))


def _weight_lr(optimizer) -> float:
    """Current lr of the weight (decayed) param group; bias group runs a separate warmup curve."""
    groups = optimizer.param_groups
    for g in groups:
        if g.get("param_group") == "weight":
            return float(g["lr"])
    return float(groups[0]["lr"])


def _initial_lr(optimizer) -> float:
    groups = optimizer.param_groups
    for g in groups:
        if g.get("param_group") == "weight":
            return float(g.get("initial_lr", g["lr"]))
    return float(groups[0].get("initial_lr", groups[0]["lr"]))


def _gpu_mem_mb(trainer) -> int:
    try:
        import torch

        if trainer.device.type == "cuda" and torch.cuda.is_available():
            return int(torch.cuda.memory_reserved(trainer.device) / 2**20)
    except Exception:
        pass
    return 0


def _append(path: Path, row: list) -> None:
    with open(path, "a", newline="", encoding="utf-8") as f:
        csv.writer(f).writerow(row)


def init_logs(out: Path) -> None:
    """Start fresh logs (header only). Called once by train.py before training."""
    out.mkdir(parents=True, exist_ok=True)
    for name, header in (("train-log.csv", TRAIN_LOG_HEADER), ("val-log.csv", VAL_LOG_HEADER)):
        with open(out / name, "w", newline="", encoding="utf-8") as f:
            csv.writer(f).writerow(header)


class RunLogger:
    """Holds only plain data (paths, numbers) so it can be cloudpickled into DDP workers."""

    def __init__(self, out: Path, state_path: Path, config_path: Path, train_deadline: float, epochs_planned: int):
        self.out = Path(out)
        self.state_path = Path(state_path)
        self.config_path = Path(config_path)
        self.train_deadline = float(train_deadline)  # absolute time.time(); training must end before it
        self.epochs_planned = int(epochs_planned)
        self._reset()

    def _reset(self) -> None:
        self.buf: list[float] = []
        self.last_updates = 0
        self.pending_epoch = None
        self.epoch_t0 = None
        self.durations: list[float] = []
        self.best_epoch = None
        self.history: list[dict] = []
        self.budget_events: list[str] = []
        self.hard_stop = False
        self.final_val = None

    # ------------------------------------------------------------------ helpers
    def _state(self, trainer, finished: bool = False) -> dict:
        return {
            "tag": TAG,
            "ts_utc": utc_now(),
            "finished": finished,
            "epochs_planned": self.epochs_planned,
            "epochs_target": int(trainer.epochs),
            "epochs_done": len(self.history),
            "best_epoch": self.best_epoch,
            "global_step": int(getattr(trainer.ema, "updates", 0) or 0),
            "epoch_seconds": [round(d, 2) for d in self.durations],
            "budget_events": self.budget_events,
            "hard_stop": self.hard_stop,
            "history": self.history,
            "final_val": self.final_val,
        }

    def _save_state(self, trainer, finished: bool = False) -> None:
        if _main_rank():
            write_json(self.state_path, self._state(trainer, finished))

    # ------------------------------------------------------------------ callbacks
    def on_train_start(self, trainer) -> None:
        self._reset()
        self.last_updates = int(getattr(trainer.ema, "updates", 0) or 0)
        self.epoch_t0 = time.time()
        if _main_rank():
            cfg = json.loads(self.config_path.read_text()) if self.config_path.exists() else {}
            cfg.update(
                {
                    "optimizer": type(trainer.optimizer).__name__,
                    "learning_rate": _initial_lr(trainer.optimizer),
                    "batch_size": int(trainer.batch_size),
                    "accumulate": int(trainer.accumulate),
                    "nbs": int(trainer.args.nbs),
                    "world_size": int(trainer.world_size or 1),
                    "train_images": len(trainer.train_loader.dataset),
                    "val_images": len(trainer.test_loader.dataset),
                }
            )
            write_json(self.config_path, cfg)
            log(f"train start: optimizer={cfg['optimizer']} lr0={cfg['learning_rate']:.6g} batch={cfg['batch_size']} accumulate={cfg['accumulate']}")

    def on_train_batch_end(self, trainer) -> None:
        total = _loss_total(trainer.loss_items)
        if total is not None:
            self.buf.append(total)
        updates = int(getattr(trainer.ema, "updates", 0) or 0)
        if updates > self.last_updates:  # an optimizer step happened in this batch (EMA updates once per step)
            self.last_updates = updates
            if _main_rank() and self.buf:
                _append(
                    self.out / "train-log.csv",
                    [TAG, utc_now(), updates, trainer.epoch + 1, f"{sum(self.buf) / len(self.buf):.6f}",
                     f"{_weight_lr(trainer.optimizer):.8g}", _gpu_mem_mb(trainer)],
                )
            self.buf = []
        if not trainer.stop and time.time() > self.train_deadline:
            # single GPU: ultralytics breaks out of the batch loop, validates, saves; DDP: stops after this epoch
            trainer.stop = True
            self.hard_stop = True
            msg = f"hard stop in epoch {trainer.epoch + 1}: train deadline reached"
            self.budget_events.append(f"{utc_now()} {msg}")
            if _main_rank():
                log(msg)

    def on_train_epoch_end(self, trainer) -> None:
        self.pending_epoch = trainer.epoch

    def on_fit_epoch_end(self, trainer) -> None:
        if self.pending_epoch != trainer.epoch:
            # final_eval() of best.pt calls this hook again with epoch+1: keep its metrics, no CSV row
            if _main_rank() and trainer.metrics:
                self.final_val = {k: float(v) for k, v in trainer.metrics.items()}
                self._save_state(trainer)
            return
        self.pending_epoch = None
        now = time.time()
        self.durations.append(now - (self.epoch_t0 or now))
        self.epoch_t0 = now
        epoch_no = trainer.epoch + 1
        step = int(getattr(trainer.ema, "updates", 0) or 0)

        if _main_rank():
            m = {k: float(v) for k, v in (trainer.metrics or {}).items()}
            val_loss = sum(v for k, v in m.items() if k.startswith("val/") and k.endswith("_loss"))
            map50 = m.get("metrics/mAP50(B)")
            _append(self.out / "val-log.csv", [TAG, utc_now(), epoch_no, step, f"{val_loss:.6f}", f"{map50:.6f}" if map50 is not None else ""])
            fit, best = trainer.fitness, trainer.best_fitness
            if fit is not None and best is not None and float(fit) == float(best):
                self.best_epoch = epoch_no  # ultralytics wrote best.pt for this epoch (fitness = mAP50-95 on val)
            train_loss = _loss_total(trainer.tloss)
            self.history.append(
                {
                    "epoch": epoch_no,
                    "step": step,
                    "train_loss_epoch_mean": train_loss,
                    "val_loss": val_loss,
                    "mAP50": map50,
                    "mAP50_95": m.get("metrics/mAP50-95(B)"),
                    "precision": m.get("metrics/precision(B)"),
                    "recall": m.get("metrics/recall(B)"),
                    "fitness": None if fit is None else float(fit),
                    "seconds": round(self.durations[-1], 2),
                }
            )
            log(f"epoch {epoch_no}/{trainer.epochs} step={step} val_loss={val_loss:.4f} mAP50={map50 if map50 is None else round(map50, 4)} ({self.durations[-1]:.0f}s)")

        self._budget(trainer, now)
        self._save_state(trainer)

    def on_train_end(self, trainer) -> None:
        self._save_state(trainer, finished=True)

    # ------------------------------------------------------------------ wall-clock budget
    def _budget(self, trainer, now: float) -> None:
        """Shrink the epoch plan so training ends before train_deadline (never uses ultralytics `time=`).

        Reducing trainer.epochs re-scales the LR schedule and lets close_mosaic still trigger, so a cut
        run still anneals instead of stopping mid-schedule. Decided on rank 0, broadcast to all ranks.
        """
        done = trainer.epoch + 1
        new_epochs, stop = int(trainer.epochs), False
        if _main_rank():
            recent = self.durations[1:] or self.durations  # epoch 1 carries start-up cost
            est = max(sum(recent) / len(recent), self.durations[-1]) * SAFETY
            remaining = int(trainer.epochs) - done
            if remaining > 0 and now + remaining * est > self.train_deadline:
                fit = int((self.train_deadline - now) // est)
                new_epochs = done + max(fit, 0)
                stop = fit <= 0
        if int(trainer.world_size or 1) > 1:
            import torch.distributed as dist

            if dist.is_available() and dist.is_initialized():
                obj = [new_epochs, stop] if _rank() == 0 else [None, None]
                dist.broadcast_object_list(obj, 0)
                new_epochs, stop = int(obj[0]), bool(obj[1])
        if new_epochs != int(trainer.epochs):
            msg = f"budget: epochs {trainer.epochs} -> {new_epochs} after epoch {done}"
            self.budget_events.append(f"{utc_now()} {msg}")
            if _main_rank():
                log(msg)
            if new_epochs > done:
                trainer.epochs = trainer.args.epochs = new_epochs
                trainer._setup_scheduler()
                trainer.scheduler.last_epoch = trainer.epoch  # next epoch start steps it to epoch + 1
            else:
                stop = True
        if stop:
            trainer.stop = True

    def register(self, model) -> None:
        for event in ("on_train_start", "on_train_batch_end", "on_train_epoch_end", "on_fit_epoch_end", "on_train_end"):
            model.add_callback(event, getattr(self, event))
