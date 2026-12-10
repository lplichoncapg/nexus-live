import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderInput } from 'claude-code'

import type { DocKind, DocTab } from '../types'
import { parseBpmn, stepsOf } from './bpmn'
import { bpmnGrid, sliceRuns } from './bpmn-grid'
import type { Grid, Run } from './bpmn-grid'
import { bpmnSvg, LANE_HEX } from './bpmn-svg'
import { BPMN_EXT, decodeText, fromBase64, head, isBpmn, kindOf, pngSize } from './kinds'
import { cleanPath, getHome, openInApp } from './paths'
import { DOC, DOC_COLUMNS, isDocPane } from './space'

// « Aperçu »: each file opened in a tab of its own beside « Dashboard » (the band of shared folders at its
// right, drawn by register.tsx), read again whenever it changes; « Agrandir » gives the tab the whole window,
// the person's mark or « Fermer » closes it. A .bpmn is drawn as its process (cells on the terminal,
// bpmn-grid; an SVG on the desktop, bpmn-svg; « Étapes » as text), markdown as markdown, text and code with
// the engine's highlighter, a PNG as a picture; any other file (Office, PDF, CAD…) as a card that opens it
// in its own app. kinds.ts tells them apart.
type Api = Parameters<Hook<'session.start'>>[0]
type On = Parameters<Register>[0]

export const PREVIEW_COMMAND = 'nexus-apercu'
const POLL_MS = 2_000
const MAX_BPMN = 4 * 1024 * 1024
// A text file's tab shows its start: the bytes read, then the characters drawn (a drawing holds 100 000).
const TEXT_BYTES = 512 * 1024
const TEXT_CHARS = 40_000
// What an Image draws at most.
const MAX_PNG = 2 * 1024 * 1024
// Cells across a median task, by zoom.
const ZOOM = { normal: 16, compact: 11 } as const

/** The tabs open, by pane id: what each read of its file, and the first column the terminal shows of a diagram. */
const tabs = atom({ plugin: 'nexus-live', key: 'docTabs' } as const, {} as Record<string, DocTab>, { shape: 'doc-tabs-1' })
const last = atom({ plugin: 'nexus-live', key: 'lastDoc' } as const, null as string | null)
const mode = atom({ plugin: 'nexus-live', key: 'previewMode' } as const, 'diagram' as 'diagram' | 'steps')
const zoom = atom({ plugin: 'nexus-live', key: 'previewZoom' } as const, 'normal' as 'normal' | 'compact')
const suggested = atom({ plugin: 'nexus-live', key: 'suggested' } as const, null as string | null)

// macOS may hand back decomposed accents: drawn in NFC, the disk's bytes kept in paths.
const nfc = (s: string) => s.normalize('NFC')
const base = (path: string) => nfc(path.replace(/\/+$/, '').split('/').pop() || path)
const folderOf = (path: string) => nfc(path.replace(/\/+$/, '').split('/').slice(0, -1).join('/') || '/')
const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)} à ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`
const bytes = (n: number) =>
  n < 1024 ? `${n} o` : n < 1024 ** 2 ? `${Math.round(n / 1024)} Ko` : `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} Mo`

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

/** Whether a tab has something to show: a process, a text, a picture; a card always. */
const hasContent = (t: DocTab) =>
  t.kind === 'bpmn' ? !!t.model : t.kind === 'markdown' || t.kind === 'text' ? t.text != null : t.kind === 'image' ? !!t.image : true

/** `doc` read again as `kind` (kindOf's guess; `sniff` reads it to tell text from bytes). */
async function readAs($: Api, doc: DocTab, kind: DocKind | 'sniff'): Promise<DocTab> {
  const fresh: DocTab = { ...doc, kind: kind === 'sniff' ? 'text' : kind, model: null, text: null, isCut: false, image: null }
  if (kind === 'bpmn') {
    if (doc.size > MAX_BPMN) throw new Error(`fichier trop gros pour l’aperçu (${bytes(doc.size)})`)
    return { ...fresh, model: parseBpmn(await $.fs.read(doc.path), doc.name.replace(BPMN_EXT, '')) }
  }
  if (kind === 'image') {
    // Too big for an Image, or no PNG after all: its card.
    if (doc.size > MAX_PNG) return { ...fresh, kind: 'file' }
    const size = pngSize(fromBase64((await $.fs.read(doc.path, { as: 'bytes', length: 24 })).base64))
    return size ? { ...fresh, image: size } : { ...fresh, kind: 'file' }
  }
  if (kind === 'file') return fresh
  const { base64 } = await $.fs.read(doc.path, { as: 'bytes', length: TEXT_BYTES })
  const text = decodeText(fromBase64(base64), doc.size > TEXT_BYTES)
  if (text == null) return { ...fresh, kind: 'file' }
  const shown = head(text, TEXT_CHARS)
  const label = kind === 'sniff' && doc.label === 'Fichier' ? 'Texte' : doc.label
  return { ...fresh, label, text: shown.text, isCut: shown.isCut || doc.size > TEXT_BYTES }
}

/**
 * Reads `path` for its tab, unless the tab shows it unchanged since (its mtime and size). A version that no
 * longer reads keeps what the tab showed, with the error beside it: a file being saved, a typo. A file
 * without a tab gets one only once it reads.
 */
async function load($: Api, path: string, force = false): Promise<{ id: string; doc: DocTab }> {
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  const real = stat?.realPath ?? path
  const id = docId(real)
  const cur = (await read($, tabs))[id]
  const name = base(real)
  const guess = kindOf(name)
  const keep = async (doc: DocTab) => {
    if (cur || (!doc.error && hasContent(doc))) await update($, tabs, all => ({ ...all, [id]: { ...doc, pan: all[id]?.pan ?? 0 } }))
    return { id, doc }
  }
  const was: DocTab = cur ?? {
    kind: guess.kind === 'sniff' ? 'file' : guess.kind,
    path: real, name, label: guess.label, size: 0, mtimeMs: 0, error: null, model: null, text: null, isCut: false, image: null, pan: 0,
  }
  if (!stat || stat.kind !== 'file') {
    // No date: the file back, whatever its own, is read again.
    return keep({ ...was, mtimeMs: 0, error: stat?.kind === 'dir' ? 'c’est un dossier, pas un fichier' : 'fichier introuvable' })
  }
  if (!force && cur && cur.mtimeMs === stat.mtimeMs && cur.size === stat.size) return { id, doc: cur }
  const now: DocTab = { ...was, path: real, name, label: guess.label, size: stat.size, mtimeMs: stat.mtimeMs, error: null }
  try {
    return await keep(await readAs($, now, guess.kind))
  } catch (err) {
    return keep({ ...now, error: message(err) })
  }
}

/**
 * Opens `raw` (as typed: quotes, `~`, a dropped path) in its tab, or brings its tab back; a file that does
 * not read opens nothing, `opened` null and `doc.error` saying why.
 */
export async function showDocument($: Api, raw: string) {
  const { id, doc } = await load($, cleanPath(raw, await getHome($)), true)
  if (doc.path === (await read($, suggested))) await update($, suggested, () => null)
  if (!(await read($, tabs))[id]) return { id, doc, opened: null }
  await update($, last, () => doc.path)
  const opened = await $.ui.open({ id, title: doc.name, columns: DOC_COLUMNS, focus: true })
  return { id, doc, opened }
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

async function openApp($: Api, doc: DocTab) {
  if (!(await openInApp($, doc.path))) await $.ui.toast(`${doc.name} ne s’ouvre pas d’ici.`)
}

/** Claude read or wrote `path`: the tab showing it reads it again, or, for a .bpmn, the band above the prompt offers it. */
export async function noticeFile($: Api, path: string) {
  // Claude reads files all day: no tab open and no .bpmn, nothing to look at.
  if (!isBpmn(path) && !Object.keys(await read($, tabs)).length) return
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  if (!stat || stat.kind !== 'file') return
  const real = stat.realPath ?? path
  const id = docId(real)
  if ((await read($, tabs))[id] && (await openIds($)).has(id)) {
    await load($, real)
    return
  }
  if (isBpmn(real)) await update($, suggested, () => real)
}

async function poll($: Api) {
  const all = await read($, tabs)
  const ids = Object.keys(all)
  if (!ids.length) return
  const open = await openIds($)
  for (const id of ids) if (open.has(id)) await load($, all[id]!.path)
}

/** For session.start (one per mod, in register.tsx): the command, and the watch on the files open. */
export async function startPreview($: Api) {
  await $.command.register({
    name: PREVIEW_COMMAND,
    description: 'Ouvre un fichier dans un onglet, relu à chaque modification',
    argumentHint: '<fichier>',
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
      <Button key="nexus-bpmn-open" plain onPress={() => showDocument($, path)}>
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

// The drawings of the last few file versions and zooms, and the last pictures: a redraw (a scroll, a tab
// shown again) reuses them.
const MEMO = 8
const grids = new Map<string, Grid>()
const svgs = new Map<string, string | null>()
const pngs = new Map<string, Promise<string | null>>()
function memo<T>(cache: Map<string, T>, key: string, make: () => T, size = MEMO) {
  if (!cache.has(key)) {
    if (cache.size >= size) cache.delete(cache.keys().next().value!)
    cache.set(key, make())
  }
  return cache.get(key)!
}
const gridOf = (t: DocTab, cells: number) => memo(grids, `${t.path}|${t.mtimeMs}|${cells}`, () => bpmnGrid(t.model!, cells))
const svgOf = (t: DocTab) => memo(svgs, `${t.path}|${t.mtimeMs}`, () => bpmnSvg(t.model!))
// Read as the tab is drawn, not kept in the state: a picture is up to 2 Mo.
function pngOf($: Api, t: DocTab) {
  return memo(pngs, `${t.path}|${t.mtimeMs}`, () => $.fs.read(t.path, { as: 'bytes' }).then(r => r.base64, () => null), 3)
}

const GLYPH: Record<DocKind, string> = { bpmn: '◇', markdown: '¶', text: '≡', image: '▨', file: '▣' }

type El = ReturnType<Api['ui']['resolve']>

/** The process of a .bpmn tab, as cells, an SVG or its steps, and its notes. */
async function bpmnBody($: Api, e: RenderInput<'Pane'>, el: El, t: DocTab, cols: number) {
  const { Box, Text, Button } = el
  const Svg = 'Svg' in el ? el.Svg : null
  const tty = e.surface === 'terminal'
  const id = e.requestId
  const model = t.model!
  const view = await read($, mode)
  const z = await read($, zoom)
  // Off the terminal the cells would not line up: without an Svg, the steps.
  const svg = view === 'diagram' && !tty && Svg ? svgOf(t) : null
  const steps = view === 'steps' || (!tty && !svg)
  const grid = !steps && tty ? gridOf(t, ZOOM[z]) : null
  const maxPan = grid ? Math.max(0, grid.width - cols) : 0
  const from = Math.min(t.pan, maxPan)
  const step = Math.max(8, Math.floor(cols * 0.6))
  const panBy = (by: number) =>
    update($, tabs, all => (all[id] ? { ...all, [id]: { ...all[id]!, pan: Math.max(0, Math.min(maxPan, Math.min(all[id]!.pan, maxPan) + by)) } } : all))
  const lanes = model.lanes.filter(l => l.name || l.box)
  const edge = tty ? 0 : 'sm'

  const buttons = [
    grid && maxPan > 0 ? (
      <Button key="nexus-bpmn-left" plain hotkey="<" onPress={() => panBy(-step)}>
        ◀
      </Button>
    ) : null,
    grid && maxPan > 0 ? (
      <Button key="nexus-bpmn-right" plain hotkey=">" onPress={() => panBy(step)}>
        ▶
      </Button>
    ) : null,
    tty || svg || view === 'steps' ? (
      <Button key="nexus-bpmn-mode" plain={tty || undefined} hotkey="e" onPress={() => update($, mode, v => (v === 'steps' ? 'diagram' : 'steps'))}>
        {view === 'steps' ? 'Schéma' : 'Étapes'}
      </Button>
    ) : null,
    grid ? (
      <Button key="nexus-bpmn-zoom" plain hotkey="z" onPress={async () => (await panBy(-Infinity), update($, zoom, v => (v === 'compact' ? 'normal' : 'compact')))}>
        {z === 'compact' ? 'Plus grand' : 'Plus petit'}
      </Button>
    ) : null,
  ]
  const meta = [
    model.title,
    lanes.length ? plural(lanes.length, 'couloir') : model.pools.length > 1 ? plural(model.pools.length, 'participant') : '',
    plural(model.nodes.length, 'élément'),
  ]
  const notes = [
    model.isLaidOut ? '' : 'Le fichier ne dit pas où placer les éléments : disposition calculée.',
    model.unplaced ? `${plural(model.unplaced, 'élément')} sans position dans le fichier, placé${model.unplaced > 1 ? 's' : ''} à part.` : '',
    model.skipped.length ? `Non dessinés : ${model.skipped.join(', ')}.` : '',
    grid && maxPan > 0 ? `Colonnes ${from + 1} à ${Math.min(grid.width, from + cols)} sur ${grid.width} : < et > déplacent la vue.` : '',
  ]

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
          alt={`Schéma BPMN « ${model.title || t.name} » : ${plural(model.nodes.length, 'élément')}${lanes.length ? `, ${plural(lanes.length, 'couloir')}` : ''}`}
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
            const tone = toneOf(run.tone)
            return tone.color || tone.bold ? (
              <Text key={`c:${j}`} color={tone.color} weight={tone.bold ? 'bold' : undefined}>{run.text}</Text>
            ) : (
              run.text
            )
          })}
        </Text>
      )
    }
    body = <Box flexDirection="column">{grid!.lines.map(line)}</Box>
  }
  return { buttons, meta, notes, body }
}

/** A text file's tab: markdown drawn as a reply would be, any other text with the engine's highlighter. */
function textBody(e: RenderInput<'Pane'>, el: El, t: DocTab) {
  const { Box, Text } = el
  const tty = e.surface === 'terminal'
  const text = t.text ?? ''
  const lines = text ? text.replace(/\n$/, '').split('\n').length : 0
  const Markdown = 'Markdown' in el ? el.Markdown : null
  const Code = 'Code' in el ? el.Code : null
  let body: JSX.Element
  if (t.kind === 'markdown' && Markdown) body = <Markdown text={text || ' '} />
  else if (Code && text) body = <Code source={text} path={t.name} startLine={1} />
  else body = <Text>{text || ' '}</Text>
  return {
    meta: [t.isCut ? '' : plural(lines, 'ligne')],
    notes: [
      text ? '' : 'Le fichier est vide.',
      t.isCut ? `Début du fichier seulement (${plural(lines, 'ligne')}) : « Ouvrir » le montre en entier.` : '',
    ],
    body: <Box paddingX={tty ? 0 : 'sm'}>{body}</Box>,
  }
}

/** A PNG's tab: the picture, as wide as the tab, where the surface draws pictures; its alt elsewhere. */
async function imageBody($: Api, e: RenderInput<'Pane'>, el: El, t: DocTab, cols: number) {
  const { Text } = el
  const Image = 'Image' in el ? el.Image : null
  const { width, height } = t.image!
  const png = await pngOf($, t)
  // A cell is about twice as tall as it is wide.
  const columns = Math.max(1, Math.min(255, cols, width))
  const rows = Math.max(1, Math.min(255, 80, Math.round((columns * height) / width / 2)))
  const alt = `${t.name}, ${width} × ${height} pixels : l’image ne s’affiche pas ici, « Ouvrir » la montre dans son application.`
  return {
    meta: [`${width} × ${height} px`],
    notes: [e.surface === 'terminal' ? 'L’image s’affiche dans Kitty, Ghostty ou iTerm2 en plein écran ; ailleurs, « Ouvrir ».' : ''],
    body: Image && png ? <Image source={{ png }} columns={columns} rows={rows} alt={alt} /> : <Text dimColor>{alt}</Text>,
  }
}

/** Any other file: what it is, where, and the way to open it. */
function fileBody(e: RenderInput<'Pane'>, el: El, t: DocTab) {
  const { Box, Text } = el
  const tty = e.surface === 'terminal'
  return {
    meta: [],
    notes: [],
    body: (
      <Box flexDirection="column" gap="xs" paddingX={tty ? 0 : 'sm'}>
        <Text wrap="truncate-middle">{`Dossier : ${folderOf(t.path)}`}</Text>
        <Text dimColor>Ce type de fichier ne s’affiche pas ici : « Ouvrir » le montre dans son application, « Citer » le cite dans ta question (@).</Text>
      </Box>
    ),
  }
}

/**
 * The tab `e` (its pane id `e.requestId`), `cols` cells wide: header, the file's content and notes. `extra`
 * joins the controls (register.tsx's way back to a folded band).
 */
export async function drawDocument($: Api, e: RenderInput<'Pane'>, cols: number, extra: JSX.Element | null = null) {
  const el = $.ui.resolve(e)
  const { Box, Text, Button } = el
  const tty = e.surface === 'terminal'
  const id = e.requestId
  const full = e.props.placement === 'full'
  const t = (await read($, tabs))[id]
  const closeButton = (
    <Button key="nexus-doc-close" plain={tty || undefined} dimColor={tty || undefined} onPress={() => closeTab($, id)}>
      Fermer
    </Button>
  )

  if (!t || !hasContent(t)) {
    return (
      <Box flexDirection="column" gap="sm">
        <Text weight="bold">Aperçu</Text>
        <Text color={t ? 'error' : undefined} dimColor={!t || undefined}>
          {t
            ? `Aperçu impossible de ${t.name} : ${t.error ?? 'rien à afficher'}.`
            : 'Cet onglet n’est plus ouvert. /nexus-apercu chemin/vers/fichier en ouvre un.'}
        </Text>
        {closeButton}
      </Box>
    )
  }

  const part =
    t.kind === 'bpmn'
      ? await bpmnBody($, e, el, t, cols)
      : t.kind === 'image'
        ? { buttons: [], ...(await imageBody($, e, el, t, cols)) }
        : t.kind === 'file'
          ? { buttons: [], ...fileBody(e, el, t) }
          : { buttons: [], ...textBody(e, el, t) }

  const cite = () => $.prompt.fill({ text: `@"${t.path}" `, mode: 'insert' })
  const expand = () => $.ui.open({ id, title: t.name, placement: 'full', focus: true })
  const controls = (
    <Box flexDirection="row" flexWrap="wrap" columnGap="sm" rowGap="xs" alignItems="center">
      {part.buttons}
      <Button key="nexus-doc-open" plain={tty || undefined} hotkey="o" onPress={() => openApp($, t)}>
        Ouvrir
      </Button>
      <Button key="nexus-doc-cite" plain={tty || undefined} hotkey="c" onPress={cite}>
        Citer
      </Button>
      {full ? null : (
        <Button key="nexus-doc-expand" plain={tty || undefined} onPress={expand}>
          Agrandir
        </Button>
      )}
      {closeButton}
      {extra}
    </Box>
  )

  const edge = tty ? 0 : 'sm'
  const meta = [
    t.kind === 'bpmn' ? '' : t.label,
    ...part.meta,
    bytes(t.size),
    t.mtimeMs ? `modifié le ${stamp(t.mtimeMs)}` : '',
  ].filter(Boolean).join(' · ')
  const header = (
    <Box flexDirection="column" gap="xs" paddingX={edge}>
      <Text weight="bold" size={tty ? undefined : 'heading'} wrap="truncate-end">
        <Text color="suggestion">{`${GLYPH[t.kind]} `}</Text>
        {t.name}
      </Text>
      {controls}
      <Text dimColor size="footnote" wrap="truncate-end">{meta}</Text>
      {t.error ? (
        <Text color="warning" size="footnote">
          {t.kind === 'file' ? `Le fichier ne se lit plus : ${t.error}.` : `La dernière version ne se lit pas (${t.error}) : aperçu de la précédente.`}
        </Text>
      ) : null}
    </Box>
  )

  const notes = [...part.notes, `Relu à chaque modification du fichier.${tty && full ? ' Échap revient aux onglets.' : ''}`].filter(Boolean)
  const footer = (
    <Box flexDirection="column" paddingX={edge}>
      {notes.map((n, i) => (
        <Text key={`n:${i}`} dimColor size="caption">{n}</Text>
      ))}
    </Box>
  )

  return (
    <Box key="nexus-doc" flexDirection="column" gap={tty ? 1 : 'sm'} paddingY={tty ? 0 : 'sm'}>
      {header}
      {part.body}
      {footer}
    </Box>
  )
}

/** A minimized tab on the desktop: the file's name and what it is; null when there is nothing to show. */
export async function glanceDocument($: Api, e: RenderInput<'Pane'>) {
  const t = (await read($, tabs))[e.requestId]
  if (!t || !hasContent(t)) return null
  const { Box, Text } = $.ui.resolve(e)
  return (
    <Box flexDirection="column" padding="sm">
      <Text weight="semibold" wrap="truncate-end">{`${GLYPH[t.kind]} ${t.name}`}</Text>
      <Text dimColor size="footnote" wrap="truncate-end">{t.model?.title || t.label}</Text>
    </Box>
  )
}

/** The command and Claude's reads and writes of a file; register.tsx draws the tabs. */
export function registerPreview(on: On) {
  on('command.run', { command: PREVIEW_COMMAND }, async ($, e) => {
    const arg = (e.args ?? '').trim()
    const path = arg || (await read($, suggested)) || (await read($, last))
    if (!path) return { text: 'Indique le fichier : /nexus-apercu chemin/vers/fichier' }
    const { doc, opened } = await showDocument($, path)
    if (!opened) return { text: `Pas d’aperçu pour ${doc.name} : ${doc.error ?? 'rien à afficher'}.` }
    return { text: opened.isPlaced ? `Aperçu de ${doc.name} ouvert dans son onglet.` : `Aperçu de ${doc.name} demandé.` }
  })

  // Claude's own reads and writes: the tab showing the file follows them, a .bpmn is offered above the prompt.
  on('tool.call', { tool: ['Read', 'Write', 'Edit'] }, async ($, e, next) => {
    const done = await next(e)
    await noticeFile($, e.file_path).catch(() => undefined)
    return done
  })
}
