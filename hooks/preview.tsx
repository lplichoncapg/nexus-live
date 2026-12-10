import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderInput } from 'claude-code'

import type { Preview } from '../types'
import { parseBpmn, stepsOf } from './bpmn'
import { bpmnGrid, sliceRuns } from './bpmn-grid'
import type { Grid, Run } from './bpmn-grid'
import { bpmnSvg, LANE_HEX } from './bpmn-svg'
import { cleanPath, getHome } from './paths'
import { openSpace, SPACE } from './space'

// « Aperçu BPMN »: a .bpmn file drawn in the left column of « Ton espace » (Aperçu | Espace | Dossiers), or
// under both across the pane when the dock is too narrow; read again whenever it changes; « Agrandir »
// gives it the whole window. The terminal draws it in cells
// (bpmn-grid), the desktop as an SVG (bpmn-svg); « Étapes » lists it as text.
type Api = Parameters<Hook<'session.start'>>[0]
type On = Parameters<Register>[0]

export const PREVIEW = 'nexus-bpmn'
export const PREVIEW_COMMAND = 'nexus-apercu'
const POLL_MS = 2_000
const MAX_BYTES = 4 * 1024 * 1024
// Cells across a median task, by zoom.
const ZOOM = { normal: 16, compact: 11 } as const
// Beside the space while each of the two keeps this many cells; narrower, the preview goes under the space
// and the band, the pane's whole width.
const MIN_SIDE = { terminal: 40, other: 32 }

const COLUMN = 'nexus-bpmn-column'

const EMPTY: Preview = { path: null, name: '', model: null, error: null, mtimeMs: 0 }
const preview = atom({ plugin: 'nexus-live', key: 'preview' } as const, EMPTY, { shape: 'preview-1' })
// The preview shows in the left column of « Ton espace » (space.ts reads it, by the same key, to size the pane).
const previewShown = atom({ plugin: 'nexus-live', key: 'previewShown' } as const, false)
const pan = atom({ plugin: 'nexus-live', key: 'previewPan' } as const, 0)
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

/** The preview is on screen somewhere: in the column of an open « Ton espace », or over the whole window. */
async function isVisible($: Api) {
  const ids = (await $.ui.panes().catch(() => [])).map(p => p.id)
  return ids.includes(PREVIEW) || (ids.includes(SPACE) && (await read($, previewShown)))
}

async function keep($: Api, next: Preview) {
  await update($, preview, () => next)
  return next
}

/**
 * Reads `path` into the preview, unless it is the one shown and unchanged since (its mtime). A version
 * that no longer reads keeps the last drawing, with the error beside it: a file being saved, a typo.
 */
export async function loadPreview($: Api, path: string, force = false): Promise<Preview> {
  const cur = await read($, preview)
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  const real = stat?.realPath ?? path
  const name = base(real)
  const same = cur.path === real
  if (!stat || stat.kind !== 'file') {
    const error = stat?.kind === 'dir' ? 'c’est un dossier, pas un fichier' : 'fichier introuvable'
    return keep($, { path: real, name, model: same ? cur.model : null, error, mtimeMs: same ? cur.mtimeMs : 0 })
  }
  if (!force && same && cur.mtimeMs === stat.mtimeMs) return cur
  if (stat.size > MAX_BYTES) {
    const mo = (stat.size / 1024 ** 2).toFixed(1).replace('.', ',')
    return keep($, { path: real, name, model: null, error: `fichier trop gros pour l’aperçu (${mo} Mo)`, mtimeMs: stat.mtimeMs })
  }
  try {
    const model = parseBpmn(await $.fs.read(real), name.replace(/\.(bpmn2?|bpmn20\.xml)$/i, ''))
    return keep($, { path: real, name, model, error: null, mtimeMs: stat.mtimeMs })
  } catch (err) {
    return keep($, { path: real, name, model: same ? cur.model : null, error: message(err), mtimeMs: stat.mtimeMs })
  }
}

/**
 * Shows the preview of `raw` (as typed: quotes, `~`, a dropped path) in « Ton espace », scrolled into view
 * (under a long space it would open out of sight); a file that does not read shows nothing, `opened` null
 * and `file.error` saying why.
 */
export async function showPreview($: Api, raw: string) {
  const path = cleanPath(raw, await getHome($))
  await update($, pan, () => 0)
  const file = await loadPreview($, path, true)
  if (file.path && file.path === (await read($, suggested))) await update($, suggested, () => null)
  if (!file.model) return { file, opened: null }
  await update($, previewShown, () => true)
  const opened = await openSpace($)
  // A key not drawn yet is reached as the pane draws it; a surface that scrolls no pane says no.
  await $.ui.scroll({ in: SPACE, to: { key: COLUMN }, block: 'start' }).catch(() => undefined)
  return { file, opened }
}

/** The preview over the whole window (the desktop's expanded view); Escape gives the column back. */
async function expandPreview($: Api) {
  const { name } = await read($, preview)
  return $.ui.open({ id: PREVIEW, title: `Aperçu · ${name}`, placement: 'full', closeOnEscape: true, focus: true })
}

async function hidePreview($: Api) {
  await update($, previewShown, () => false)
  await openSpace($)
}

/** Claude read or wrote `path`: the preview showing it reads it again, or the band above the prompt offers it. */
export async function noticeBpmn($: Api, path: string) {
  if (!isBpmn(path)) return
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  if (!stat || stat.kind !== 'file') return
  const real = stat.realPath ?? path
  if ((await read($, preview)).path === real && (await isVisible($))) {
    await loadPreview($, real)
    return
  }
  await update($, suggested, () => real)
}

async function poll($: Api) {
  const { path } = await read($, preview)
  if (path && (await isVisible($))) await loadPreview($, path)
}

/** For session.start (one per mod, in register.tsx): the command, and the watch on the file shown. */
export async function startPreview($: Api) {
  await $.command.register({
    name: PREVIEW_COMMAND,
    description: 'Aperçu d’un fichier BPMN dans « Ton espace », relu à chaque modification',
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

// One drawing per file version and zoom: a redraw (a scroll, the focus) reuses it.
let gridMemo: { key: string; grid: Grid } | null = null
let svgMemo: { key: string; svg: string | null } | null = null
function gridOf(p: Preview, cells: number) {
  const key = `${p.path}|${p.mtimeMs}|${cells}`
  if (gridMemo?.key !== key) gridMemo = { key, grid: bpmnGrid(p.model!, cells) }
  return gridMemo.grid
}
function svgOf(p: Preview) {
  const key = `${p.path}|${p.mtimeMs}`
  if (svgMemo?.key !== key) svgMemo = { key, svg: bpmnSvg(p.model!) }
  return svgMemo.svg
}

/**
 * The preview in « Ton espace » `e`: beside the space (`side`, `width` cells taken from the left of the
 * `room` the band leaves) while the two each keep MIN_SIDE, else under the space and the band, `total`
 * cells wide (the pane's body); null while hidden.
 */
export async function drawPreviewColumn($: Api, e: RenderInput<'Pane'>, room: number, total: number) {
  if (!(await read($, previewShown)) || !(await read($, preview)).path) return null
  const { Box } = $.ui.resolve(e)
  const tty = e.surface === 'terminal'
  const min = tty ? MIN_SIDE.terminal : MIN_SIDE.other
  const side = room >= 2 * min + 1
  // The diagram has the larger share: the space reads in less.
  const width = side ? Math.max(min, Math.floor((room - 1) * 0.55)) : total
  const element = (
    <Box
      key={COLUMN}
      flexDirection="column"
      width={width}
      flexShrink={0}
      gap="xs"
      paddingX={tty ? 1 : 'sm'}
      paddingY={tty ? 0 : 'sm'}
      borderStyle="round"
      borderColor={tty ? 'suggestion' : '#3b82f647'}
    >
      {await drawPreview($, e, tty ? width - 4 : width, 'column')}
    </Box>
  )
  return { element, side, width }
}

/** The preview's header, drawing and notes, `cols` cells wide: in the column, or over the whole window. */
async function drawPreview($: Api, e: RenderInput<'Pane'>, cols: number, where: 'column' | 'full') {
  const el = $.ui.resolve(e)
  const { Box, Text, Button } = el
  const Svg = 'Svg' in el ? el.Svg : null
  const tty = e.surface === 'terminal'
  const p = await read($, preview)
  const model = p.model
  const inColumn = where === 'column'
  const close = inColumn ? () => hidePreview($) : () => $.ui.close({ id: PREVIEW })
  const closeButton = (
    <Button key={inColumn ? 'nexus-bpmn-hide' : 'nexus-bpmn-close'} plain={tty || undefined} dimColor={tty || undefined} onPress={close}>
      {inColumn ? 'Fermer l’aperçu' : 'Fermer'}
    </Button>
  )

  if (!model) {
    return (
      <Box flexDirection="column" padding={inColumn ? undefined : 'sm'} gap="sm">
        <Text weight="bold">Aperçu BPMN</Text>
        {p.path ? (
          <Text color="error">{`Aperçu impossible de ${p.name} : ${p.error ?? 'rien à dessiner'}.`}</Text>
        ) : (
          <Text dimColor>Aucun fichier. /nexus-apercu chemin/vers/processus.bpmn en ouvre un.</Text>
        )}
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
  const from = Math.min(await read($, pan), maxPan)
  const step = Math.max(8, Math.floor(cols * 0.6))
  const cite = () => $.prompt.fill({ text: `@"${p.path}" `, mode: 'insert' })

  const controls = (
    <Box flexDirection="row" flexWrap="wrap" columnGap="sm" rowGap="xs" alignItems="center">
      {grid && maxPan > 0 ? (
        <Button key="nexus-bpmn-left" plain hotkey="<" onPress={() => update($, pan, v => Math.max(0, Math.min(v, maxPan) - step))}>
          ◀
        </Button>
      ) : null}
      {grid && maxPan > 0 ? (
        <Button key="nexus-bpmn-right" plain hotkey=">" onPress={() => update($, pan, v => Math.min(maxPan, v + step))}>
          ▶
        </Button>
      ) : null}
      {tty || svg || view === 'steps' ? (
        <Button key="nexus-bpmn-mode" plain={tty || undefined} hotkey="e" onPress={() => update($, mode, v => (v === 'steps' ? 'diagram' : 'steps'))}>
          {view === 'steps' ? 'Schéma' : 'Étapes'}
        </Button>
      ) : null}
      {grid ? (
        <Button key="nexus-bpmn-zoom" plain hotkey="z" onPress={async () => (await update($, pan, () => 0), update($, zoom, v => (v === 'compact' ? 'normal' : 'compact')))}>
          {z === 'compact' ? 'Plus grand' : 'Plus petit'}
        </Button>
      ) : null}
      <Button key="nexus-bpmn-cite" plain={tty || undefined} hotkey="c" onPress={cite}>
        Citer
      </Button>
      {inColumn ? (
        <Button key="nexus-bpmn-expand" plain={tty || undefined} onPress={() => expandPreview($)}>
          Agrandir
        </Button>
      ) : null}
      {inColumn || !tty ? closeButton : null}
    </Box>
  )

  const edge = inColumn ? 0 : tty ? 1 : 'md'
  const header = (
    <Box flexDirection="column" gap="xs" paddingX={edge} paddingTop={inColumn || tty ? 0 : 'sm'}>
      <Text weight="bold" size={inColumn ? undefined : 'heading'} wrap="truncate-end">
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
    `Relu à chaque modification du fichier.${tty && !inColumn ? ' Échap ferme l’aperçu.' : ''}`,
  ].filter(Boolean)
  const footer = (
    <Box flexDirection="column" paddingX={edge} paddingBottom={inColumn || tty ? 0 : 'sm'}>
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
    <Box flexDirection="column" gap={tty ? 1 : 'sm'}>
      {header}
      {body}
      {footer}
    </Box>
  )
}

/** The command, Claude's reads and writes of a .bpmn, the full-window pane. */
export function registerPreview(on: On) {
  on('command.run', { command: PREVIEW_COMMAND }, async ($, e) => {
    const arg = (e.args ?? '').trim()
    const path = arg || (await read($, suggested)) || (await read($, preview)).path
    if (!path) return { text: 'Indique le fichier : /nexus-apercu chemin/vers/processus.bpmn' }
    const { file, opened } = await showPreview($, path)
    if (!opened) return { text: `Pas d’aperçu pour ${file.name} : ${file.error ?? 'rien à dessiner'}.` }
    return {
      text: opened.isPlaced ? `Aperçu de ${file.name} ouvert dans « Ton espace ».` : `Aperçu de ${file.name} demandé.`,
    }
  })

  // Claude's own reads and writes of a .bpmn: offered above the prompt, or the preview on screen follows them.
  on('tool.call', { tool: ['Read', 'Write', 'Edit'] }, async ($, e, next) => {
    const done = await next(e)
    if (isBpmn(e.file_path)) await noticeBpmn($, e.file_path).catch(() => undefined)
    return done
  })

  on('ui.render', { component: 'Pane', requestId: PREVIEW }, async ($, e) => {
    const p = await read($, preview)
    if (e.props.placement === 'widget' && p.model) {
      const { Box, Text } = $.ui.resolve(e)
      return (
        <Box flexDirection="column" padding="sm">
          <Text weight="semibold" wrap="truncate-end">{`◇ ${p.name}`}</Text>
          <Text dimColor size="footnote" wrap="truncate-end">{p.model.title}</Text>
        </Box>
      )
    }
    return drawPreview($, e, e.props.bodyColumns ?? 80, 'full')
  })
}
