// The resolution goes up and down with the frame rate (dynres.ts), and making a canvas another size has the
// page stop till the graphics chip has caught up with everything it's been sent: a quarter of a second, on a
// phone that's behind already, which is just when it's asked to. So the canvas is made the biggest it'll be
// wanted, once, and a smaller picture goes in the corner of it, which is stretched over the screen. Whoever
// sets its width and height (three.js) is none the wiser.

const W = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'width')!, H = Object.getOwnPropertyDescriptor(HTMLCanvasElement.prototype, 'height')!;

export class Roomy {
  /** how big the picture in it is */
  w: number; h: number;
  private most: [number, number] | null = null;
  constructor(private c: HTMLCanvasElement) {
    this.w = c.width; this.h = c.height;
    Object.defineProperty(c, 'width', { configurable: true, get: () => W.get!.call(c), set: (v: number) => { this.w = v; this.fit(W, v, 0); } });
    Object.defineProperty(c, 'height', { configurable: true, get: () => H.get!.call(c), set: (v: number) => { this.h = v; this.fit(H, v, 1); } });
  }
  /** the biggest picture there'll be till further notice; null: the canvas is as big as whatever it's asked to be */
  room(most: [number, number] | null) { this.most = most; }
  private fit(side: PropertyDescriptor, v: number, i: 0 | 1) {
    const c = this.c, to = this.most && v <= this.most[i] ? this.most[i] : v;
    // (setting it to what it is already would clear it, and cost as much)
    if (side.get!.call(c) !== to) side.set!.call(c, to);
    // (a dot short of the far edges, or the nothing past them is blended in)
    const big = (n: number, part: number) => (part < n ? `${(100 * n) / Math.max(1, part - 1)}%` : '');
    c.style.width = big(W.get!.call(c), this.w); c.style.height = big(H.get!.call(c), this.h);
    // (the picture's in the bottom left: that's where a graphics chip counts from)
    c.style.top = c.style.right = c.style.width || c.style.height ? 'auto' : '';
  }
  /** where the picture is, in the canvas: left and top, for copying it out */
  get at(): [number, number] { return [0, H.get!.call(this.c) - this.h]; }
}
