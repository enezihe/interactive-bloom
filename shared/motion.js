// Webcam motion detector based on frame differencing.
//
// Each frame the webcam image is shrunk to a small grayscale image and compared
// with the previous one. The image is split into a grid; a cell where enough
// pixels changed is reported as "someone is moving here".
//
// It sees movement, not presence: a visitor who stands perfectly still fades out.

export class MotionDetector {
  /**
   * @param {object} opts
   * @param {number} opts.gridX     grid columns
   * @param {number} opts.gridY     grid rows
   * @param {number} opts.diff      brightness change (0–255) that counts as a changed pixel
   * @param {number} opts.minPixels changed pixels (out of 16) needed for a cell to count
   * @param {number} opts.focus     cells weaker than this share of the strongest cell are dropped
   * @param {number} opts.maxCells  at most this many cells are reported per frame
   */
  constructor({ gridX = 16, gridY = 12, diff = 26, minPixels = 6, focus = 0.55, maxCells = 12 } = {}) {
    Object.assign(this, { gridX, gridY, diff, minPixels, focus, maxCells });
    this.stream = null;
    this.video = null;
    this.prev = null;
    this.cells = [];
    // each grid cell is 4×4 pixels of the shrunk image
    this.canvas = document.createElement('canvas');
    this.canvas.width = gridX * 4;
    this.canvas.height = gridY * 4;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
  }

  get active() {
    return !!this.stream;
  }

  /** Asks for camera permission and starts the stream. Throws if access is denied. */
  async start() {
    const stream = await navigator.mediaDevices.getUserMedia({ video: { width: 320, height: 240 }, audio: false });
    const video = document.createElement('video');
    video.srcObject = stream;
    video.muted = true;
    video.playsInline = true;
    await video.play();
    this.stream = stream;
    this.video = video;
    this.prev = null;
  }

  stop() {
    if (this.stream) this.stream.getTracks().forEach(t => t.stop());
    this.stream = null;
    this.video = null;
    this.cells = [];
  }

  /**
   * Analyses the current frame.
   * @returns {{cx:number, cy:number, nx:number, ny:number, m:number}[]}
   *   cx, cy: grid cell; nx, ny: cell centre on screen (0–1); m: strength (changed pixels)
   */
  step() {
    if (!this.video || this.video.readyState < 2) return this.cells;
    const { gridX: GX, gridY: GY } = this;
    const w = GX * 4, h = GY * 4, g = this.ctx;

    // mirror the image so moving right on camera moves right on screen
    g.save(); g.scale(-1, 1); g.drawImage(this.video, -w, 0, w, h); g.restore();
    const d = g.getImageData(0, 0, w, h).data;
    const gray = new Float32Array(w * h);
    for (let i = 0; i < w * h; i++) gray[i] = d[i * 4] * 0.3 + d[i * 4 + 1] * 0.59 + d[i * 4 + 2] * 0.11;

    const found = [], on = new Uint8Array(GX * GY);
    if (this.prev) {
      for (let cy = 0; cy < GY; cy++) for (let cx = 0; cx < GX; cx++) {
        let changed = 0;
        for (let yy = 0; yy < 4; yy++) for (let xx = 0; xx < 4; xx++) {
          const i = (cy * 4 + yy) * w + cx * 4 + xx;
          if (Math.abs(gray[i] - this.prev[i]) > this.diff) changed++;
        }
        if (changed >= this.minPixels) { found.push({ cx, cy, m: changed }); on[cy * GX + cx] = 1; }
      }
    }
    this.prev = gray;

    // Focus on the strongest movement: drop weak cells (a body swaying while a hand waves)
    // and isolated weak cells (camera noise, flicker).
    let strongest = 0;
    for (const c of found) if (c.m > strongest) strongest = c.m;
    const hasNeighbour = c => {
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        if (!dx && !dy) continue;
        const x = c.cx + dx, y = c.cy + dy;
        if (x >= 0 && x < GX && y >= 0 && y < GY && on[y * GX + x]) return true;
      }
      return false;
    };
    this.cells = found
      .filter(c => c.m >= strongest * this.focus && (c.m >= 12 || hasNeighbour(c)))
      .sort((a, b) => b.m - a.m)
      .slice(0, this.maxCells)
      .map(c => ({ ...c, nx: (c.cx + 0.5) / GX, ny: (c.cy + 0.5) / GY }));
    return this.cells;
  }
}
