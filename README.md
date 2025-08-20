# Real‑time WebRTC Multi‑Object Detection (Phone → Browser → Inference → Overlay)

**One‑line goal:** Real‑time multi‑object detection on live video streamed from a **phone** to a **laptop browser** via **WebRTC**, with bounding boxes + labels overlaid in near‑real‑time. Includes **WASM (on‑device) mode** and **Server (Python) mode**, one‑command start, metrics, and a 1‑minute Loom video placeholder.


---

## Prerequisites
- **Docker Desktop** running.
- Windows users: You can use **PowerShell** (no Bash required). `npm` and Python are **not** required on your host.

---

## Quick Start

### A) WASM mode (low-resource, default) — simplest
```bash
1) ./start.sh    

2) docker compose up --build web
```

This boots two containers via Docker Compose:

- **web** (port **3000**): Node/Express server serving the frontend, a lightweight WebRTC **signaling** service, and a **metrics** collector.
- **server** (port **8000**, only used in MODE=server): FastAPI + ONNX Runtime (CPU) inference service for **Server mode**.

> **Tip**: First run may download an ONNX model (~5–15 MB).

---

## Phone → Join Steps (QR/URL)

1. From your laptop, open **http://localhost:3000**.
2. A QR is shown. Scan it from your phone (Chrome on Android / Safari on iOS).  
   Or open the short URL printed on the page.
3. **Allow camera** on phone. You’ll see your phone’s video mirrored on laptop + overlays.
4. To switch modes, use the header toggle or launch with `MODE=server` in `start.sh`.

---

## Modes

- **WASM mode (low‑resource, default):** Detection runs in the **laptop browser** with `onnxruntime-web` (WASM backend) and a small **SSD‑MobileNet v1** ONNX model. Input is downscaled (default **320×240**) and processed at **~10–15 FPS** with a drop‑old‑frames queue.
- **Server mode:** Laptop browser forwards **JPEG frames** (~10 FPS, throttle + backpressure) to a Python FastAPI service (ONNX Runtime CPU), which returns detection results via WebSocket. The browser overlays results keyed by `frame_id` and `capture_ts`.

Switch using any of:
- UI toggle (top‑right)
- URL: `http://localhost:3000?mode=server` or `?mode=wasm`
- Shell: `MODE=server ./start.sh`

---

## What’s in the Box

- **docker-compose.yml** — builds/starts `web` (Express+WS signaling + metrics) and `server` (FastAPI inference).
- **./web** — frontend + Node server.
  - `server.js` — static hosting, **/signal** WebSocket (WebRTC signaling), **/api/metrics** (collect), **/metrics.json` (serve latest), **/config.json** (mode).
  - `public/index.html` — laptop dashboard (receiver + overlay + metrics + mode switch).
  - `public/phone.html` — phone join page (sender).
  - `public/js/*` — WebRTC, detection, overlay, metrics, util.
  - `public/models/` — place ONNX model here or run `./scripts/download_models.sh`.
- **./server** — Python FastAPI server‑mode inference (ONNX Runtime CPU).
- **./bench/run_bench.sh** — 30s bench helper → writes **metrics.json** (median & p95 E2E latency, FPS, kbps).

---

