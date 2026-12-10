import { atom, read, update } from 'claude-code'
import type { Hook, Register, RenderInput } from 'claude-code'

import type { Catalog, Doc, Entry, Item, SharedFile, Source, View, Workspace } from '../types'
import { configureFolders, drawFolders, FOLDERS, folderCommand, setBand, startFolders } from './folders'
import { drawDocument, forgetTab, glanceDocument, previewOffer, registerPreview, startPreview } from './preview'
import { hideSpace, isDocPane, openSpace, SPACE, SPACE_TITLE } from './space'

// Read-only view of the Nexus workspace. nexus/store.py stays the only writer.
type Api = Parameters<Hook<'session.start'>>[0]

const FLASH_MS = 10_000
const POLL_MS = 2_000

const view = atom({ plugin: 'nexus-live', key: 'view' } as const, { ws: null, catalog: null, flash: [], files: [] } as View, {
  shape: 'view-2',
})
// Id of the source badge whose quote is shown, or null.
// « Masquer » was pressed (space.ts writes it too, by the same key).
const isClosed = atom({ plugin: 'nexus-live', key: 'isClosed' } as const, false)
const quote = atom({ plugin: 'nexus-live', key: 'quote' } as const, null as string | null)
// True once the person closed the pane: the band above the prompt then offers to show it again.

const KIND: Record<string, string> = {
  sow: 'SOW', amendment: 'Avenant', proposal: 'Proposition', planning: 'Planning',
  architecture: 'Architecture', process: 'Processus', minutes: 'CR',
}
const KIND_LONG: Record<string, string> = {
  sow: 'Statement of Work', amendment: 'Avenant', proposal: 'Proposition', planning: 'Planning',
  architecture: 'Architecture', process: 'Processus', minutes: 'Compte rendu',
}
const BLOCKS: [string, string][] = [
  ['project', 'Projet'], ['delivery', 'Plan de delivery'], ['context', 'Contexte et outils'], ['team', 'Équipe'],
]

export const DENY =
  "Écriture directe refusée : workspaces/<slug>/workspace.json ne s'écrit que par nexus/store.py " +
  '(create, apply, undo, validate), qui applique les règles de l\'espace.'

const WORKSPACE_FILE = /(^|\/)workspaces\/(.+\/)?workspace\.json$/i
// ponytail: heuristic on the command text; a write hidden behind a variable or a script file gets through.
const SHELL_WRITE = /(^|[^0-9&])>|\btee\b|\bsed\s+-i|\b(cp|mv|rm|truncate|touch)\b|Set-Content|Out-File|Add-Content|Remove-Item|Copy-Item|Move-Item|\.write|open\(|json\.dump|writeFile/i

export const writesWorkspace = (command: string) =>
  /workspace\.json/i.test(command) && SHELL_WRITE.test(command)
export const isWorkspaceFile = (path: string) => WORKSPACE_FILE.test(path.replace(/\\/g, '/'))

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
const frDate = (s: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s ?? '')
}
const itemText = (item: Item) =>
  Object.entries(item)
    .filter(([k, v]) => k !== 'source' && v !== '' && v != null)
    .map(([k, v]) => (k === 'date' || k === 'due' ? frDate(v) : k === 'count' ? `× ${v}` : String(v)))
    .join(' · ')
// Tinted fills over whatever lies behind: readable in light and dark alike. Text takes the theme's own colors.
const BLUE = '#3b82f6'
type Tone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral'
const TONES: Record<Tone, { text: string; tint: string; line: string }> = {
  accent: { text: 'suggestion', tint: '#3b82f61f', line: '#3b82f647' },
  success: { text: 'success', tint: '#22c55e1f', line: '#22c55e47' },
  warning: { text: 'warning', tint: '#f59e0b24', line: '#f59e0b52' },
  danger: { text: 'error', tint: '#ef44441a', line: '#ef444452' },
  neutral: { text: 'subtle', tint: '#8080801a', line: '#80808033' },
}

const pad = (n: number) => String(n).padStart(2, '0')
const stamp = (ms: number) => {
  const d = new Date(ms)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} à ${pad(d.getHours())}:${pad(d.getMinutes())}`
}
const xml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

export function timelineSvg(ws: Workspace): string | null {
  const F = ws.fields
  const list = Array.isArray(F.milestones?.value) ? F.milestones.value : []
  const ms = list.filter(m => /^\d{4}-\d{2}-\d{2}$/.test(String(m.date)))
  if (ms.length < 2) return null
  const t = (s: unknown) => Date.parse(String(s))
  const start = Math.min(t(F.startDate?.value ?? ms[0]!.date), ...ms.map(m => t(m.date)))
  const end = Math.max(t(F.endDate?.value ?? ms[ms.length - 1]!.date), ...ms.map(m => t(m.date)))
  const W = 640, PAD = 70, Y = 62
  const x = (d: unknown) => PAD + (end > start ? ((t(d) - start) / (end - start)) * (W - 2 * PAD) : 0)
  const dots = ms.map((m, i) => {
    const cx = x(m.date).toFixed(1)
    const label = xml(String(m.label ?? '').split(' — ')[0] ?? '')
    const up = i % 2 === 1
    const [y1, y2] = up ? [22, 36] : [96, 110]
    return `<g><title>${xml(frDate(m.date))} — ${xml(String(m.label ?? ''))}</title>` +
      `<line x1="${cx}" y1="${up ? 42 : Y + 8}" x2="${cx}" y2="${up ? Y - 8 : 82}" stroke="${BLUE}59" stroke-width="1.5"/>` +
      `<circle cx="${cx}" cy="${Y}" r="10" fill="${BLUE}2e"/>` +
      `<circle cx="${cx}" cy="${Y}" r="5.5" fill="${BLUE}"/>` +
      `<text x="${cx}" y="${y1}" text-anchor="middle" font-size="11.5" font-weight="600" fill="${BLUE}">${xml(frDate(m.date))}</text>` +
      `<text x="${cx}" y="${y2}" text-anchor="middle" font-size="11" fill="#7c8794">${label}</text></g>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 124" width="${W}" height="124" ` +
    `font-family="Segoe UI, system-ui, sans-serif">` +
    `<defs><linearGradient id="g" x1="0" x2="1"><stop offset="0" stop-color="${BLUE}"/><stop offset="1" stop-color="#8b5cf6"/></linearGradient></defs>` +
    `<rect x="${PAD - 12}" y="${Y - 2}" width="${W - 2 * PAD + 24}" height="4" rx="2" fill="url(#g)" opacity="0.55"/>${dots.join('')}</svg>`
}

// Progress ring of the header: found fields out of the catalog's total.
export function ringSvg(found: number, total: number): string {
  const r = 30, c = 2 * Math.PI * r, part = total > 0 ? Math.min(1, found / total) : 0
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 76 76" width="76" height="76" font-family="Segoe UI, system-ui, sans-serif">` +
    `<circle cx="38" cy="38" r="${r}" fill="none" stroke="${BLUE}2e" stroke-width="7"/>` +
    `<circle cx="38" cy="38" r="${r}" fill="none" stroke="${BLUE}" stroke-width="7" stroke-linecap="round" ` +
    `stroke-dasharray="${(c * part).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 38 38)"/>` +
    `<text x="38" y="43" text-anchor="middle" font-size="15" font-weight="700" fill="${BLUE}">${found}/${total}</text></svg>`
}

// ---------------------------------------------------------------- reading the files

let stamps: Record<string, string | null> | null = null // null: no flash on the first read
let flash: Record<string, number> = {}
let slug: string | null = null
let last = ''
// Folder holding current.json and <slug>/workspace.json: the userConfig option, `workspaces` by default.
let dir = 'workspaces'

async function readJson<T>($: Api, path: string): Promise<T | null> {
  try {
    return JSON.parse(await $.fs.read(path)) as T
  } catch {
    return null
  }
}

async function setView($: Api, next: View) {
  const json = JSON.stringify(next)
  if (json === last) return
  last = json
  await update($, view, () => next)
}


export async function refresh($: Api) {
  const cur = await readJson<{ slug?: string }>($, `${dir}/current.json`)
  const path = cur?.slug ? `${dir}/${cur.slug}/workspace.json` : null
  const ws = path ? await readJson<Workspace & { history?: unknown }>($, path) : null
  if (!ws) {
    // Unreadable but present: the store is replacing it, keep what is shown.
    if (path && (await $.fs.exists(path).catch(() => false))) return
    stamps = {}
    slug = null
    flash = {}
    return setView($, { ws: null, catalog: null, flash: [], files: [] })
  }
  // The project's catalog when the session runs in it, else the copy shipped with the mod.
  // ponytail: copy of nexus/fields.json, to refresh by hand when the catalog changes.
  const catalog =
    (await readJson<Catalog>($, 'nexus/fields.json')) ?? (await readJson<Catalog>($, `${$.plugin.root}/fields.json`))
  if (ws.slug !== slug) {
    slug = ws.slug
    if (stamps && Object.keys(stamps).length) stamps = {}
  }
  const now = await $.clock.now()
  const fresh = Object.fromEntries(Object.entries(ws.fields).map(([k, f]) => [k, f.updatedAt]))
  if (stamps) for (const k in fresh) if (fresh[k] && fresh[k] !== stamps[k]) flash[k] = now + FLASH_MS
  stamps = fresh
  flash = Object.fromEntries(Object.entries(flash).filter(([, until]) => until > now))
  // Files shared beside the workspace (the Excel planning…), listed by name.
  const files: SharedFile[] = (await $.fs.list(`${dir}/${ws.slug}/fichiers`).catch(() => []))
    .filter(f => f.kind === 'file' && !f.name.startsWith('~$') && !f.name.endsWith('.tmp'))
    .map(f => ({ name: f.name, size: f.size, mtimeMs: f.mtimeMs }))
    .sort((a, b) => a.name.localeCompare(b.name))
  const { history: _, ...rest } = ws
  await setView($, { ws: rest, catalog, flash: Object.keys(flash).sort(), files })
}

// ---------------------------------------------------------------- hooks

type Band = Awaited<ReturnType<typeof drawFolders>>

/** `inner` with the « Dossiers partagés » band at its right, or under it when the pane is narrow. */
function withBand($: Api, e: RenderInput<'Pane'>, band: Band, inner: JSX.Element) {
  if (!band) return inner
  const { Box } = $.ui.resolve(e)
  return band.side ? (
    <Box flexDirection="row" columnGap={1}>
      <Box flexDirection="column" flexGrow={1} flexShrink={1} minWidth={0}>
        {inner}
      </Box>
      {band.element}
    </Box>
  ) : (
    <Box flexDirection="column">
      {inner}
      {band.element}
    </Box>
  )
}

export const register: Register = (on, options) => {
  const configured = String(options.workspacesDir ?? '').trim()
  dir = (configured || 'workspaces').replace(/\\/g, '/').replace(/\/+$/, '')
  configureFolders(options)

  on('session.start', async ($, e, next) => {
    await $.command.register({ name: 'nexus-live', description: 'Rouvrir l’onglet « Dashboard » de ton espace PLM Nexus' })
    await startFolders($)
    await startPreview($)
    void openSpace($)
    await refresh($)
    $.clock.every(POLL_MS, () => refresh($))
    return next(e)
  })

  on('command.run', { command: 'nexus-live' }, async $ => {
    await refresh($)
    const opened = await openSpace($)
    return { text: opened.isPlaced ? `Panneau « ${SPACE_TITLE} » ouvert.` : `Panneau « ${SPACE_TITLE} » demandé.` }
  })

  on('command.run', { command: FOLDERS }, async ($, e) => {
    const answer = await folderCommand($, e.args ?? '')
    if (answer !== null) return { text: answer }
    await setBand($, true)
    await refresh($)
    const opened = await openSpace($)
    return { text: opened.isPlaced ? 'Dossiers partagés dépliés à droite de chaque onglet.' : `Panneau « ${SPACE_TITLE} » demandé.` }
  })

  // The person's close (the pane's own mark, ctrl+x x) comes through here: « Dashboard » offered again
  // above the prompt, a document's tab forgotten.
  on('ui.close', async ($, e, next) => {
    const closed = await next(e)
    if (e.id === SPACE && e.origin.kind !== 'unload') await update($, isClosed, () => true)
    if (isDocPane(e.id)) await forgetTab($, e.id)
    return closed
  })

  // Above the prompt: the .bpmn Claude just read or wrote, and the way back to a closed pane.
  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.props.hasSurvey) return next(e)
    const offer = await previewOffer($, e)
    const closed = await read($, isClosed)
    if (!offer && !closed) return next(e)
    const { Box, Button } = $.ui.resolve(e)
    return (
      <Box flexDirection="column">
        {offer}
        {closed ? (
          <Box>
            <Button key="nexus-live-show" plain onPress={() => openSpace($)}>
              Afficher l'espace Nexus
            </Button>
          </Box>
        ) : null}
      </Box>
    )
  })

  registerPreview(on)

  // A BPMN document's tab: the diagram, with the « Dossiers partagés » band at its right as on « Dashboard ».
  on('ui.render', { component: 'Pane', requestId: /^nexus-bpmn-/ }, async ($, e) => {
    if (e.props.placement === 'widget') {
      const glance = await glanceDocument($, e)
      if (glance) return glance
    }
    const { Button } = $.ui.resolve(e)
    const bodyCols = e.props.bodyColumns ?? 80
    const band = await drawFolders($, e, bodyCols)
    const cols = band?.side ? bodyCols - band.width - 1 : bodyCols
    const unfold = band ? null : (
      <Button key="nexus-dossiers-show" plain={e.surface === 'terminal' || undefined} dimColor onPress={() => setBand($, true)}>
        Dossiers partagés
      </Button>
    )
    return withBand($, e, band, await drawDocument($, e, cols, unfold))
  })

  // Guard: workspace.json is written by nexus/store.py only.
  on('tool.call', { tool: 'Write' }, ($, e, next) => (isWorkspaceFile(e.file_path) ? { deny: DENY } : next(e))).catch(
    ($, e, next) => (next.called ? next(e) : { deny: DENY }),
  )
  on('tool.call', { tool: 'Edit' }, ($, e, next) => (isWorkspaceFile(e.file_path) ? { deny: DENY } : next(e))).catch(
    ($, e, next) => (next.called ? next(e) : { deny: DENY }),
  )

  on('tool.call', { tool: 'Bash' }, async ($, e, next) => {
    if (writesWorkspace(e.command)) return { deny: DENY }
    const ran = await next(e)
    if (/nexus[\\/]store\.py/.test(e.command)) await refresh($).catch(() => undefined)
    return ran
  }).catch(($, e, next) => (next.called ? next(e) : { deny: DENY }))

  on('ui.render', { component: 'Pane', requestId: SPACE }, async ($, e) => {
    const el = $.ui.resolve(e)
    const { Box, Text, Button, Progress } = el
    const Svg = 'Svg' in el ? el.Svg : null // the terminal draws no Svg
    const { ws, catalog, flash: flashed, files = [] } = await read($, view)
    const open = await read($, quote)
    const bodyCols = e.props.bodyColumns ?? 80
    // The « Dossiers partagés » band: at the right when the body has room, else under the space.
    const band = await drawFolders($, e, bodyCols)
    const cols = band?.side ? bodyCols - band.width - 1 : bodyCols
    // The terminal paints a fill's alpha as an opaque color (grey under grey text, orange under orange text).
    // There: no tinted fills, theme colors on text and borders, and solid theme fills for the badges.
    const tty = e.surface === 'terminal'
    const fill = (tone: Tone) => (tty ? undefined : TONES[tone].tint)
    const edge = (tone: Tone) => (tty ? TONES[tone].text : TONES[tone].line)
    // Terminal: labels in a column of fixed cells, sized to the longest label; elsewhere a share of the width.
    const labelCells = tty
      ? Math.min(22, 1 + Math.max(12, 'Personnes proposées'.length, ...(catalog?.fields ?? []).map(f => f.label.length)))
      : 0
    const isWide = cols >= (tty ? labelCells + 32 : 50)

    const hide = (
      <Box flexDirection="row" columnGap="sm">
        {band ? null : (
          <Button key="nexus-dossiers-show" dimColor onPress={async () => (await setBand($, true), openSpace($))}>
            Dossiers partagés
          </Button>
        )}
        <Button key="nexus-live-hide" dimColor onPress={() => hideSpace($)}>
          Masquer
        </Button>
      </Box>
    )
    const frame = (space: JSX.Element) => withBand($, e, band, space)
    const chip = (text: string, tone: Tone) =>
      !tty ? (
        <Box backgroundColor={TONES[tone].tint} paddingX="xs">
          <Text color={TONES[tone].text} weight="semibold" size="footnote">{text}</Text>
        </Box>
      ) : tone === 'neutral' ? (
        <Text color={TONES.neutral.text}>{text}</Text>
      ) : (
        // The theme's own fill and its text-on-color: a badge that reads on a light or a dark terminal.
        <Box backgroundColor={TONES[tone].text} paddingX="xs">
          <Text color="inverseText" weight="bold">{text}</Text>
        </Box>
      )

    if (!ws || !catalog) {
      return frame(
        <Box flexDirection="column" padding="md" gap="md">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center">
            <Text dimColor size="caption" weight="semibold">PLM NEXUS · TON ESPACE, EN DIRECT</Text>
            {hide}
          </Box>
          <Box flexDirection="column" gap="xs" padding="lg" alignItems="center" backgroundColor={fill('accent')} borderStyle="round" borderColor={edge('accent')}>
            <Text size="heading" weight="semibold">En attente de la création de l'espace…</Text>
            <Text dimColor>
              Lance <Text weight="bold">/nexus-init</Text> dans la conversation.
            </Text>
          </Box>
        </Box>
      )
    }

    const docs = ws.documents
    const best = Math.min(...docs.map(d => d.rank ?? Infinity))

    const srcName = (src: Source) => {
      const d = docs.find(x => x.file === src.file)
      return `${d ? (KIND[d.kind] ?? d.kind) : 'Saisie'} · ${src.loc}`
    }
    // A line of text with its source badges; a pressed badge shows its quote under the line.
    const line = (id: string, content: JSX.Element[], srcs: (Source | undefined)[]) => {
      const list = srcs.filter((s): s is Source => !!s).map((s, i) => [`${id}#${i}`, s] as const)
      const shown = list.find(([key]) => key === open)
      return (
        <Box key={id} flexDirection="column" gap="xs">
          <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap="xs" alignItems="center">
            {content}
            {list.map(([key, s]) => (
              <Button key={key} plain dimColor onPress={() => update($, quote, q => (q === key ? null : key))}>
                {srcName(s)}
              </Button>
            ))}
          </Box>
          {shown && (
            <Box flexDirection="column" backgroundColor={fill('neutral')} borderStyle={tty ? 'round' : undefined} borderColor={tty ? edge('neutral') : undefined} paddingX="sm" paddingY="xs">
              <Text italic size="footnote">« {shown[1].quote} »</Text>
              <Text dimColor size="caption">{shown[1].file}</Text>
            </Box>
          )}
        </Box>
      )
    }
    // A list puts the lead and chips on their own line, then one line per item with its source.
    // Terminal: a list citing one place throughout (the usual case) cites it once, after its last item.
    const where = (s?: Source) => (s ? `${s.file}#${s.loc}` : '')
    const valueLines = (id: string, value: string | Item[], srcs: Source[], lead: JSX.Element[], chips: JSX.Element[]) => {
      if (!Array.isArray(value)) return [line(id, [...lead, <Text weight="medium">{frDate(value)}</Text>, ...chips], srcs)]
      const once = tty && value.length > 1 && value.every(item => item.source && where(item.source) === where(value[0]!.source))
      return [
        ...(lead.length || chips.length ? [line(`${id}:b`, [...lead, ...chips], [])] : []),
        ...value.map((item, j) =>
          line(`${id}.${j}`, [<Text>• {itemText(item)}</Text>], once && j < value.length - 1 ? [] : [item.source]),
        ),
      ]
    }

    // Label and value side by side when the pane is wide, stacked otherwise.
    const row = (key: string, label: string, body: JSX.Element[]) => (
      <Box key={key} flexDirection={isWide ? 'row' : 'column'} columnGap="md" paddingY="xs">
        <Box width={isWide ? (tty ? labelCells : '32%') : undefined} flexShrink={0}>
          <Text dimColor size="footnote">{label}</Text>
        </Box>
        <Box flexDirection="column" flexGrow={1} flexShrink={1} gap="xs">
          {body}
        </Box>
      </Box>
    )

    const field = (key: string, label: string) => {
      const f: Entry | undefined = ws.fields[key]
      const chips: JSX.Element[] = []
      if (f?.status === 'to_confirm') chips.push(chip('À confirmer', 'warning'))
      if (f?.status === 'user') chips.push(chip('Saisi par vous', 'success'))
      if (flashed.includes(key)) chips.push(chip('Mis à jour', 'accent'))
      let body: JSX.Element[]
      if (f?.value != null) {
        body = valueLines(key, f.value, f.sources, [], chips)
      } else if (f?.suggestion) {
        body = valueLines(`${key}:s`, f.suggestion.value, f.suggestion.sources, [<Text dimColor italic>Suggestion :</Text>], chips)
      } else {
        body = [line(key, [<Text dimColor italic>Non trouvé</Text>, ...chips], [])]
      }
      if (f?.status === 'disagreement') {
        body.push(
          <Box key={`${key}:d`} flexDirection="column" gap="xs" paddingX="sm" paddingY="xs" backgroundColor={fill('danger')} borderStyle="round" borderColor={edge('danger')}>
            <Box flexDirection="row" columnGap="xs" alignItems="center" flexWrap="wrap">
              <Text color={TONES.danger.text} weight="semibold">⚠ Désaccord entre documents</Text>
              {chip('À confirmer', 'warning')}
            </Box>
            {f.alternatives.map((a, i) => line(`${key}:a${i}`, [<Text>Autre valeur : {a.value}</Text>], [a.source]))}
            <Text>
              Proposition par défaut : <Text weight="bold">{f.default ?? '—'}</Text>
            </Text>
          </Box>,
        )
      }
      if (f?.note) body.push(<Text dimColor italic size="footnote">{f.note}</Text>)
      return row(`f:${key}`, label, body)
    }

    const card = (title: string, meta: JSX.Element, children: JSX.Element[]) =>
      tty ? (
        // Terminal: a heading over a rule, no frame of its own; the pane draws one, and each frame costs 4 columns.
        <Box key={`s:${title}`} flexDirection="column">
          <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap="sm">
            <Text weight="bold">
              <Text color={TONES.accent.text}>● </Text>
              {title}
            </Text>
            {meta}
          </Box>
          <Text color={TONES.neutral.text} wrap="truncate">{'─'.repeat(Math.max(1, cols - 2))}</Text>
          {children}
        </Box>
      ) : (
      <Box key={`s:${title}`} flexDirection="column" gap="xs" paddingX="md" paddingY="sm" backgroundColor={TONES.neutral.tint} borderStyle="round" borderColor={TONES.neutral.line}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap="sm" paddingBottom="xs">
          <Text size="heading" weight="semibold">
            <Text color={TONES.accent.text}>● </Text>
            {title}
          </Text>
          {meta}
        </Box>
        {children}
      </Box>
    )
    const people = (label: string, list: typeof ws.team.proposed, empty: string, pending: boolean) =>
      row(`p:${label}`, label, list.length === 0
        ? [<Text dimColor italic>{empty}</Text>]
        : list.map((p, i) =>
            line(`${label}.${i}`, [
              <Text weight="medium">{p.name}</Text>,
              ...(p.role ? [<Text dimColor>{p.role}</Text>] : []),
              ...(pending ? [chip('En attente de ton accord', 'warning')] : []),
            ], [p.source]),
          ))

    const blocks = BLOCKS.map(([id, title]) => {
      const defs = catalog.fields.filter(f => f.block === id)
      const found = defs.filter(f => ws.fields[f.key]?.value != null).length
      const rows = defs.map(f => field(f.key, f.label))
      if (id === 'delivery') {
        const svg = timelineSvg(ws)
        if (svg && Svg) rows.unshift(<Svg source={svg} alt="Frise des jalons du plan de delivery" isInteractive />)
      }
      if (id === 'team') {
        rows.push(people('Personnes proposées', ws.team.proposed, 'Aucune', true))
        rows.push(people('Membres', ws.team.members, "Personne n'a encore été ajouté", false))
      }
      return card(title, chip(`${found} / ${defs.length}`, found === defs.length ? 'success' : 'neutral'), rows)
    })

    const docLine = (d: Doc) => (
      <Box key={`d:${d.file}`} flexDirection="column" paddingY="xs" gap="xs">
        <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap="xs" alignItems="center">
          {chip(KIND[d.kind] ?? d.kind, 'accent')}
          <Text weight="semibold">{d.file.split('/').pop()}</Text>
          {d.rank != null && d.rank === best && chip('Fait foi pour le contrat', 'success')}
        </Box>
        <Text dimColor size="footnote">
          {KIND_LONG[d.kind] ?? d.kind} · {d.origin === 'capgemini' ? 'template Capgemini' : 'format client'} ·{' '}
          {d.signed ? 'signé' : 'non signé'}{d.date ? ` · ${frDate(d.date)}` : ''}
        </Text>
      </Box>
    )

    const done = ws.checklist.filter(c => c.validated).length
    const total = ws.checklist.length
    const checklist = card('Pour bien démarrer', chip(`${done} / ${total}`, done === total ? 'success' : 'neutral'), [
      // The bar says it already on the terminal, and the heading's count too.
      ...(tty ? [] : [<Text dimColor size="footnote">{plural(done, 'module')} validé{done > 1 ? 's' : ''} sur {total}</Text>]),
      <Progress label="Modules validés" value={done} max={total || 1} valueText={`${done} sur ${total}`} color={TONES.success.text} />,
      // Terminal: one line per module, its counts in columns that line up from one module to the next.
      ...ws.checklist.map(c => tty ? (
        <Box key={`c:${c.id}`} flexDirection="row" columnGap="sm" flexWrap={isWide ? undefined : 'wrap'}>
          <Text color={c.validated ? TONES.success.text : TONES.neutral.text}>{c.validated ? '✔' : '○'}</Text>
          <Box flexGrow={1} flexShrink={1}>
            <Text weight="semibold" wrap="truncate-end">{c.label}</Text>
          </Box>
          <Box width={isWide ? 8 : undefined} flexShrink={0}>
            <Text dimColor>{`${c.found} info${c.found > 1 ? 's' : ''}`}</Text>
          </Box>
          <Box width={isWide ? 17 : undefined} flexShrink={0}>
            {c.toConfirm > 0 ? chip(`À confirmer (${c.toConfirm})`, 'warning') : c.validated ? chip('Validé', 'success') : null}
          </Box>
        </Box>
      ) : (
        <Box key={`c:${c.id}`} flexDirection="row" columnGap="sm" paddingY="xs" alignItems="flex-start">
          <Text color={c.validated ? TONES.success.text : TONES.neutral.text}>{c.validated ? '✔' : '○'}</Text>
          <Box flexDirection="column" flexGrow={1} flexShrink={1}>
            <Box flexDirection="row" columnGap="xs" alignItems="center" flexWrap="wrap">
              <Text weight="semibold">{c.label}</Text>
              {c.validated && chip('Validé', 'success')}
            </Box>
            <Box flexDirection="row" columnGap="xs" alignItems="center" flexWrap="wrap">
              <Text dimColor size="footnote">Nexus a trouvé {plural(c.found, 'information')}</Text>
              {c.toConfirm > 0 && chip(`À confirmer (${c.toConfirm})`, 'warning')}
            </Box>
          </Box>
        </Box>
      )),
    ])

    const F = ws.fields
    const s = ws.stats
    const pending = Object.values(F).filter(f => f.status === 'to_confirm').length
    const disagreements = Object.values(F).filter(f => f.status === 'disagreement').length
    const proposed = ws.team.proposed.length
    const hero = (
      <Box flexDirection="column" gap="sm" paddingX="md" paddingY={tty ? 0 : 'md'} backgroundColor={fill('accent')} borderStyle="round" borderColor={edge('accent')}>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center">
          <Text color={TONES.accent.text} size="caption" weight="semibold">PLM NEXUS · TON ESPACE, EN DIRECT</Text>
          {hide}
        </Box>
        <Box flexDirection="row" justifyContent="space-between" alignItems="center" columnGap="md">
          <Box flexDirection="column" flexShrink={1} gap="xs">
            <Text size="title" weight="bold">{String(F.name?.value ?? 'Nouvel espace')}</Text>
            <Text dimColor>
              {ws.internal
                ? 'Projet interne'
                : `Client : ${F.client?.value ?? '—'} · Programme : ${F.program?.value ?? '—'}`}
            </Text>
            <Text color={TONES.accent.text} weight="semibold">
              {plural(s.found, 'information')} trouvée{s.found > 1 ? 's' : ''} sur {s.total} · {plural(s.documents, 'document')}
            </Text>
          </Box>
          {Svg && <Svg source={ringSvg(s.found, s.total)} alt={`${s.found} informations trouvées sur ${s.total}`} width={76} height={76} />}
        </Box>
        {(pending > 0 || disagreements > 0 || proposed > 0) && (
          <Box flexDirection="row" columnGap="xs" rowGap="xs" flexWrap="wrap">
            {pending > 0 && chip(`${pending} à confirmer`, 'warning')}
            {disagreements > 0 && chip(`${plural(disagreements, 'désaccord')} à trancher`, 'danger')}
            {proposed > 0 && chip(`${plural(proposed, 'personne')} en attente`, 'neutral')}
          </Box>
        )}
      </Box>
    )

    return frame(
      <Box flexDirection="column" gap="md" padding="sm">
        {hero}
        {checklist}
        {blocks}
        {card('Documents', chip(String(docs.length), 'neutral'), docs.length ? docs.map(docLine) : [<Text dimColor italic>Aucun document classé</Text>])}
        {card('Fichiers partagés', chip(String(files.length), 'neutral'), files.length
          ? [
              ...files.map(f => (
                <Box key={`x:${f.name}`} flexDirection="column" paddingY="xs" gap="xs">
                  <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap="xs" alignItems="center">
                    {chip((f.name.split('.').pop() ?? '').toUpperCase(), 'accent')}
                    <Text weight="semibold">{f.name}</Text>
                  </Box>
                  <Text dimColor size="footnote">
                    Mis à jour le {stamp(f.mtimeMs)} · {Math.max(1, Math.round(f.size / 1024))} Ko
                  </Text>
                </Box>
              )),
              <Text dimColor size="caption">Dans le dossier partagé : {ws.slug}/fichiers</Text>,
            ]
          : [<Text dimColor italic>Aucun fichier. Le planning Excel se génère avec python nexus/planning.py {ws.slug}.</Text>])}
        {ws.updatedAt && (
          <Text dimColor size="caption">Dernière mise à jour : {new Date(ws.updatedAt).toLocaleTimeString('fr-FR')} · relecture automatique</Text>
        )}
      </Box>
    )
  })

}
