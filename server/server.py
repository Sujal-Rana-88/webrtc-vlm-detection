from fastapi import FastAPI, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import base64, time, json
from detection import Detector

app = FastAPI(title="Server-mode Detection")
app.add_middleware(CORSMiddleware, allow_origins=["*"], allow_methods=["*"], allow_headers=["*"])

detector = Detector()

@app.websocket('/ws')
async def ws_endpoint(ws: WebSocket):
    await ws.accept()
    try:
        while True:
            data = await ws.receive_text()
            msg = json.loads(data)
            if msg.get('type') == 'frame':
                capture_ts = int(msg['capture_ts'])
                frame_id = int(msg['frame_id'])
                recv_ts = int(time.time()*1000)
                img_bytes = base64.b64decode(msg['data'])
                detections = detector.detect_jpeg(img_bytes)  # returns (detections, inference_ts)
                payload = {
                    "frame_id": frame_id,
                    "capture_ts": capture_ts,
                    "recv_ts": recv_ts,
                    "inference_ts": int(time.time()*1000),
                    "detections": detections
                }
                await ws.send_text(json.dumps(payload))
    except WebSocketDisconnect:
        return
