import { makePcPair, getRoomId, getMode, getWsUrl, computeStatsKbps } from './util.js';
import { WasmDetector } from './wasm_detector.js';
import { Overlay } from './overlay.js';

const els = {
  modeBadge: document.getElementById('modeBadge'),
  modeSelect: document.getElementById('modeSelect'),
  video: document.getElementById('video'),
  overlay: document.getElementById('overlay'),
  inW: document.getElementById('inW'),
  inH: document.getElementById('inH'),
  fpsTarget: document.getElementById('fpsTarget'),
  frames: document.getElementById('frames'),
  median: document.getElementById('median'),
  p95: document.getElementById('p95'),
  fps: document.getElementById('fps'),
  uplink: document.getElementById('uplink'),
  downlink: document.getElementById('downlink'),
  svrmed: document.getElementById('svrmed'),
  svrp95: document.getElementById('svrp95'),
  netmed: document.getElementById('netmed'),
  netp95: document.getElementById('netp95'),
  qr: document.getElementById('qr'),
  joinUrl: document.getElementById('joinUrl'),
  copyUrlBtn: document.getElementById('copyUrlBtn'),
};

const state = {
  mode: 'wasm',
  roomId: getRoomId(),
  pc: null,
  dcMeta: null,  // datachannel for metadata (optional)
  detectionsWS: null, // server mode
  detector: null,
  overlay: null,
  frameId: 0,
  lastPhoneTs: null,
  rolling: [],
  serverLat: [],
  netLat: [],
  bytesSent: 0,
  bytesRecv: 0
};

async function init() {
  const cfg = await fetch('/config.json').then(r=>r.json()).catch(()=>({mode:'wasm'}));
  const urlMode = getMode();
  state.mode = urlMode || cfg.mode || 'wasm';
  els.modeBadge.textContent = 'mode: ' + state.mode;
  els.modeSelect.value = state.mode;
  els.modeSelect.addEventListener('change', () => {
    const m = els.modeSelect.value;
    const u = new URL(location.href);
    u.searchParams.set('mode', m);
    location.href = u.toString();
  });

  // Build join URL and show it
  const join = new URL(location.origin + '/phone.html');
  join.searchParams.set('room', state.roomId);
  els.joinUrl.textContent = join.toString();
  els.copyUrlBtn.onclick = async () => {
    await navigator.clipboard.writeText(join.toString());
  };

  // ✅ Render QR via local server (no CDN dependency)
  try {
    const img = new Image();
    img.alt = 'Join via QR';
    img.width = 256;
    img.height = 256;
    img.src = '/qr?t=' + encodeURIComponent(join.toString());
    img.onload = () => {
      els.qr.innerHTML = '';
      els.qr.appendChild(img);
    };
    img.onerror = () => {
      els.qr.textContent = 'QR unavailable. Share the URL above.';
    };
  } catch {
    els.qr.textContent = 'QR unavailable. Share the URL above.';
  }

  // WebRTC setup
  const { pc } = await makePcPair(state.roomId, 'host');
  state.pc = pc;

  // Receive remote video
  pc.ontrack = (ev) => {
    els.video.srcObject = ev.streams[0];
  };

  // Optional metadata datachannel from phone
  pc.ondatachannel = (ev) => {
    if (ev.channel.label === 'meta') {
      state.dcMeta = ev.channel;
      state.dcMeta.onmessage = (e) => {
        const msg = JSON.parse(e.data);
        if (msg.type === 'heartbeat') {
          state.lastPhoneTs = msg.capture_ts;
        }
      };
    }
  };

  // Stats polling for kbps
  setInterval(async () => {
    const { up, down } = await computeStatsKbps(pc);
    els.uplink.textContent = Math.round(up);
    els.downlink.textContent = Math.round(down);
  }, 1500);

  // Overlay
  state.overlay = new Overlay(els.overlay);

  if (state.mode === 'wasm') {
    state.detector = await WasmDetector.create();
    loopWasm();
  } else {
    connectServer();
    loopServer();
  }
}

// ---------- WASM mode ----------
async function loopWasm() {
  const targetFps = parseInt(els.fpsTarget.value, 10) || 12;
  const period = Math.max(1, Math.floor(1000 / targetFps));
  const vw = parseInt(els.inW.value, 10) || 320;
  const vh = parseInt(els.inH.value, 10) || 240;

  let busy = false;
  const canvas = document.createElement('canvas');
  canvas.width = vw; canvas.height = vh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const tick = async () => {
    if (!state.detector) return;
    if (!els.video.videoWidth) return;
    if (busy) return;
    busy = true;
    try {
      // draw latest frame scaled
      ctx.drawImage(els.video, 0, 0, vw, vh);
      const capture_ts = state.lastPhoneTs || Date.now();  // prefer phone clock if present
      const frame_id = ++state.frameId;

      const result = await state.detector.detect(canvas);
      // result: {detections:[{label,score,xmin,ymin,xmax,ymax}], inference_ms}

      const overlay_display_ts = performance.now() + (Date.now() - performance.timing.navigationStart);
      const e2e = overlay_display_ts - capture_ts;
      recordMetrics(e2e, null, null); // server/net lat n/a

      state.overlay.draw(result.detections, els.video.videoWidth, els.video.videoHeight);

      els.frames.textContent = state.frameId;
    } catch (e) {
      console.error(e);
    } finally {
      busy = false;
      setTimeout(tick, period);
    }
  };
  setTimeout(tick, period);
}

// ---------- Server mode ----------
function connectServer() {
  if (state.detectionsWS?.readyState === 1) return;
  const wsUrl = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.hostname + ':8000/ws';
  const ws = new WebSocket(wsUrl);
  ws.onopen = () => console.log('[host] detections WS open');
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg && msg.detections) {
      // draw
      state.overlay.draw(msg.detections, els.video.videoWidth, els.video.videoHeight);
      // metrics
      const overlay_display_ts = performance.now() + (Date.now() - performance.timing.navigationStart);
      const e2e = overlay_display_ts - msg.capture_ts;
      const svr = msg.inference_ts - msg.recv_ts;
      const net = msg.recv_ts - msg.capture_ts;
      recordMetrics(e2e, svr, net);
      els.frames.textContent = String(state.frameId);
    }
  };
  state.detectionsWS = ws;
}

async function loopServer() {
  const targetFps = parseInt(els.fpsTarget.value, 10) || 10;
  const period = Math.max(1, Math.floor(1000 / targetFps));
  const vw = parseInt(els.inW.value, 10) || 320;
  const vh = parseInt(els.inH.value, 10) || 240;

  let inflight = false;
  const canvas = document.createElement('canvas');
  canvas.width = vw; canvas.height = vh;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });

  const tick = async () => {
    if (!els.video.videoWidth) return setTimeout(tick, period);
    if (!state.detectionsWS || state.detectionsWS.readyState !== 1) return setTimeout(tick, period);
    if (inflight) return setTimeout(tick, period);
    inflight = true;

    try {
      ctx.drawImage(els.video, 0, 0, vw, vh);
      const blob = await new Promise(res => canvas.toBlob(res, 'image/jpeg', 0.6));
      const arrayBuf = await blob.arrayBuffer();
      const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuf)));
      const capture_ts = state.lastPhoneTs || Date.now();
      const frame_id = ++state.frameId;
      const msg = { type: 'frame', frame_id, capture_ts, data: base64 };
      state.detectionsWS.send(JSON.stringify(msg));
    } catch (e) {
      console.error(e);
    } finally {
      inflight = false;
      setTimeout(tick, period);
    }
  };
  setTimeout(tick, period);
}

// ---------- Metrics ----------
function p95(arr) {
  if (!arr.length) return null;
  const a = [...arr].sort((x,y)=>x-y);
  const idx = Math.floor(0.95 * (a.length-1));
  return a[idx];
}
function median(arr) {
  if (!arr.length) return null;
  const a = [...arr].sort((x,y)=>x-y);
  const mid = Math.floor(a.length/2);
  return a.length%2 ? a[mid] : (a[mid-1]+a[mid])/2;
}

let lastFrames = 0;
setInterval(() => {
  // publish rolling metrics to server each 2s
  const fps = (state.frameId - lastFrames)/2;
  lastFrames = state.frameId;
  const payload = {
    mode: state.mode,
    window_seconds: 30,
    frames: state.frameId,
    median_ms: median(state.rolling),
    p95_ms: p95(state.rolling),
    fps: Math.round(fps*100)/100,
    uplink_kbps: parseFloat(document.getElementById('uplink').textContent) || null,
    downlink_kbps: parseFloat(document.getElementById('downlink').textContent) || null,
    server_latency_ms_median: median(state.serverLat),
    server_latency_ms_p95: p95(state.serverLat),
    network_latency_ms_median: median(state.netLat),
    network_latency_ms_p95: p95(state.netLat)
  };
  fetch('/api/metrics', { method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(payload)}).catch(()=>{});

  // update HUD
  els.median.textContent = payload.median_ms ? Math.round(payload.median_ms) : '-';
  els.p95.textContent = payload.p95_ms ? Math.round(payload.p95_ms) : '-';
  els.fps.textContent = isFinite(payload.fps) ? payload.fps : '-';
  els.svrmed.textContent = payload.server_latency_ms_median ? Math.round(payload.server_latency_ms_median) : '-';
  els.svrp95.textContent = payload.server_latency_ms_p95 ? Math.round(payload.server_latency_ms_p95) : '-';
  els.netmed.textContent = payload.network_latency_ms_median ? Math.round(payload.network_latency_ms_median) : '-';
  els.netp95.textContent = payload.network_latency_ms_p95 ? Math.round(payload.network_latency_ms_p95) : '-';
}, 2000);

function recordMetrics(e2e, svr, net) {
  state.rolling.push(e2e);
  if (svr != null) state.serverLat.push(svr);
  if (net != null) state.netLat.push(net);
  // keep last 30s assuming ~12 fps => 360 samples
  const maxSamples = 400;
  if (state.rolling.length > maxSamples) state.rolling.splice(0, state.rolling.length-maxSamples);
  if (state.serverLat.length > maxSamples) state.serverLat.splice(0, state.serverLat.length-maxSamples);
  if (state.netLat.length > maxSamples) state.netLat.splice(0, state.netLat.length-maxSamples);
}

init();
