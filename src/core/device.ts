/**
 * Is this a phone or a tablet? By what the browser says it's pointed at with, and, as an installed app
 * can be told the wrong thing for a moment as it opens, by what the machine says it is.
 */
export function handheld(): boolean {
  if (matchMedia('(pointer: coarse)').matches) return true;
  const ua = navigator.userAgent, touch = navigator.maxTouchPoints > 0;
  // (an iPad says it's a Mac; one with a trackpad on, or a phone on a desk with a mouse, is still one with a screen to touch)
  return /Android|iPhone|iPad|iPod/.test(ua) || (touch && /Macintosh/.test(ua) && navigator.maxTouchPoints > 1);
}
