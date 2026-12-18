// B04 · unit test ของ lib/dispatcher.ts (G4 · G5 · API ทดสอบ)
// - ส่วนหลักใช้ฐานข้อมูลปลอมในหน่วยความจำ (ตีความ SQL ตามชื่อใน SQL.*) + fetch ปลอมที่ทำตัวเหมือน mock-ai
// - ส่วนท้าย "PostgreSQL จริง" รันเมื่อมี env TEST_DATABASE_URL (ฐานว่างหรือฐานทดสอบ · ถูก TRUNCATE)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  ATTEMPT_TIMEOUT_MS,
  MAX_ATTEMPTS,
  SQL,
  callModel,
  choosePickClass,
  drain,
  handleTestDispatcher,
  handleTestReset,
  headerSafe,
  pickNextTx,
  processItem,
  recoverProcessing,
  resetAll,
  startDispatcher,
  testApiGuard,
  toAnswer,
  type DispatcherDeps,
  type FetchLike,
  type PickedItem,
  type Queryable,
} from "./dispatcher";

// ───────────────────────── ฐานข้อมูลปลอม ─────────────────────────

type FItem = {
  id: string;
  batch: number;
  urgent: boolean;
  item_label: string;
  file: Buffer;
  img_w: number;
  img_h: number;
  status: string;
  model_status: string | null;
  seq: number | null;
  attempts: number;
  upstream: string | null;
  request_id: string | null;
  raw: unknown;
  answer: unknown;
  error: string | null;
  created_at: number;
  picked_at: number | null;
  finished_at: number | null;
};
type FAttempt = {
  id: number;
  item_id: string;
  n: number;
  upstream: string | null;
  request_id: string | null;
  http_status: number;
  error: string | null;
  t_send: Date;
  t_recv: Date | null;
};

class FakeDb implements Queryable {
  items: FItem[] = [];
  attempts: FAttempt[] = [];
  overrides: unknown[] = [];
  batches = 0;
  state = { paused: false, consecutive_urgent: 0, next_seq: 1 };
  executed: string[] = [];
  private clock = 0;
  private attemptId = 0;
  private lock: Promise<void> = Promise.resolve();

  addBatch(labels: string[], urgent: boolean, size: { w: number; h: number } = { w: 640, h: 640 }): FItem[] {
    // ทั้งชุดได้ created_at เดียวกัน (now() ของทรานแซกชันเดียว) เหมือน admission.ts
    const created = ++this.clock;
    const b = ++this.batches;
    const out = labels.map((l, i) => {
      const it: FItem = {
        id: `00000000-0000-4000-8000-${String(b).padStart(4, "0")}${String(i).padStart(8, "0")}`,
        batch: b,
        urgent,
        item_label: l,
        file: Buffer.from(`img:${l}`),
        img_w: size.w,
        img_h: size.h,
        status: "QUEUED",
        model_status: null,
        seq: null,
        attempts: 0,
        upstream: null,
        request_id: null,
        raw: null,
        answer: null,
        error: null,
        created_at: created,
        picked_at: null,
        finished_at: null,
      };
      this.items.push(it);
      return it;
    });
    return out;
  }

  byLabel(l: string): FItem {
    const it = this.items.find((x) => x.item_label === l);
    if (!it) throw new Error(`no item ${l}`);
    return it;
  }

  attemptsOf(l: string): FAttempt[] {
    const id = this.byLabel(l).id;
    return this.attempts.filter((a) => a.item_id === id);
  }

  /** ทรานแซกชัน: ทำทีละรายการ (เทียบเท่าล็อกแถว dispatcher_state) · throw → ROLLBACK */
  tx = async <T,>(fn: (c: Queryable) => Promise<T>): Promise<T> => {
    const prev = this.lock;
    let release!: () => void;
    this.lock = new Promise<void>((r) => (release = r));
    await prev;
    const snap = JSON.stringify({ items: this.items, state: this.state, attempts: this.attempts });
    try {
      return await fn(this);
    } catch (e) {
      const s = JSON.parse(snap);
      this.items = s.items.map((x: any) => ({ ...x, file: Buffer.from(x.file.data) }));
      this.state = s.state;
      this.attempts = s.attempts.map((a: any) => ({ ...a, t_send: new Date(a.t_send), t_recv: a.t_recv && new Date(a.t_recv) }));
      throw e;
    } finally {
      release();
    }
  };

  async query(sql: string, p: unknown[] = []): Promise<{ rows: any[]; rowCount: number }> {
    const name = (Object.keys(SQL) as (keyof typeof SQL)[]).find((k) => SQL[k] === sql);
    if (!name) throw new Error(`FakeDb: SQL ที่ไม่รู้จัก: ${sql.slice(0, 80)}`);
    this.executed.push(name);
    const R = (rows: any[]) => ({ rows, rowCount: rows.length });
    const find = (id: unknown) => this.items.find((x) => x.id === id);
    switch (name) {
      case "lockState":
      case "getState":
        return R([{ ...this.state }]);
      case "queueFlags":
        return R([
          {
            has_u: this.items.some((x) => x.status === "QUEUED" && x.urgent),
            has_n: this.items.some((x) => x.status === "QUEUED" && !x.urgent),
          },
        ]);
      case "selectNext": {
        const c = this.items
          .filter((x) => x.status === "QUEUED" && x.urgent === p[0])
          .sort((a, b) => a.created_at - b.created_at || a.item_label.localeCompare(b.item_label) || a.id.localeCompare(b.id));
        return R(c.length ? [{ id: c[0].id, seq: c[0].seq }] : []);
      }
      case "markProcessing": {
        const it = find(p[0]);
        if (!it) return R([]);
        it.status = "PROCESSING";
        it.picked_at = ++this.clock;
        it.seq = it.seq ?? Number(p[1]);
        return R([{ ...it }]);
      }
      case "advanceState":
        this.state.next_seq += Number(p[0]);
        this.state.consecutive_urgent = p[1] ? this.state.consecutive_urgent + 1 : 0;
        return R([]);
      case "beginAttempt": {
        const it = find(p[0]);
        if (!it || it.status !== "PROCESSING" || it.attempts >= 3) return R([]);
        it.attempts += 1;
        const a: FAttempt = {
          id: ++this.attemptId,
          item_id: it.id,
          n: it.attempts,
          upstream: null,
          request_id: null,
          http_status: 0,
          error: null,
          t_send: p[1] as Date,
          t_recv: null,
        };
        if (a.n < 1 || a.n > 3) throw new Error("CHECK attempts.n BETWEEN 1 AND 3");
        this.attempts.push(a);
        return R([{ id: a.id, n: a.n }]);
      }
      case "finishAttempt": {
        const a = this.attempts.find((x) => x.id === p[0]);
        if (!a) return R([]);
        Object.assign(a, { upstream: p[1], request_id: p[2], http_status: p[3], error: p[4], t_recv: p[5] });
        return R([]);
      }
      case "finishOk": {
        const it = find(p[0]);
        if (!it || it.status !== "PROCESSING") return R([]);
        Object.assign(it, {
          status: p[1],
          model_status: p[1],
          upstream: p[2],
          request_id: p[3],
          raw: JSON.parse(String(p[4])),
          answer: JSON.parse(String(p[5])),
          error: null,
          finished_at: ++this.clock,
        });
        return R([]);
      }
      case "finishError": {
        const it = find(p[0]);
        if (!it || it.status !== "PROCESSING") return R([]);
        Object.assign(it, { status: "ERROR", model_status: "ERROR", upstream: p[1], request_id: p[2], error: p[3], finished_at: ++this.clock });
        return R([]);
      }
      case "recoverItems": {
        const rows = [];
        for (const it of this.items.filter((x) => x.status === "PROCESSING")) {
          if (it.attempts >= 3) Object.assign(it, { status: "ERROR", model_status: "ERROR", finished_at: ++this.clock });
          else it.status = "QUEUED";
          rows.push({ id: it.id, status: it.status });
        }
        return R(rows);
      }
      case "recoverAttempts":
        for (const a of this.attempts) if (!a.t_recv) a.t_recv = new Date();
        return R([]);
      case "resetLockState":
      case "resetLockTables":
        return R([]);
      case "resetTruncate":
        this.items = [];
        this.attempts = [];
        this.overrides = [];
        return R([]);
      case "resetState":
        this.state = { paused: false, consecutive_urgent: 0, next_seq: 1 };
        return R([]);
      case "setPaused":
        this.state.paused = !!p[0];
        return R([{ ...this.state }]);
    }
  }
}

// ───────────────────────── fetch ปลอม (ทำตัวเหมือน mock-ai หลัง NGINX) ─────────────────────────

type Call = { url: string; headers: Record<string, string>; body: any };
const UPS = ["172.18.0.5:8000", "172.18.0.6:8000"];

function mockAi(opts: { failFirst?: number; status?: (name: string, attempt: number) => number } = {}) {
  const calls: Call[] = [];
  let k = 0;
  const fetch: FetchLike = async (url, init) => {
    const headers = Object.fromEntries(Object.entries(init.headers as Record<string, string>));
    const body = JSON.parse(String(init.body));
    calls.push({ url, headers, body });
    const name = headers["X-Item-Name"];
    const attempt = Number(headers["X-Attempt"]);
    const up = UPS[k++ % 2];
    const rid = (k.toString(16) + "a".repeat(32)).slice(0, 32);
    const h = { "content-type": "application/json", "X-Upstream": up, "X-Request-Id": rid };
    let st = 200;
    if (opts.status) st = opts.status(name, attempt);
    else if (name.includes("poison") || (name.includes("fail2") && attempt <= 2)) st = 500;
    else if (opts.failFirst && attempt <= opts.failFirst) st = 500;
    if (st !== 200) return new Response(JSON.stringify({ error: "mock failure" }), { status: st, headers: h });
    const m = /^c(\d+)_b(\d+)_t(\d+)(?:_|\.|$)/i.exec(name);
    const counts = m ? m.slice(1).map(Number) : [5, 0, 0];
    const boxes: unknown[] = [];
    ["car", "bus", "truck"].forEach((cls, i) => {
      for (let j = 0; j < counts[i]; j++) boxes.push({ cls, conf: 0.9, xyxy: [j * 20, 0, j * 20 + 10, 10] });
    });
    return new Response(JSON.stringify({ boxes, conf_threshold: 0.25, imgsz: 640 }), { status: 200, headers: h });
  };
  return { fetch, calls };
}

function makeDeps(db: FakeDb, fetch: FetchLike, over: Partial<DispatcherDeps> = {}): DispatcherDeps & { sleeps: number[]; logs: any[] } {
  const sleeps: number[] = [];
  const logs: any[] = [];
  return {
    db,
    tx: db.tx,
    fetch,
    baseUrl: "http://nginx:8080/",
    apiKey: "mock-local-key",
    timeoutMs: ATTEMPT_TIMEOUT_MS,
    retryDelayMs: 200,
    pausedPollMs: 1,
    idlePollMs: 1,
    concurrency: 4,
    sleep: async (ms: number) => {
      sleeps.push(ms);
    },
    log: (evt: string, f?: Record<string, unknown>) => logs.push({ evt, ...f }),
    ...over,
    sleeps,
    logs,
  };
}

const range = <T = string,>(n: number, f: (i: number) => T): T[] => Array.from({ length: n }, (_, i) => f(i + 1));
const seqOrder = (db: FakeDb) => [...db.items].filter((x) => x.seq !== null).sort((a, b) => a.seq! - b.seq!);
const short = (l: string) => l.replace(/^c5_b0_t0_/, "").replace(/\.jpg$/, "");

/** ขณะมีปกติรอ (ยังมีปกติที่ seq มากกว่า) ไม่มีด่วนติดกันเกิน 4 */
function maxUrgentRunWhileNormalWaiting(order: FItem[]): number {
  let run = 0;
  let worst = 0;
  order.forEach((it, i) => {
    if (it.urgent) {
      run++;
      const normalLater = order.slice(i + 1).some((x) => !x.urgent);
      if (normalLater) worst = Math.max(worst, run);
    } else run = 0;
  });
  return worst;
}

// ───────────────────────── G4 · ลำดับ 4:1 ─────────────────────────

describe("G4 · choosePickClass (ค่าขอบ)", () => {
  it("ด่วนติดกัน 3 → ถัดไปเป็นด่วนได้", () => expect(choosePickClass(true, true, 3)).toBe("urgent"));
  it("ด่วนติดกัน 4 → ถัดไปต้องเป็นปกติ", () => expect(choosePickClass(true, true, 4)).toBe("normal"));
  it("ไม่มีปกติรอ → ด่วนติดกันกี่รายการก็ได้", () => {
    expect(choosePickClass(true, false, 4)).toBe("urgent");
    expect(choosePickClass(true, false, 10)).toBe("urgent");
  });
  it("ไม่มีด่วน → ปกติ · คิวว่าง → null", () => {
    expect(choosePickClass(false, true, 0)).toBe("normal");
    expect(choosePickClass(false, true, 7)).toBe("normal");
    expect(choosePickClass(false, false, 0)).toBeNull();
  });
});

describe("G4 · ตัวอย่าง V9 (TC-G4-1) ด้วย 4 worker", () => {
  it("หยุด → ปกติ 10 + ด่วน 5 + ด่วน 5 → เปิด → data-seq ตรงตาราง TEST-DATA 2.4", async () => {
    const db = new FakeDb();
    const { fetch } = mockAi();
    const deps = makeDeps(db, fetch);

    db.state.paused = true; // POST /api/test/dispatcher {"paused": true}
    db.addBatch(range(10, (i) => `c5_b0_t0_n${String(i).padStart(2, "0")}.jpg`), false);
    db.addBatch(range(5, (i) => `c5_b0_t0_ua${i}.jpg`), true);
    db.addBatch(range(5, (i) => `c5_b0_t0_ub${i}.jpg`), true);

    expect((await pickNextTx(deps)).kind).toBe("paused");
    expect(db.items.every((x) => x.seq === null && x.status === "QUEUED")).toBe(true);

    db.state.paused = false; // {"paused": false}
    expect(await drain(deps, 4)).toBe(20);

    const order = seqOrder(db);
    expect(order.map((x) => x.seq)).toEqual(range(20, (i) => i)); // 1–20 ไม่ซ้ำไม่ขาด
    expect(order.map((x) => short(x.item_label))).toEqual([
      "ua1", "ua2", "ua3", "ua4", "n01", "ua5", "ub1", "ub2", "ub3", "n02", "ub4", "ub5",
      "n03", "n04", "n05", "n06", "n07", "n08", "n09", "n10",
    ]);
    expect(maxUrgentRunWhileNormalWaiting(order)).toBeLessThanOrEqual(4);
    const n03 = db.byLabel("c5_b0_t0_n03.jpg").seq!;
    expect(n03).toBe(13);
    expect(order.filter((x) => x.urgent).every((x) => x.seq! <= 12 && x.seq! < n03)).toBe(true);
    // ทุกรายการได้ผล OK ครั้งเดียว
    expect(db.items.every((x) => x.status === "OK" && x.attempts === 1)).toBe(true);
    expect(db.state.next_seq).toBe(21);
  });

  it("TC-G4-2 ไม่มีปกติรอ: ด่วน 10 ติดกันได้ · ux* มาก่อน uy*", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(range(5, (i) => `c5_b0_t0_ux${i}.jpg`), true);
    db.addBatch(range(5, (i) => `c5_b0_t0_uy${i}.jpg`), true);
    await drain(deps, 4);
    expect(seqOrder(db).map((x) => short(x.item_label))).toEqual([
      "ux1", "ux2", "ux3", "ux4", "ux5", "uy1", "uy2", "uy3", "uy4", "uy5",
    ]);
  });

  it("TC-G4-3 ในกลุ่มเดียวกันเรียงตามเวลารับ: na* ก่อน nb* ทุกตัว", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    // ชื่อของชุดหลังเรียงตามตัวอักษรก่อนชุดแรก → ต้องเรียงตาม created_at ไม่ใช่ชื่อ
    db.addBatch(["c5_b0_t0_zz1.jpg", "c5_b0_t0_zz2.jpg", "c5_b0_t0_zz3.jpg"], false);
    db.addBatch(["c5_b0_t0_aa1.jpg", "c5_b0_t0_aa2.jpg", "c5_b0_t0_aa3.jpg"], false);
    await drain(deps, 3);
    expect(seqOrder(db).map((x) => short(x.item_label))).toEqual(["zz1", "zz2", "zz3", "aa1", "aa2", "aa3"]);
  });

  it("ด่วนที่มาถึงหลัง: ปกติที่รออยู่ไม่ถูกแซงเกิน 4 ครั้งติดกัน", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(range(3, (i) => `c5_b0_t0_n${i}.jpg`), false);
    db.addBatch(range(5, (i) => `c5_b0_t0_u${i}.jpg`), true);
    db.addBatch(range(5, (i) => `c5_b0_t0_v${i}.jpg`), true);
    await drain(deps, 1);
    const order = seqOrder(db);
    expect(order.map((x) => (x.urgent ? "U" : "N")).join("")).toBe("UUUUNUUUUNUUN");
    expect(maxUrgentRunWhileNormalWaiting(order)).toBe(4);
  });

  it("paused → ไม่หยิบ ไม่ตั้ง seq ไม่เปลี่ยนตัวนับ", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(["c5_b0_t0_a.jpg"], true);
    db.state.paused = true;
    expect(await drain(deps, 4)).toBe(0);
    expect(db.items[0]).toMatchObject({ status: "QUEUED", seq: null });
    expect(db.state).toEqual({ paused: true, consecutive_urgent: 0, next_seq: 1 });
    expect(db.executed).not.toContain("selectNext");
  });

  it("seq ตั้งครั้งเดียวตอนหยิบครั้งแรก: หยิบซ้ำหลังคืนคิวคง seq และไม่เลื่อน next_seq", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(["c5_b0_t0_a.jpg", "c5_b0_t0_b.jpg"], false);
    const r1 = await pickNextTx(deps);
    expect(r1.kind === "picked" && r1.item.seq).toBe(1);
    expect(db.state.next_seq).toBe(2);
    // web เริ่มใหม่ระหว่างประมวลผล → QUEUED คง seq
    db.byLabel("c5_b0_t0_a.jpg").attempts = 1;
    expect(await recoverProcessing(deps)).toEqual({ requeued: 1, errored: 0 });
    expect(db.byLabel("c5_b0_t0_a.jpg")).toMatchObject({ status: "QUEUED", seq: 1, attempts: 1 });
    const r2 = await pickNextTx(deps);
    expect(r2.kind === "picked" && [r2.item.item_label, r2.item.seq, r2.item.attempts]).toEqual(["c5_b0_t0_a.jpg", 1, 1]);
    expect(db.state.next_seq).toBe(2);
    const r3 = await pickNextTx(deps);
    expect(r3.kind === "picked" && r3.item.seq).toBe(2);
    expect(db.state.next_seq).toBe(3);
  });

  it("SQL หยิบใช้ FOR UPDATE SKIP LOCKED · ล็อก dispatcher_state · ORDER BY created_at, item_label, id · COALESCE(seq", () => {
    expect(SQL.lockState).toMatch(/FROM dispatcher_state WHERE id = 1 FOR UPDATE$/);
    expect(SQL.selectNext).toMatch(/FOR UPDATE SKIP LOCKED/);
    expect(SQL.selectNext).toMatch(/ORDER BY created_at, item_label, id/);
    expect(SQL.markProcessing).toMatch(/seq = COALESCE\(seq, \$2\)/);
    expect(SQL.advanceState).toMatch(/consecutive_urgent = CASE WHEN \$2::boolean THEN consecutive_urgent \+ 1 ELSE 0 END/);
  });
});

// ───────────────────────── API contract ─────────────────────────

describe("API contract · คำขอไป NGINX (DESIGN.md หัวข้อ 5)", () => {
  it("POST {AI_BASE_URL}/v1/detect + Authorization Bearer · X-Item-Id · X-Item-Name · X-Attempt · body image_b64/model", async () => {
    const db = new FakeDb();
    const { fetch, calls } = mockAi();
    const deps = makeDeps(db, fetch);
    const [it] = db.addBatch(["c12_b1_t3.jpg"], false);
    await drain(deps, 1);
    expect(calls).toHaveLength(1);
    const c = calls[0];
    expect(c.url).toBe("http://nginx:8080/v1/detect");
    expect(c.headers).toMatchObject({
      Authorization: "Bearer mock-local-key",
      "Content-Type": "application/json",
      "X-Item-Id": it.id,
      "X-Item-Name": "c12_b1_t3.jpg",
      "X-Attempt": "1",
    });
    expect(c.body).toEqual({ image_b64: Buffer.from("img:c12_b1_t3.jpg").toString("base64"), model: "trained" });
  });

  it("บันทึก X-Upstream และ X-Request-Id ต่อครั้งในตาราง attempts และของครั้งสุดท้ายใน items", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(["c5_b0_t0_fail2.jpg"], false);
    await drain(deps, 1);
    const rows = db.attemptsOf("c5_b0_t0_fail2.jpg");
    expect(rows.map((a) => a.upstream)).toEqual([UPS[0], UPS[1], UPS[0]]);
    expect(rows.every((a) => /^[0-9a-f]{32}$/.test(a.request_id ?? ""))).toBe(true);
    expect(new Set(rows.map((a) => a.request_id)).size).toBe(3);
    expect(rows.map((a) => a.http_status)).toEqual([500, 500, 200]);
    expect(rows.every((a) => a.t_recv instanceof Date && a.t_recv.getTime() >= a.t_send.getTime())).toBe(true);
    const item = db.byLabel("c5_b0_t0_fail2.jpg");
    expect(item.upstream).toBe(rows[2].upstream);
    expect(item.request_id).toBe(rows[2].request_id);
  });

  it("ชื่อไฟล์นอก ASCII ส่งใน header ได้ (percent-encode เฉพาะตัวนั้น)", () => {
    expect(headerSafe("c5_b0_t0_ถนน.jpg")).toBe(`c5_b0_t0_${encodeURIComponent("ถนน")}.jpg`);
    expect(headerSafe("c5_b0_t0_poison.jpg")).toBe("c5_b0_t0_poison.jpg");
    expect(() => new Headers({ "X-Item-Name": headerSafe("ภาพ_c1.jpg") })).not.toThrow();
  });

  it("ชื่อไฟล์มี emoji / อักขระนอก BMP → percent-encode ทั้ง code point (UTF-8 4 ไบต์) ไม่โยน error", () => {
    expect(headerSafe("c3_b0_t1_🚗.jpg")).toBe("c3_b0_t1_%F0%9F%9A%97.jpg");
    expect(decodeURIComponent(headerSafe("c3_b0_t1_🚗.jpg"))).toBe("c3_b0_t1_🚗.jpg");
    // Thai + emoji หลายตัว + อักขระนอก BMP ที่ไม่ใช่ emoji (𠀀 U+20000)
    const mixed = "ถนน🚚🚌_c1_b2_t3_𠀀_poison.png";
    expect(decodeURIComponent(headerSafe(mixed))).toBe(mixed);
    expect(headerSafe(mixed)).toContain("_c1_b2_t3_");
    expect(headerSafe(mixed)).toContain("_poison.png");
    expect(() => new Headers({ "X-Item-Name": headerSafe(mixed) })).not.toThrow();
  });

  it("surrogate ไม่มีคู่ · อักขระควบคุม → ไม่โยน error และผลเป็น ASCII พิมพ์ได้เสมอ", () => {
    expect(headerSafe("a\ud83db.jpg")).toBe("a%EF%BF%BDb.jpg"); // high surrogate เดี่ยว
    expect(headerSafe("a\ude97b.jpg")).toBe("a%EF%BF%BDb.jpg"); // low surrogate เดี่ยว
    expect(headerSafe("x\ude97\ud83d.jpg")).toBe("x%EF%BF%BD%EF%BF%BD.jpg"); // สลับลำดับ = ไม่ใช่คู่
    expect(headerSafe("a\tb\r\nc\x7f.jpg")).toBe("a%09b%0D%0Ac%7F.jpg");
    for (const s of ["🚗", "\ud83d", "\ude97", "ภาพ🚗\ud83d_c1.jpg", "\u0000\u001f\u2028", "é😀𝔸"]) {
      const h = headerSafe(s);
      expect(h).toMatch(/^[\x20-\x7e]*$/);
      expect(() => new Headers({ "X-Item-Name": h })).not.toThrow();
    }
  });

  it("รายการชื่อมี emoji ส่งถึง NGINX ได้ตั้งแต่ครั้งแรก (X-Attempt 1) และได้ผลตามชื่อ ไม่จบเป็น ERROR", async () => {
    const db = new FakeDb();
    const ai = mockAi();
    // ตรวจ header แบบเดียวกับ fetch จริง (undici): Headers โยน TypeError ถ้าไม่ใช่ ByteString
    const strict: FetchLike = (url, init) => {
      new Headers(init.headers);
      return ai.fetch(url, init);
    };
    const deps = makeDeps(db, strict);
    const label = "c3_b0_t9_🚗🚚.jpg";
    db.addBatch([label], false);
    await drain(deps, 1);
    expect(ai.calls).toHaveLength(1);
    expect(ai.calls[0].headers["X-Attempt"]).toBe("1");
    expect(ai.calls[0].headers["X-Item-Name"]).toBe("c3_b0_t9_%F0%9F%9A%97%F0%9F%9A%9A.jpg");
    const item = db.byLabel(label);
    expect(item.attempts).toBe(1);
    expect(item.status).not.toBe("ERROR");
    expect(item.answer).toEqual({ car: 3, bus: 0, truck: 9 });
  });

  it("answer = จำนวนกรอบที่ conf ≥ conf_threshold ต่อคลาส · คลาสอื่นทิ้ง · ไม่มี boxes → null", () => {
    expect(
      toAnswer({
        boxes: [
          { cls: "car", conf: 0.9134 },
          { cls: "car", conf: 0.25 },
          { cls: "car", conf: 0.2499 },
          { cls: "truck", conf: 0.221 },
          { cls: "bus", conf: 0.5 },
          { cls: "person", conf: 0.99 },
        ],
        conf_threshold: 0.25,
        imgsz: 640,
      }),
    ).toEqual({ car: 2, bus: 1, truck: 0 });
    expect(toAnswer({ conf_threshold: 0.25 })).toBeNull();
    expect(toAnswer("x")).toBeNull();
  });

  it("คิดสถานะด้วย rules.ts จาก answer + ขนาดภาพจริง (TC-G5-4 · R4)", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(["c15_b0_t0_k1.jpg", "c16_b0_t0_k2.jpg", "c5_b0_t8_k3.jpg"], false);
    db.addBatch(["c5_b0_t0_s319.jpg"], false, { w: 640, h: 319 });
    await drain(deps, 2);
    expect(["c15_b0_t0_k1.jpg", "c16_b0_t0_k2.jpg", "c5_b0_t8_k3.jpg", "c5_b0_t0_s319.jpg"].map((l) => db.byLabel(l).status)).toEqual([
      "OK",
      "WARN",
      "ALERT",
      "INVALID",
    ]);
    expect(db.byLabel("c5_b0_t8_k3.jpg")).toMatchObject({ model_status: "ALERT", attempts: 1, answer: { car: 5, bus: 0, truck: 8 } });
    expect((db.byLabel("c5_b0_t8_k3.jpg").raw as any).boxes).toHaveLength(13);
  });
});

// ───────────────────────── G5 · ลองซ้ำ ─────────────────────────

describe("G5 · ลองซ้ำรวมไม่เกิน 3 ครั้ง", () => {
  it("TC-G5-2/3/4 ชุดเดียว 5 ไฟล์: fail2 → OK attempts=3 · poison → ERROR attempts=3 · อื่น ๆ attempts=1", async () => {
    const db = new FakeDb();
    const { fetch, calls } = mockAi();
    const deps = makeDeps(db, fetch);
    db.addBatch(["c5_b0_t0_fail2.jpg", "c5_b0_t0_poison.jpg", "c15_b0_t0_k1.jpg", "c16_b0_t0_k2.jpg", "c5_b0_t8_k3.jpg"], false);
    await drain(deps, 4);

    const att = (l: string) => calls.filter((c) => c.headers["X-Item-Name"] === l).map((c) => c.headers["X-Attempt"]);
    // fail2: X-Attempt 1, 2 ได้ 500 แล้วครั้งที่ 3 ได้ผล
    expect(att("c5_b0_t0_fail2.jpg")).toEqual(["1", "2", "3"]);
    expect(db.byLabel("c5_b0_t0_fail2.jpg")).toMatchObject({ status: "OK", attempts: 3 });
    expect(db.attemptsOf("c5_b0_t0_fail2.jpg").map((a) => a.n)).toEqual([1, 2, 3]);

    // poison: 500 ทุกครั้ง → ERROR · 3 แถว ไม่มีครั้งที่ 4
    expect(att("c5_b0_t0_poison.jpg")).toEqual(["1", "2", "3"]);
    expect(db.byLabel("c5_b0_t0_poison.jpg")).toMatchObject({ status: "ERROR", model_status: "ERROR", attempts: 3 });
    expect(db.attemptsOf("c5_b0_t0_poison.jpg")).toHaveLength(3);
    expect(db.attemptsOf("c5_b0_t0_poison.jpg").map((a) => [a.n, a.http_status])).toEqual([
      [1, 500],
      [2, 500],
      [3, 500],
    ]);
    expect(db.byLabel("c5_b0_t0_poison.jpg").error).toMatch(/HTTP 500/);

    for (const l of ["c15_b0_t0_k1.jpg", "c16_b0_t0_k2.jpg", "c5_b0_t8_k3.jpg"]) {
      expect(att(l)).toEqual(["1"]);
      expect(db.byLabel(l).attempts).toBe(1);
    }
    expect(calls).toHaveLength(9);
    // ระหว่างครั้งรอ 200 ms (fail2 2 ครั้ง + poison 2 ครั้ง)
    expect(deps.sleeps.filter((ms) => ms === 200)).toHaveLength(4);
  });

  it("TC-G5-1 (unit): stub ตอบ 500 แล้ว 200 → ได้ผล attempts = 2", async () => {
    const db = new FakeDb();
    const { fetch, calls } = mockAi({ failFirst: 1 });
    const deps = makeDeps(db, fetch);
    db.addBatch(["c5_b0_t0_once.jpg"], false);
    await drain(deps, 1);
    expect(calls.map((c) => c.headers["X-Attempt"])).toEqual(["1", "2"]);
    expect(db.items[0]).toMatchObject({ status: "OK", attempts: 2 });
    expect(db.attempts.map((a) => a.http_status)).toEqual([500, 200]);
  });

  it("502/504 จาก NGINX · JSON ผิดรูป · ไม่มี boxes · เชื่อมต่อไม่ได้ (http_status 0) นับเป็นล้มเหลว", async () => {
    const seq: Array<() => Promise<Response>> = [
      async () => new Response("bad gateway", { status: 502, headers: { "X-Upstream": "172.18.0.5:8000, 172.18.0.6:8000" } }),
      async () => new Response("{not json", { status: 200 }),
      async () => new Response(JSON.stringify({ conf_threshold: 0.25 }), { status: 200 }),
    ];
    const db = new FakeDb();
    let i = 0;
    const deps = makeDeps(db, async () => seq[i++]());
    db.addBatch(["c5_b0_t0_x.jpg"], false);
    await drain(deps, 1);
    expect(db.items[0]).toMatchObject({ status: "ERROR", attempts: 3 });
    expect(db.attempts.map((a) => [a.http_status, a.error])).toEqual([
      [502, "HTTP 502"],
      [200, "คำตอบไม่ใช่ JSON"],
      [200, "คำตอบไม่มี boxes"],
    ]);
    expect(db.attempts[0].upstream).toBe("172.18.0.5:8000, 172.18.0.6:8000");

    const db2 = new FakeDb();
    const deps2 = makeDeps(db2, async () => {
      throw new TypeError("fetch failed", { cause: { code: "ECONNREFUSED" } });
    });
    db2.addBatch(["c5_b0_t0_down.jpg"], false);
    await drain(deps2, 1);
    expect(db2.items[0]).toMatchObject({ status: "ERROR", attempts: 3, upstream: null });
    expect(db2.attempts.map((a) => a.http_status)).toEqual([0, 0, 0]);
    expect(db2.attempts[0].error).toMatch(/เชื่อมต่อไม่ได้.*ECONNREFUSED/);
  });

  it("TC-G5-7 ภาพเล็กที่ล้มเหลวครบ 3 ครั้งเป็น ERROR ไม่ใช่ INVALID", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(["c5_b0_t0_poison_s319.jpg"], false, { w: 640, h: 319 });
    await drain(deps, 1);
    expect(db.items[0]).toMatchObject({ status: "ERROR", attempts: 3 });
  });

  it("ไม่มีครั้งที่ 4 แม้เรียก processItem ซ้ำกับรายการที่ attempts = 3", async () => {
    const db = new FakeDb();
    const { fetch, calls } = mockAi();
    const deps = makeDeps(db, fetch);
    const [it] = db.addBatch(["c5_b0_t0_a.jpg"], false);
    it.status = "PROCESSING";
    it.attempts = MAX_ATTEMPTS;
    const item: PickedItem = { ...it, seq: 1 };
    expect(await processItem(item, deps)).toMatchObject({ status: "ERROR", attempts: 3 });
    expect(calls).toHaveLength(0);
    expect(db.attempts).toHaveLength(0);
  });

  it("รายการถูกลบระหว่างลองซ้ำ (reset) → เลิกทำ ไม่ throw", async () => {
    const db = new FakeDb();
    let n = 0;
    const deps = makeDeps(db, async () => {
      n++;
      db.items = []; // reset เกิดขึ้นระหว่างคำขอ
      db.attempts = [];
      return new Response("x", { status: 500 });
    });
    db.addBatch(["c5_b0_t0_a.jpg"], false);
    const r = await pickNextTx(deps);
    expect(r.kind).toBe("picked");
    if (r.kind === "picked") expect(await processItem(r.item, deps)).toMatchObject({ status: "GONE" });
    expect(n).toBe(1);
  });
});

describe("G5 · หมดเวลา 60 วินาที (TC-G5-5 · fake timer)", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("stub ไม่ตอบเลย → AbortController ตัดที่ 60 วินาที นับ 1 ครั้ง · ครบ 3 ครั้ง → ERROR", async () => {
    vi.useFakeTimers();
    const db = new FakeDb();
    const starts: number[] = [];
    const aborts: number[] = [];
    const hang: FetchLike = (_u, init) =>
      new Promise<Response>((_res, rej) => {
        starts.push(Date.now());
        init.signal!.addEventListener("abort", () => {
          aborts.push(Date.now());
          rej(new DOMException("This operation was aborted", "AbortError"));
        });
      });
    const deps = makeDeps(db, hang, {
      timeoutMs: ATTEMPT_TIMEOUT_MS,
      sleep: (ms) => new Promise((r) => setTimeout(r, ms)),
    });
    db.addBatch(["c5_b0_t0_hang.jpg"], false);
    const t0 = Date.now();
    const picked = await pickNextTx(deps);
    expect(picked.kind).toBe("picked");
    if (picked.kind !== "picked") return;
    const p = processItem(picked.item, deps);

    await vi.advanceTimersByTimeAsync(ATTEMPT_TIMEOUT_MS - 1);
    expect(starts).toHaveLength(1);
    expect(aborts).toHaveLength(0); // 59.999 วินาทียังไม่นับว่าล้มเหลว
    expect(db.attempts[0]).toMatchObject({ n: 1, t_recv: null });

    await vi.advanceTimersByTimeAsync(1);
    expect(aborts).toHaveLength(1);
    expect(db.attempts[0]).toMatchObject({ n: 1, http_status: 0, error: "หมดเวลา 60 วินาที" });

    await vi.advanceTimersByTimeAsync(200 + ATTEMPT_TIMEOUT_MS);
    expect(starts).toHaveLength(2);
    expect(aborts).toHaveLength(2);

    await vi.advanceTimersByTimeAsync(200 + ATTEMPT_TIMEOUT_MS);
    const r = await p;
    expect(r).toMatchObject({ status: "ERROR", attempts: 3 });
    expect(starts).toHaveLength(3);
    expect(aborts.map((a, i) => a - starts[i])).toEqual([60_000, 60_000, 60_000]);
    expect(Date.now() - t0).toBe(3 * 60_000 + 2 * 200);
    expect(db.items[0]).toMatchObject({ status: "ERROR", attempts: 3 });
    expect(db.attempts).toHaveLength(3);
  });

  it("callModel: ตอบทันเวลา (59 วินาที) ไม่นับเป็นหมดเวลา", async () => {
    vi.useFakeTimers();
    const slow: FetchLike = (_u, init) =>
      new Promise<Response>((res, rej) => {
        const t = setTimeout(() => res(new Response(JSON.stringify({ boxes: [], conf_threshold: 0.25 }), { status: 200 })), 59_000);
        init.signal!.addEventListener("abort", () => {
          clearTimeout(t);
          rej(new DOMException("aborted", "AbortError"));
        });
      });
    const p = callModel({ id: "x", item_label: "c0_b0_t0.jpg", file: Buffer.from("a") }, 1, {
      fetch: slow,
      baseUrl: "http://nginx:8080",
      apiKey: "k",
      timeoutMs: ATTEMPT_TIMEOUT_MS,
    });
    await vi.advanceTimersByTimeAsync(59_000);
    const r = await p;
    expect(r).toMatchObject({ ok: true, httpStatus: 200, answer: { car: 0, bus: 0, truck: 0 } });
  });
});

// ───────────────────────── recovery + startDispatcher ─────────────────────────

describe("เริ่มใหม่ระหว่างประมวลผล + startDispatcher", () => {
  it("PROCESSING → QUEUED คง seq/attempts · attempts = 3 → ERROR", async () => {
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    const [a, b, c] = db.addBatch(["c5_b0_t0_a.jpg", "c5_b0_t0_b.jpg", "c5_b0_t0_c.jpg"], false);
    Object.assign(a, { status: "PROCESSING", seq: 4, attempts: 2 });
    Object.assign(b, { status: "PROCESSING", seq: 5, attempts: 3 });
    Object.assign(c, { status: "OK", seq: 6, attempts: 1 });
    expect(await recoverProcessing(deps)).toEqual({ requeued: 1, errored: 1 });
    expect(a).toMatchObject({ status: "QUEUED", seq: 4, attempts: 2 });
    expect(b).toMatchObject({ status: "ERROR", seq: 5, attempts: 3 });
    expect(c).toMatchObject({ status: "OK" });
  });

  it("startDispatcher: กู้คืน แล้ว worker หยิบจนครบ · paused หยุดหยิบรายการใหม่", async () => {
    const db = new FakeDb();
    const { fetch } = mockAi();
    const deps = makeDeps(db, fetch, { concurrency: 3, sleep: (ms) => new Promise((r) => setTimeout(r, Math.min(ms, 5))) });
    const [a] = db.addBatch(["c5_b0_t0_a.jpg"], false);
    Object.assign(a, { status: "PROCESSING", seq: 1, attempts: 1 });
    db.state.next_seq = 2;
    db.addBatch(range(6, (i) => `c5_b0_t0_q${i}.jpg`), false);

    const h = await startDispatcher(deps);
    expect(await startDispatcher(deps)).toBe(h); // เรียกซ้ำได้ worker ชุดเดียว
    try {
      const until = async (f: () => boolean) => {
        for (let i = 0; i < 400 && !f(); i++) await new Promise((r) => setTimeout(r, 5));
        expect(f()).toBe(true);
      };
      await until(() => db.items.every((x) => x.status === "OK"));
      expect(a).toMatchObject({ seq: 1, attempts: 2 });
      expect(seqOrder(db).map((x) => x.seq)).toEqual([1, 2, 3, 4, 5, 6, 7]);

      db.state.paused = true;
      db.addBatch(["c5_b0_t0_late.jpg"], false);
      await new Promise((r) => setTimeout(r, 50));
      expect(db.byLabel("c5_b0_t0_late.jpg")).toMatchObject({ status: "QUEUED", seq: null });
      db.state.paused = false;
      await until(() => db.byLabel("c5_b0_t0_late.jpg").status === "OK");
      expect(db.byLabel("c5_b0_t0_late.jpg").seq).toBe(8);
    } finally {
      await h.stop();
    }
    expect(deps.logs.some((l) => l.evt === "recover" && l.requeued === 1)).toBe(true);
  });
});

// ───────────────────────── API ทดสอบ ─────────────────────────

describe("API ทดสอบ /api/test/reset · /api/test/dispatcher (DESIGN.md 6.6)", () => {
  const env = { ...process.env };
  afterEach(() => {
    process.env.ENABLE_TEST_API = env.ENABLE_TEST_API;
    process.env.TEST_KEY = env.TEST_KEY;
    if (env.ENABLE_TEST_API === undefined) delete process.env.ENABLE_TEST_API;
    if (env.TEST_KEY === undefined) delete process.env.TEST_KEY;
  });
  const req = (path: string, key?: string, body?: unknown) =>
    new Request(`http://web:3430${path}`, {
      method: "POST",
      headers: { "content-type": "application/json", ...(key !== undefined ? { "X-Test-Key": key } : {}) },
      body: body === undefined ? undefined : typeof body === "string" ? body : JSON.stringify(body),
    });

  it("ENABLE_TEST_API ไม่ใช่ 1 → 404 · X-Test-Key ไม่ตรง/ไม่มี → 403", async () => {
    process.env.ENABLE_TEST_API = "0";
    process.env.TEST_KEY = "hw-test-key";
    expect(testApiGuard(req("/api/test/reset", "hw-test-key"))?.status).toBe(404);
    process.env.ENABLE_TEST_API = "1";
    expect(testApiGuard(req("/api/test/reset"))?.status).toBe(403);
    expect(testApiGuard(req("/api/test/reset", "wrong"))?.status).toBe(403);
    expect(testApiGuard(req("/api/test/reset", "hw-test-key"))).toBeNull();
  });

  it("route ทั้ง 2 มีอยู่และ export POST · ตอบ 404/403 ผ่าน route จริง", async () => {
    const reset = await import("../app/api/test/reset/route");
    const disp = await import("../app/api/test/dispatcher/route");
    expect(typeof reset.POST).toBe("function");
    expect(typeof disp.POST).toBe("function");
    process.env.ENABLE_TEST_API = "0";
    expect((await reset.POST(req("/api/test/reset", "hw-test-key"))).status).toBe(404);
    expect((await disp.POST(req("/api/test/dispatcher", "hw-test-key", { paused: true }))).status).toBe(404);
    process.env.ENABLE_TEST_API = "1";
    process.env.TEST_KEY = "hw-test-key";
    expect((await reset.POST(req("/api/test/reset"))).status).toBe(403);
    expect((await disp.POST(req("/api/test/dispatcher", "nope", { paused: true }))).status).toBe(403);
    for (const f of ["reset", "dispatcher"]) {
      const src = readFileSync(join(__dirname, "..", "app", "api", "test", f, "route.ts"), "utf8");
      expect(src).toMatch(/export async function POST\(/);
    }
  });

  it("reset: TRUNCATE attempts, overrides, items, batches · paused=false · consecutive_urgent=0 · next_seq=1 → รายการแรกที่หยิบได้ seq 1", async () => {
    process.env.ENABLE_TEST_API = "1";
    process.env.TEST_KEY = "hw-test-key";
    const db = new FakeDb();
    const deps = makeDeps(db, mockAi().fetch);
    db.addBatch(range(7, (i) => `c5_b0_t0_v${i}.jpg`), true);
    await drain(deps, 2);
    db.state.paused = true;
    expect(db.state.next_seq).toBe(8);
    expect(db.attempts.length).toBeGreaterThan(0);

    const res = await handleTestReset(req("/api/test/reset", "hw-test-key"), { db, tx: db.tx, log: () => {} });
    expect(res.status).toBe(200);
    expect(SQL.resetTruncate).toBe("TRUNCATE attempts, overrides, items, batches");
    expect(db.items).toHaveLength(0);
    expect(db.attempts).toHaveLength(0);
    expect(db.state).toEqual({ paused: false, consecutive_urgent: 0, next_seq: 1 });

    db.addBatch(["c5_b0_t0_after.jpg"], false);
    await drain(deps, 1);
    expect(db.items[0].seq).toBe(1);
  });

  it("dispatcher: {paused:true|false} → UPDATE dispatcher_state · body ผิด → 400", async () => {
    process.env.ENABLE_TEST_API = "1";
    process.env.TEST_KEY = "hw-test-key";
    const db = new FakeDb();
    const over = { db, tx: db.tx, log: () => {} };
    let r = await handleTestDispatcher(req("/api/test/dispatcher", "hw-test-key", { paused: true }), over);
    expect(r.status).toBe(200);
    expect(await r.json()).toMatchObject({ ok: true, paused: true });
    expect(db.state.paused).toBe(true);
    r = await handleTestDispatcher(req("/api/test/dispatcher", "hw-test-key", { paused: false }), over);
    expect(db.state.paused).toBe(false);
    expect((await handleTestDispatcher(req("/api/test/dispatcher", "hw-test-key", { paused: "yes" }), over)).status).toBe(400);
    expect((await handleTestDispatcher(req("/api/test/dispatcher", "hw-test-key", "{bad"), over)).status).toBe(400);
  });

  it("resetAll ทำใน 1 ทรานแซกชัน (TRUNCATE แล้ว UPDATE dispatcher_state)", async () => {
    const db = new FakeDb();
    const seen: string[] = [];
    await resetAll({
      tx: async (fn) => {
        seen.push("BEGIN");
        const r = await fn({ query: async (s: string) => (seen.push(s), { rows: [] }) });
        seen.push("COMMIT");
        return r;
      },
    });
    expect(seen).toEqual(["BEGIN", SQL.resetLockState, SQL.resetLockTables, SQL.resetTruncate, SQL.resetState, "COMMIT"]);
    expect(SQL.resetState).toMatch(/paused = false, consecutive_urgent = 0, next_seq = 1/);
    void db;
  });
});

// ───────────────────────── PostgreSQL จริง (เลือกได้) ─────────────────────────
// TEST_DATABASE_URL=postgres://... npx vitest run src/lib/dispatcher.test.ts
// ⚠ ฐานนี้ถูก TRUNCATE (attempts overrides items batches) · ถ้ายังไม่มีตาราง จะสร้างจาก db/migrations/001_init.sql

const PG_URL = process.env.TEST_DATABASE_URL;

describe.skipIf(!PG_URL)("PostgreSQL จริง (TEST_DATABASE_URL)", () => {
  let pool: import("pg").Pool;
  let tx: DispatcherDeps["tx"];
  let userId = 0;

  beforeAll(async () => {
    const { Pool } = await import("pg");
    pool = new Pool({ connectionString: PG_URL, max: 10 });
    tx = async (fn) => {
      const c = await pool.connect();
      try {
        await c.query("BEGIN");
        const r = await fn(c as unknown as Queryable);
        await c.query("COMMIT");
        return r;
      } catch (e) {
        await c.query("ROLLBACK").catch(() => {});
        throw e;
      } finally {
        c.release();
      }
    };
    const has = await pool.query("SELECT to_regclass('public.dispatcher_state') AS t");
    if (!has.rows[0].t) {
      await pool.query(readFileSync(join(__dirname, "..", "..", "db", "migrations", "001_init.sql"), "utf8"));
    }
    await pool.query(
      `INSERT INTO users (username, password_hash, role, unit) VALUES ('b04_it_staff', 'x', 'staff', 'U1')
       ON CONFLICT (username) DO NOTHING`,
    );
    userId = (await pool.query("SELECT id FROM users WHERE username = 'b04_it_staff'")).rows[0].id;
  });

  afterAll(async () => {
    await pool?.end();
  });

  const pgDeps = (fetch: FetchLike): DispatcherDeps =>
    ({ ...makeDeps(new FakeDb(), fetch), db: pool as unknown as Queryable, tx }) as DispatcherDeps;

  async function addBatch(labels: string[], urgent: boolean, offsetMs: number, size = { w: 640, h: 640 }) {
    await tx(async (c) => {
      const b = await c.query(
        `INSERT INTO batches (user_id, unit, urgent, n_items, created_at) VALUES ($1, 'U1', $2, $3, now() + $4 * interval '1 millisecond') RETURNING id, created_at`,
        [userId, urgent, labels.length, offsetMs],
      );
      for (const l of labels) {
        await c.query(
          `INSERT INTO items (batch_id, unit, urgent, item_label, file, img_w, img_h, status, created_at)
           VALUES ($1, 'U1', $2, $3, $4, $5, $6, 'QUEUED', $7)`,
          [b.rows[0].id, urgent, l, Buffer.from(`img:${l}`), size.w, size.h, b.rows[0].created_at],
        );
      }
    });
  }

  it("V9 + G5 บน PostgreSQL: 4 worker พร้อมกัน · seq ตรงตาราง · fail2/poison · attempts ในตาราง", async () => {
    const { fetch } = mockAi();
    const deps = pgDeps(fetch);
    await resetAll(deps);
    await setPausedSql(true);
    await addBatch(range(10, (i) => `c5_b0_t0_n${String(i).padStart(2, "0")}.jpg`), false, 0);
    await addBatch(range(5, (i) => `c5_b0_t0_ua${i}.jpg`), true, 10);
    await addBatch(range(5, (i) => `c5_b0_t0_ub${i}.jpg`), true, 20);
    expect((await pickNextTx(deps)).kind).toBe("paused");
    await setPausedSql(false);
    expect(await drain(deps, 4)).toBe(20);

    const rows = (await pool.query("SELECT item_label, urgent, seq, status, attempts FROM items ORDER BY seq")).rows;
    expect(rows.map((r) => Number(r.seq))).toEqual(range(20, (i) => i));
    expect(rows.map((r) => short(r.item_label))).toEqual([
      "ua1", "ua2", "ua3", "ua4", "n01", "ua5", "ub1", "ub2", "ub3", "n02", "ub4", "ub5",
      "n03", "n04", "n05", "n06", "n07", "n08", "n09", "n10",
    ]);
    const st = (await pool.query(SQL.getState)).rows[0];
    expect(Number(st.next_seq)).toBe(21);

    await addBatch(["c5_b0_t0_fail2.jpg", "c5_b0_t0_poison.jpg", "c5_b0_t8_k3.jpg"], false, 30);
    await addBatch(["c5_b0_t0_s319.jpg"], false, 40, { w: 640, h: 319 });
    await drain(deps, 4);
    const r2 = (
      await pool.query(
        `SELECT i.item_label, i.status, i.model_status, i.attempts, i.upstream, i.request_id, i.answer,
                (SELECT count(*)::int FROM attempts a WHERE a.item_id = i.id) AS n_rows,
                (SELECT array_agg(a.n ORDER BY a.n) FROM attempts a WHERE a.item_id = i.id) AS ns,
                (SELECT bool_and(a.upstream IS NOT NULL AND a.request_id IS NOT NULL AND a.t_recv IS NOT NULL) FROM attempts a WHERE a.item_id = i.id) AS all_rec
           FROM items i WHERE i.seq > 20 ORDER BY i.seq`,
      )
    ).rows;
    const by = Object.fromEntries(r2.map((r) => [r.item_label, r]));
    expect(by["c5_b0_t0_fail2.jpg"]).toMatchObject({ status: "OK", attempts: 3, n_rows: 3, ns: [1, 2, 3], all_rec: true });
    expect(by["c5_b0_t0_poison.jpg"]).toMatchObject({ status: "ERROR", model_status: "ERROR", attempts: 3, n_rows: 3, ns: [1, 2, 3] });
    expect(by["c5_b0_t8_k3.jpg"]).toMatchObject({ status: "ALERT", attempts: 1, n_rows: 1, answer: { car: 5, bus: 0, truck: 8 } });
    expect(by["c5_b0_t0_s319.jpg"]).toMatchObject({ status: "INVALID", attempts: 1 });
    expect(UPS).toContain(by["c5_b0_t8_k3.jpg"].upstream);
  });

  it("เริ่มใหม่: PROCESSING → QUEUED คง seq · attempts=3 → ERROR · reset แล้วรายการแรกได้ seq 1", async () => {
    const deps = pgDeps(mockAi().fetch);
    await resetAll(deps);
    await addBatch(["c5_b0_t0_a.jpg", "c5_b0_t0_b.jpg"], false, 0);
    await pool.query(`UPDATE items SET status='PROCESSING', seq=7, attempts=1 WHERE item_label='c5_b0_t0_a.jpg'`);
    await pool.query(`UPDATE items SET status='PROCESSING', seq=8, attempts=3 WHERE item_label='c5_b0_t0_b.jpg'`);
    expect(await recoverProcessing(deps)).toEqual({ requeued: 1, errored: 1 });
    const rows = (await pool.query("SELECT item_label, status, seq, attempts FROM items ORDER BY item_label")).rows;
    expect(rows.map((r) => [r.status, Number(r.seq), r.attempts])).toEqual([
      ["QUEUED", 7, 1],
      ["ERROR", 8, 3],
    ]);
    // หยิบซ้ำ: คง seq 7 (ไม่ใช้ next_seq) · attempts ต่อจาก 1 → 2 · next_seq ไม่เลื่อน
    await pool.query("UPDATE dispatcher_state SET next_seq = 9 WHERE id = 1");
    await addBatch(["c5_b0_t0_c.jpg"], false, 10);
    await drain(deps, 2);
    const again = (await pool.query("SELECT item_label, status, seq, attempts FROM items ORDER BY item_label")).rows;
    expect(again.map((r) => [r.item_label, r.status, Number(r.seq), r.attempts])).toEqual([
      ["c5_b0_t0_a.jpg", "OK", 7, 2],
      ["c5_b0_t0_b.jpg", "ERROR", 8, 3],
      ["c5_b0_t0_c.jpg", "OK", 9, 1],
    ]);
    expect(Number((await pool.query(SQL.getState)).rows[0].next_seq)).toBe(10);
    await resetAll(deps);
    await addBatch(["c5_b0_t0_first.jpg"], true, 0);
    await drain(deps, 2);
    expect(Number((await pool.query("SELECT seq FROM items")).rows[0].seq)).toBe(1);
  });

  // mock-ai ตัวจริง (node ../mock-ai/server.js) + fetch จริง: TEST_MOCK_AI_URL=http://127.0.0.1:<port>
  it.skipIf(!process.env.TEST_MOCK_AI_URL)("mock-ai จริง: TC-G5-2/3/4 + ชุด 30 รายการจบภายใน 60 วินาที", async () => {
    const deps = {
      ...pgDeps((u, i) => fetch(u, i)),
      baseUrl: process.env.TEST_MOCK_AI_URL!,
      sleep: (ms: number) => new Promise<void>((r) => setTimeout(r, ms)),
    } as DispatcherDeps;
    await resetAll(deps);
    await addBatch(["c5_b0_t0_fail2.jpg", "c5_b0_t0_poison.jpg", "c15_b0_t0_k1.jpg", "c16_b0_t0_k2.jpg", "c5_b0_t8_k3.jpg", "c5_b0_t0_🚗ถนน.jpg"], false, 0);
    await addBatch(range(30, (i) => `c5_b0_t0_v${String(i).padStart(2, "0")}.jpg`), false, 10);
    const t0 = Date.now();
    await drain(deps, 4);
    const ms = Date.now() - t0;
    expect(ms).toBeLessThan(60_000);
    const rows = (await pool.query("SELECT item_label, status, attempts FROM items")).rows;
    const by = Object.fromEntries(rows.map((r) => [r.item_label, [r.status, r.attempts]]));
    expect(by["c5_b0_t0_fail2.jpg"]).toEqual(["OK", 3]);
    expect(by["c5_b0_t0_poison.jpg"]).toEqual(["ERROR", 3]);
    expect([by["c15_b0_t0_k1.jpg"], by["c16_b0_t0_k2.jpg"], by["c5_b0_t8_k3.jpg"]]).toEqual([
      ["OK", 1],
      ["WARN", 1],
      ["ALERT", 1],
    ]);
    expect(by["c5_b0_t0_🚗ถนน.jpg"]).toEqual(["OK", 1]); // emoji ในชื่อไฟล์ผ่าน fetch จริง (undici) ได้
    expect(rows.filter((r) => /_v\d\d/.test(r.item_label)).every((r) => r.status === "OK" && r.attempts === 1)).toBe(true);
    const n = (await pool.query("SELECT count(*)::int AS n FROM attempts")).rows[0].n;
    expect(n).toBe(3 + 3 + 3 + 1 + 30);
  }, 90_000);

  async function setPausedSql(p: boolean) {
    await pool.query(SQL.setPaused, [p]);
  }
});
