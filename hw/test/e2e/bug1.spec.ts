/**
 * TC-BUG-1 · การ์ดหลักฐาน (เพิ่มโดยผู้ควบคุมหลัง T12): อ่านผลรอบ BUG_MODE=1 จาก test/evidence/bughunt/report.json
 * (T12 รันจริงด้วย tools/stack.sh bug → ชุดเต็ม 111 test → tools/stack.sh up) แล้วตรวจว่าเว็บกลับเป็น BUG_MODE=0 (/api/health)
 * black-box: ใช้แค่ผลทดสอบ ไม่อ่านโค้ดเว็บหรือเฉลยบั๊ก
 */
import fs from 'fs';
import path from 'path';
import { test, expect, COMMON_USE, health, banner } from './helpers';
test.use(COMMON_USE);

function failedIds(file: string): string[] {
  const out: string[] = [];
  const walk = (s: any) => {
    for (const t of s.specs ?? []) {
      if (t.tests?.some((x: any) => x.results?.some((r: any) => r.status === 'failed' || r.status === 'timedOut'))) {
        const m = String(t.title).match(/^(TC-[A-Z0-9]+(?:-[A-Z0-9]+)*)/);
        if (m) out.push(m[1]);
      }
    }
    for (const c of s.suites ?? []) walk(c);
  };
  for (const s of JSON.parse(fs.readFileSync(file, 'utf8')).suites) walk(s);
  return [...new Set(out)].sort();
}

const esc = (s: string) => s.replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c] as string));

test('TC-BUG-1 ชุดทดสอบจับข้อบกพร่องเมื่อ BUG_MODE=1', async ({ page, request }) => {
  const dir = path.resolve(__dirname, '../evidence/bughunt');
  const ids = failedIds(path.join(dir, 'report.json'));
  const rule = (id: string) => (id.match(/^TC-(R\d|G\d+)-/) ?? [])[1];
  const rules = [...new Set(ids.map(rule).filter((r): r is string => !!r && /^(R[1-4]|G[3-6])$/.test(r)))].sort();
  const diff = fs.existsSync(path.join(dir, 'diff-vs-normal.txt')) ? fs.readFileSync(path.join(dir, 'diff-vs-normal.txt'), 'utf8').trim().split('\n') : [];
  const h = await health(request);
  const healthy = h.status === 200;
  const ok = rules.length >= 3 && healthy;
  const rows: [string, string][] = [
    ['TC ที่ไม่ผ่านเมื่อ BUG_MODE=1', ids.join(' · ') || '-'],
    ['กติกาใน R1–R4 · G3–G6 ที่จับได้', `${rules.join(' · ')} = ${rules.length} กติกา (เกณฑ์ ≥ 3)`],
    ...diff.slice(1, 6).map((l, i): [string, string] => [`ผลต่างจากรอบปกติ ${i + 1}`, l]),
    ['กลับ BUG_MODE=0 · /api/health', healthy ? `${h.status} ${h.body.slice(0, 60)}` : `ไม่ผ่าน (${h.status})`],
  ];
  await page.setContent(`<html><body style="font-family:sans-serif;margin:32px;background:#fff">
    <h2 style="margin:0 0 6px">TC-BUG-1 · ล่าบั๊ก BUG_MODE=1 · RoadCount hw-32a-2cab5t</h2>
    <div style="color:#555;margin-bottom:14px">ผลดิบ: test/evidence/bughunt/report.json · diff-vs-normal.txt (เทียบรอบ BUG_MODE=0 runB/runC)</div>
    <table style="border-collapse:collapse;font-size:17px;width:100%">${rows
      .map(([k, v]) => `<tr><td style="border:1px solid #ccc;padding:8px;width:28%;background:#f4f4f4">${esc(k)}</td><td style="border:1px solid #ccc;padding:8px">${esc(v)}</td></tr>`)
      .join('')}</table></body></html>`);
  await banner(page, `TC-BUG-1 · จับได้ ${rules.length} กติกา (${rules.join(' · ')}) · ${ok ? 'PASS' : 'FAIL'}`, ok);
  await page.waitForTimeout(6000);
  expect(rules.length).toBeGreaterThanOrEqual(3);
  expect(healthy).toBe(true);
});
