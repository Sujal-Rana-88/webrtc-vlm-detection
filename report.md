# Design Notes & Backpressure Policy (1 page)

**Pipeline.** Phone streams camera via WebRTC to the laptop browser. A WebSocket signaling server coordinates the peer connection. Two inference paths:

1) **WASM mode (default)** — Laptop browser runs `onnxruntime-web` (WASM backend) with **SSD‑MobileNet v1** (COCO). Frames are downscaled to **320×240** and sampled at ~10–15 FPS. We maintain a **fixed-length queue (len=1)** (“latest-wins”) to drop old frames under load. Overlays are aligned by `frame_id` and `capture_ts` originating from the browser capture time; for phone-origin timestamps, we also subscribe to a light **DataChannel** heartbeat from the phone and use the freshest `capture_ts` when available.

2) **Server mode** — Browser throttles to ~10 FPS, encodes the latest frame to JPEG (quality 0.6), and posts over a WebSocket to FastAPI (ONNX Runtime CPU). Inference returns the contract JSON:
```json
{
  "frame_id": "int",
  "capture_ts": 1690000000000,
  "recv_ts": 1690000000100,
  "inference_ts": 1690000000120,
  "detections": [
    {"label":"person","score":0.93,"xmin":0.12,"ymin":0.08,"xmax":0.34,"ymax":0.67}
  ]
}
```
Browser overlays results keyed by `frame_id` and measures **E2E latency** = `overlay_display_ts - capture_ts`.

**Backpressure.**
- **Queue length 1** (latest-wins) prevents ballooning latency.
- **Throttle** (setInterval) to target FPS with adaptive step: if inference takes longer than target period, we naturally skip.
- **Server mode** only uploads if the previous inference roundtrip is done; otherwise it replaces the pending frame.

**Low-resource mode.** WASM + small model + 320×240 input typically yields sub‑100ms inference on modest laptops (i5/8GB) with ~10–15 FPS. If CPU spikes, reduce input size and enable **NMS limit** (top‑k).

**Why SSD‑MobileNet v1?** Simple pre/post‑processing, small footprint, robust COCO classes, works well with ORT‑web WASM.

**Tradeoffs.**
- Using JPEG frames for server mode is simpler than RTP forwarding but adds encode/decode cost.
- Per‑frame timestamps from the phone over WebRTC are not guaranteed to exactly match the displayed frame; in practice, the HUD shows drift < 1 frame at 10–15 FPS.

**Next improvement (one-liner).** Adopt **WebRTC Insertable Streams** to attach per‑frame metadata for perfect alignment and explore **WebGL** backend for ORT‑web to bump FPS by ~1.5–2×.
