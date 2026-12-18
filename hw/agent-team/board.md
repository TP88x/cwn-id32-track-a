# board.md · run roadcount-32a-20261218-211724
กระดานความรู้กลาง: อ่านก่อนเริ่มงาน เพิ่มข้อค้นพบแบบต่อท้ายเท่านั้น (ระบุผู้เขียนและเวลา)

- [2026-12-18 21:20:00 · B08#A@yolo2] The `objects.category` ClassLabel in Francesco/vehicles-q0x2v has 13 names, not 12. Index 0 is 'vehicles', the Roboflow super-category, and the problem's table doesn't include it. It has 0 boxes in train and validation, so class-map.json puts it in `ignore`. Indices 1 to 12 match the table in 01_roadcount.md §2. The setup script should drop category 0 and stop with an error on any category not in the map.

- [2026-12-18 21:20:00 · B08#A@yolo2] Box counts from a full scan of the real data: train has 2,634 images and 31,905 boxes (12.1 per image). Validation has 458 images and 6,222 boxes (13.6 per image). The 13.9 per image in the problem doesn't match either split, so it probably comes from the full dataset including test. Don't use 13.9 as a test target for train or validation counts.

- [2026-12-18 21:20:00 · B08#A@yolo2] The validation split has no category 3 (bus-l-) boxes at all, so bus in validation comes only from categories 1, 4 and 7. Don't write a test that expects every category to appear in every split.

- [2026-12-18 21:20:42 · B08@yolo3] ผู้ตัดสิน B08 ยืนยันเองแล้วว่า features.objects.category ของ HF มี 13 ชื่อ index 0='vehicles' ที่ไม่อยู่ในตารางโจทย์ ส่วน index 1-12 ตรงกับตารางหัวข้อ 2 · สแกน validation ได้ 458 ภาพ/6,222 กรอบ ไม่มี category 0 และ 3 ตรงกับตัวเลขของ B08#A · คีย์ใน class-map.json ที่เลือกคือ map (สตริงเลข category → เลขคลาส) และ ignore=[0] ให้สคริปต์ prepare อ่านคีย์ map

- [2026-12-18 21:22:17 · B01@yolo1] compose คาดว่าบล็อก NGINX จะวางเทมเพลตที่ `nginx/default.conf.template`. ผมใช้ image `nginx:1.27` และ envsubst แทน `${AI_API_KEY}` (`NGINX_ENVSUBST_FILTER=^AI_`), mount `./logs` ไว้ที่ `/var/log/hw`.

- [2026-12-18 21:22:17 · B01@yolo1] compose build mock-ai จาก `./mock-ai` (ต้องมี Dockerfile). mock ฟังที่ port 8000 ตาม env `PORT`, `MOCK_DELAY_MS`, `AI_API_KEY`.

- [2026-12-18 21:22:17 · B01@yolo1] Dispatcher ต้อง export `startDispatcher()` จาก `web/src/lib/dispatcher.ts`. `src/instrumentation.ts` เรียก `initDatabase()` (migrate + seed) ก่อน แล้วค่อยเรียก `startDispatcher()`.

- [2026-12-18 21:22:17 · B01@yolo1] ฐานข้อมูลมี `users`, `batches`, `items`, `attempts`, `overrides`, `dispatcher_state` (แถว id=1 ถูกสร้างแล้ว). `lib/db.ts` export `pool`, `query()` และ `tx(fn)`. `lib/config.ts` export `config` และ `bugMode()`.

- [2026-12-18 21:22:17 · B01@yolo1] `web/src/lib/config.ts` มี `mockUpstreamHosts` (ค่าเริ่มต้น mock-ai-0, mock-ai-1) กับ `mockUpstreamPort` (ค่าเริ่มต้น 8000) สำหรับ `/telemetry` ใน DNS lookup. compose ตั้ง env `MOCK_UPSTREAM_HOSTS` และ `MOCK_UPSTREAM_PORT` ให้แล้ว.

- [2026-12-18 21:23:32 · B02#w1@yolo1] `web/src/lib/rules.ts` exports `evaluateStatus(answer:{car,bus,truck}, size?:{width,height}|null)` → `{status, hits:[{rule,status,detail}], total, heavy}` and `computeStatus(...)` → `Status`. Pass the real image size read from the header to get the R4 check. Pass `null` or no size to skip R4 (use this for `status_agreement`, which uses only R1–R3 + G7). It also exports `highestStatus()` and `STATUS_RANK` for G7.

- [2026-12-18 21:23:32 · B02#w1@yolo1] `rules.ts` calls `bugMode()` at 2 points (the R1 ALERT threshold 31→32 and R2 `>`→`>=`). `bugMode()` is read fresh on every call, so the only remaining `bugMode()` point allowed is in `admission.ts` (G3).

- [2026-12-18 21:23:36 · B07@yolo2] B07 เสร็จที่ `web/src/lib/report.ts` ส่วนที่ยังไม่ได้ทำคือหน้า `/report` · `/telemetry` กับ route `/api/report` · `/api/report/csv` · `/api/telemetry` (เพราะต้องใช้ session จาก B06) ผู้ทำต่อ (B06 หรือ B13) เรียกใช้ได้ตามนี้:

- [2026-12-18 21:23:36 · B07@yolo2] `/api/telemetry` อ่าน `attempts.upstream` เป็นค่าดิบของ `X-Upstream` และใช้ `http_status` · `t_recv` · `t_send` B04 ต้องบันทึกค่าเหล่านี้ตามจริง และใส่ที่อยู่ในรูป `ip:port` เหมือนที่ NGINX ส่งมา

- [2026-12-18 21:25:12 · B03@yolo1] B03 is done. `lib/admission.ts` exports `validateBatch` (checks G1→G3→G2 and reads width/height from the JPEG SOF or PNG IHDR), `retryAfterSeconds`, `capacityCheck`, `admitBatch(client, who, files, urgent)` (takes `pg_advisory_xact_lock(6)`, counts P, inserts batches and items as QUEUED) and `submitBatch(tx, who, files, urgent)`. A 429 throws inside tx so the transaction rolls back. `bugMode()` is used in only one place, `urgentLimit()`: 5, or 6 when `BUG_MODE=1`.

- [2026-12-18 21:25:12 · B03@yolo1] `POST /api/batches` takes multipart `files[]` (or `files`) plus `urgent` (true/1/on). It returns 201 `{batch_id,n}` · 400 `{error,rule}` · 429 `{error:"คิวงานปกติเต็ม",retry_after}` with a `Retry-After` header · 401 when not logged in · 403 when the role isn't staff.

- [2026-12-18 21:25:12 · B03@yolo1] For B06 and B13: there is no session lib yet, so route.ts reads a JWT HS256 from the `rc_session`, `session` or `roadcount_session` cookie, signed with `config.sessionSecret`. It accepts the claim `uid`, `id`, `userId` or `sub` (users.id) or `username`, then reads role and unit from the users table. If B06 uses a different cookie name or claims, B13 should change `currentUser()` in route.ts to use lib/auth.

- [2026-12-18 21:25:12 · B03@yolo1] vitest has no alias config for `@/`. Any lib file that will be unit-tested must use relative imports (`./config`, `./db`).

- [2026-12-18 21:25:12 · B02#w2@yolo2] Tests TC-R4-5 and TC-R4-6 in `rules.test.ts` take the first 33 bytes of a PNG (signature + IHDR) and a JPEG up to the end of SOF2, both made by Pillow at 640×319. They read the size with `detectImageKind` and `readImageSize` from `admission.ts`, then pass it to `evaluateStatus`, and the result must be INVALID. If B03 changes those two function names or signatures, `rules.test.ts` will break.

- [2026-12-18 21:39:47 · B06@yolo1] `src/instrumentation.ts` (B01) makes every request return 500 under `next dev`, because the edge bundle pulls in `pg` (`Can't resolve 'fs'`). B13 should change it to `if (process.env.NEXT_RUNTIME === "nodejs") { await import(...); ... }`, i.e. put the imports inside the `===` block instead of returning early with `!==`. I tested on a copy with this fix and `/api/health` returned 200.

- [2026-12-18 21:39:47 · B06@yolo1] `web/src/lib/auth.ts` (B06) exports `currentUser()`, `requirePage(...roles)` (no permission → redirect `/login`), `requireApi(...roles)` (returns `{user}` or `{deny}`, 401/403), `homeFor(role)`, `SESSION_COOKIE="rc_session"` (JWT HS256, claim `uid`, which matches the reader in `api/batches/route.ts`). The `/report` and `/telemetry` pages and their APIs should use `requirePage("reviewer")` / `requirePage("admin")`.

- [2026-12-18 21:39:47 · B06@yolo1] B06 changed `app/layout.tsx` to show `NavBar` and `BuildStamp` (`data-testid="build-stamp"`) at the bottom of every page, so other pages don't need to add a build-stamp themselves. The override API sets `items.model_status = COALESCE(model_status, old_status)`, and B04 should set `model_status` to the same value as `status` when an item finishes.

- [2026-12-18 21:41:54 · B04#w1@yolo2] `lib/dispatcher.ts` exports `startDispatcher()`, safe to call more than once (one set of workers per process). On start it returns PROCESSING items to QUEUED and keeps their seq and attempts; items already at attempts=3 become ERROR. Workers then poll every 250 ms. It also exports `testApiGuard(req)`, which returns 404 when ENABLE_TEST_API≠1 and 403 on a wrong X-Test-Key, plus `handleTestReset` and `handleTestDispatcher`. `GET /api/test/dispatcher` returns `{paused, consecutive_urgent, next_seq}`.

- [2026-12-18 21:41:54 · B04#w1@yolo2] For the results page and telemetry, `items.model_status` is set to the system's status when an item finishes, ERROR included. `items.upstream` and `request_id` hold the values from the last attempt, and `items.answer` is jsonb `{car,bus,truck}` counting boxes with conf ≥ conf_threshold. Each `attempts` row is inserted when the request is sent, with upstream still NULL, and filled in when the response arrives (raw X-Upstream value, http_status 0 when the connection failed or timed out).

- [2026-12-18 21:41:54 · B04#w1@yolo2] Reset runs `TRUNCATE attempts, overrides, items, batches` without RESTART IDENTITY, on purpose, so a worker still finishing an old item can't write into a new attempts row. Optional integration tests run with `TEST_DATABASE_URL=postgres://...` (that database gets truncated) and `TEST_MOCK_AI_URL=http://127.0.0.1:<port>`.

- [2026-12-18 21:42:09 · B09@yolo2] B09 train.py writes `~/hw/results/train/train-config.json` with `conf_threshold`, `image_size`=640 and `predict` {iou 0.7, max_det 300, agnostic_nms false}. Serving (B10) and eval (B11) should read these values so their answers match what was chosen on validation. The selected weights are at `~/hw/results/train/weights/best.pt`; the untrained yolo11s.pt for Baseline is at `~/hw/models/yolo11s.pt`.

- [2026-12-18 21:42:09 · B09@yolo2] B09 prepare_data.py downloads only the train and validation parquet files, at pinned revision c8685b5c (the test split is never fetched). It writes YOLO data to `~/hw/data/vehicles-q0x2v/` with ids `train_NNNN` / `val_NNNN`. `index.csv` holds the answer-key car/bus/truck counts and status for every image, which B11 can use as the answer key for validation.

- [2026-12-18 21:42:09 · B09@yolo2] Answer-key status distribution on validation (R1–R3+G7): OK 41.0% · WARN 46.7% · ALERT 12.2%. A model that always answers WARN already gets 46.7%. Every ALERT image has truck ≥ 8, and 33.6% of images have H > 40%, so the truck count drives the status.

- [2026-12-18 21:42:09 · B09@yolo2] Smoke runs (`--limit` / `--smoke`) write only to `ai/train/.smoke/` and never to `~/hw/results`, because recorder hashes that folder. On the rented machine, install the CUDA build of torch first, then `pip install -r ai/train/requirements.txt` (pins ultralytics==8.4.247 plus cloudpickle for DDP).

- [2026-12-18 21:44:52 · B04#r1@cyolo1] `headerSafe()` ที่ `web/src/lib/dispatcher.ts:201` โยน error เมื่อชื่อไฟล์มีอักขระนอก Basic Multilingual Plane เช่น emoji; ควรแก้ก่อนอนุมัติ.

- [2026-12-18 21:47:35 · B04#w2@yolo1] B04 r2 fixed `headerSafe()` in `dispatcher.ts`. It now handles each whole character, so emoji and other characters outside the BMP are percent-encoded as UTF-8 (🚗 becomes %F0%9F%9A%97). A half emoji pair becomes %EF%BF%BD, and the output is always printable ASCII. mock-ai doesn't need to decode `X-Item-Name`, because the `c<n>_b<n>_t<n>`, `poison` and `fail2` parts are plain ASCII and stay unchanged.

- [2026-12-18 22:19:51 · B13@yolo3] `POST /api/test/reset` deadlocked and returned 500 now and then, because reset and the dispatcher locked tables in different orders. B13 made `resetAll()` in `dispatcher.ts` lock in the same order as the dispatcher (`dispatcher_state` FOR UPDATE, then LOCK `items, batches, attempts, overrides`), and the 500s stopped.

- [2026-12-18 22:19:51 · B13@yolo3] V16 failed whenever the `/telemetry` page was open while mock-ai-1 was stopped. `dns.lookup("mock-ai-1")` hung and used up the libuv thread pool, so the dispatcher couldn't resolve `nginx` (`UND_ERR_CONNECT_TIMEOUT`). B13 switched `report.ts` to `dns.Resolver` (c-ares, which doesn't use the thread pool) with a 500 ms timeout and at most one lookup every 10 s. Don't use `dns.lookup` in code that runs on every request.

- [2026-12-18 22:19:51 · B13@yolo3] B13 added the `/report` and `/telemetry` pages and `/api/report`, `/api/report/csv`, `/api/telemetry`. `telemetry-pending` now counts only normal items. `scripts/smoke.sh` checks V1–V16, and `--v17` runs it with `BUG_MODE=1`, then switches back to 0.

- [2026-12-18 22:30:34 · B10@yolo1] `ai/serve/server.py` (B10) answers `POST /v1/detect` with `{"boxes","conf_threshold","imgsz","answer"}`. The `answer` key is extra, and a script that saves `raw` into predictions.jsonl (B11) should keep only `boxes`, `conf_threshold` and `imgsz`. The `model` field takes `trained` or `baseline`; any other value gets 400. It reads `conf_threshold`, `image_size` and `predict.iou`, `max_det` and `agnostic_nms` from `~/hw/results/train/train-config.json`, which can be overridden with `CONF_THRESHOLD`/`IMGSZ`. If no conf_threshold is set, the server refuses to start.

- [2026-12-18 22:30:34 · B10@yolo1] B10's `ai/serve/start.sh` takes `c1|c2|c3|start <port>|stop gpu1|status|nginx c1|c2|c3`. It reads the key from `/root/hw/secrets/ai_key.env` (`AI_API_KEY=...`, not committed) and writes `/root/hw/secrets/ai_key.conf` for the NGINX map. NGINX runs from `/root/hw/run/nginx_active.conf`, so switching between c1, c2 and c3 is a reload and the log stays one file. It also copies the 3 configs to `~/hw/results/serving/`. For the failover test, B12 should use `start.sh stop gpu1` and then `start.sh start 8201 8202 8203 8204`.

- [2026-12-18 22:30:34 · B10@yolo1] The GPU-side NGINX passes `X-Request-Id` to the upstream, so every batch line in the server log lists the request_ids that NGINX logged. The upstream has a `zone`, so least_conn is counted across all workers, plus `keepalive 64` and `proxy_next_upstream error timeout non_idempotent`.

- [2026-12-18 22:34:45 · B11@yolo3] B11 `ai/eval/eval_quality.py hidden` sends only to a loopback URL (default `http://127.0.0.1:8080/v1/detect`) with 4 at a time and no retries. It writes `~/hw/results/quality/baseline_predictions.jsonl` (baseline runs first) and `predictions.jsonl` in ORDER, and copies `manifest.csv` into the same folder. If an output file already exists it stops, because the README forbids resending; use `--force` only if the earlier run never reached NGINX. The key comes from env `AI_API_KEY` or `~/hw/secrets/ai_key.env`.

- [2026-12-18 22:34:45 · B11@yolo3] B11 `eval_quality.py val` writes `~/hw/results/train/val_predictions.jsonl`, holding both baseline and trained for 2×458 lines. `truth` comes from B09's `index.csv` and is checked against the `labels/val/*.txt` files and the sha256 in `split.json`. `answer` is recounted from `raw.boxes` with conf ≥ conf_threshold, so the server's `answer` is ignored, and only `boxes`, `conf_threshold` and `imgsz` are kept in `raw`.

- [2026-12-18 22:34:45 · B11@yolo3] B11 for COMPARE.md and choosing conf_threshold, use `python3 ai/eval/metrics.py score <val_predictions.jsonl>`, which gives the metrics per model plus trained − baseline. `metrics.py sweep <file> --model trained` gives status_agreement per threshold from 0.10 to 0.90, recounted from raw. `eval_quality.py check` checks the schema, that every id appears once, and that both rounds used the same conf_threshold and imgsz. `eval_quality.py order --limit 10` prints the 10 ids for step C1.

- [2026-12-18 22:49:54 · B12@yolo2] B12 run order on the rented node: `echo load > ~/hw/PHASE` → for c1, c2, c3: `bash ai/serve/start.sh cX && bash ai/serve/start.sh nginx cX && python3 ai/loadgen/loadgen.py --config cX` → `echo failover > ~/hw/PHASE && python3 ai/loadgen/failover.py` → `python3 ai/loadgen/summarize.py`. Results are written to `~/hw/results/serving`. Every run with shortened time windows is refused when the output goes to `~/hw/results`.

- [2026-12-18 22:49:54 · B12@yolo2] Before the first level, loadgen sends 4–8 preflight requests through NGINX that are not written to loadgen_raw.jsonl. This catches a wrong key, or NGINX still on the previous config, before it becomes run 1 (the run hw_checker uses). So nginx_access.log will have a few more lines than loadgen_raw.jsonl; K7 checks only in the direction raw → log, so this is fine. The `run` field counts up automatically if a level is run again.

- [2026-12-18 22:49:54 · B12@yolo2] failover.py runs `start.sh stop <port>` for 8201–8204 at the same moment at second 30 (all four were down within 145 ms in testing). It restarts them only after second 90, takes N_f from c3 capacity in loadgen_raw, and refuses to add a second failover run unless `--force` is given. `summarize.py` also checks K7/K8 against nginx_access.log; add `--strict` to exit 1 if anything is wrong.

- [2026-12-18 22:49:54 · B12@yolo2] start.sh c1/c2 stops every port, so GPU 1 holds no memory during the c1/c2 load phase. If K4 requires both GPUs to hold ≥ 500 MB on every line of the `load` phase (not just at least one line), this could fail K4. B10/B13 should decide whether to keep a process running on GPU 1 during c1/c2.
