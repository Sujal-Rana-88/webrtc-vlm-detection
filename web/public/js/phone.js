import { connectSignal, getRoomId } from './util.js';

const els = {
  self: document.getElementById('self'),
  room: document.getElementById('room'),
  rear: document.getElementById('rear')
};

let ws, pc, dcMeta;

async function init() {
  const roomId = new URL(location.href).searchParams.get('room') || 'room';
  els.room.textContent = roomId;

  const stream = await navigator.mediaDevices.getUserMedia({
    video: { facingMode: els.rear.checked ? 'environment' : 'user' },
    audio: false
  });
  els.self.srcObject = stream;

  const { ws: s, pc: p } = await connectSignal(roomId, 'phone');
  ws = s; pc = p;

  // Create metadata channel to send timestamps
  dcMeta = pc.createDataChannel('meta');
  setInterval(()=>{
    dcMeta?.readyState === 'open' && dcMeta.send(JSON.stringify({
      type: 'heartbeat',
      capture_ts: Date.now()
    }));
  }, 100);

  for (const track of stream.getTracks()) pc.addTrack(track, stream);

  // Answerer
  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.type === 'offer') {
      await pc.setRemoteDescription({ type: 'offer', sdp: msg.sdp });
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      ws.send(JSON.stringify({ type:'answer', sdp: pc.localDescription.sdp }));
    } else if (msg.type === 'candidate') {
      try { await pc.addIceCandidate(msg.candidate); } catch (e) {}
    }
  };
}

els.rear.addEventListener('change', () => location.reload());

init();
