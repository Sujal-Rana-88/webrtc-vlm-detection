export class Overlay {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.resizeObserver = new ResizeObserver(()=>this.fit());
    this.resizeObserver.observe(canvas.parentElement);
  }
  fit() {
    const parent = this.canvas.parentElement;
    this.canvas.width = parent.clientWidth;
    this.canvas.height = parent.clientHeight;
  }
  draw(dets, vw, vh) {
    this.fit();
    const ctx = this.ctx;
    ctx.clearRect(0,0,this.canvas.width, this.canvas.height);
    ctx.lineWidth = 2;
    ctx.font = '14px ui-monospace,monospace';
    ctx.strokeStyle = '#67e8f9';
    ctx.fillStyle = 'rgba(0,0,0,0.5)';
    for (const d of dets) {
      const x = d.xmin * this.canvas.width;
      const y = d.ymin * this.canvas.height;
      const w = (d.xmax - d.xmin) * this.canvas.width;
      const h = (d.ymax - d.ymin) * this.canvas.height;
      ctx.strokeRect(x,y,w,h);
      const label = `${d.label} ${(d.score*100|0)}%`;
      const tw = ctx.measureText(label).width + 6;
      ctx.fillRect(x, y-16, tw, 16);
      ctx.fillStyle = '#cdeefc';
      ctx.fillText(label, x+3, y-4);
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
    }
  }
}
