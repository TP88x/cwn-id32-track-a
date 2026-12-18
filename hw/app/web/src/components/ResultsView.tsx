"use client";
// ตารางผล (FR-09 · FR-24 · FR-25) + กล่องแก้ผล (FR-10 · G8)
// data-testid และ data-* ตาม DESIGN.md 14.4 · อัปเดตเองทุก 1.5 วินาทีระหว่างมีรายการค้าง (NFR-10)
import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from "react";
import type { ResultRow } from "@/lib/results";

const STATUSES = ["QUEUED", "PROCESSING", "OK", "WARN", "ALERT", "INVALID", "ERROR"] as const;
const OVERRIDE_TO = ["OK", "WARN", "ALERT", "INVALID"] as const;
const FINAL = new Set(["OK", "WARN", "ALERT", "INVALID", "ERROR"]);
const COLORS: Record<string, string> = {
  QUEUED: "#9e9e9e",
  PROCESSING: "#1976d2",
  OK: "#2e7d32",
  WARN: "#ef6c00",
  ALERT: "#c62828",
  INVALID: "#6a1b9a",
  ERROR: "#424242",
};
const BOX_COLORS: Record<string, string> = { car: "#00e676", bus: "#ffea00", truck: "#ff1744" };

type Data = { rows: ResultRow[]; counts: Record<string, number> };
type Box = { cls: string; conf: number; xyxy: [number, number, number, number] };
type Detail = {
  row: ResultRow;
  raw: { boxes?: Box[]; conf_threshold?: number; imgsz?: number } | null;
  history: Array<{ from: string; to: string; reason: string; at: string; by: string }>;
};

function Badge({ s }: { s: string }) {
  if (!s) return <span>-</span>;
  return (
    <span style={{ background: COLORS[s] ?? "#777", color: "#fff", padding: "1px 6px", borderRadius: 4, fontSize: 12 }}>{s}</span>
  );
}

export default function ResultsView({
  initial,
  canOverride,
  finalOnly = false,
}: {
  initial: Data;
  canOverride: boolean;
  /** หน้า /review: เริ่มที่รายการที่มีผลสุดท้ายแล้ว */
  finalOnly?: boolean;
}) {
  const [data, setData] = useState<Data>(initial);
  const [filter, setFilter] = useState<string>("");
  const [overrideRow, setOverrideRow] = useState<ResultRow | null>(null);
  const [viewId, setViewId] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const busy = useRef(false);

  const refresh = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      const res = await fetch("/api/results", { cache: "no-store" });
      if (res.status === 401 || res.status === 403) {
        window.location.assign("/login");
        return;
      }
      if (!res.ok) throw new Error(String(res.status));
      setData(await res.json());
      setLoadError(null);
    } catch {
      setLoadError("โหลดผลล่าสุดไม่สำเร็จ จะลองใหม่");
    } finally {
      busy.current = false;
    }
  }, []);

  const pending = (data.counts.QUEUED ?? 0) + (data.counts.PROCESSING ?? 0);
  useEffect(() => {
    // มีรายการค้าง → ทุก 1.5 วินาที · ไม่มี → ทุก 5 วินาที (เผื่อมีชุดใหม่จากที่อื่น)
    const t = setInterval(refresh, pending > 0 ? 1500 : 5000);
    return () => clearInterval(t);
  }, [refresh, pending]);
  useEffect(() => {
    void refresh();
  }, [refresh]);

  const rows = useMemo(() => {
    let r = data.rows;
    if (finalOnly) r = r.filter((x) => FINAL.has(x.status));
    if (filter) r = r.filter((x) => x.status === filter);
    return r;
  }, [data.rows, filter, finalOnly]);

  return (
    <section>
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center", marginBottom: 12 }}>
        <label>
          กรองสถานะ{" "}
          <select data-testid="results-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="">ทั้งหมด</option>
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        {STATUSES.map((s) => (
          <button
            key={s}
            type="button"
            data-testid="results-count"
            data-status={s}
            data-count={data.counts[s] ?? 0}
            onClick={() => setFilter(filter === s ? "" : s)}
            style={{ border: filter === s ? "2px solid #000" : "1px solid #ccc", background: "#fff", padding: "2px 6px" }}
          >
            <Badge s={s} /> {data.counts[s] ?? 0}
          </button>
        ))}
        <span data-testid="results-shown" style={{ marginLeft: "auto", color: "#555" }}>
          แสดง {rows.length} รายการ
        </span>
      </div>
      {loadError && <p style={{ color: "#b00020" }}>{loadError}</p>}

      <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
        <thead>
          <tr style={{ textAlign: "left", borderBottom: "2px solid #333" }}>
            <th>seq</th>
            <th>ไฟล์</th>
            <th>หน่วยงาน</th>
            <th>ด่วน</th>
            <th>สถานะ</th>
            <th>สถานะเดิม</th>
            <th>car · bus · truck</th>
            <th>เหตุผล</th>
            <th>ครั้งที่ส่ง</th>
            <th>upstream</th>
            <th></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr
              key={r.id}
              data-testid="result-row"
              data-id={r.id}
              data-item={r.item}
              data-unit={r.unit}
              data-urgent={r.urgent ? "true" : "false"}
              data-status={r.status}
              data-original-status={r.originalStatus}
              data-seq={r.seq}
              data-attempts={String(r.attempts)}
              data-upstream={r.upstream}
              data-request-id={r.requestId}
              style={{ borderBottom: "1px solid #eee", verticalAlign: "top" }}
            >
              <td>{r.seq || "-"}</td>
              <td>{r.item}</td>
              <td>{r.unit}</td>
              <td>{r.urgent ? "ด่วน" : ""}</td>
              <td>
                <Badge s={r.status} />
              </td>
              <td>
                {r.override ? (
                  <span title={`${r.override.by} · ${r.override.at} · ${r.override.reason}`}>
                    <Badge s={r.originalStatus} /> แก้โดย {r.override.by}
                  </span>
                ) : (
                  <Badge s={r.originalStatus} />
                )}
              </td>
              <td>{r.answer ? `${r.answer.car} · ${r.answer.bus} · ${r.answer.truck}` : "-"}</td>
              <td data-testid="result-reasons">
                {r.reasons.map((x, i) => (
                  <div key={i}>
                    {x.rule !== "-" ? <strong>{x.rule}</strong> : null} {x.detail}
                  </div>
                ))}
              </td>
              <td>{r.attempts}</td>
              <td style={{ fontFamily: "monospace" }}>{r.upstream || "-"}</td>
              <td style={{ whiteSpace: "nowrap" }}>
                <button type="button" data-testid="result-view" onClick={() => setViewId(r.id)}>
                  ดูภาพ
                </button>{" "}
                {canOverride && (
                  <button
                    type="button"
                    data-testid="override-open"
                    disabled={!FINAL.has(r.status)}
                    title={FINAL.has(r.status) ? "แก้ผล" : "ยังไม่มีผลสุดท้าย"}
                    onClick={() => setOverrideRow(r)}
                  >
                    แก้ผล
                  </button>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {rows.length === 0 && <p data-testid="results-empty">ยังไม่มีรายการ</p>}

      {overrideRow && (
        <OverrideDialog
          row={overrideRow}
          onClose={() => setOverrideRow(null)}
          onDone={(id, status, original) => {
            setData((d) => ({
              ...d,
              rows: d.rows.map((x) => (x.id === id ? { ...x, status: status as ResultRow["status"], originalStatus: original } : x)),
            }));
            setOverrideRow(null);
            void refresh();
          }}
        />
      )}
      {viewId && <ImageDialog id={viewId} onClose={() => setViewId(null)} />}
    </section>
  );
}

const overlay: CSSProperties = {
  position: "fixed",
  inset: 0,
  background: "rgba(0,0,0,0.45)",
  display: "flex",
  alignItems: "center",
  justifyContent: "center",
  zIndex: 50,
};
const panel: CSSProperties = { background: "#fff", padding: 20, borderRadius: 8, maxWidth: "90vw", maxHeight: "90vh", overflow: "auto" };

function OverrideDialog({
  row,
  onClose,
  onDone,
}: {
  row: ResultRow;
  onClose: () => void;
  onDone: (id: string, status: string, original: string) => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const defaultTo = (OVERRIDE_TO as readonly string[]).includes(row.status) ? row.status : "OK";

  async function onSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/results/${row.id}/override`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: f.get("status"), reason: f.get("reason") ?? "" }),
      });
      const j = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(j.error ?? `แก้ผลไม่สำเร็จ (${res.status})`);
        return;
      }
      onDone(row.id, j.status, j.originalStatus ?? row.originalStatus);
    } catch {
      setError("เชื่อมต่อเซิร์ฟเวอร์ไม่ได้");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={overlay} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <form role="dialog" aria-modal="true" aria-label="แก้ผล" data-testid="override-dialog" onSubmit={onSubmit} style={{ ...panel, display: "grid", gap: 10, minWidth: 360 }}>
        <h2 style={{ margin: 0 }}>แก้ผล · {row.item}</h2>
        <div>
          สถานะปัจจุบัน <Badge s={row.status} /> · สถานะที่ระบบตัดสิน <Badge s={row.originalStatus} />
        </div>
        <label>
          สถานะใหม่{" "}
          <select name="status" data-testid="override-status" defaultValue={defaultTo}>
            {OVERRIDE_TO.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </label>
        <label>
          เหตุผล (อย่างน้อย 10 ตัวอักษร)
          <textarea name="reason" data-testid="override-reason" rows={3} style={{ display: "block", width: "100%" }} />
        </label>
        {error && (
          <p data-testid="override-error" role="alert" style={{ color: "#b00020", margin: 0 }}>
            {error}
          </p>
        )}
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" data-testid="override-submit" disabled={busy}>
            บันทึก
          </button>
          <button type="button" data-testid="override-cancel" onClick={onClose}>
            ยกเลิก
          </button>
        </div>
      </form>
    </div>
  );
}

function ImageDialog({ id, onClose }: { id: string; onClose: () => void }) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [showLow, setShowLow] = useState(false);

  useEffect(() => {
    let alive = true;
    fetch(`/api/results/${id}`, { cache: "no-store" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        return r.json();
      })
      .then((j) => alive && setD(j))
      .catch((e) => alive && setErr(`โหลดรายละเอียดไม่สำเร็จ (${e.message})`));
    return () => {
      alive = false;
    };
  }, [id]);

  const thr = d?.raw?.conf_threshold ?? 0;
  const boxes = (d?.raw?.boxes ?? []).filter((b) => showLow || b.conf >= thr);

  return (
    <div style={overlay} onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div role="dialog" aria-modal="true" data-testid="image-dialog" style={panel}>
        <div style={{ display: "flex", justifyContent: "space-between", gap: 16 }}>
          <h2 style={{ margin: 0 }}>{d?.row.item ?? "ภาพ"}</h2>
          <button type="button" onClick={onClose}>
            ปิด
          </button>
        </div>
        {err && <p style={{ color: "#b00020" }}>{err}</p>}
        {d && (
          <>
            <p>
              <Badge s={d.row.status} /> · ภาพ {d.row.imgW} × {d.row.imgH} px · conf_threshold {thr || "-"} · กรอบ {boxes.length}
              {" · "}
              <label>
                <input type="checkbox" checked={showLow} onChange={(e) => setShowLow(e.target.checked)} /> แสดงกรอบที่ต่ำกว่าเกณฑ์
              </label>
            </p>
            <div style={{ position: "relative", display: "inline-block", maxWidth: "80vw" }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={`/api/results/${id}/image`} alt={d.row.item} style={{ display: "block", maxWidth: "80vw", maxHeight: "60vh" }} />
              <svg
                viewBox={`0 0 ${d.row.imgW} ${d.row.imgH}`}
                preserveAspectRatio="none"
                style={{ position: "absolute", inset: 0, width: "100%", height: "100%", pointerEvents: "none" }}
              >
                {boxes.map((b, i) => {
                  const [x1, y1, x2, y2] = b.xyxy;
                  const c = BOX_COLORS[b.cls] ?? "#fff";
                  const sw = Math.max(1, Math.round(Math.max(d.row.imgW, d.row.imgH) / 300));
                  return (
                    <g key={i} data-testid="image-box" data-cls={b.cls}>
                      <rect x={x1} y={y1} width={x2 - x1} height={y2 - y1} fill="none" stroke={c} strokeWidth={sw} strokeDasharray={b.conf < thr ? `${sw * 3}` : undefined} />
                      <text x={x1 + 2} y={y1 + sw * 7} fill={c} fontSize={sw * 7}>
                        {b.cls} {b.conf.toFixed(2)}
                      </text>
                    </g>
                  );
                })}
              </svg>
            </div>
            <h3>เหตุผลของสถานะ</h3>
            <ul>
              {d.row.reasons.map((x, i) => (
                <li key={i}>
                  {x.rule !== "-" && <strong>{x.rule} </strong>}
                  <Badge s={x.status} /> {x.detail}
                </li>
              ))}
            </ul>
            {d.history.length > 0 && (
              <>
                <h3>ประวัติการแก้ผล</h3>
                <ul>
                  {d.history.map((h, i) => (
                    <li key={i}>
                      {h.at} · {h.by}: <Badge s={h.from} /> → <Badge s={h.to} /> · {h.reason}
                    </li>
                  ))}
                </ul>
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
