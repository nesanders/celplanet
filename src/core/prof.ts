// Load-time profile: named stages with wall-clock milliseconds, kept on window.prof for tests and
// printed to the console with ?prof in the URL.
const marks: [string, number][] = [];
/** when each stage ended (performance.now), for tests that line long tasks up with stages */
const ends: [string, number][] = [];
let last = 0;

export const prof = {
  /** called after every mark: loading tops up the music queue here, between steps that block */
  onMark: null as null | (() => void),
  start() { marks.length = 0; ends.length = 0; last = performance.now(); },
  /** close the stage running since the last mark under this name */
  mark(name: string) {
    const t = performance.now();
    marks.push([name, Math.round(t - last)]);
    ends.push([name, Math.round(t)]);
    last = t;
    prof.onMark?.();
  },
  get list() { return marks.slice(); },
  get ends() { return ends.slice(); },
  report() {
    const total = marks.reduce((s, [, ms]) => s + ms, 0);
    return marks.map(([n, ms]) => `${n.padEnd(22)} ${String(ms).padStart(6)} ms`).join('\n') + `\n${'total'.padEnd(22)} ${String(total).padStart(6)} ms`;
  },
};
(window as unknown as Record<string, unknown>).prof = prof;
