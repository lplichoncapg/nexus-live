import type { Bounds, BpmnModel, BpmnNode } from '../types'
import { laneIndex, nameOf, route, wrap } from './bpmn'
import type { Pt } from './bpmn'

// The terminal drawing: the file's own layout (its DI) scaled onto a grid of cells, so that a task
// is `taskCells` wide; lines merged by the directions meeting in each cell (╭ ┬ ┼ …).

/** A stretch of one row in one tone: `frame`, `edge`, `name`, `label`, `lane:<i>`, `start`, `gateway`… */
export type Run = { text: string; tone: string }
export type Grid = { width: number; lines: Run[][] }

const N = 1
const E = 2
const S = 4
const W = 8
const OPPOSITE: Record<number, number> = { [N]: S, [S]: N, [E]: W, [W]: E }
// Indexed by the mask of the directions a cell's lines go: N=1, E=2, S=4, W=8.
const LINE = [' ', '│', '─', '╰', '│', '│', '╭', '├', '─', '╯', '─', '┴', '╮', '┤', '┬', '┼']
const dashed = (g: string) => (g === '│' ? '┆' : g === '─' ? '┄' : g)

const EVENT_MARK: Record<string, string> = {
  message: '✉', timer: '◷', terminate: '●', signal: '△', error: 'ϟ', escalation: '↑', conditional: '≡',
  link: '→', cancel: '✕', compensate: '«', multiple: '*',
}
const GATE_MARK: Record<string, string> = {
  exclusiveGateway: '✕', parallelGateway: '+', inclusiveGateway: '○', eventBasedGateway: '◎', complexGateway: '✱',
}
const BORDER: Record<string, string[]> = {
  plain: ['─', '│', '╭', '╮', '╰', '╯'],
  callActivity: ['━', '┃', '┏', '┓', '┗', '┛'],
  transaction: ['═', '║', '╔', '╗', '╚', '╝'],
}

type Rect = { c0: number; r0: number; c1: number; r1: number }
type Cell = [c: number, r: number]

const cells = (s: string) => Array.from(s)
const len = (s: string) => cells(s).length

/** The diagram on a grid of cells, each row as runs of one tone. */
export function bpmnGrid(model: BpmnModel, taskCells = 16): Grid {
  const tasks = model.nodes.filter(n => n.shape === 'task')
  const median = (xs: number[], d: number) => (xs.length ? [...xs].sort((a, b) => a - b)[xs.length >> 1]! : d)
  // A cell is about twice as tall as wide: four rows for a task 16 cells wide.
  const taskRows = taskCells >= 20 ? 5 : taskCells >= 14 ? 4 : 3
  const sx = taskCells / median(tasks.map(t => t.box[2]), 100)
  const sy = taskRows / median(tasks.map(t => t.box[3]), 80)

  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const take = (b: Bounds | null) => {
    if (!b) return
    minX = Math.min(minX, b[0])
    minY = Math.min(minY, b[1])
    maxX = Math.max(maxX, b[0] + b[2])
    maxY = Math.max(maxY, b[1] + b[3])
  }
  for (const p of model.pools) take(p.box)
  for (const l of model.lanes) take(l.box)
  for (const n of model.nodes) {
    take(n.box)
    take(n.label)
  }
  for (const f of model.flows) for (const [x, y] of f.points ?? []) take([x, y, 0, 0])
  if (!Number.isFinite(minX)) return { width: 0, lines: [] }

  // A row above the frames for the pools' names.
  const top = model.pools.some(p => p.box && p.name) ? 1 : 0
  const X = (x: number) => Math.round((x - minX) * sx) + 1
  const Y = (y: number) => Math.round((y - minY) * sy) + top
  const width = X(maxX) + 3
  const height = Y(maxY) + 4
  const size = width * height
  const ch: string[] = new Array<string>(size).fill(' ')
  const tone: string[] = new Array<string>(size).fill('')
  const frame = new Uint8Array(size)
  const solid = new Uint8Array(size)
  const dash = new Uint8Array(size)
  const at = (c: number, r: number) => (c >= 0 && r >= 0 && c < width && r < height ? r * width + c : -1)

  const segment = (mask: Uint8Array, [c0, r0]: Cell, [c1, r1]: Cell) => {
    if (r0 === r1) {
      const [a, b] = c0 < c1 ? [c0, c1] : [c1, c0]
      for (let c = a; c <= b; c++) {
        const i = at(c, r0)
        if (i >= 0) mask[i] = mask[i]! | (c > a ? W : 0) | (c < b ? E : 0)
      }
    } else {
      const [a, b] = r0 < r1 ? [r0, r1] : [r1, r0]
      for (let r = a; r <= b; r++) {
        const i = at(c0, r)
        if (i >= 0) mask[i] = mask[i]! | (r > a ? N : 0) | (r < b ? S : 0)
      }
    }
  }
  const frameOf = (b: Bounds): Rect => ({ c0: X(b[0]), r0: Y(b[1]), c1: X(b[0] + b[2]), r1: Y(b[1] + b[3]) })
  const outline = ({ c0, r0, c1, r1 }: Rect) => {
    segment(frame, [c0, r0], [c1, r0])
    segment(frame, [c0, r1], [c1, r1])
    segment(frame, [c0, r0], [c0, r1])
    segment(frame, [c1, r0], [c1, r1])
  }
  for (const p of model.pools) if (p.box) outline(frameOf(p.box))
  for (const l of model.lanes) if (l.box) outline(frameOf(l.box))

  // Where each element is drawn: tasks keep their box, events, gateways and data are one row.
  const drawn = new Map<string, Rect>()
  const boxes = new Map<string, Bounds>()
  for (const n of model.nodes) {
    const [x, y, w, h] = n.box
    boxes.set(n.id, n.box)
    if (n.shape === 'task') {
      // Rows around the one of its middle, where flows from the side arrive: always a row inside the border.
      const rows = Math.max(3, Y(y + h) - Y(y))
      const r0 = Y(y + h / 2) - (rows >> 1)
      drawn.set(n.id, { c0: X(x), r0, c1: Math.max(X(x) + 5, X(x + w) - 1), r1: r0 + rows - 1 })
    } else if (n.shape === 'note') {
      const r0 = Y(y)
      drawn.set(n.id, { c0: X(x), r0, c1: Math.max(X(x) + 6, X(x + w) - 1), r1: Math.max(r0, Y(y + h) - 1) })
    } else {
      const c = X(x + w / 2)
      const r = Y(y + h / 2)
      drawn.set(n.id, { c0: c - 1, r0: r, c1: c + 1, r1: r })
    }
  }
  for (const p of model.pools) {
    if (!p.box) continue
    boxes.set(p.id, p.box)
    drawn.set(p.id, frameOf(p.box))
  }

  const near = (b: Bounds, [x, y]: Pt, pad = 6) =>
    x >= b[0] - pad && x <= b[0] + b[2] + pad && y >= b[1] - pad && y <= b[1] + b[3] + pad
  const clamp = (r: Rect, [c, row]: Cell): Cell => [Math.min(Math.max(c, r.c0), r.c1), Math.min(Math.max(row, r.r0), r.r1)]
  const within = (r: Rect, [c, row]: Cell) => c >= r.c0 && c <= r.c1 && row >= r.r0 && row <= r.r1
  const onBorder = (r: Rect, [c, row]: Cell) => within(r, [c, row]) && (c === r.c0 || c === r.c1 || row === r.r0 || row === r.r1)

  const marks: { i: number; glyph: string; tone: string }[] = []
  const tees: { i: number; glyph: string; of: string }[] = []
  const flowNames: { text: string; c: number; rows: number[]; isLeft: boolean }[] = []

  for (const f of model.flows) {
    const A = boxes.get(f.from)
    const B = boxes.get(f.to)
    const ra = drawn.get(f.from)
    const rb = drawn.get(f.to)
    if (!A || !B || !ra || !rb) continue
    const pts = route(A, B, f.points)
    const ends: Cell[] = pts.map(([x, y]) => [X(x), Y(y)])
    // An end on its element's edge starts or stops on the drawn shape (a token is smaller than its box).
    if (near(A, pts[0]!)) ends[0] = clamp(ra, ends[0]!)
    if (near(B, pts[pts.length - 1]!)) ends[ends.length - 1] = clamp(rb, ends[ends.length - 1]!)
    // Right angles only: a slanted leg turns once, along its longer side first.
    const legs: Cell[] = [ends[0]!]
    for (let k = 1; k < ends.length; k++) {
      const p = legs[legs.length - 1]!
      const q = ends[k]!
      if (p[0] !== q[0] && p[1] !== q[1]) {
        const isFlat = Math.abs(pts[k]![0] - pts[k - 1]![0]) >= Math.abs(pts[k]![1] - pts[k - 1]![1])
        legs.push(isFlat ? [q[0], p[1]] : [p[0], q[1]])
      }
      legs.push(q)
    }
    const walk: Cell[] = [legs[0]!]
    for (const [qc, qr] of legs.slice(1)) {
      let [c, r] = walk[walk.length - 1]!
      while (c !== qc || r !== qr) {
        if (c !== qc) c += Math.sign(qc - c)
        else r += Math.sign(qr - r)
        walk.push([c, r])
      }
    }
    if (walk.length < 2) continue
    const mask = f.kind === 'sequence' ? solid : dash
    for (let k = 1; k < walk.length; k++) {
      const [pc, pr] = walk[k - 1]!
      const [qc, qr] = walk[k]!
      const d = qc > pc ? E : qc < pc ? W : qr > pr ? S : N
      const i = at(pc, pr)
      const j = at(qc, qr)
      if (i >= 0) mask[i] = mask[i]! | d
      if (j >= 0) mask[j] = mask[j]! | OPPOSITE[d]!
    }
    // The arrowhead on the last cell before the target.
    let k = walk.length - 1
    while (k > 0 && within(rb, walk[k]!)) k--
    if (f.kind !== 'association' && !within(rb, walk[k]!)) {
      const [p, q] = k < walk.length - 1 ? [walk[k]!, walk[k + 1]!] : [walk[k - 1]!, walk[k]!]
      const open = f.kind === 'message' || f.kind === 'data'
      const glyph = q[0] > p[0] ? (open ? '▷' : '▶') : q[0] < p[0] ? (open ? '◁' : '◀') : q[1] > p[1] ? (open ? '▽' : '▼') : open ? '△' : '▲'
      marks.push({ i: at(walk[k]![0], walk[k]![1]), glyph, tone: 'edge' })
    }
    // Where it leaves a task, a tee in its border.
    let s = 0
    while (s + 1 < walk.length && within(ra, walk[s + 1]!)) s++
    if (s + 1 < walk.length && onBorder(ra, walk[s]!) && byShape(model, f.from) === 'task') {
      const [p, q] = [walk[s]!, walk[s + 1]!]
      const glyph = q[1] > p[1] ? '┬' : q[1] < p[1] ? '┴' : q[0] > p[0] ? '├' : '┤'
      tees.push({ i: at(p[0], p[1]), glyph, of: f.from })
    }
    if (f.name) {
      if (f.label) {
        const [lx, ly, lw, lh] = f.label
        const r = Y(ly + lh / 2)
        flowNames.push({ text: f.name, c: (X(lx) + X(lx + lw)) / 2, rows: [r, r - 1, r + 1], isLeft: false })
      } else if (s + 2 < walk.length) {
        const p = walk[s + 1]!
        const q = walk[s + 2]!
        flowNames.push(
          q[1] === p[1]
            ? { text: f.name, c: p[0] + Math.sign(q[0] - p[0]) * (len(f.name) / 2 + 1), rows: [p[1] - 1, p[1] + 1], isLeft: false }
            : { text: f.name, c: p[0] + 1, rows: [p[1] + Math.sign(q[1] - p[1]), p[1]], isLeft: true },
        )
      }
    }
  }

  for (let i = 0; i < size; i++) {
    const m = solid[i]! | dash[i]!
    if (m) {
      ch[i] = solid[i] ? LINE[m]! : dashed(LINE[m]!)
      tone[i] = 'edge'
    } else if (frame[i]) {
      ch[i] = LINE[frame[i]!]!
      tone[i] = 'frame'
    }
  }
  for (const m of marks) {
    if (m.i < 0) continue
    ch[m.i] = m.glyph
    tone[m.i] = m.tone
  }

  const put = (c: number, r: number, s: string, t: string) => {
    cells(s).forEach((g, k) => {
      const i = at(c + k, r)
      if (i < 0) return
      ch[i] = g
      tone[i] = t
    })
  }
  const isFree = (c: number, r: number, n: number, onFrame = false) => {
    for (let k = 0; k < n; k++) {
      const i = at(c + k, r)
      if (i < 0 || (ch[i] !== ' ' && !(onFrame && tone[i] === 'frame'))) return false
    }
    return true
  }
  /** Writes the lines where they fit on blank cells, trying each row, then each sideways shift. */
  const place = (text: string[], c: number, rows: number[], t: string, isLeft = false, shifts = [0]) => {
    for (const dx of shifts) {
      const x = (l: string) => (isLeft ? Math.round(c) : Math.round(c - len(l) / 2)) + dx
      for (const r of rows) {
        if (!text.every((l, k) => isFree(x(l), r + k, len(l)))) continue
        text.forEach((l, k) => put(x(l), r + k, l, t))
        return true
      }
    }
    return false
  }

  const lanes = laneIndex(model)
  const laneTone = (n: BpmnNode) => (n.lane && lanes.has(n.lane) ? `lane:${lanes.get(n.lane)}` : 'task')
  for (const n of model.nodes) {
    const r = drawn.get(n.id)!
    if (n.shape === 'task') {
      const t = laneTone(n)
      const [h, v, tl, tr, bl, br] = BORDER[n.tag] ?? BORDER.plain!
      for (let row = r.r0; row <= r.r1; row++) {
        const edge = row === r.r0 || row === r.r1
        const left = row === r.r0 ? tl! : row === r.r1 ? bl! : v!
        const right = row === r.r0 ? tr! : row === r.r1 ? br! : v!
        put(r.c0, row, left, t)
        put(r.c0 + 1, row, (edge ? h! : ' ').repeat(r.c1 - r.c0 - 1), edge ? t : '')
        put(r.c1, row, right, t)
      }
      const inner = Math.max(1, r.c1 - r.c0 - 3)
      const text = wrap(nameOf(n), inner, r.r1 - r.r0 - 1)
      const first = r.r0 + 1 + Math.floor((r.r1 - r.r0 - 1 - text.length) / 2)
      text.forEach((l, k) => put(r.c0 + 2 + Math.floor((inner - len(l)) / 2), first + k, l, 'name'))
      if (n.tag === 'subProcess' || n.tag === 'adHocSubProcess') put(Math.round((r.c0 + r.c1) / 2), r.r1, '⊞', t)
    } else if (n.shape === 'note') {
      for (let row = r.r0; row <= r.r1; row++) put(r.c0, row, r.r0 === r.r1 ? '[' : row === r.r0 ? '┌' : row === r.r1 ? '└' : '│', 'note')
      wrap(n.name, Math.max(1, r.c1 - r.c0 - 1), r.r1 - r.r0 + 1).forEach((l, k) => put(r.c0 + 2, r.r0 + k, l, 'note'))
    } else {
      const [a, b] = n.shape === 'gateway' ? ['<', '>'] : n.shape === 'data' || n.shape === 'store' ? ['[', ']'] : ['(', ')']
      const mid =
        n.shape === 'gateway' ? (GATE_MARK[n.tag] ?? '✕')
        : n.shape === 'data' ? '▤'
        : n.shape === 'store' ? '▥'
        : (EVENT_MARK[n.marker ?? ''] ?? (n.shape === 'start' ? '○' : n.shape === 'end' ? '●' : '◎'))
      put(r.c0, r.r0, `${a}${mid}${b}`, n.shape)
    }
  }
  for (const t of tees) {
    if (t.i < 0) continue
    ch[t.i] = t.glyph
    tone[t.i] = laneTone(model.nodes.find(n => n.id === t.of)!)
  }

  // A flow's name sits beside its line: rounding may have put the two on one column.
  for (const f of flowNames) place([f.text], f.c, f.rows, 'label', f.isLeft, [0, 1, -1, 2, -2, 3, -3])
  for (const n of model.nodes) {
    if (!n.name || n.shape === 'task' || n.shape === 'note') continue
    const r = drawn.get(n.id)!
    const c = r.c0 + 1.5
    let isPlaced = false
    if (n.label) {
      const [lx, ly, lw, lh] = n.label
      const text = wrap(n.name, Math.max(12, X(lx + lw) - X(lx)), 2)
      const lr = Y(ly + lh / 2)
      isPlaced = place(text, (X(lx) + X(lx + lw)) / 2, [lr, lr - 1, lr + 1], 'name')
    }
    isPlaced ||= place(wrap(n.name, 16, 2), c, [r.r0 + 1, r.r0 + 2, r.r0 - 2], 'name')
    isPlaced ||= place(wrap(n.name, 12, 1), c, [r.r0 + 1, r.r0 - 1, r.r0 + 2], 'name')
  }

  // Lane names on their top line, pool names above their frame.
  model.lanes.forEach((l, i) => {
    if (!l.box || !l.name) return
    const f = frameOf(l.box)
    const [text] = wrap(l.name, Math.max(4, f.c1 - f.c0 - 6), 1)
    const label = ` ${text} `
    // Lines crossing the border: the name slides along it to the first stretch they leave free.
    for (let c = f.c0 + 2; c + len(label) < f.c1; c++) {
      if (!isFree(c, f.r0, len(label), true)) continue
      put(c, f.r0, label, `lane:${i}`)
      break
    }
  })
  for (const p of model.pools) {
    if (!p.box || !p.name) continue
    const f = frameOf(p.box)
    const [text] = wrap(p.name, Math.max(4, f.c1 - f.c0 - 2), 1)
    if (isFree(f.c0, f.r0 - 1, len(text!))) put(f.c0, f.r0 - 1, text!, 'pool')
    else if (isFree(f.c0 + 2, f.r0, len(text!) + 2, true)) put(f.c0 + 2, f.r0, ` ${text} `, 'pool')
  }

  const lines: Run[][] = []
  for (let r = 0; r < height; r++) {
    const runs: Run[] = []
    for (let c = 0; c < width; c++) {
      const i = r * width + c
      const last = runs[runs.length - 1]
      if (last && last.tone === tone[i]) last.text += ch[i]
      else runs.push({ text: ch[i]!, tone: tone[i]! })
    }
    lines.push(runs)
  }
  const blank = (runs: Run[]) => runs.every(r => !r.text.trim())
  while (lines.length && blank(lines[lines.length - 1]!)) lines.pop()
  while (lines.length && blank(lines[0]!)) lines.shift()
  return { width, lines }
}

function byShape(model: BpmnModel, id: string) {
  return model.nodes.find(n => n.id === id)?.shape
}

/** The cells [from, from + width) of a row; trailing blanks dropped. */
export function sliceRuns(runs: Run[], from: number, width: number): Run[] {
  const out: Run[] = []
  let col = 0
  for (const run of runs) {
    const cps = cells(run.text)
    const a = Math.max(from, col)
    const b = Math.min(from + width, col + cps.length)
    if (b > a) out.push({ text: cps.slice(a - col, b - col).join(''), tone: run.tone })
    col += cps.length
  }
  while (out.length && !out[out.length - 1]!.text.trim()) out.pop()
  if (out.length) {
    const last = out[out.length - 1]!
    if (!last.tone) last.text = last.text.trimEnd()
  }
  return out
}
