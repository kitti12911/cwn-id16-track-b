# E2E · ระบบแบบที่ 3 ผ่านเว็บ (ขั้น C1) · `hw-16b-r4hadj`

- ส่ง 10 รายการแรกของ `ORDER` (เรียงด้วย sha256 ของ `nonce:id`) ผ่านหน้า `/submit` ของเว็บบนเครื่องเรา (`AI_MODE=gpu`) → Dispatcher → NGINX ของเครื่องที่เช่า (ระบบแบบที่ 3) · `request_id` และ `x_upstream` คือ header `X-Request-Id` / `X-Upstream` ที่เว็บเก็บไว้ตามที่ได้รับ
- ข้อมูลจาก `/api/results` ของเว็บ (http://127.0.0.1:3430) และตรวจกับ `results/serving/nginx_access.log`
- กลุ่ม GPU ที่ตอบ: GPU 0, GPU 1 · ตรวจ: **ผ่าน** (พบทุก `request_id` ในล็อก · upstream ตรง · มีทั้ง 2 กลุ่ม GPU)

| # | `id` | ไฟล์ | สถานะ | `request_id` | `x_upstream` | กลุ่ม GPU | ใน `nginx_access.log` |
| ---: | --- | --- | --- | --- | --- | --- | --- |
| 1 | `47aaf5e6` | `47aaf5e6.jpg` | `OK` | `da0146e99c04c1dd9f5eccc5750bdcd8` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:25.114Z · HTTP 200 |
| 2 | `13703ff1` | `13703ff1.jpg` | `ALERT` | `c641f36950e84ae830cb68aa60ae24bd` | `127.0.0.1:8002` | GPU 1 | พบ · 2026-12-15T18:42:25.080Z · HTTP 200 |
| 3 | `f0d66432` | `f0d66432.jpg` | `ALERT` | `91b0ca84703d7e0cb382cf44fa9a2475` | `127.0.0.1:8002` | GPU 1 | พบ · 2026-12-15T18:42:25.636Z · HTTP 200 |
| 4 | `4c8e5c6b` | `4c8e5c6b.jpg` | `OK` | `7baf1a3ba9b9e77dc08614472eb14ce0` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:25.121Z · HTTP 200 |
| 5 | `c46b38d3` | `c46b38d3.jpg` | `ALERT` | `4cbdffa4ed02dac9b91b72bbbc0da68e` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:25.153Z · HTTP 200 |
| 6 | `e45044ba` | `e45044ba.jpg` | `ALERT` | `da7e49c1154bc84cff8536a891881b42` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:25.153Z · HTTP 200 |
| 7 | `c2524d2d` | `c2524d2d.jpg` | `OK` | `f2033ef353ce655dfbfae8b642265a04` | `127.0.0.1:8002` | GPU 1 | พบ · 2026-12-15T18:42:25.137Z · HTTP 200 |
| 8 | `b5db8ce3` | `b5db8ce3.jpg` | `OK` | `c3189d0abf68eef78a1c72f200f608c0` | `127.0.0.1:8002` | GPU 1 | พบ · 2026-12-15T18:42:25.137Z · HTTP 200 |
| 9 | `02eb317a` | `02eb317a.jpg` | `ALERT` | `48f2709aa1ec04adeb9f5f550bb39e11` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:24.807Z · HTTP 200 |
| 10 | `ff87e478` | `ff87e478.jpg` | `ALERT` | `9c799d57bacab2448daf550264c73a42` | `127.0.0.1:8001` | GPU 0 | พบ · 2026-12-15T18:42:25.904Z · HTTP 200 |
