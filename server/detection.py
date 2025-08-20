import io, time
from PIL import Image
import numpy as np
import onnxruntime as ort

# Minimal SSD-MobileNet inference (same model as wasm mode)

MODEL_PATH = 'models/ssd_mobilenet_v1_10.onnx'
INPUT_W, INPUT_H = 320, 240
SCORE_THRESH = 0.35
IOU_THRESH = 0.45
MAX_DET = 25

COCO = [
  "background",
  "person","bicycle","car","motorcycle","airplane","bus","train","truck","boat",
  "traffic light","fire hydrant","stop sign","parking meter","bench",
  "bird","cat","dog","horse","sheep","cow","elephant","bear","zebra","giraffe",
  "backpack","umbrella","handbag","tie","suitcase","frisbee","skis","snowboard",
  "sports ball","kite","baseball bat","baseball glove","skateboard","surfboard",
  "tennis racket","bottle","wine glass","cup","fork","knife","spoon","bowl",
  "banana","apple","sandwich","orange","broccoli","carrot","hot dog","pizza",
  "donut","cake","chair","couch","potted plant","bed","dining table","toilet",
  "tv","laptop","mouse","remote","keyboard","cell phone","microwave","oven",
  "toaster","sink","refrigerator","book","clock","vase","scissors","teddy bear",
  "hair drier","toothbrush"
]

class Detector:
    def __init__(self):
        self.session = ort.InferenceSession(MODEL_PATH, providers=['CPUExecutionProvider'])

    def _pre(self, img: Image.Image):
        img = img.convert('RGB').resize((INPUT_W, INPUT_H))
        arr = np.asarray(img).astype('float32')
        arr = (arr - 127.5) / 127.5
        arr = np.expand_dims(arr, axis=0)
        return {'image': arr}

    def _post(self, outputs):
        scores = outputs['scores']
        boxes = outputs['boxes']  # [1,N,4] in [ymin,xmin,ymax,xmax] normalized
        scores = scores[0]
        boxes = boxes[0]
        dets = []
        for i in range(scores.shape[0]):
            cls = int(np.argmax(scores[i,1:])) + 1
            score = float(scores[i, cls])
            if score < SCORE_THRESH:
                continue
            ymin,xmin,ymax,xmax = boxes[i].tolist()
            dets.append({
                "label": COCO[cls] if cls < len(COCO) else str(cls),
                "score": score,
                "xmin": max(0.0, min(1.0, float(xmin))),
                "ymin": max(0.0, min(1.0, float(ymin))),
                "xmax": max(0.0, min(1.0, float(xmax))),
                "ymax": max(0.0, min(1.0, float(ymax)))
            })
        # NMS
        dets.sort(key=lambda d: d['score'], reverse=True)
        kept = []
        for d in dets:
            if len(kept) >= MAX_DET: break
            if all(self._iou(d, k) <= IOU_THRESH for k in kept):
                kept.append(d)
        return kept

    def _iou(self, a, b):
        x1 = max(a['xmin'], b['xmin'])
        y1 = max(a['ymin'], b['ymin'])
        x2 = min(a['xmax'], b['xmax'])
        y2 = min(a['ymax'], b['ymax'])
        inter = max(0, x2-x1) * max(0, y2-y1)
        aa = (a['xmax']-a['xmin'])*(a['ymax']-a['ymin'])
        bb = (b['xmax']-b['xmin'])*(b['ymax']-b['ymin'])
        denom = aa + bb - inter + 1e-6
        return inter / denom if denom > 0 else 0.0

    def detect_jpeg(self, jpeg_bytes: bytes):
        t0 = time.time()
        img = Image.open(io.BytesIO(jpeg_bytes))
        feeds = self._pre(img)
        outputs = self.session.run(['scores','boxes'], feeds)
        dets = self._post({'scores': outputs[0], 'boxes': outputs[1]})
        t1 = time.time()
        return dets
