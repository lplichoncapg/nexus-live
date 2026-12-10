import type { Bounds, BpmnFlow, BpmnLane, BpmnModel, BpmnNode, BpmnPool, BpmnShape } from '../types'

// Reads a BPMN 2.0 file into the model both drawings share: no dependency, the mod loads no npm package.
// The element set is PLM Nexus's (plm-nexus/src/features/bpmn/model/types.ts) plus sub-processes,
// boundary events and message flows, which files from other tools often hold.

// ---------------------------------------------------------------- XML

/** One element: its name and attribute names without prefix, its children, its own text. */
export type XmlNode = { name: string; attrs: Record<string, string>; children: XmlNode[]; text: string }

const NONE: XmlNode = { name: '', attrs: {}, children: [], text: '' }
const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
const local = (name: string) => name.slice(name.indexOf(':') + 1)
const decode = (s: string) =>
  !s.includes('&')
    ? s
    : s.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (all, e: string) => {
        if (e[0] !== '#') return ENTITY[e] ?? all
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10)
        return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
      })

/** Enough XML for BPMN files: elements, attributes, entities, CDATA; comments, PIs and the DOCTYPE skipped. */
export function parseXml(src: string): XmlNode {
  const doc: XmlNode = { name: '#document', attrs: {}, children: [], text: '' }
  const stack: XmlNode[] = [doc]
  const n = src.length
  const after = (marker: string, from: number, what: string) => {
    const at = src.indexOf(marker, from)
    if (at < 0) throw new Error(`${what} non fermé`)
    return at + marker.length
  }
  let i = src.charCodeAt(0) === 0xfeff ? 1 : 0
  while (i < n) {
    const top = stack[stack.length - 1]!
    const lt = src.indexOf('<', i)
    if (lt < 0) {
      top.text += decode(src.slice(i))
      break
    }
    if (lt > i) top.text += decode(src.slice(i, lt))
    if (src.startsWith('<!--', lt)) i = after('-->', lt + 4, 'commentaire')
    else if (src.startsWith('<![CDATA[', lt)) {
      const end = after(']]>', lt + 9, 'bloc CDATA')
      top.text += src.slice(lt + 9, end - 3)
      i = end
    } else if (src.startsWith('<?', lt)) i = after('?>', lt + 2, 'instruction')
    else if (src.startsWith('<!', lt)) {
      // A DOCTYPE, whose internal subset may hold '>'.
      let depth = 0
      let j = lt + 2
      for (; j < n; j++) {
        const c = src[j]
        if (c === '[') depth++
        else if (c === ']') depth--
        else if (c === '>' && depth <= 0) break
      }
      i = j + 1
    } else if (src[lt + 1] === '/') {
      const end = after('>', lt, 'balise')
      const name = local(src.slice(lt + 2, end - 1).trim())
      // Close up to the matching element; a stray end tag closes nothing.
      let at = stack.length - 1
      while (at > 0 && stack[at]!.name !== name) at--
      if (at > 0) stack.length = at
      i = end
    } else {
      let j = lt + 1
      let quote = ''
      for (; j < n; j++) {
        const c = src[j]
        if (quote) {
          if (c === quote) quote = ''
        } else if (c === '"' || c === "'") quote = c
        else if (c === '>') break
      }
      if (j >= n) throw new Error('balise non fermée')
      const isEmpty = src[j - 1] === '/'
      const body = src.slice(lt + 1, isEmpty ? j - 1 : j)
      const tag = /^[^\s/>]+/.exec(body)
      if (!tag) throw new Error('balise sans nom')
      const el: XmlNode = { name: local(tag[0]), attrs: {}, children: [], text: '' }
      const rest = body.slice(tag[0].length)
      const attr = /([^\s=/]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
      for (let m = attr.exec(rest); m; m = attr.exec(rest)) el.attrs[local(m[1]!)] ??= decode(m[2] ?? m[3] ?? '')
      top.children.push(el)
      if (!isEmpty) stack.push(el)
      i = j + 1
    }
  }
  if (!doc.children.length) throw new Error('aucun élément')
  return doc
}

// ---------------------------------------------------------------- BPMN

const kids = (el: XmlNode, name: string) => el.children.filter(c => c.name === name)
const kid = (el: XmlNode, name: string) => el.children.find(c => c.name === name) ?? NONE
const textOf = (el: XmlNode) => el.text.trim()
// Names may hold line breaks (&#10;) and come decomposed from macOS: one line, composed.
const clean = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim()

const EVENT: Record<string, BpmnShape> = {
  startEvent: 'start', endEvent: 'end', intermediateThrowEvent: 'event', intermediateCatchEvent: 'event', boundaryEvent: 'event',
}
const ACTIVITY = new Set([
  'task', 'userTask', 'serviceTask', 'manualTask', 'scriptTask', 'sendTask', 'receiveTask', 'businessRuleTask',
  'callActivity', 'subProcess', 'transaction', 'adHocSubProcess',
])
const CONTAINER = new Set(['subProcess', 'transaction', 'adHocSubProcess'])
const GATEWAY = new Set(['exclusiveGateway', 'parallelGateway', 'inclusiveGateway', 'eventBasedGateway', 'complexGateway'])
const OTHER: Record<string, BpmnShape> = { dataObjectReference: 'data', dataStoreReference: 'store', textAnnotation: 'note' }
// Read elsewhere, or never drawn by a BPMN tool either: no warning for them.
const QUIET = new Set([
  'laneSet', 'extensionElements', 'documentation', 'dataObject', 'property', 'ioSpecification', 'ioBinding',
  'sequenceFlow', 'association', 'group', 'category', 'auditing', 'monitoring', 'resourceRole', 'performer',
  'humanPerformer', 'potentialOwner', 'correlationSubscription', 'incoming', 'outgoing',
])

const shapeOf = (tag: string): BpmnShape | undefined =>
  EVENT[tag] ?? (ACTIVITY.has(tag) ? 'task' : GATEWAY.has(tag) ? 'gateway' : OTHER[tag])

function marker(el: XmlNode): string | null {
  const defs = el.children.filter(c => c.name.endsWith('EventDefinition'))
  return defs.length > 1 ? 'multiple' : defs[0] ? defs[0].name.replace(/EventDefinition$/, '') : null
}

const num = (s: string | undefined) => (s == null || s.trim() === '' ? NaN : Number(s))
function bounds(el: XmlNode): Bounds | null {
  const b: Bounds = [num(el.attrs.x), num(el.attrs.y), num(el.attrs.width), num(el.attrs.height)]
  return b.every(Number.isFinite) && b[2] >= 0 && b[3] >= 0 ? b : null
}

type RawNode = Omit<BpmnNode, 'box' | 'label'>
type RawFlow = Omit<BpmnFlow, 'points' | 'label'>

/** The model of a BPMN 2.0 file, or an Error saying in French why it is not one. */
export function parseBpmn(src: string, fallbackTitle = ''): BpmnModel {
  let doc: XmlNode
  try {
    doc = parseXml(src)
  } catch (err) {
    throw new Error(`XML illisible : ${(err as Error).message}`)
  }
  const defs = doc.children.find(c => c.name === 'definitions')
  if (!defs) throw new Error('ce n’est pas un fichier BPMN 2.0 (pas de <definitions>)')

  const nodes: RawNode[] = []
  const flows: RawFlow[] = []
  const lanes: Omit<BpmnLane, 'box'>[] = []
  const pools: Omit<BpmnPool, 'box'>[] = []
  const laneOf = new Map<string, string>()
  const skipped = new Set<string>()

  const readLanes = (set: XmlNode, depth: number) => {
    for (const lane of kids(set, 'lane')) {
      const id = lane.attrs.id
      if (!id) continue
      lanes.push({ id, name: clean(lane.attrs.name ?? ''), depth })
      for (const ref of kids(lane, 'flowNodeRef')) laneOf.set(textOf(ref), id)
      // A child lane read after its parent: a node takes the deepest lane listing it.
      const child = kid(lane, 'childLaneSet')
      if (child !== NONE) readLanes(child, depth + 1)
    }
  }
  const addFlow = (el: XmlNode, kind: BpmnFlow['kind']) => {
    const { id, sourceRef, targetRef } = el.attrs
    if (id && sourceRef && targetRef) flows.push({ id, kind, from: sourceRef, to: targetRef, name: clean(el.attrs.name ?? '') })
  }
  const addNode = (el: XmlNode, shape: BpmnShape) => {
    const id = el.attrs.id
    if (!id) return
    const t = el.name
    nodes.push({
      id,
      shape,
      tag: t,
      name: clean(t === 'textAnnotation' ? textOf(kid(el, 'text')) : (el.attrs.name ?? '')),
      lane: null,
      marker: EVENT[t] ? marker(el) : null,
      isNonInterrupting: el.attrs.cancelActivity === 'false' || (t === 'startEvent' && el.attrs.isInterrupting === 'false'),
    })
    // An activity holds the associations to the data it reads and writes.
    for (const a of el.children) {
      const isIn = a.name === 'dataInputAssociation'
      if (!isIn && a.name !== 'dataOutputAssociation') continue
      const other = textOf(kid(a, isIn ? 'sourceRef' : 'targetRef'))
      if (a.attrs.id && other) flows.push({ id: a.attrs.id, kind: 'data', from: isIn ? other : id, to: isIn ? id : other, name: '' })
    }
  }
  const walk = (scope: XmlNode) => {
    for (const el of scope.children) {
      const shape = shapeOf(el.name)
      if (shape) {
        addNode(el, shape)
        if (CONTAINER.has(el.name)) walk(el)
      } else if (el.name === 'sequenceFlow') addFlow(el, 'sequence')
      else if (el.name === 'association') addFlow(el, 'association')
      else if (el.name === 'laneSet') readLanes(el, 0)
      else if (!QUIET.has(el.name) && !el.name.endsWith('EventDefinition')) skipped.add(el.name)
    }
  }

  const processes = kids(defs, 'process')
  for (const collab of kids(defs, 'collaboration')) {
    for (const p of kids(collab, 'participant')) if (p.attrs.id) pools.push({ id: p.attrs.id, name: clean(p.attrs.name ?? '') })
    for (const m of kids(collab, 'messageFlow')) addFlow(m, 'message')
    for (const el of collab.children) {
      if (el.name === 'association') addFlow(el, 'association')
      else if (el.name === 'textAnnotation') addNode(el, 'note')
    }
  }
  for (const p of processes) walk(p)
  for (const node of nodes) node.lane = laneOf.get(node.id) ?? null

  // The first diagram is the main one; a collapsed sub-process has its own, not drawn here.
  const plane = kid(kid(defs, 'BPMNDiagram'), 'BPMNPlane')
  const shapes = new Map<string, { box: Bounds; label: Bounds | null }>()
  const edges = new Map<string, { points: [number, number][] | null; label: Bounds | null }>()
  for (const s of plane.children) {
    const ref = s.attrs.bpmnElement
    if (!ref) continue
    const label = bounds(kid(kid(s, 'BPMNLabel'), 'Bounds'))
    if (s.name === 'BPMNShape') {
      const box = bounds(kid(s, 'Bounds'))
      if (box) shapes.set(ref, { box, label })
    } else if (s.name === 'BPMNEdge') {
      const points = kids(s, 'waypoint')
        .map(w => [num(w.attrs.x), num(w.attrs.y)] as [number, number])
        .filter(p => p.every(Number.isFinite))
      edges.set(ref, { points: points.length >= 2 ? points : null, label })
    }
  }

  const isLaidOut = nodes.some(n => shapes.has(n.id))
  let placed: BpmnNode[]
  let laneBox: (id: string) => Bounds | null
  let poolBox: (id: string) => Bounds | null
  let unplaced = 0
  if (isLaidOut) {
    placed = []
    for (const n of nodes) {
      const s = shapes.get(n.id)
      if (s) placed.push({ ...n, box: s.box, label: s.label })
      else unplaced++
    }
    laneBox = id => shapes.get(id)?.box ?? null
    poolBox = id => shapes.get(id)?.box ?? null
  } else {
    const auto = layout(nodes, flows, lanes, pools)
    placed = auto.nodes
    laneBox = id => auto.lanes.get(id) ?? null
    poolBox = id => auto.pools.get(id) ?? null
  }
  const ends = new Set([...placed.map(n => n.id), ...pools.map(p => p.id)])
  return {
    title: pools.find(p => p.name)?.name || clean(processes.find(p => p.attrs.name)?.attrs.name ?? '') || fallbackTitle,
    pools: pools.map(p => ({ ...p, box: poolBox(p.id) })),
    lanes: lanes.map(l => ({ ...l, box: laneBox(l.id) })),
    nodes: placed,
    flows: flows
      .filter(f => ends.has(f.from) && ends.has(f.to))
      .map(f => ({ ...f, points: isLaidOut ? (edges.get(f.id)?.points ?? null) : null, label: isLaidOut ? (edges.get(f.id)?.label ?? null) : null })),
    isLaidOut,
    skipped: [...skipped].sort(),
    unplaced,
  }
}

// ---------------------------------------------------------------- layout, for a file without DI

const SIZE: Record<BpmnShape, [number, number]> = {
  start: [36, 36], end: [36, 36], event: [36, 36], task: [120, 80], gateway: [50, 50], data: [36, 50], store: [50, 50], note: [110, 44],
}
const COLUMN = 170
const ROW = 120
const HEADER = 30

/** Ranks along the sequence flows (a loop's way back pushes nothing), one band per lane. */
function layout(nodes: RawNode[], flows: RawFlow[], lanes: Omit<BpmnLane, 'box'>[], pools: Omit<BpmnPool, 'box'>[]) {
  const out = new Map<string, string[]>(nodes.map(n => [n.id, []]))
  for (const f of flows) if (f.kind === 'sequence' && out.has(f.from) && out.has(f.to)) out.get(f.from)!.push(f.to)
  const back = new Set<string>()
  const seen = new Map<string, 'open' | 'done'>()
  const visit = (id: string) => {
    seen.set(id, 'open')
    for (const to of out.get(id)!) {
      const s = seen.get(to)
      if (s === 'open') back.add(`${id}>${to}`)
      else if (!s) visit(to)
    }
    seen.set(id, 'done')
  }
  const entered = new Set(flows.filter(f => f.kind === 'sequence').map(f => f.to))
  for (const n of nodes) if (!entered.has(n.id) && !seen.has(n.id)) visit(n.id)
  for (const n of nodes) if (!seen.has(n.id)) visit(n.id)

  const rank = new Map(nodes.map(n => [n.id, 0]))
  const waiting = new Map(nodes.map(n => [n.id, 0]))
  for (const [from, tos] of out) for (const to of tos) if (!back.has(`${from}>${to}`)) waiting.set(to, waiting.get(to)! + 1)
  const queue = nodes.filter(n => waiting.get(n.id) === 0).map(n => n.id)
  while (queue.length) {
    const id = queue.shift()!
    for (const to of out.get(id)!) {
      if (back.has(`${id}>${to}`)) continue
      rank.set(to, Math.max(rank.get(to)!, rank.get(id)! + 1))
      waiting.set(to, waiting.get(to)! - 1)
      if (waiting.get(to) === 0) queue.push(to)
    }
  }
  // Data and notes sit in the column of what they are tied to.
  const loose = (n: RawNode) => n.shape === 'data' || n.shape === 'store' || n.shape === 'note'
  for (const n of nodes.filter(loose)) {
    const tie = flows.find(f => f.kind !== 'sequence' && (f.from === n.id || f.to === n.id))
    const other = tie ? (tie.from === n.id ? tie.to : tie.from) : null
    rank.set(n.id, other ? (rank.get(other) ?? 0) : 0)
  }

  const bands = [...lanes.filter(l => nodes.some(n => n.lane === l.id)).map(l => l.id as string | null)]
  if (nodes.some(n => !n.lane || !bands.includes(n.lane))) bands.push(null)
  const hasFrames = lanes.length > 0 || pools.length === 1
  const left = (pools.length === 1 ? HEADER : 0) + (lanes.length ? HEADER : 0) + 20
  const maxRank = Math.max(0, ...rank.values())
  const width = left + (maxRank + 1) * COLUMN + 20
  const placed: BpmnNode[] = []
  const laneBoxes = new Map<string, Bounds>()
  let top = 0
  for (const band of bands) {
    const members = [...nodes.filter(n => (band ? n.lane === band : !n.lane || !bands.includes(n.lane)) && !loose(n)),
      ...nodes.filter(n => (band ? n.lane === band : !n.lane || !bands.includes(n.lane)) && loose(n))]
    const slots = new Map<number, number>()
    for (const n of members) {
      const r = rank.get(n.id)!
      const slot = slots.get(r) ?? 0
      slots.set(r, slot + 1)
      const [w, h] = SIZE[n.shape]
      const cx = left + r * COLUMN + 60
      const cy = top + slot * ROW + ROW / 2
      placed.push({ ...n, box: [cx - w / 2, cy - h / 2, w, h], label: null })
    }
    const height = Math.max(1, ...slots.values()) * ROW
    if (band) laneBoxes.set(band, [pools.length === 1 ? HEADER : 0, top, width - (pools.length === 1 ? HEADER : 0), height])
    top += height
  }
  const poolBoxes = new Map<string, Bounds>()
  if (pools.length === 1 && hasFrames) poolBoxes.set(pools[0]!.id, [0, 0, width, top])
  // Nodes in the file's order: keep it.
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  placed.sort((a, b) => order.get(a.id)! - order.get(b.id)!)
  return { nodes: placed, lanes: laneBoxes, pools: poolBoxes }
}

// ---------------------------------------------------------------- the « Étapes » list

export const GLYPH: Record<BpmnShape, string> = {
  start: '○', end: '●', event: '◎', task: '▭', gateway: '◇', data: '▤', store: '▥', note: '✎',
}
const UNNAMED: Record<BpmnShape, string> = {
  start: 'Début', end: 'Fin', event: 'Événement', task: 'Tâche sans nom', gateway: 'Passerelle', data: 'Donnée', store: 'Base de données', note: 'Note',
}
export const nameOf = (n: BpmnNode) => n.name || UNNAMED[n.shape]

export type Step = { id: string; glyph: string; name: string; next: string[] }
export type StepGroup = { lane: string | null; laneId: string | null; steps: Step[] }

/** The elements lane by lane, left to right, each with where its flows lead. */
export function stepsOf(model: BpmnModel): StepGroup[] {
  const byId = new Map(model.nodes.map(n => [n.id, n]))
  const poolName = new Map(model.pools.map(p => [p.id, p.name || 'Participant']))
  const target = (id: string) => (byId.has(id) ? nameOf(byId.get(id)!) : (poolName.get(id) ?? id))
  const next = (n: BpmnNode) =>
    model.flows
      .filter(f => f.from === n.id && (f.kind === 'sequence' || f.kind === 'message'))
      .map(f => (f.kind === 'message' ? `✉ ${target(f.to)}` : f.name ? `${f.name} → ${target(f.to)}` : `→ ${target(f.to)}`))
  const step = (n: BpmnNode): Step => ({ id: n.id, glyph: GLYPH[n.shape], name: nameOf(n), next: next(n) })
  const byPlace = (a: BpmnNode, b: BpmnNode) => a.box[0] - b.box[0] || a.box[1] - b.box[1]
  const laneIds = new Set(model.lanes.map(l => l.id))
  const groups: StepGroup[] = model.lanes
    .map(l => ({ lane: l.name || 'Couloir sans nom', laneId: l.id, steps: model.nodes.filter(n => n.lane === l.id).sort(byPlace).map(step) }))
    .filter(g => g.steps.length)
  const rest = model.nodes.filter(n => !n.lane || !laneIds.has(n.lane)).sort(byPlace).map(step)
  if (rest.length) groups.push({ lane: null, laneId: null, steps: rest })
  return groups
}

// ---------------------------------------------------------------- shared by both drawings

export type Pt = [x: number, y: number]

/** Lane id → its place in the palette: lanes in the file's order, as PLM Nexus colours them. */
export const laneIndex = (model: BpmnModel) => new Map(model.lanes.map((l, i) => [l.id, i]))

/** Words into at most `max` lines of at most `width` characters, the last cut with an ellipsis. */
export function wrap(text: string, width: number, max: number): string[] {
  if (width < 1 || max < 1) return []
  const lines: string[] = []
  let cur = ''
  for (let word of text.split(/\s+/).filter(Boolean)) {
    while (word.length > width) {
      if (cur) lines.push(cur)
      cur = ''
      lines.push(word.slice(0, width))
      word = word.slice(width)
    }
    if (!word) continue
    if (!cur) cur = word
    else if (cur.length + 1 + word.length <= width) cur += ` ${word}`
    else {
      lines.push(cur)
      cur = word
    }
  }
  if (cur) lines.push(cur)
  if (lines.length <= max) return lines
  const kept = lines.slice(0, max)
  const last = kept[max - 1]!
  kept[max - 1] = `${last.length >= width ? last.slice(0, width - 1) : last}…`
  return kept
}

/** Where a flow runs: the file's waypoints, else a right-angled route from one box to the other. */
export function route(from: Bounds, to: Bounds, points: Pt[] | null): Pt[] {
  if (points && points.length >= 2) return points
  const [fx, fy, fw, fh] = from
  const [tx, ty, tw, th] = to
  const a: Pt = [fx + fw, fy + fh / 2]
  const b: Pt = [tx, ty + th / 2]
  if (b[0] >= a[0] + 10) {
    if (Math.abs(a[1] - b[1]) < 1) return [a, b]
    const mx = (a[0] + b[0]) / 2
    return [a, [mx, a[1]], [mx, b[1]], b]
  }
  const below = ty >= fy + fh + 10
  const above = ty + th <= fy - 10
  // Back to an earlier column of another lane: out of the side facing away (its left is the way in),
  // a row past it, across, then into the target's near side.
  if ((below || above) && tx + tw <= fx - 10) {
    const s: Pt = [fx + fw / 2, above ? fy + fh : fy]
    const y = above ? fy + fh + 20 : fy - 20
    const e: Pt = [tx + tw / 2, above ? ty + th : ty]
    return [s, [s[0], y], [e[0], y], e]
  }
  // Stacked: from the bottom (or top) of one to the top (or bottom) of the other.
  if (below || above) {
    const s: Pt = [fx + fw / 2, below ? fy + fh : fy]
    const e: Pt = [tx + tw / 2, below ? ty : ty + th]
    if (Math.abs(s[0] - e[0]) < 1) return [s, e]
    const my = (s[1] + e[1]) / 2
    return [s, [s[0], my], [e[0], my], e]
  }
  // Backwards, a loop: under both boxes.
  const low = Math.max(fy + fh, ty + th) + 30
  const s: Pt = [fx + fw / 2, fy + fh]
  const e: Pt = [tx + tw / 2, ty + th]
  return [s, [s[0], low], [e[0], low], e]
}
