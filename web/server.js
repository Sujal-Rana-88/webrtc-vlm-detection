import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { WebSocketServer } from 'ws';
import bodyParser from 'body-parser';
import cors from 'cors';
import QRCode from 'qrcode';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
app.use(cors());
app.use(bodyParser.json({ limit: '5mb' }));

// In-memory metrics store (updated by the UI)
let latestMetrics = {
  mode: process.env.MODE || 'wasm',
  window_seconds: 30,
  frames: 0,
  median_ms: null,
  p95_ms: null,
  fps: null,
  uplink_kbps: null,
  downlink_kbps: null,
  server_latency_ms_median: null,
  server_latency_ms_p95: null,
  network_latency_ms_median: null,
  network_latency_ms_p95: null,
  ts: Date.now()
};

// Serve mode to client
app.get('/config.json', (req, res) => {
  res.json({ mode: process.env.MODE || 'wasm' });
});

// Metrics ingest endpoint (browser posts rolling aggregates)
app.post('/api/metrics', (req, res) => {
  latestMetrics = { ...req.body, ts: Date.now() };
  res.json({ ok: true });
});

// Serve latest metrics
app.get('/metrics.json', (req, res) => {
  res.json(latestMetrics);
});

// 🔳 Local QR endpoint (no CDN). Usage: /qr?t=<text>
app.get('/qr', async (req, res) => {
  const text = req.query.t;
  if (!text) return res.status(400).send('Missing ?t=');
  try {
    const buf = await QRCode.toBuffer(text, { width: 256, margin: 1 });
    res.setHeader('Content-Type', 'image/png');
    res.send(buf);
  } catch (e) {
    console.error('QR error:', e);
    res.status(500).send('QR generation failed');
  }
});

// Static assets
app.use(express.static(path.join(__dirname, 'public')));

// ------------- WebRTC signaling via WS (/signal) -------------
const server = app.listen(3000, () => {
  console.log('[web] Listening on http://0.0.0.0:3000 (MODE=' + (process.env.MODE || 'wasm') + ')');
});

const wss = new WebSocketServer({ noServer: true });
const rooms = new Map(); // roomId -> Set<WebSocket>

server.on('upgrade', (req, socket, head) => {
  if (req.url.startsWith('/signal')) {
    wss.handleUpgrade(req, socket, head, (ws) => {
      wss.emit('connection', ws, req);
    });
  } else {
    socket.destroy();
  }
});

function joinRoom(roomId, ws) {
  if (!rooms.has(roomId)) rooms.set(roomId, new Set());
  rooms.get(roomId).add(ws);
  ws._roomId = roomId;
  console.log('[signal] client joined room', roomId, 'size=', rooms.get(roomId).size);

  // Notify existing peers so a host can re-offer for late joiners
  const set = rooms.get(roomId);
  set.forEach((peer) => {
    if (peer !== ws && peer.readyState === 1) {
      peer.send(JSON.stringify({ type: 'peer-joined' }));
    }
  });
}

function leaveRoom(ws) {
  const room = ws._roomId;
  if (!room) return;
  const set = rooms.get(room);
  if (set) {
    set.delete(ws);
    if (set.size === 0) rooms.delete(room);
  }
}

wss.on('connection', (ws) => {
  ws.on('message', (data) => {
    try {
      const msg = JSON.parse(data.toString());
      if (msg.type === 'join') {
        joinRoom(msg.roomId, ws);
        return;
      }
      // Relay to peers in same room (simple mesh of 2 peers)
      const room = rooms.get(ws._roomId);
      if (!room) return;
      room.forEach((peer) => {
        if (peer !== ws && peer.readyState === 1) {
          peer.send(JSON.stringify(msg));
        }
      });
    } catch (e) {
      console.error('WS message error', e);
    }
  });
  ws.on('close', () => leaveRoom(ws));
});
