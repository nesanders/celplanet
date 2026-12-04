// Load-time profile: named stages with wall-clock milliseconds, kept on window.prof for tests and
// printed to the console with ?prof in the URL.
const marks: [string, number][] = [];
let last = 0;

export const prof = {
  start() { marks.length = 0; last = performance.now(); },
  /** close the stage running since the last mark under this name */
  mark(name: string) {
    const t = performance.now();
    marks.push([name, Math.round(t - last)]);
    last = t;
  },
  get list() { return marks.slice(); },
  report() {
    const total = marks.reduce((s, [, ms]) => s + ms, 0);
    return marks.map(([n, ms]) => `${n.padEnd(22)} ${String(ms).padStart(6)} ms`).join('\n') + `\n${'total'.padEnd(22)} ${String(total).padStart(6)} ms`;
  },
};
(window as unknown as Record<string, unknown>).prof = prof;
