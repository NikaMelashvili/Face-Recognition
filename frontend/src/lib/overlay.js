// Draws face boxes and hand skeletons returned by the backend onto a canvas.

const FINGERS = {
  palm: { color: '#cbd5e1', links: [[0, 1], [0, 5], [5, 9], [9, 13], [13, 17], [0, 17]] },
  thumb: { color: '#f59e0b', links: [[1, 2], [2, 3], [3, 4]] },
  index: { color: '#a855f7', links: [[5, 6], [6, 7], [7, 8]] },
  middle: { color: '#eab308', links: [[9, 10], [10, 11], [11, 12]] },
  ring: { color: '#22c55e', links: [[13, 14], [14, 15], [15, 16]] },
  pinky: { color: '#3b82f6', links: [[17, 18], [18, 19], [19, 20]] },
}

const KNOWN = '#22c55e'
const UNKNOWN = '#ef4444'

/**
 * @param ctx      2D context, already showing the image/frame
 * @param result   backend response: { width, height, faces, hands }
 * @param opts.width/height  canvas size the result should be scaled to
 * @param opts.mirror        flip x (selfie view)
 */
export function drawDetections(ctx, result, { width, height, mirror = false }) {
  if (!result) return
  const sx = width / result.width
  const sy = height / result.height
  const X = (x) => (mirror ? width - x : x)
  const unit = Math.max(1, width / 640)

  for (const hand of result.hands || []) {
    const pts = hand.landmarks.map(([x, y]) => [X(x * width), y * height])
    ctx.lineWidth = 3 * unit
    for (const { color, links } of Object.values(FINGERS)) {
      ctx.strokeStyle = color
      for (const [a, b] of links) {
        ctx.beginPath()
        ctx.moveTo(...pts[a])
        ctx.lineTo(...pts[b])
        ctx.stroke()
      }
    }
    for (const [i, [x, y]] of pts.entries()) {
      ctx.beginPath()
      ctx.arc(x, y, (i % 4 === 0 ? 5 : 3.5) * unit, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.fill()
      ctx.strokeStyle = '#ef4444'
      ctx.lineWidth = 1.5 * unit
      ctx.stroke()
    }
    if (hand.handedness) {
      const [wx, wy] = pts[0]
      label(ctx, `${hand.handedness} hand`, wx, wy + 8 * unit, '#0ea5e9', unit)
    }
  }

  for (const face of result.faces || []) {
    const { top, right, bottom, left } = face.box
    const x1 = X(left * sx)
    const x2 = X(right * sx)
    const x = Math.min(x1, x2)
    const w = Math.abs(x2 - x1)
    const y = top * sy
    const h = (bottom - top) * sy
    const color = face.name === 'Unknown' ? UNKNOWN : KNOWN
    ctx.strokeStyle = color
    ctx.lineWidth = 3 * unit
    ctx.strokeRect(x, y, w, h)
    const conf =
      face.name !== 'Unknown' && face.distance != null
        ? ` ${Math.round((1 - face.distance) * 100)}%`
        : ''
    label(ctx, face.name + conf, x, y + h + 4 * unit, color, unit)
  }
}

function label(ctx, text, x, y, color, unit) {
  ctx.font = `600 ${14 * unit}px system-ui, sans-serif`
  const pad = 5 * unit
  const w = ctx.measureText(text).width + pad * 2
  const h = 20 * unit
  ctx.fillStyle = color
  ctx.fillRect(x, y, w, h)
  ctx.fillStyle = '#fff'
  ctx.textBaseline = 'middle'
  ctx.fillText(text, x + pad, y + h / 2)
}
