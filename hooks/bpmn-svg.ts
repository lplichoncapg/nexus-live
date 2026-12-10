import type { Bounds, BpmnModel, BpmnNode } from '../types'
import { laneIndex, nameOf, route, wrap } from './bpmn'

// The desktop drawing: PLM Nexus's look (plm-nexus/src/features/bpmn/view/nodes.tsx) in one SVG string.
// Light colors are attributes; a dark scheme overrides them by class, so a stripped <style> still reads.

export const LANE_HEX = ['#3b82f6', '#16a34a', '#ea580c', '#9333ea', '#0891b2', '#db2777', '#4f46e5', '#a16207', '#64748b']
const INK = '#1f2328'
const MUTED = '#7c8794'
const LINE = '#6b7280'
const CARD = '#ffffff'
const EDGE = '#c4cbd3'
const START = '#16a34a'
const END = '#dc2626'
const GATE = '#ca8a04'
const GATE_MARK = '#a16207'
const MAX_SVG = 131_072

const STYLE =
  '<style>@media (prefers-color-scheme: dark){.ink{fill:#e6e8eb}.card{fill:#22272e;stroke:#444c56}' +
  '.ln{stroke:#9aa4af}.lf{fill:#9aa4af}.fr{stroke:#444c56}}</style>'
const DEFS =
  '<defs>' +
  `<marker id="seq" viewBox="0 0 10 10" refX="9.5" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto">` +
  `<path d="M0 1L10 5L0 9z" fill="${LINE}" class="lf"/></marker>` +
  `<marker id="open" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto">` +
  `<path d="M1 1L9 5L1 9" fill="none" stroke="${LINE}" class="ln" stroke-width="1.3"/></marker>` +
  `<marker id="dot" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="9" markerHeight="9" markerUnits="userSpaceOnUse">` +
  `<circle cx="5" cy="5" r="3.6" fill="none" stroke="${LINE}" class="ln" stroke-width="1.3"/></marker>` +
  '</defs>'

const esc = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
const n1 = (n: number) => String(Math.round(n * 10) / 10)
type Attrs = Record<string, string>
// One style and its overrides, each attribute once: a repeated one makes the whole SVG unreadable.
const attrs = (a: Attrs) => Object.entries(a).map(([k, v]) => `${k}="${v}"`).join(' ')

/** Centered lines of text around (cx, cy). */
function lines(text: string[], cx: number, cy: number, size: number, attrs: string) {
  if (!text.length) return ''
  const lh = size * 1.25
  const top = cy - ((text.length - 1) * lh) / 2
  return (
    `<text font-size="${size}" text-anchor="middle" ${attrs}>` +
    text.map((l, i) => `<tspan x="${n1(cx)}" y="${n1(top + i * lh)}" dy=".35em">${esc(l)}</tspan>`).join('') +
    '</text>'
  )
}

// A text turned to read upwards, in the 30 px header band of a pool or a lane: two lines fit across it.
function upright(text: string, cx: number, cy: number, room: number, attrs: string) {
  const rows = wrap(text, Math.max(4, Math.floor(room / 6.6)), 2)
  return rows
    .map((line, k) => {
      const x = cx + (k - (rows.length - 1) / 2) * 13
      return `<text transform="rotate(-90 ${n1(x)} ${n1(cy)})" x="${n1(x)}" y="${n1(cy)}" dy=".35em" text-anchor="middle" ${attrs}>${esc(line)}</text>`
    })
    .join('')
}

function eventMark(kind: string | null, cx: number, cy: number, r: number, filled: boolean) {
  const c = filled ? INK : 'none'
  const s = (o: Attrs = {}) => attrs({ stroke: INK, class: filled ? 'ink ln' : 'ln', 'stroke-width': '1.4', 'stroke-linejoin': 'round', ...o })
  const k = r * 0.5
  switch (kind) {
    case 'message':
      return `<rect x="${n1(cx - k)}" y="${n1(cy - k * 0.7)}" width="${n1(2 * k)}" height="${n1(1.4 * k)}" rx="1" ${s({ fill: c })}/>` +
        `<path d="M${n1(cx - k)} ${n1(cy - k * 0.7)}L${n1(cx)} ${n1(cy + k * 0.1)}L${n1(cx + k)} ${n1(cy - k * 0.7)}" fill="none" stroke="${filled ? CARD : INK}" stroke-width="1.2"/>`
    case 'timer':
      return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r * 0.6)}" ${s({ fill: CARD, class: 'card' })}/>` +
        `<path d="M${n1(cx)} ${n1(cy - r * 0.42)}V${n1(cy)}L${n1(cx + r * 0.3)} ${n1(cy + r * 0.15)}" ${s({ fill: 'none' })}/>`
    case 'terminate':
      return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r * 0.58)}" fill="${END}"/>`
    case 'signal':
      return `<path d="M${n1(cx)} ${n1(cy - k)}L${n1(cx + k)} ${n1(cy + k * 0.75)}H${n1(cx - k)}Z" ${s({ fill: c })}/>`
    case 'error':
      return `<path d="M${n1(cx - k)} ${n1(cy + k)}L${n1(cx - k * 0.4)} ${n1(cy - k)}L${n1(cx + k * 0.3)} ${n1(cy + k * 0.2)}L${n1(cx + k)} ${n1(cy - k)}" ${s({ fill: 'none' })}/>`
    case 'escalation':
      return `<path d="M${n1(cx)} ${n1(cy - k)}L${n1(cx + k * 0.7)} ${n1(cy + k)}L${n1(cx)} ${n1(cy + k * 0.3)}L${n1(cx - k * 0.7)} ${n1(cy + k)}Z" ${s({ fill: c })}/>`
    case 'conditional':
      return `<rect x="${n1(cx - k * 0.7)}" y="${n1(cy - k)}" width="${n1(1.4 * k)}" height="${n1(2 * k)}" ${s({ fill: 'none' })}/>` +
        [-0.45, 0, 0.45].map(d => `<path d="M${n1(cx - k * 0.4)} ${n1(cy + d * k)}H${n1(cx + k * 0.4)}" ${s()}/>`).join('')
    case 'link':
      return `<path d="M${n1(cx - k)} ${n1(cy - k * 0.35)}H${n1(cx)}V${n1(cy - k * 0.8)}L${n1(cx + k)} ${n1(cy)}L${n1(cx)} ${n1(cy + k * 0.8)}V${n1(cy + k * 0.35)}H${n1(cx - k)}Z" ${s({ fill: c })}/>`
    case 'cancel':
      return `<path d="M${n1(cx - k)} ${n1(cy - k)}L${n1(cx + k)} ${n1(cy + k)}M${n1(cx + k)} ${n1(cy - k)}L${n1(cx - k)} ${n1(cy + k)}" ${s({ 'stroke-width': '2.4' })}/>`
    case 'compensate':
      return `<path d="M${n1(cx)} ${n1(cy - k * 0.7)}L${n1(cx - k)} ${n1(cy)}L${n1(cx)} ${n1(cy + k * 0.7)}ZM${n1(cx + k)} ${n1(cy - k * 0.7)}L${n1(cx)} ${n1(cy)}L${n1(cx + k)} ${n1(cy + k * 0.7)}Z" ${s({ fill: c })}/>`
    default:
      return ''
  }
}

function gatewayMark(tag: string, cx: number, cy: number, w: number) {
  const k = w * 0.17
  const s = (o: Attrs = {}) => attrs({ stroke: GATE_MARK, 'stroke-width': '3', 'stroke-linecap': 'round', fill: 'none', ...o })
  const x = `<path d="M${n1(cx - k)} ${n1(cy - k)}L${n1(cx + k)} ${n1(cy + k)}M${n1(cx + k)} ${n1(cy - k)}L${n1(cx - k)} ${n1(cy + k)}" ${s()}/>`
  const plus = `<path d="M${n1(cx)} ${n1(cy - k * 1.3)}V${n1(cy + k * 1.3)}M${n1(cx - k * 1.3)} ${n1(cy)}H${n1(cx + k * 1.3)}" ${s()}/>`
  switch (tag) {
    case 'parallelGateway':
      return plus
    case 'inclusiveGateway':
      return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(k * 1.25)}" ${s({ 'stroke-width': '2.5' })}/>`
    case 'eventBasedGateway':
      return `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(k * 1.4)}" ${s({ 'stroke-width': '1.3' })}/>` +
        `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(k * 1.1)}" ${s({ 'stroke-width': '1.3' })}/>`
    case 'complexGateway':
      return plus + x
    default:
      return x
  }
}

function taskIcon(tag: string, x: number, y: number) {
  const s = (o: Attrs = {}) => attrs({ stroke: MUTED, 'stroke-width': '1.3', fill: 'none', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', ...o })
  const ox = x + 9
  const oy = y + 8
  switch (tag) {
    case 'userTask':
      return `<circle cx="${n1(ox + 5)}" cy="${n1(oy + 3.5)}" r="3" ${s()}/><path d="M${n1(ox)} ${n1(oy + 12)}c1-4 9-4 10 0" ${s()}/>`
    case 'serviceTask':
      return `<circle cx="${n1(ox + 5)}" cy="${n1(oy + 5)}" r="4" ${s({ 'stroke-width': '2.6', 'stroke-dasharray': '2 1.4' })}/>` +
        `<circle cx="${n1(ox + 5)}" cy="${n1(oy + 5)}" r="1.4" ${s()}/>`
    case 'sendTask':
    case 'receiveTask':
      return `<rect x="${n1(ox)}" y="${n1(oy + 1)}" width="11" height="8" rx="1" ${s(tag === 'sendTask' ? { fill: MUTED } : {})}/>` +
        `<path d="M${n1(ox)} ${n1(oy + 1)}l5.5 4.5l5.5 -4.5" ${s(tag === 'sendTask' ? { stroke: CARD } : {})}/>`
    case 'scriptTask':
      return `<path d="M${n1(ox + 2)} ${n1(oy)}h8c-2 3 2 6 0 10h-8c2-4 -2-7 0-10zM${n1(ox + 3.5)} ${n1(oy + 3)}h4M${n1(ox + 3.5)} ${n1(oy + 6)}h4" ${s()}/>`
    case 'businessRuleTask':
      return `<rect x="${n1(ox)}" y="${n1(oy)}" width="12" height="9" ${s()}/><path d="M${n1(ox)} ${n1(oy + 3)}h12M${n1(ox + 4)} ${n1(oy + 3)}v6" ${s()}/>`
    default:
      return ''
  }
}

/** The SVG of the diagram, or null when there is nothing to draw or it outgrows what the desktop takes. */
export function bpmnSvg(model: BpmnModel, withTitles = true): string | null {
  const byId = new Map(model.nodes.map(n => [n.id, n]))
  const pools = new Map(model.pools.map(p => [p.id, p]))
  const boxOf = (id: string) => byId.get(id)?.box ?? pools.get(id)?.box ?? null
  const lanes = laneIndex(model)
  const colour = (n: BpmnNode) => (n.lane && lanes.has(n.lane) ? LANE_HEX[lanes.get(n.lane)! % LANE_HEX.length]! : '#64748b')

  let x0 = Infinity
  let y0 = Infinity
  let x1 = -Infinity
  let y1 = -Infinity
  const take = (b: Bounds | null, below = 0) => {
    if (!b) return
    x0 = Math.min(x0, b[0])
    y0 = Math.min(y0, b[1])
    x1 = Math.max(x1, b[0] + b[2])
    y1 = Math.max(y1, b[1] + b[3] + below)
  }
  for (const p of model.pools) take(p.box)
  for (const l of model.lanes) take(l.box)
  for (const n of model.nodes) {
    take(n.box, n.shape !== 'task' && n.shape !== 'note' && n.name && !n.label ? 44 : 0)
    take(n.label)
  }
  for (const f of model.flows) {
    for (const [x, y] of f.points ?? []) take([x, y, 0, 0])
    take(f.label)
  }
  if (!Number.isFinite(x0)) return null
  x0 -= 16
  y0 -= 16
  x1 += 16
  y1 += 16

  const out: string[] = []
  const title = (n: BpmnNode) => (withTitles ? `<title>${esc(nameOf(n))}</title>` : '')

  for (const p of model.pools) {
    if (!p.box) continue
    const [x, y, w, h] = p.box
    out.push(
      `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="none" stroke="${EDGE}" class="fr" stroke-width="1.2"/>` +
        `<path d="M${n1(x + 30)} ${n1(y)}V${n1(y + h)}" stroke="${EDGE}" class="fr"/>` +
        upright(p.name, x + 15, y + h / 2, h - 16, `font-size="12" font-weight="600" fill="${MUTED}"`),
    )
  }
  model.lanes.forEach((l, i) => {
    if (!l.box) return
    const [x, y, w, h] = l.box
    const c = LANE_HEX[i % LANE_HEX.length]!
    out.push(
      `<rect x="${n1(x)}" y="${n1(y)}" width="30" height="${n1(h)}" fill="${c}" fill-opacity=".08"/>` +
        `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" fill="none" stroke="${EDGE}" class="fr"/>` +
        `<path d="M${n1(x + 30)} ${n1(y)}V${n1(y + h)}" stroke="${EDGE}" class="fr"/>` +
        upright(l.name, x + 15, y + h / 2, h - 16, `font-size="11.5" font-weight="600" fill="${c}"`),
    )
  })

  for (const f of model.flows) {
    const a = boxOf(f.from)
    const b = boxOf(f.to)
    if (!a || !b) continue
    const pts = route(a, b, f.points)
    const d = `M${pts.map(([x, y]) => `${n1(x)} ${n1(y)}`).join('L')}`
    const dash = f.kind === 'message' ? ' stroke-dasharray="7 5"' : f.kind === 'sequence' ? '' : ' stroke-dasharray="2 4"'
    const ends =
      f.kind === 'sequence' ? ' marker-end="url(#seq)"'
      : f.kind === 'message' ? ' marker-start="url(#dot)" marker-end="url(#open)"'
      : f.kind === 'data' ? ' marker-end="url(#open)"'
      : ''
    out.push(`<path d="${d}" fill="none" stroke="${LINE}" class="ln" stroke-width="1.5" stroke-linejoin="round"${dash}${ends}/>`)
    if (!f.name) continue
    if (f.label) {
      const [lx, ly, lw, lh] = f.label
      out.push(lines(wrap(f.name, Math.max(6, Math.floor(lw / 5.6) + 2), 2), lx + lw / 2, ly + lh / 2, 11, `fill="${MUTED}"`))
    } else {
      const [p, q] = [pts[0]!, pts[1]!]
      const isFlat = Math.abs(q[1] - p[1]) < Math.abs(q[0] - p[0])
      out.push(
        isFlat
          ? lines([f.name], p[0] + Math.sign(q[0] - p[0] || 1) * 22, p[1] - 9, 11, `fill="${MUTED}"`)
          : `<text x="${n1(p[0] + 6)}" y="${n1(p[1] + Math.sign(q[1] - p[1] || 1) * 16)}" dy=".35em" font-size="11" fill="${MUTED}">${esc(f.name)}</text>`,
      )
    }
  }

  for (const n of model.nodes) {
    const [x, y, w, h] = n.box
    const cx = x + w / 2
    const cy = y + h / 2
    const dashed = n.isNonInterrupting ? ' stroke-dasharray="4 3"' : ''
    let body = ''
    if (n.shape === 'task') {
      const c = colour(n)
      const thick = n.tag === 'callActivity' ? 3 : 1.2
      const room = Math.max(4, Math.floor((w - 20) / 6.5))
      const rows = Math.max(1, Math.floor((h - 14) / 15))
      body =
        `<rect x="${n1(x)}" y="${n1(y)}" width="${n1(w)}" height="${n1(h)}" rx="10" fill="${CARD}" stroke="${n.tag === 'callActivity' ? MUTED : EDGE}" class="card" stroke-width="${thick}"/>` +
        (n.tag === 'transaction' ? `<rect x="${n1(x + 3)}" y="${n1(y + 3)}" width="${n1(w - 6)}" height="${n1(h - 6)}" rx="8" fill="none" stroke="${EDGE}" class="fr"/>` : '') +
        `<rect x="${n1(x + 1)}" y="${n1(y + 6)}" width="3" height="${n1(Math.max(0, h - 12))}" rx="1.5" fill="${c}"/>` +
        taskIcon(n.tag, x, y) +
        lines(wrap(nameOf(n), room, rows), cx + 2, cy, 12, `font-weight="600" fill="${INK}" class="ink"`) +
        (n.tag === 'subProcess' || n.tag === 'adHocSubProcess'
          ? `<rect x="${n1(cx - 6)}" y="${n1(y + h - 15)}" width="12" height="12" rx="1.5" fill="none" stroke="${MUTED}" stroke-width="1.2"/>` +
            `<path d="M${n1(cx)} ${n1(y + h - 12)}v6M${n1(cx - 3)} ${n1(y + h - 9)}h6" stroke="${MUTED}" stroke-width="1.2"/>`
          : '')
    } else if (n.shape === 'start' || n.shape === 'end' || n.shape === 'event') {
      const r = Math.min(w, h) / 2
      const filled = n.shape === 'end' || n.tag === 'intermediateThrowEvent'
      body =
        n.shape === 'start'
          ? `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${START}" fill-opacity=".14" stroke="${START}" stroke-width="2"${dashed}/>`
          : n.shape === 'end'
            ? `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r - 1)}" fill="${END}" fill-opacity=".12" stroke="${END}" stroke-width="3.5"/>`
            : `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r)}" fill="${CARD}" class="card" stroke="${LINE}" stroke-width="1.5"${dashed}/>` +
              `<circle cx="${n1(cx)}" cy="${n1(cy)}" r="${n1(r - 3)}" fill="none" stroke="${LINE}" class="ln" stroke-width="1.5"${dashed}/>`
      body += eventMark(n.marker, cx, cy, r, filled)
    } else if (n.shape === 'gateway') {
      body =
        `<path d="M${n1(cx)} ${n1(y)}L${n1(x + w)} ${n1(cy)}L${n1(cx)} ${n1(y + h)}L${n1(x)} ${n1(cy)}Z" fill="#fde68a" fill-opacity=".55" stroke="${GATE}" stroke-width="2" stroke-linejoin="round"/>` +
        gatewayMark(n.tag, cx, cy, w)
    } else if (n.shape === 'data') {
      const f = Math.min(10, w / 3)
      body =
        `<path d="M${n1(x)} ${n1(y)}H${n1(x + w - f)}L${n1(x + w)} ${n1(y + f)}V${n1(y + h)}H${n1(x)}Z" fill="${CARD}" class="card" stroke="${LINE}" stroke-width="1.3"/>` +
        `<path d="M${n1(x + w - f)} ${n1(y)}V${n1(y + f)}H${n1(x + w)}" fill="none" stroke="${LINE}" class="ln" stroke-width="1.3"/>`
    } else if (n.shape === 'store') {
      const e = Math.min(8, h / 5)
      body =
        `<path d="M${n1(x)} ${n1(y + e)}V${n1(y + h - e)}A${n1(w / 2)} ${n1(e)} 0 0 0 ${n1(x + w)} ${n1(y + h - e)}V${n1(y + e)}" fill="${CARD}" class="card" stroke="${LINE}" stroke-width="1.3"/>` +
        `<ellipse cx="${n1(cx)}" cy="${n1(y + e)}" rx="${n1(w / 2)}" ry="${n1(e)}" fill="${CARD}" class="card" stroke="${LINE}" stroke-width="1.3"/>`
    } else {
      // A text annotation: an open bracket and its text, left aligned.
      const text = wrap(n.name, Math.max(6, Math.floor((w - 12) / 6.2)), Math.max(1, Math.floor(h / 14)))
      body =
        `<path d="M${n1(x + 12)} ${n1(y)}H${n1(x)}V${n1(y + h)}H${n1(x + 12)}" fill="none" stroke="${LINE}" class="ln" stroke-width="1.3"/>` +
        `<text font-size="11.5" fill="${MUTED}">` +
        text.map((l, i) => `<tspan x="${n1(x + 7)}" y="${n1(y + 12 + i * 14)}">${esc(l)}</tspan>`).join('') +
        '</text>'
    }
    // The name of an event, a gateway or data sits outside it, where the file says if it does.
    let name = ''
    if (n.name && n.shape !== 'task' && n.shape !== 'note') {
      if (n.label) {
        const [lx, ly, lw, lh] = n.label
        // DI label boxes are sized for a narrower face than system-ui: a hint for where, not how wide.
        name = lines(wrap(n.name, Math.max(18, Math.floor(lw / 5.5)), 3), lx + lw / 2, ly + lh / 2, 11, `fill="${MUTED}"`)
      } else {
        const text = wrap(n.name, 20, 3)
        name = lines(text, cx, y + h + 9 + (text.length * 13.75) / 2, 11, `fill="${MUTED}"`)
      }
    }
    out.push(`<g>${title(n)}${body}${name}</g>`)
  }

  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${n1(x0)} ${n1(y0)} ${n1(x1 - x0)} ${n1(y1 - y0)}" ` +
    `width="${Math.ceil(x1 - x0)}" height="${Math.ceil(y1 - y0)}" font-family="Segoe UI, system-ui, sans-serif">` +
    STYLE + DEFS + out.join('') + '</svg>'
  if (svg.length <= MAX_SVG) return svg
  return withTitles ? bpmnSvg(model, false) : null
}
