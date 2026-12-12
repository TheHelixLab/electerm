/**
 * Turn a wheel event into pixels of horizontal tab-strip scrolling.
 *
 * We use the dominant axis so a vertical mouse wheel and a horizontal
 * trackpad swipe both move the strip. deltaMode 1 (lines) and 2 (pages) are
 * normalized to pixels; a discrete wheel notch is raised to at least `step`
 * so one notch advances a whole tab instead of a fraction of one.
 */
export function wheelToPixels (event, { viewport = 0, step = 120 } = {}) {
  const deltaX = Number(event?.deltaX) || 0
  const deltaY = Number(event?.deltaY) || 0
  const delta = Math.abs(deltaX) > Math.abs(deltaY) ? deltaX : deltaY
  if (!delta) return 0

  let pixels
  if (event.deltaMode === 1) {
    pixels = delta * 16
  } else if (event.deltaMode === 2) {
    pixels = delta * (viewport || 320)
  } else {
    pixels = delta
  }
  if (!Number.isFinite(pixels) || !pixels) return 0

  const magnitude = Math.abs(pixels)
  const adjusted = magnitude >= 50 ? Math.max(magnitude, step) : magnitude
  return Math.sign(pixels) * adjusted
}
