import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderInput } from 'claude-code'

import type { BpmnTab, Preview } from '../types'
import { parseBpmn, stepsOf } from './bpmn'
import { bpmnGrid, sliceRuns } from './bpmn-grid'
import type { Grid, Run } from './bpmn-grid'
import { bpmnSvg, LANE_HEX } from './bpmn-svg'
import { cleanPath, getHome } from './paths'
import { DOC, DOC_COLUMNS, isDocPane } from './space'

// « Aperçu BPMN »: each .bpmn file open in a tab of its own beside « Dashboard » (the band of shared folders
// at its right, drawn by register.tsx), read again whenever it changes; « Agrandir » gives the tab the whole
// window, the person's mark or « Fermer » closes it. The terminal draws the diagram in cells (bpmn-grid), the
// desktop as an SVG (bpmn-svg); « Étapes » lists it as text.
type Api = Parameters<Hook<'session.start'>>[0]
type On = Parameters<Register>[0]

export const PREVIEW_COMMAND = 'nexus-apercu'
const POLL_MS = 2_000
const MAX_BYTES = 4 * 1024 * 1024
// Cells across a median task, by zoom.
const ZOOM = { normal: 16, compact: 11 } as const

/** The tabs open, by pane id: each one's file and the first column the terminal shows of its diagram. */
const tabs = atom({ plugin: 'nexus-live', key: 'bpmnTabs' } as const, {} as Record<string, BpmnTab>, { shape: 'bpmn-tabs-1' })
const last = atom({ plugin: 'nexus-live', key: 'lastBpmn' } as const, null as string | null)
const mode = atom({ plugin: 'nexus-live', key: 'previewMode' } as const, 'diagram' as 'diagram' | 'steps')
const zoom = atom({ plugin: 'nexus-live', key: 'previewZoom' } as const, 'normal' as 'normal' | 'compact')
const suggested = atom({ plugin: 'nexus-live', key: 'suggested' } as const, null as string | null)

export const isBpmn = (path: string) => /\.(bpmn2?|bpmn20\.xml)$/i.test(path)

// macOS may hand back decomposed accents: drawn in NFC, the disk's bytes kept in paths.
const nfc = (s: string) => s.normalize('NFC')
const base = (path: string) => nfc(path.replace(/\/+$/, '').split('/').pop() || path)
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`

// FNV-1a over the path, twice with two seeds: a pane id of letters and digits, the same path the same tab.
const fnv = (s: string, seed: number) => {
  let h = seed >>> 0
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 0x01000193) >>> 0
  return h.toString(36).padStart(7, '0')
}
/** The pane id of the tab showing `path` (as resolved on disk). */
export const docId = (path: string) => `${DOC}${fnv(path, 0x811c9dc5)}${fnv(path, 0x050c5d1f)}`

async function openIds($: Api) {
  return new Set((await $.ui.panes().catch(() => [])).map(p => p.id))
}

/**
 * Reads `path` for its tab, unless the tab shows it unchanged since (its mtime). A version that no longer
 * reads keeps the last drawing, with the error beside it: a file being saved, a typo. A file without a tab
 * gets one only once it reads.
 */
async function load($: Api, path: string, force = false): Promise<{ id: string; file: Preview }> {
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  const real = stat?.realPath ?? path
  const id = docId(real)
  const tab = (await read($, tabs))[id]
  const cur = tab?.file
  const name = base(real)
  const keep = async (file: Preview) => {
    if (tab || file.model) await update($, tabs, all => ({ ...all, [id]: { file, pan: all[id]?.pan ?? 0 } }))
    return { id, file }
  }
  if (!stat || stat.kind !== 'file') {
    const error = stat?.kind === 'dir' ? 'c’est un dossier, pas un fichier' : 'fichier introuvable'
    return keep({ path: real, name, model: cur?.model ?? null, error, mtimeMs: cur?.mtimeMs ?? 0 })
  }
  if (!force && cur && cur.mtimeMs === stat.mtimeMs) return { id, file: cur }
  if (stat.size > MAX_BYTES) {
    const mo = (stat.size / 1024 ** 2).toFixed(1).replace('.', ',')
    return keep({ path: real, name, model: null, error: `fichier trop gros pour l’aperçu (${mo} Mo)`, mtimeMs: stat.mtimeMs })
  }
  try {
    const model = parseBpmn(await $.fs.read(real), name.replace(/\.(bpmn2?|bpmn20\.xml)$/i, ''))
    return keep({ path: real, name, model, error: null, mtimeMs: stat.mtimeMs })
  } catch (err) {
    return keep({ path: real, name, model: cur?.model ?? null, error: message(err), mtimeMs: stat.mtimeMs })
  }
}

/**
 * Opens `raw` (as typed: quotes, `~`, a dropped path) in its tab, or brings its tab back; a file that does
 * not read opens nothing, `opened` null and `file.error` saying why.
 */
export async function showPreview($: Api, raw: string) {
  const { id, file } = await load($, cleanPath(raw, await getHome($)), true)
  if (file.path && file.path === (await read($, suggested))) await update($, suggested, () => null)
  if (!file.model) return { id, file, opened: null }
  await update($, last, () => file.path)
  const opened = await $.ui.open({ id, title: file.name, columns: DOC_COLUMNS, focus: true })
  return { id, file, opened }
}

/** Forgets the tab `id`, its pane closed (register.tsx's ui.close hook, or « Fermer » here). */
export async function forgetTab($: Api, id: string) {
  if (!isDocPane(id)) return
  await update($, tabs, all => {
    const { [id]: _, ...rest } = all
    return rest
  })
}

// A close the mod makes itself skips its own ui.close hook: forgotten here.
async function closeTab($: Api, id: string) {
  await forgetTab($, id)
  await $.ui.close({ id })
}

/** Claude read or wrote `path`: the tab showing it reads it again, or the band above the prompt offers it. */
export async function noticeBpmn($: Api, path: string) {
  if (!isBpmn(path)) return
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  if (!stat || stat.kind !== 'file') return
  const real = stat.realPath ?? path
  const id = docId(real)
  if ((await read($, tabs))[id] && (await openIds($)).has(id)) {
    await load($, real)
    return
  }
  await update($, suggested, () => real)
}

async function poll($: Api) {
  const all = await read($, tabs)
  const ids = Object.keys(all)
  if (!ids.length) return
  const open = await openIds($)
  for (const id of ids) if (open.has(id) && all[id]!.file.path) await load($, all[id]!.file.path!)
}

/** For session.start (one per mod, in register.tsx): the command, and the watch on the files open. */
export async function startPreview($: Api) {
  await $.command.register({
    name: PREVIEW_COMMAND,
    description: 'Ouvre un fichier BPMN dans un onglet, relu à chaque modification',
    argumentHint: '<fichier.bpmn>',
  })
  $.clock.every(POLL_MS, () => poll($))
}

/** The offer above the prompt once Claude read or wrote a .bpmn, or null. */
export async function previewOffer($: Api, e: RenderInput<'AbovePrompt'>) {
  const path = await read($, suggested)
  if (!path) return null
  const { Box, Text, Button } = $.ui.resolve(e)
  return (
    <Box key="nexus-bpmn-offer" flexDirection="row" columnGap="sm" alignItems="center">
      <Text color="suggestion">◇</Text>
      <Box flexShrink={1}>
        <Text wrap="truncate-middle">{base(path)}</Text>
      </Box>
      <Button key="nexus-bpmn-open" plain onPress={() => showPreview($, path)}>
        Voir l’aperçu BPMN
      </Button>
      <Button key="nexus-bpmn-later" plain dimColor onPress={() => update($, suggested, () => null)}>
        Plus tard
      </Button>
    </Box>
  )
}

// ---------------------------------------------------------------- drawing

// Theme keys for the cells' tones (bpmn-grid's Run.tone), lane colors in the order of LANE_HEX.
const LANE_KEYS = ['suggestion', 'success', 'warning', 'merged', 'ide', 'planMode', 'permission', 'autoAccept', 'claude']
const TONE: Record<string, { color?: string; bold?: true }> = {
  frame: { color: 'subtle' },
  edge: { color: 'inactive' },
  label: { color: 'inactive' },
  task: { color: 'suggestion' },
  start: { color: 'success' },
  end: { color: 'error' },
  event: { color: 'warning' },
  gateway: { color: 'warning' },
  data: { color: 'inactive' },
  store: { color: 'inactive' },
  note: { color: 'inactive' },
  pool: { bold: true },
}
const toneOf = (tone: string) =>
  tone.startsWith('lane:') ? { color: LANE_KEYS[Number(tone.slice(5)) % LANE_KEYS.length] } : (TONE[tone] ?? {})

// The drawings of the last few file versions and zooms: a redraw (a scroll, a tab shown again) reuses them.
const MEMO = 8
const grids = new Map<string, Grid>()
const svgs = new Map<string, string | null>()
function memo<T>(cache: Map<string, T>, key: string, make: () => T) {
  if (!cache.has(key)) {
    if (cache.size >= MEMO) cache.delete(cache.keys().next().value!)
    cache.set(key, make())
  }
  return cache.get(key)!
}
const gridOf = (p: Preview, cells: number) => memo(grids, `${p.path}|${p.mtimeMs}|${cells}`, () => bpmnGrid(p.model!, cells))
const svgOf = (p: Preview) => memo(svgs, `${p.path}|${p.mtimeMs}`, () => bpmnSvg(p.model!))

/**
 * The tab `e` (its pane id `e.requestId`), `cols` cells wide: header, drawing and notes. `extra` joins the
 * controls (register.tsx's way back to a folded band).
 */
export async function drawDocument($: Api, e: RenderInput<'Pane'>, cols: number, extra: JSX.Element | null = null) {
  const el = $.ui.resolve(e)
  const { Box, Text, Button } = el
  const Svg = 'Svg' in el ? el.Svg : null
  const tty = e.surface === 'terminal'
  const id = e.requestId
  const full = e.props.placement === 'full'
  const tab = (await read($, tabs))[id]
  const p = tab?.file
  const model = p?.model
  const closeButton = (
    <Button key="nexus-bpmn-close" plain={tty || undefined} dimColor={tty || undefined} onPress={() => closeTab($, id)}>
      Fermer
    </Button>
  )

  if (!p || !model) {
    return (
      <Box flexDirection="column" gap="sm">
        <Text weight="bold">Aperçu BPMN</Text>
        <Text color={p ? 'error' : undefined} dimColor={!p || undefined}>
          {p
            ? `Aperçu impossible de ${p.name} : ${p.error ?? 'rien à dessiner'}.`
            : 'Cet aperçu n’est plus ouvert. /nexus-apercu chemin/vers/processus.bpmn en ouvre un.'}
        </Text>
        {closeButton}
      </Box>
    )
  }

  const lanes = model.lanes.filter(l => l.name || l.box)
  const meta = [
    model.title,
    lanes.length ? plural(lanes.length, 'couloir') : model.pools.length > 1 ? plural(model.pools.length, 'participant') : '',
    plural(model.nodes.length, 'élément'),
    `modifié le ${stamp(p.mtimeMs)}`,
  ].filter(Boolean).join(' · ')

  const view = await read($, mode)
  const z = await read($, zoom)
  // Off the terminal the cells would not line up: without an Svg, the steps.
  const svg = view === 'diagram' && !tty && Svg ? svgOf(p) : null
  const steps = view === 'steps' || (!tty && !svg)
  const grid = !steps && tty ? gridOf(p, ZOOM[z]) : null
  const maxPan = grid ? Math.max(0, grid.width - cols) : 0
  const from = Math.min(tab.pan, maxPan)
  const step = Math.max(8, Math.floor(cols * 0.6))
  const panBy = (by: number) =>
    update($, tabs, all => (all[id] ? { ...all, [id]: { ...all[id]!, pan: Math.max(0, Math.min(maxPan, Math.min(all[id]!.pan, maxPan) + by)) } } : all))
  const cite = () => $.prompt.fill({ text: `@"${p.path}" `, mode: 'insert' })
  const expand = () => $.ui.open({ id, title: p.name, placement: 'full', focus: true })

  const controls = (
    <Box flexDirection="row" flexWrap="wrap" columnGap="sm" rowGap="xs" alignItems="center">
      {grid && maxPan > 0 ? (
        <Button key="nexus-bpmn-left" plain hotkey="<" onPress={() => panBy(-step)}>
          ◀
        </Button>
      ) : null}
      {grid && maxPan > 0 ? (
        <Button key="nexus-bpmn-right" plain hotkey=">" onPress={() => panBy(step)}>
          ▶
        </Button>
      ) : null}
      {tty || svg || view === 'steps' ? (
        <Button key="nexus-bpmn-mode" plain={tty || undefined} hotkey="e" onPress={() => update($, mode, v => (v === 'steps' ? 'diagram' : 'steps'))}>
          {view === 'steps' ? 'Schéma' : 'Étapes'}
        </Button>
      ) : null}
      {grid ? (
        <Button key="nexus-bpmn-zoom" plain hotkey="z" onPress={async () => (await panBy(-Infinity), update($, zoom, v => (v === 'compact' ? 'normal' : 'compact')))}>
          {z === 'compact' ? 'Plus grand' : 'Plus petit'}
        </Button>
      ) : null}
      <Button key="nexus-bpmn-cite" plain={tty || undefined} hotkey="c" onPress={cite}>
        Citer
      </Button>
      {full ? null : (
        <Button key="nexus-bpmn-expand" plain={tty || undefined} onPress={expand}>
          Agrandir
        </Button>
      )}
      {closeButton}
      {extra}
    </Box>
  )

  const edge = tty ? 0 : 'sm'
  const header = (
    <Box flexDirection="column" gap="xs" paddingX={edge}>
      <Text weight="bold" size={tty ? undefined : 'heading'} wrap="truncate-end">
        <Text color="suggestion">◇ </Text>
        {p.name}
      </Text>
      {controls}
      <Text dimColor size="footnote" wrap="truncate-end">{meta}</Text>
      {p.error ? (
        <Text color="warning" size="footnote">{`La dernière version ne se lit pas (${p.error}) : aperçu de la précédente.`}</Text>
      ) : null}
    </Box>
  )

  const notes = [
    model.isLaidOut ? '' : 'Le fichier ne dit pas où placer les éléments : disposition calculée.',
    model.unplaced ? `${plural(model.unplaced, 'élément')} sans position dans le fichier, placé${model.unplaced > 1 ? 's' : ''} à part.` : '',
    model.skipped.length ? `Non dessinés : ${model.skipped.join(', ')}.` : '',
    grid && maxPan > 0 ? `Colonnes ${from + 1} à ${Math.min(grid.width, from + cols)} sur ${grid.width} : < et > déplacent la vue.` : '',
    `Relu à chaque modification du fichier.${tty && full ? ' Échap revient aux onglets.' : ''}`,
  ].filter(Boolean)
  const footer = (
    <Box flexDirection="column" paddingX={edge}>
      {notes.map((n, i) => (
        <Text key={`n:${i}`} dimColor size="caption">{n}</Text>
      ))}
    </Box>
  )

  let body: JSX.Element
  if (steps) {
    const laneOrder = new Map(model.lanes.map((l, i) => [l.id, i]))
    const colorOf = (laneId: string | null) => {
      const i = laneId == null ? undefined : laneOrder.get(laneId)
      if (i == null) return tty ? 'suggestion' : LANE_HEX[0]
      return tty ? LANE_KEYS[i % LANE_KEYS.length] : LANE_HEX[i % LANE_HEX.length]
    }
    body = (
      <Box flexDirection="column" gap="sm" paddingX={edge}>
        {stepsOf(model).map((g, gi) => (
          <Box key={`g:${gi}`} flexDirection="column">
            <Text weight="bold" color={colorOf(g.laneId)}>{`● ${g.lane ?? 'Processus'}`}</Text>
            {g.steps.map(s => (
              <Box key={`s:${s.id}`} paddingLeft={2} flexDirection="row" flexWrap="wrap" columnGap="sm">
                <Text>{`${s.glyph} ${s.name}`}</Text>
                {s.next.length ? <Text dimColor>{s.next.join(' · ')}</Text> : null}
              </Box>
            ))}
          </Box>
        ))}
      </Box>
    )
  } else if (svg && Svg) {
    body = (
      <Box paddingX={edge}>
        <Svg
          source={svg}
          alt={`Schéma BPMN « ${model.title || p.name} » : ${plural(model.nodes.length, 'élément')}${lanes.length ? `, ${plural(lanes.length, 'couloir')}` : ''}`}
          isInteractive
        />
      </Box>
    )
  } else {
    const line = (runs: Run[], i: number) => {
      const cells = sliceRuns(runs, from, cols)
      if (!cells.length) return <Text key={`r:${i}`}> </Text>
      return (
        <Text key={`r:${i}`} wrap="clip">
          {cells.map((run, j) => {
            const t = toneOf(run.tone)
            return t.color || t.bold ? (
              <Text key={`c:${j}`} color={t.color} weight={t.bold ? 'bold' : undefined}>{run.text}</Text>
            ) : (
              run.text
            )
          })}
        </Text>
      )
    }
    body = <Box flexDirection="column">{grid!.lines.map(line)}</Box>
  }

  return (
    <Box key="nexus-bpmn-doc" flexDirection="column" gap={tty ? 1 : 'sm'} paddingY={tty ? 0 : 'sm'}>
      {header}
      {body}
      {footer}
    </Box>
  )
}

/** A minimized tab on the desktop: the file's name and its process; null when there is nothing to show. */
export async function glanceDocument($: Api, e: RenderInput<'Pane'>) {
  const p = (await read($, tabs))[e.requestId]?.file
  if (!p?.model) return null
  const { Box, Text } = $.ui.resolve(e)
  return (
    <Box flexDirection="column" padding="sm">
      <Text weight="semibold" wrap="truncate-end">{`◇ ${p.name}`}</Text>
      <Text dimColor size="footnote" wrap="truncate-end">{p.model.title}</Text>
    </Box>
  )
}

/** The command and Claude's reads and writes of a .bpmn; register.tsx draws the tabs. */
export function registerPreview(on: On) {
  on('command.run', { command: PREVIEW_COMMAND }, async ($, e) => {
    const arg = (e.args ?? '').trim()
    const path = arg || (await read($, suggested)) || (await read($, last))
    if (!path) return { text: 'Indique le fichier : /nexus-apercu chemin/vers/processus.bpmn' }
    const { file, opened } = await showPreview($, path)
    if (!opened) return { text: `Pas d’aperçu pour ${file.name} : ${file.error ?? 'rien à dessiner'}.` }
    return { text: opened.isPlaced ? `Aperçu de ${file.name} ouvert dans son onglet.` : `Aperçu de ${file.name} demandé.` }
  })

  // Claude's own reads and writes of a .bpmn: offered above the prompt, or the tab showing it follows them.
  on('tool.call', { tool: ['Read', 'Write', 'Edit'] }, async ($, e, next) => {
    const done = await next(e)
    if (isBpmn(e.file_path)) await noticeBpmn($, e.file_path).catch(() => undefined)
    return done
  })
}
