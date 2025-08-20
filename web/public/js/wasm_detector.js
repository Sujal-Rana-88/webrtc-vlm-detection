// Minimal SSD-MobileNet v1 (COCO) inference with onnxruntime-web (WASM backend)
const ORT_URL = "https://cdn.jsdelivr.net/npm/onnxruntime-web/dist/ort.min.js";
const MODEL_URL = "/models/ssd_mobilenet_v1_10.onnx"; // run scripts/download_models.sh to fetch

async function ensureOrt() {
  if (!globalThis.ort) {
    await new Promise((resolve,reject)=>{
      const s = document.createElement('script');
      s.src = ORT_URL;
      s.onload = resolve; s.onerror = reject;
      document.head.appendChild(s);
    });
  }
  return globalThis.ort;
}

const COCO = [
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
];

export class WasmDetector {
  static async create() {
    await ensureOrt();
    const session = await ort.InferenceSession.create(MODEL_URL, {
      executionProviders: ['wasm']
    });
    return new WasmDetector(session);
  }
  constructor(session) {
    this.session = session;
    this.inputW = 320;
    this.inputH = 240;
    this.mean = [127.5,127.5,127.5];
    this.std = [127.5,127.5,127.5];
    this.scoreThresh = 0.35;
    this.iouThresh = 0.45;
    this.maxDet = 25;
  }
  async detect(canvas) {
    const t0 = performance.now();
    const { input, scaleX, scaleY } = this._pre(canvas);
    const feeds = { image: input };
    const outputs = await this.session.run(feeds);
    // Expected: 'scores' [1,N,C], 'boxes' [1,N,4] in [ymin, xmin, ymax, xmax]
    const scores = outputs.scores.data;
    const boxes = outputs.boxes.data;
    const numDet = outputs.scores.dims[1];
    const numCls = outputs.scores.dims[2];

    const dets = [];
    for (let i=0; i<numDet; i++) {
      let best = 0, bestIdx = 0;
      for (let c=1; c<numCls; c++) { // skip background
        const s = scores[i*numCls + c];
        if (s > best) { best = s; bestIdx = c; }
      }
      if (best < this.scoreThresh) continue;
      const by = boxes[i*4+0], bx = boxes[i*4+1], by2 = boxes[i*4+2], bx2 = boxes[i*4+3];
      const xmin = Math.max(0, Math.min(1, bx));
      const ymin = Math.max(0, Math.min(1, by));
      const xmax = Math.max(0, Math.min(1, bx2));
      const ymax = Math.max(0, Math.min(1, by2));
      dets.push({label: COCO[bestIdx] || String(bestIdx), score: best, xmin, ymin, xmax, ymax});
    }

    // Simple NMS
    dets.sort((a,b)=>b.score-a.score);
    const kept = [];
    for (const d of dets) {
      if (kept.length >= this.maxDet) break;
      let ok = true;
      for (const k of kept) {
        const iou = this._iou(d, k);
        if (iou > this.iouThresh) { ok = false; break; }
      }
      if (ok) kept.push(d);
    }

    const t1 = performance.now();
    return { detections: kept, inference_ms: t1 - t0 };
  }
  _pre(canvas) {
    const w = this.inputW, h = this.inputH;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const img = ctx.getImageData(0,0,w,h);
    const data = new Float32Array(w*h*3);
    for (let i=0, j=0; i<img.data.length; i+=4, j+=3) {
      const r = img.data[i], g = img.data[i+1], b = img.data[i+2];
      data[j+0] = (r - this.mean[0]) / this.std[0];
      data[j+1] = (g - this.mean[1]) / this.std[1];
      data[j+2] = (b - this.mean[2]) / this.std[2];
    }
    const tensor = new ort.Tensor('float32', data, [1, h, w, 3]);
    return { input: tensor, scaleX:1, scaleY:1 };
  }
  _iou(a,b) {
    const x1 = Math.max(a.xmin, b.xmin), y1 = Math.max(a.ymin, b.ymin);
    const x2 = Math.min(a.xmax, b.xmax), y2 = Math.min(a.ymax, b.ymax);
    const inter = Math.max(0, x2-x1) * Math.max(0, y2-y1);
    const aa = (a.xmax-a.xmin)*(a.ymax-a.ymin);
    const bb = (b.xmax-b.xmin)*(b.ymax-b.ymin);
    return inter / (aa + bb - inter + 1e-6);
  }
}
