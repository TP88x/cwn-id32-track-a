#!/usr/bin/env node
// B13 · ทดสอบรวมระบบอัตโนมัติ V1–V16 (README หัวข้อ "ข้อกำหนดของเว็บเพื่อการตรวจ" ข้อ 5)
// ยิงผ่าน HTTP จริงของเว็บโหมดจำลอง (พอร์ต 3430) · ตรวจทั้ง API และ data-* ใน HTML ที่เซิร์ฟเวอร์เรนเดอร์
// ใช้: node scripts/smoke.mjs [V1 V2 ...]   env: BASE · TEST_KEY · SKIP_V16=1 · COMPOSE_DIR
// ผลลัพธ์: 1 บรรทัดต่อ 1 ข้อ  "PASS V2 ..." / "FAIL V2 ..." · บรรทัดท้าย "SUMMARY pass=.. fail=.. failed_rules=R1,G3"
import { execSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const BASE = process.env.BASE ?? "http://127.0.0.1:3430";
const TEST_KEY = process.env.TEST_KEY ?? "hw-test-key";
const PASSWORD = "Hw-test-pass";
const TAG = process.env.STUDENT_TAG ?? "hw-32a-2cab5t";
const HERE = path.dirname(fileURLToPath(import.meta.url));
const APP = process.env.COMPOSE_DIR ?? path.resolve(HERE, "..");
const FINAL = new Set(["OK", "WARN", "ALERT", "INVALID", "ERROR"]);

// ───────────── ภาพทดสอบ (PNG จริง · ขนาดจริงอยู่ใน IHDR) ─────────────
const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
const pngCache = new Map();
function png(w = 640, h = 640) {
  const k = `${w}x${h}`;
  if (pngCache.has(k)) return pngCache.get(k);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // grayscale
  const raw = Buffer.alloc((w + 1) * h, 0x80);
  for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0; // filter none
  const out = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("IDAT", zlib.deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
  pngCache.set(k, out);
  return out;
}
/** PNG ขนาดไฟล์พอดี total ไบต์ (เติม chunk เสริม "zpAd" ก่อน IEND) */
function pngOfSize(total) {
  const base = png(640, 640);
  const iend = base.subarray(base.length - 12);
  const head = base.subarray(0, base.length - 12);
  const pad = total - base.length - 12;
  if (pad < 0) throw new Error("total too small");
  const out = Buffer.concat([head, chunk("zpAd", Buffer.alloc(pad, 0x41)), iend]);
  if (out.length !== total) throw new Error(`size ${out.length} != ${total}`);
  return out;
}
/** JPEG ขั้นต่ำ: SOI + SOF0 (ขนาด w×h) + EOI — พอสำหรับโหมดจำลองที่ไม่ถอดรหัสภาพ */
function jpeg(w = 640, h = 640) {
  const sof = Buffer.from([0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 255, w >> 8, w & 255, 0x03, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), sof, Buffer.from([0xff, 0xd9])]);
}
const f = (name, bytes) => ({ name, bytes: bytes ?? (name.endsWith(".jpg") ? jpeg() : png()) });

// ───────────── HTTP + เซสชัน ─────────────
class Client {
  constructor(user) {
    this.user = user;
    this.cookie = "";
  }
  async req(p, init = {}) {
    const headers = { ...(init.headers ?? {}) };
    if (this.cookie) headers.cookie = this.cookie;
    const r = await fetch(BASE + p, { redirect: "manual", ...init, headers });
    const sc = r.headers.getSetCookie?.() ?? [];
    for (const c of sc) {
      const kv = c.split(";")[0];
      if (kv.startsWith("rc_session=")) this.cookie = kv;
    }
    return r;
  }
  async login(password = PASSWORD) {
    return this.req("/api/auth/login", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username: this.user, password }),
    });
  }
  async submit(files, urgent = false) {
    const fd = new FormData();
    for (const x of files) fd.append("files[]", new Blob([x.bytes]), x.name);
    if (urgent) fd.append("urgent", "true");
    const r = await this.req("/api/batches", { method: "POST", body: fd });
    let body = null;
    try {
      body = await r.json();
    } catch {}
    return { status: r.status, body, retryAfter: r.headers.get("retry-after") };
  }
  async results() {
    const r = await this.req("/api/results");
    if (r.status !== 200) throw new Error(`/api/results ${this.user} → ${r.status}`);
    return (await r.json()).rows;
  }
  async html(p) {
    const r = await this.req(p);
    return { status: r.status, location: r.headers.get("location"), text: r.status === 200 ? await r.text() : "" };
  }
  async override(id, status, reason) {
    const r = await this.req(`/api/results/${id}/override`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ status, reason }),
    });
    return r.status;
  }
}
const users = {};
async function as(u) {
  if (!users[u]) {
    users[u] = new Client(u);
    const r = await users[u].login();
    if (r.status !== 200) throw new Error(`login ${u} → ${r.status}`);
  }
  return users[u];
}
async function testApi(p, body) {
  const r = await fetch(BASE + p, {
    method: "POST",
    headers: { "x-test-key": TEST_KEY, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (r.status !== 200) throw new Error(`${p} → ${r.status}`);
  return r.json();
}
const reset = () => testApi("/api/test/reset");
const pause = (paused) => testApi("/api/test/dispatcher", { paused });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** แยกแท็ก <tr data-testid="X" ...> ใน HTML → รายการของ attribute */
function rowsFromHtml(html, testid) {
  const out = [];
  const re = /<tr\b([^>]*)>/g;
  let m;
  while ((m = re.exec(html))) {
    const attrs = {};
    for (const a of m[1].matchAll(/([\w-]+)="([^"]*)"/g)) attrs[a[1]] = a[2].replace(/&amp;/g, "&").replace(/&quot;/g, '"');
    if (attrs["data-testid"] === testid) out.push(attrs);
  }
  return out;
}

/** รอจนรายการชื่อ names ของผู้ใช้ c มีสถานะสุดท้ายครบ · คืน map ชื่อ → แถว API */
async function waitFinal(c, names, timeoutMs = 60_000) {
  const t0 = Date.now();
  for (;;) {
    const rows = await c.results();
    const by = new Map(rows.map((r) => [r.item, r]));
    const done = names.every((n) => by.has(n) && FINAL.has(by.get(n).status));
    if (done) return { by, ms: Date.now() - t0 };
    if (Date.now() - t0 > timeoutMs) {
      const pend = names.filter((n) => !by.has(n) || !FINAL.has(by.get(n).status));
      throw new Error(`timeout รอผล ${pend.length} รายการ เช่น ${pend.slice(0, 3).join(",")}`);
    }
    await sleep(300);
  }
}
/** ตรวจ data-status ในหน้า /results (HTML) ตรงกับที่คาด */
async function htmlStatuses(c, expect) {
  const { text } = await c.html("/results");
  const rows = rowsFromHtml(text, "result-row");
  const by = new Map(rows.map((r) => [r["data-item"], r]));
  const bad = [];
  for (const [name, st] of Object.entries(expect)) {
    const got = by.get(name)?.["data-status"];
    if (got !== st) bad.push(`${name}: คาด ${st} ได้ ${got ?? "(ไม่มีแถว)"}`);
  }
  return { bad, by };
}

// ───────────── ชุดทดสอบ ─────────────
const T = {};
const RULES = {};

T.V1 = async () => {
  const notes = [];
  const h = await fetch(BASE + "/api/health");
  const hj = await h.json().catch(() => null);
  if (h.status !== 200 || hj?.status !== "ok") throw new Error(`/api/health ${h.status} ${JSON.stringify(hj)}`);
  for (const u of ["staff1", "staff2", "reviewer1", "admin1"]) {
    const c = new Client(u);
    const r = await c.login();
    if (r.status !== 200) throw new Error(`login ${u} → ${r.status}`);
    const bad = await new Client(u).login("wrong-pass");
    if (bad.status === 200) throw new Error(`login ${u} ด้วยรหัสผิดเข้าได้`);
  }
  const lp = await (await fetch(BASE + "/login")).text();
  for (const id of ["login-username", "login-password", "login-submit", "build-stamp"])
    if (!lp.includes(`data-testid="${id}"`)) throw new Error(`/login ไม่มี ${id}`);
  if (!lp.includes(TAG)) throw new Error("build-stamp ไม่มี STUDENT_TAG");
  await reset();
  const s1 = await as("staff1");
  const items = [f("c5_b0_t0_v1.png"), f("photo.jpg")];
  const r = await s1.submit(items);
  if (r.status !== 201) throw new Error(`ส่งชุด → ${r.status} ${JSON.stringify(r.body)}`);
  const { ms } = await waitFinal(s1, items.map((x) => x.name), 30_000);
  const { bad } = await htmlStatuses(s1, { "c5_b0_t0_v1.png": "OK", "photo.jpg": "OK" });
  if (bad.length) throw new Error(bad.join("; "));
  notes.push(`health ok · login 4 บัญชี · รหัสผิดถูกปฏิเสธ · OK ใน ${ms} ms`);
  return notes.join(" ");
};

/** ส่งค่าขอบชุดหนึ่งแล้วตรวจ data-status ในหน้า /results */
async function boundary(cases) {
  await reset();
  const s1 = await as("staff1");
  const files = cases.map(([name, , w, h]) => f(name, png(w ?? 640, h ?? 640)));
  const r = await s1.submit(files);
  if (r.status !== 201) throw new Error(`ส่งชุด → ${r.status} ${JSON.stringify(r.body)}`);
  await waitFinal(s1, files.map((x) => x.name));
  const { bad } = await htmlStatuses(s1, Object.fromEntries(cases.map(([n, st]) => [n, st])));
  if (bad.length) throw new Error(bad.join("; "));
  return `${cases.length} จุดถูกครบ`;
}
RULES.V2 = "R1";
T.V2 = () =>
  boundary([
    ["c15_b0_t0.png", "OK"],
    ["c16_b0_t0.png", "WARN"],
    ["c17_b0_t0.png", "WARN"],
    ["c30_b0_t0.png", "WARN"],
    ["c31_b0_t0.png", "ALERT"],
    ["c32_b0_t0.png", "ALERT"],
  ]);
RULES.V3 = "R2";
T.V3 = () =>
  boundary([
    ["c7_b3_t0.png", "OK"],
    ["c6_b4_t0.png", "OK"],
    ["c5_b5_t0.png", "WARN"],
    ["c0_b0_t0.png", "OK"],
  ]);
RULES.V4 = "R3";
T.V4 = () =>
  boundary([
    ["c9_b0_t7.png", "WARN"],
    ["c8_b0_t8.png", "ALERT"],
    ["c7_b0_t9.png", "ALERT"],
  ]);
RULES.V5 = "R4";
T.V5 = () =>
  boundary([
    ["c5_b0_t0_h319.png", "INVALID", 640, 319],
    ["c5_b0_t0_h320.png", "OK", 640, 320],
    ["c5_b0_t0_h321.png", "OK", 640, 321],
    ["c5_b0_t0_w319.png", "INVALID", 319, 640],
  ]);
RULES.V6 = "G7";
T.V6 = () =>
  boundary([
    ["c2_b0_t8.png", "INVALID", 640, 319], // R4 + R3 → INVALID
    ["c2_b0_t8_b.png", "ALERT"], // R3 + R2 → ALERT
    ["c20_b0_t8.png", "ALERT"], // R1 WARN + R3 ALERT → ALERT
    ["c40_b0_t0_s.png", "INVALID", 300, 300], // R1 ALERT + R4 → INVALID
    ["c10_b6_t0.png", "WARN"], // R2 WARN + R1 WARN (T16)
  ]);

RULES.V7 = "G1,G2";
T.V7 = async () => {
  await reset();
  const s1 = await as("staff1");
  const batch = (n, p) => Array.from({ length: n }, (_, i) => f(`${p}_${String(i + 1).padStart(2, "0")}.png`));
  const exp = [];
  const r30 = await s1.submit(batch(30, "c1_b0_t0_g1a"));
  exp.push(["30 รายการ", r30.status, 201]);
  const r31 = await s1.submit(batch(31, "c1_b0_t0_g1b"));
  exp.push(["31 รายการ", r31.status, 400]);
  const r0 = await s1.submit([]);
  exp.push(["0 รายการ", r0.status, 400]);
  const max = 5 * 1024 * 1024;
  const rMax = await s1.submit([f("c1_b0_t0_5mb.png", pngOfSize(max))]);
  exp.push(["5 MiB พอดี", rMax.status, 201]);
  const rOver = await s1.submit([f("c1_b0_t0_5mb1.png", pngOfSize(max + 1)), f("c1_b0_t0_ok.png")]);
  exp.push(["5 MiB + 1", rOver.status, 400]);
  const rType = await s1.submit([f("c1_b0_t0_txt.png", Buffer.from("not an image")), f("c1_b0_t0_ok2.png")]);
  exp.push(["ไฟล์ผิดชนิด", rType.status, 400]);
  const bad = exp.filter(([, got, want]) => got !== want).map(([k, got, want]) => `${k}: คาด ${want} ได้ ${got}`);
  const rows = await s1.results();
  const names = new Set(rows.map((r) => r.item));
  if (rows.length !== 31) bad.push(`จำนวนรายการที่บันทึก ${rows.length} (คาด 31)`);
  for (const n of ["c1_b0_t0_g1b_01.png", "c1_b0_t0_5mb1.png", "c1_b0_t0_ok.png", "c1_b0_t0_ok2.png"])
    if (names.has(n)) bad.push(`${n} ถูกบันทึกทั้งที่ชุดถูกปฏิเสธ`);
  if (bad.length) throw new Error(bad.join("; "));
  return "30/31/0 · 5MiB/5MiB+1 · ผิดชนิด ถูกครบ";
};

RULES.V8 = "G3";
T.V8 = async () => {
  await reset();
  await pause(true);
  try {
    const s1 = await as("staff1");
    const b = (n, p) => Array.from({ length: n }, (_, i) => f(`${p}_${i + 1}.png`));
    const bad = [];
    const r4 = await s1.submit(b(4, "c1_b0_t0_u4"), true);
    if (r4.status !== 201) bad.push(`ด่วน 4 → ${r4.status}`);
    const r5 = await s1.submit(b(5, "c1_b0_t0_u5"), true);
    if (r5.status !== 201) bad.push(`ด่วน 5 → ${r5.status}`);
    const r6 = await s1.submit(b(6, "c1_b0_t0_u6"), true);
    if (r6.status !== 400) bad.push(`ด่วน 6 → ${r6.status} (คาด 400)`);
    const n1 = await s1.submit(b(2, "c1_b0_t0_n"), false);
    if (n1.status !== 201) bad.push(`ปกติ 2 → ${n1.status}`);
    const { text } = await s1.html("/results");
    const rows = rowsFromHtml(text, "result-row");
    if (rows.some((r) => r["data-item"].startsWith("c1_b0_t0_u6"))) bad.push("ชุดด่วน 6 ถูกบันทึก");
    for (const r of rows) {
      const want = r["data-item"].startsWith("c1_b0_t0_u") ? "true" : "false";
      if (r["data-urgent"] !== want) bad.push(`${r["data-item"]} data-urgent=${r["data-urgent"]}`);
    }
    if (rows.length !== 11) bad.push(`แถว ${rows.length} (คาด 11)`);
    if (bad.length) throw new Error(bad.join("; "));
    return "ด่วน 4/5 รับ · 6 ปฏิเสธ · data-urgent ถูก";
  } finally {
    await pause(false);
  }
};

RULES.V9 = "G4";
T.V9 = async () => {
  await reset();
  await pause(true);
  const s1 = await as("staff1");
  const names = [];
  const mk = (n, p) => Array.from({ length: n }, (_, i) => {
    const x = f(`${p}_${String(i + 1).padStart(2, "0")}.png`);
    names.push(x.name);
    return x;
  });
  const a = await s1.submit(mk(10, "c1_b0_t0_n"), false);
  await sleep(20);
  const b = await s1.submit(mk(5, "c1_b0_t0_ua"), true);
  await sleep(20);
  const c = await s1.submit(mk(5, "c1_b0_t0_ub"), true);
  if ([a, b, c].some((r) => r.status !== 201)) throw new Error(`ส่งชุด ${a.status}/${b.status}/${c.status}`);
  {
    const rows = await s1.results();
    if (rows.some((r) => r.seq !== "")) throw new Error("มี data-seq ก่อนเปิด Dispatcher");
  }
  await pause(false);
  await waitFinal(s1, names);
  const { text } = await s1.html("/results");
  const rows = rowsFromHtml(text, "result-row")
    .map((r) => ({ item: r["data-item"], urgent: r["data-urgent"] === "true", seq: Number(r["data-seq"]) }))
    .sort((x, y) => x.seq - y.seq);
  const bad = [];
  const seqs = rows.map((r) => r.seq);
  if (seqs.join(",") !== Array.from({ length: 20 }, (_, i) => i + 1).join(",")) bad.push(`data-seq ไม่ใช่ 1..20: ${seqs.join(",")}`);
  let run = 0;
  rows.forEach((r, i) => {
    const normalWaiting = rows.slice(i + 1).some((x) => !x.urgent);
    run = r.urgent ? run + 1 : 0;
    if (r.urgent && run > 4 && normalWaiting) bad.push(`ด่วนติดกัน ${run} ที่ seq ${r.seq}`);
  });
  const normals = rows.filter((r) => !r.urgent);
  const third = normals[2]?.seq ?? Infinity;
  if (rows.some((r) => r.urgent && r.seq > third)) bad.push(`มีด่วนถูกหยิบหลังปกติรายการที่ 3 (seq ${third})`);
  // ในกลุ่มเดียวกันเรียงตามเวลาที่รับ
  const order = (u) => rows.filter((r) => r.urgent === u).map((r) => r.item);
  const sortedN = [...order(false)].sort();
  if (order(false).join() !== sortedN.join()) bad.push("ปกติไม่เรียงตามเวลารับ");
  if (order(true).join() !== [...order(true)].sort().join()) bad.push("ด่วนไม่เรียงตามเวลารับ");
  if (bad.length) throw new Error(bad.join("; "));
  return `ลำดับ ${rows.map((r) => (r.urgent ? "U" : "N")).join("")}`;
};

RULES.V10 = "G5";
T.V10 = async () => {
  await reset();
  const s1 = await as("staff1");
  const items = [f("c3_b0_t0_fail2.png"), f("poison.png"), f("c4_b0_t0_x.png"), f("c16_b0_t0_x.png")];
  const r = await s1.submit(items);
  if (r.status !== 201) throw new Error(`ส่งชุด → ${r.status}`);
  await waitFinal(s1, items.map((x) => x.name));
  const { text } = await s1.html("/results");
  const by = new Map(rowsFromHtml(text, "result-row").map((x) => [x["data-item"], x]));
  const bad = [];
  const chk = (n, st, att) => {
    const x = by.get(n);
    if (!x) return bad.push(`${n} ไม่มีแถว`);
    if (x["data-status"] !== st) bad.push(`${n} status ${x["data-status"]} (คาด ${st})`);
    if (att !== undefined && x["data-attempts"] !== String(att)) bad.push(`${n} attempts ${x["data-attempts"]} (คาด ${att})`);
  };
  chk("c3_b0_t0_fail2.png", "OK", 3);
  chk("poison.png", "ERROR", 3);
  chk("c4_b0_t0_x.png", "OK", 1);
  chk("c16_b0_t0_x.png", "WARN", 1);
  if (bad.length) throw new Error(bad.join("; "));
  return "fail2 → OK attempts 3 · poison → ERROR attempts 3 · อื่นครบ";
};

RULES.V11 = "G6";
T.V11 = async () => {
  await reset();
  await pause(true);
  try {
    const s1 = await as("staff1");
    const s2 = await as("staff2");
    const bad = [];
    let k = 0;
    const mk = (n) => Array.from({ length: n }, () => f(`c1_b0_t0_q${String(++k).padStart(3, "0")}.png`));
    for (let i = 0; i < 6; i++) {
      const r = await (i % 2 ? s2 : s1).submit(mk(30));
      if (r.status !== 201) bad.push(`ชุดที่ ${i + 1} → ${r.status}`);
    }
    const r199 = await s1.submit(mk(19)); // P + n = 199
    if (r199.status !== 201) bad.push(`P+n=199 → ${r199.status}`);
    const r200 = await s1.submit(mk(1)); // 200
    if (r200.status !== 201) bad.push(`P+n=200 → ${r200.status}`);
    const r201 = await s2.submit(mk(1)); // 201
    if (r201.status !== 429) bad.push(`P+n=201 → ${r201.status} (คาด 429)`);
    if (r201.retryAfter !== "60") bad.push(`Retry-After=${r201.retryAfter} (คาด 60)`);
    const r30 = await s2.submit(mk(30)); // P + n = 230 → ⌈30/8⌉×60 = 240
    if (r30.status !== 429 || r30.retryAfter !== "240") bad.push(`P+n=230 → ${r30.status} Retry-After=${r30.retryAfter} (คาด 429/240)`);
    const ru = await s1.submit([f("c1_b0_t0_urgent.png")], true);
    if (ru.status !== 201) bad.push(`ชุดด่วนขณะคิวเต็ม → ${ru.status}`);
    const all = [...(await s1.results()), ...(await s2.results())];
    if (all.length !== 201) bad.push(`รายการในระบบ ${all.length} (คาด 201)`);
    // telemetry-pending = รายการปกติที่ค้าง
    const ad = await as("admin1");
    const t = await (await ad.req("/api/telemetry")).json();
    if (t.pending !== 200) bad.push(`telemetry pending ${t.pending} (คาด 200)`);
    if (bad.length) throw new Error(bad.join("; "));
    return "199/200 รับ · 201 → 429 Retry-After 60 · ด่วนยังรับ · pending 200";
  } finally {
    await pause(false);
  }
};

T.V12 = async () => {
  await reset();
  const s1 = await as("staff1");
  const rv = await as("reviewer1");
  const ad = await as("admin1");
  const items = [f("c20_b0_t0_ov.png")];
  if ((await s1.submit(items)).status !== 201) throw new Error("ส่งชุดไม่ได้");
  const { by } = await waitFinal(s1, items.map((x) => x.name));
  const id = by.get("c20_b0_t0_ov.png").id;
  const bad = [];
  const exp = (k, got, want) => got !== want && bad.push(`${k}: ${got} (คาด ${want})`);
  exp("staff1 แก้ผล", await s1.override(id, "OK", "abcdefghijk"), 403);
  exp("admin1 แก้ผล", await ad.override(id, "OK", "abcdefghijk"), 403);
  exp("เหตุผล 9", await rv.override(id, "OK", "abcdefghi"), 400);
  exp("เหตุผล 9 + ช่องว่างหัวท้าย", await rv.override(id, "OK", "   abcdefghi   "), 400);
  exp("เหตุผล 10", await rv.override(id, "OK", "abcdefghij"), 200);
  exp("เหตุผล 11", await rv.override(id, "ALERT", "abcdefghijk"), 200);
  const { text } = await rv.html("/results");
  const row = rowsFromHtml(text, "result-row").find((r) => r["data-item"] === "c20_b0_t0_ov.png");
  if (!row) bad.push("ไม่มีแถว");
  else {
    exp("data-status", row["data-status"], "ALERT");
    exp("data-original-status", row["data-original-status"], "WARN");
  }
  if (!text.includes('data-testid="override-open"')) bad.push("reviewer ไม่เห็น override-open");
  const st = await s1.html("/results");
  if (st.text.includes('data-testid="override-open"')) bad.push("staff1 เห็น override-open");
  if (bad.length) throw new Error(bad.join("; "));
  return "สิทธิ์ · 9/10/11 ตัวอักษร · สถานะเดิม WARN ยังอยู่";
};

/** ส่งชุดหลายชุดของผู้ใช้ c (แบ่งชุดละ ≤ 30) แล้วรอผล */
async function submitMany(c, specs) {
  const all = [];
  for (const [prefix, n] of specs) for (let i = 1; i <= n; i++) all.push(f(`${prefix}_${String(i).padStart(3, "0")}.png`));
  for (let i = 0; i < all.length; i += 30) {
    const r = await c.submit(all.slice(i, i + 30));
    if (r.status !== 201) throw new Error(`ส่งชุด → ${r.status} ${JSON.stringify(r.body)}`);
  }
  return waitFinal(c, all.map((x) => x.name), 90_000);
}
async function reportRows(rv) {
  const { text, status } = await rv.html("/report");
  if (status !== 200) throw new Error(`/report → ${status}`);
  for (const id of ["report-date", "report-export-csv"]) if (!text.includes(`data-testid="${id}"`)) throw new Error(`/report ไม่มี ${id}`);
  const rows = rowsFromHtml(text, "report-row");
  return new Map(rows.map((r) => [r["data-unit"], r]));
}
RULES.V13 = "G9,G10,G11";
T.V13 = async () => {
  const bad = [];
  const rv = await as("reviewer1");
  const s1 = await as("staff1");
  const s2 = await as("staff2");
  const exp = (k, got, want) => got !== want && bad.push(`${k}: ${got} (คาด ${want})`);
  // ชุด A: U1 = 7 OK + 3 WARN + 1 INVALID → 70.0 none · U2 = 51 OK + 22 WARN → 69.9 red
  await reset();
  await submitMany(s1, [["c1_b0_t0_a", 7], ["c16_b0_t0_a", 3]]);
  const inv = [f("c1_b0_t0_inv.png", png(640, 319))];
  if ((await s1.submit(inv)).status !== 201) throw new Error("ส่ง INVALID ไม่ได้");
  await waitFinal(s1, [inv[0].name]);
  const w = await submitMany(s2, [["c1_b0_t0_b", 51], ["c16_b0_t0_b", 22]]);
  let m = await reportRows(rv);
  exp("U1 ok-rate", m.get("U1")?.["data-ok-rate"], "70.0");
  exp("U1 alert", m.get("U1")?.["data-alert"], "none");
  exp("U1 total", m.get("U1")?.["data-total"], "11");
  exp("U1 n-invalid", m.get("U1")?.["data-n-invalid"], "1");
  exp("U2 ok-rate", m.get("U2")?.["data-ok-rate"], "69.9");
  exp("U2 alert", m.get("U2")?.["data-alert"], "red");
  // CSV ตรงกับ report-row
  const csvR = await rv.req("/api/report/csv");
  const csv = (await csvR.text()).trim().split(/\r?\n/);
  exp("CSV header", csv[0], "date,unit,total,ok,warn,alert,invalid,error,ok_rate");
  for (const line of csv.slice(1)) {
    const [date, unit, total, ok, warn, alert, invalid, error, okRate] = line.split(",");
    const r = m.get(unit);
    if (!r) {
      bad.push(`CSV unit ${unit} ไม่มีใน report-row`);
      continue;
    }
    const pairs = [[total, "data-total"], [ok, "data-n-ok"], [warn, "data-n-warn"], [alert, "data-n-alert"], [invalid, "data-n-invalid"], [error, "data-n-error"], [okRate, "data-ok-rate"]];
    for (const [v, k] of pairs) exp(`CSV ${unit} ${k}`, v, r[k]);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) bad.push(`CSV date ${date}`);
  }
  if (csv.length !== 3) bad.push(`CSV ${csv.length - 1} แถว (คาด 2)`);
  // แก้ผล U2 WARN → OK 1 รายการ → 52/73 = 71.2 none
  const id = w.by.get("c16_b0_t0_b_001.png").id;
  exp("override", await rv.override(id, "OK", "ตรวจด้วยตาแล้วรถน้อย"), 200);
  m = await reportRows(rv);
  exp("U2 หลังแก้ผล ok-rate", m.get("U2")?.["data-ok-rate"], "71.2");
  exp("U2 หลังแก้ผล alert", m.get("U2")?.["data-alert"], "none");
  // ชุด B: U1 = 47 OK + 20 WARN → 70.1 none · U2 ไม่มีรายการ → NA
  await reset();
  await submitMany(s1, [["c1_b0_t0_c", 47], ["c16_b0_t0_c", 20]]);
  m = await reportRows(rv);
  exp("U1 70.1", m.get("U1")?.["data-ok-rate"], "70.1");
  exp("U1 70.1 alert", m.get("U1")?.["data-alert"], "none");
  exp("U2 NA", m.get("U2")?.["data-ok-rate"], "NA");
  exp("U2 NA alert", m.get("U2")?.["data-alert"], "none");
  if (bad.length) throw new Error(bad.join("; "));
  return "69.9 แดง · 70.0/70.1 ไม่แดง · INVALID ไม่นับ · แก้ผลแล้วเปลี่ยน · CSV ตรง";
};

RULES.V14 = "G12";
T.V14 = async () => {
  await reset();
  const s1 = await as("staff1");
  const s2 = await as("staff2");
  const ad = await as("admin1");
  const rv = await as("reviewer1");
  const bad = [];
  const items = [f("c1_b0_t0_u1only.png")];
  if ((await s1.submit(items)).status !== 201) throw new Error("ส่งชุดไม่ได้");
  const { by } = await waitFinal(s1, [items[0].name]);
  const id = by.get(items[0].name).id;
  const st2 = await s2.html("/results");
  if (st2.text.includes("c1_b0_t0_u1only")) bad.push("staff2 เห็นรายการของ U1 ใน /results");
  if ((await s2.results()).length) bad.push("staff2 เห็นรายการของ U1 ใน API");
  if ((await s2.req(`/api/results/${id}/image`)).status !== 403) bad.push("staff2 เปิดภาพของ U1 ได้");
  const rvRows = rowsFromHtml((await rv.html("/results")).text, "result-row");
  if (!rvRows.some((r) => r["data-item"] === items[0].name)) bad.push("reviewer1 ไม่เห็นรายการ U1");
  const adSub = await ad.submit([f("c1_b0_t0_admin.png")]);
  if (adSub.status !== 403) bad.push(`admin1 ส่งงาน → ${adSub.status}`);
  if ((await ad.override(id, "OK", "abcdefghijk")) !== 403) bad.push("admin1 แก้ผลได้");
  const adSubmitPage = await ad.html("/submit");
  if (adSubmitPage.status === 200) bad.push("admin1 เปิด /submit ได้");
  const rvSub = await rv.submit([f("c1_b0_t0_rv.png")]);
  if (rvSub.status !== 403) bad.push(`reviewer1 ส่งงาน → ${rvSub.status}`);
  const tel = await s1.html("/telemetry");
  if (!(tel.status === 403 || (tel.status >= 300 && tel.status < 400 && /\/login/.test(tel.location ?? ""))))
    bad.push(`staff1 เปิด /telemetry → ${tel.status} ${tel.location ?? ""}`);
  if ((await s1.req("/api/telemetry")).status !== 403) bad.push("staff1 เรียก /api/telemetry ได้");
  const rep = await s1.html("/report");
  if (rep.status === 200) bad.push("staff1 เปิด /report ได้");
  const adRes = await ad.html("/results");
  if (adRes.status === 200) bad.push("admin1 เปิด /results ได้");
  const anon = await new Client("anon").html("/results");
  if (anon.status === 200) bad.push("ไม่ล็อกอินเปิด /results ได้");
  if (bad.length) throw new Error(bad.join("; "));
  return "แยกหน่วยงาน · admin ส่ง/แก้ไม่ได้ · staff เข้า /telemetry ไม่ได้";
};

function logUpstreams() {
  const p = path.join(APP, "logs", "nginx_access.log");
  if (!fs.existsSync(p)) return { exists: false, set: new Set(), lines: 0, tagged: true };
  const lines = fs.readFileSync(p, "utf8").trim().split("\n").filter(Boolean);
  const set = new Set();
  let tagged = true;
  for (const l of lines) {
    const parts = l.split("|");
    if (parts[parts.length - 1] !== TAG) tagged = false;
    for (const a of (parts[2] ?? "").split(",").map((s) => s.trim())) if (/^\d+\.\d+\.\d+\.\d+:\d+$/.test(a)) set.add(a);
  }
  return { exists: true, set, lines: lines.length, tagged };
}
T.V15 = async () => {
  await reset();
  const s1 = await as("staff1");
  const ad = await as("admin1");
  const items = Array.from({ length: 30 }, (_, i) => f(`c2_b1_t0_lb${String(i + 1).padStart(2, "0")}.png`));
  const t0 = Date.now();
  if ((await s1.submit(items)).status !== 201) throw new Error("ส่งชุดไม่ได้");
  await waitFinal(s1, items.map((x) => x.name), 60_000);
  const sec = ((Date.now() - t0) / 1000).toFixed(1);
  const { text, status } = await ad.html("/telemetry");
  if (status !== 200) throw new Error(`admin1 /telemetry → ${status}`);
  const rows = rowsFromHtml(text, "upstream-row");
  const bad = [];
  if (!text.includes('data-testid="telemetry-pending"')) bad.push("ไม่มี telemetry-pending");
  if (rows.length !== 2) bad.push(`upstream-row ${rows.length} แถว (คาด 2)`);
  for (const r of rows) if (!(Number(r["data-count"]) > 0)) bad.push(`${r["data-upstream"]} data-count=${r["data-count"]}`);
  const lg = logUpstreams();
  if (!lg.exists) bad.push("ไม่มี logs/nginx_access.log");
  if (lg.set.size < 2) bad.push(`nginx_access.log มี upstream ${lg.set.size} ที่อยู่`);
  if (!lg.tagged) bad.push("บางบรรทัดในล็อกไม่มีป้าย tag");
  for (const r of rows) if (!lg.set.has(r["data-upstream"])) bad.push(`${r["data-upstream"]} ไม่อยู่ในล็อก`);
  if (bad.length) throw new Error(bad.join("; "));
  return `30 รายการเสร็จใน ${sec} s · ${rows.map((r) => `${r["data-upstream"]}=${r["data-count"]}`).join(" ")} · ล็อก ${lg.set.size} ที่อยู่`;
};

T.V16 = async () => {
  if (process.env.SKIP_V16 === "1") return "SKIP";
  const dc = (cmd) => execSync(`docker compose ${cmd}`, { cwd: APP, stdio: "pipe" }).toString();
  await reset();
  const s1 = await as("staff1");
  const ad = await as("admin1");
  dc("stop mock-ai-1");
  try {
    await sleep(10_000);
    const items = Array.from({ length: 20 }, (_, i) => f(`c3_b0_t0_fo${String(i + 1).padStart(2, "0")}.png`));
    const t0 = Date.now();
    const r = await s1.submit(items);
    if (r.status !== 201) throw new Error(`ส่งชุด → ${r.status}`);
    const { by } = await waitFinal(s1, items.map((x) => x.name), 90_000);
    const sec = ((Date.now() - t0) / 1000).toFixed(1);
    const errs = items.filter((x) => by.get(x.name).status === "ERROR").length;
    const bad = items.filter((x) => by.get(x.name).status !== "OK").map((x) => `${x.name}=${by.get(x.name).status}`);
    const t = await (await ad.req("/api/telemetry")).json();
    const tel = t.upstreams.map((u) => `${u.upstream}:${u.state}:${u.count}`).join(" ");
    if (errs || bad.length) throw new Error(`ERROR ${errs} รายการ · ${bad.slice(0, 5).join(" ")}`);
    return `หยุด mock-ai-1 แล้ว 20 รายการได้ OK ครบใน ${sec} s · telemetry ${tel}`;
  } finally {
    dc("start mock-ai-1");
  }
};

// ───────────── main ─────────────
const want = process.argv.slice(2).filter((a) => /^V\d+$/.test(a));
const order = Object.keys(T).filter((k) => !want.length || want.includes(k));
const failedRules = [];
let pass = 0;
let fail = 0;
for (const k of order) {
  const t0 = Date.now();
  try {
    const note = await T[k]();
    pass++;
    console.log(`PASS ${k}${RULES[k] ? ` [${RULES[k]}]` : ""} (${((Date.now() - t0) / 1000).toFixed(1)}s) ${note}`);
  } catch (e) {
    fail++;
    if (RULES[k]) failedRules.push(...RULES[k].split(","));
    console.log(`FAIL ${k}${RULES[k] ? ` [${RULES[k]}]` : ""} (${((Date.now() - t0) / 1000).toFixed(1)}s) ${e?.message ?? e}`);
  }
}
try {
  await reset();
} catch {}
console.log(`SUMMARY pass=${pass} fail=${fail} failed_rules=${failedRules.join(",") || "-"} tag=${TAG}`);
process.exit(fail ? 1 : 0);
