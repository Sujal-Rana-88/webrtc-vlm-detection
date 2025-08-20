export function getRoomId() {
  const u = new URL(location.href);
  let room = u.searchParams.get('room');
  if (!room) {
    room = (Math.random().toString(36).slice(2, 8));
    u.searchParams.set('room', room);
    history.replaceState(null, '', u.toString());
  }
  return room;
}

export function getMode() {
  return new URL(location.href).searchParams.get('mode');
}

export function getWsUrl() {
  const proto = location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${location.host}/signal`;
}

export async function makePcPair(roomId, role) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }] });
  const ws = new WebSocket(getWsUrl());

  ws.onopen = async () => {
    ws.send(JSON.stringify({ type: 'join', roomId, role }));
    if (role === 'host') {
      // 🔑 Ensure our offer advertises we can RECEIVE video
      pc.addTransceiver('video', { direction: 'recvonly' });

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);
      ws.send(JSON.stringify({ type: 'offer', sdp: pc.localDescription.sdp }));
    }
  };

  ws.onmessage = async (ev) => {
    const msg = JSON.parse(ev.data);

    if (role === 'host') {
      // 🔁 Re-negotiate when a new peer joins the room
      if (msg.type === 'peer-joined') {
        const offer = await pc.createOffer({ iceRestart: true });
        await pc.setLocalDescription(offer);
        ws.send(JSON.stringify({ type: 'offer', sdp: pc.localDescription.sdp }));
        return;
      }

      if (msg.type === 'answer') {
        await pc.setRemoteDescription({ type: 'answer', sdp: msg.sdp });
      } else if (msg.type === 'candidate') {
        try { await pc.addIceCandidate(msg.candidate); } catch (_) {}
      }
    } else {
      // (role === 'phone') handled in phone.js, which sets remote offer and replies with answer
    }
  };

  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      ws.readyState === 1 && ws.send(JSON.stringify({ type: 'candidate', candidate: ev.candidate }));
    }
  };

  return { pc, ws };
}

export async function connectSignal(roomId, role) {
  const pc = new RTCPeerConnection({ iceServers: [{ urls: ['stun:stun.l.google.com:19302'] }] });
  const ws = new WebSocket(getWsUrl());
  ws.onopen = () => ws.send(JSON.stringify({ type: 'join', roomId, role }));
  pc.onicecandidate = (ev) => {
    if (ev.candidate) {
      ws.readyState === 1 && ws.send(JSON.stringify({ type: 'candidate', candidate: ev.candidate }));
    }
  };
  return { ws, pc };
}

export async function computeStatsKbps(pc) {
  try {
    const stats = await pc.getStats();
    let bytesSent = 0, bytesRecv = 0;
    stats.forEach(report => {
      if (report.type === 'inbound-rtp' && report.kind === 'video') {
        bytesRecv = report.bytesReceived || bytesRecv;
      } else if (report.type === 'outbound-rtp' && report.kind === 'video') {
        bytesSent = report.bytesSent || bytesSent;
      }
    });
    // Note: real kbps needs deltas over time; this is a simple snapshot placeholder.
    return { up: (bytesSent * 8) / 1000, down: (bytesRecv * 8) / 1000 };
  } catch {
    return { up: 0, down: 0 };
  }
}
