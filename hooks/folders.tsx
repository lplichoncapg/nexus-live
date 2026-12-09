import { atom, read, update } from 'claude-code'
import type { Hook, PluginOptions, RenderInput } from 'claude-code'

import type { FolderEntry, FolderRoot, Folders } from '../types'

// « Dossiers partagés »: the OneDrive / SharePoint folders synced on this computer, as a tree in the right
// column of the « Ton espace » pane. Adding a share happens on OneDrive's side (a shortcut, then the sync);
// here the band lists, creates sub-folders, pins local folders and cites a file in the prompt.
type Api = Parameters<Hook<'session.start'>>[0]

export const FOLDERS = 'nexus-dossiers'
// The pane the band is drawn in: register.tsx's « Ton espace ».
const SPACE = 'nexus-live'
const POLL_MS = 5_000
const MAX_ENTRIES = 200
// Beside the space from these widths (cells), the band that wide; narrower, it goes under the space.
const SIDE = { terminal: { from: 80, width: 32 }, other: { from: 64, width: 30 } }
const PINNED = 'pinned-folders'
const HIDDEN_KEY = 'folders-hidden'
const ONEDRIVE_WEB = 'https://www.office.com/launch/onedrive'

const tree = atom({ plugin: 'nexus-live', key: 'folders' } as const, { roots: [], listings: {} } as Folders, {
  shape: 'folders-1',
})
const expanded = atom({ plugin: 'nexus-live', key: 'expanded' } as const, null as string[] | null)
const selected = atom({ plugin: 'nexus-live', key: 'selected' } as const, null as string | null)
const creating = atom({ plugin: 'nexus-live', key: 'creating' } as const, null as string | null)
const adding = atom({ plugin: 'nexus-live', key: 'adding' } as const, false)
// Seeded from the store at session.start: « Masquer » keeps the band folded in the next sessions.
const bandShown = atom({ plugin: 'nexus-live', key: 'bandShown' } as const, true)

// OneDrive names its shortcuts to someone's folder « Fichiers de <owner> - <folder> ».
const SHORTCUT = /^Fichiers de (.+?) - (.+)$/
const LIBRARIES = /^OneDrive-Biblioth/
const HIDDEN = /^(\.|~\$|Icon\r$|desktop\.ini$|thumbs\.db$)/i
// What SharePoint and OneDrive refuse in a name.
const FORBIDDEN = /["*:<>?/\\|]/
const RESERVED = /^(con|prn|aux|nul|com\d|lpt\d|\.lock|desktop\.ini|_vti_.*)$/i

// macOS may hand back decomposed accents (e + ◌́): compare and draw in NFC, keep the disk's bytes in paths.
const nfc = (s: string) => s.normalize('NFC')
const join = (dir: string, name: string) => `${dir.replace(/\/+$/, '')}/${name}`
const base = (path: string) => path.replace(/\/+$/, '').split('/').pop() || path
const within = (path: string, root: string) => path === root || path.startsWith(`${root}/`)

/** A short, stable address for a path, for Button keys. */
export const tag = (path: string) => {
  let h = 5381
  for (const c of nfc(path)) h = ((h * 33) ^ c.codePointAt(0)!) >>> 0
  return h.toString(36)
}

const size = (n: number) =>
  n < 1024 ? `${n} o` : n < 1024 ** 2 ? `${Math.round(n / 1024)} Ko` : `${(n / 1024 ** 2).toFixed(1).replace('.', ',')} Mo`

/** Why a name can't be a folder on SharePoint, or null. */
export function nameProblem(raw: string): string | null {
  const name = raw.trim()
  if (!name) return 'Donne un nom au dossier.'
  if (FORBIDDEN.test(name)) return 'SharePoint refuse ces caractères : " * : < > ? / \\ |'
  if (/^(\.|~\$)/.test(name) || /\.$/.test(name)) return 'Un nom ne commence pas par « . » ou « ~$ » et ne finit pas par « . ».'
  if (RESERVED.test(name)) return `« ${name} » est un nom réservé.`
  if (name.length > 200) return 'Nom trop long (200 caractères au plus).'
  return null
}

/**
 * A path as typed or dropped: quotes gone, a shell's escapes (`\ `, `\(`) undone, Windows' `\` as `/`,
 * `~` expanded, no trailing slash.
 */
export function cleanPath(raw: string, home: string) {
  let p = raw.trim().replace(/^(["'])(.*)\1$/, '$2').replace(/\\([^A-Za-z0-9])/g, '$1').replace(/\\/g, '/')
  if (home && (p === '~' || p.startsWith('~/'))) p = home + p.slice(1)
  return p.length > 1 ? p.replace(/\/+$/, '') : p
}

let home: string | undefined
// Windows: no HOME, but USERPROFILE; paths with / work there too.
async function getHome($: Api) {
  return (home ??= ((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '').replace(/\\/g, '/'))
}

async function readPinned($: Api) {
  const v = await $.store.get(PINNED)
  return Array.isArray(v) ? v.filter((p): p is string => typeof p === 'string') : []
}

// ---------------------------------------------------------------- disk

/**
 * The band's roots: OneDrive shortcuts to shared folders, pinned folders, then the OneDrive folder and the
 * SharePoint libraries. macOS keeps them under ~/Library/CloudStorage; Windows names the work OneDrive in
 * %OneDriveCommercial%, where a shortcut looks like any folder of one's own.
 */
export async function discover($: Api, homeDir: string, pinned: string[], business = ''): Promise<FolderRoot[]> {
  const cloud = `${homeDir}/Library/CloudStorage`
  const accounts = homeDir ? await $.fs.list(cloud).catch(() => []) : []
  const shared: FolderRoot[] = []
  const libraries: FolderRoot[] = []
  for (const a of accounts) {
    const name = nfc(a.name)
    if (a.kind !== 'dir' || !name.startsWith('OneDrive-')) continue
    const path = join(cloud, a.name)
    if (LIBRARIES.test(name)) {
      const org = name.replace(/^OneDrive-Biblioth[^-]*-(OneDrive-)?/, '')
      libraries.push({ kind: 'library', path, label: 'Bibliothèques SharePoint', detail: org })
      continue
    }
    for (const f of await $.fs.list(path).catch(() => [])) {
      const m = SHORTCUT.exec(nfc(f.name))
      if (m && f.kind === 'dir') shared.push({ kind: 'shared', path: join(path, f.name), label: m[2]!, detail: `partagé par ${m[1]}` })
    }
  }
  shared.sort((x, y) => x.label.localeCompare(y.label, 'fr'))
  const pins: FolderRoot[] = pinned
    .filter(p => !shared.some(s => s.path === p))
    .map(p => ({ kind: 'pinned', path: p, label: nfc(base(p)), detail: 'épinglé' }))
  const account: FolderRoot[] = business
    ? [{ kind: 'account', path: business, label: 'OneDrive', detail: nfc(base(business)).replace(/^OneDrive - /, '') }]
    : []
  return [...shared, ...pins, ...account, ...libraries]
}

/** A folder's entries, folders first, hidden and lock files left out; null when it can't be read. */
export async function listing($: Api, path: string): Promise<FolderEntry[] | null> {
  const list = await $.fs.list(path).catch(() => null)
  if (!list) return null
  return list
    .filter(f => f.kind !== 'other' && !HIDDEN.test(f.name))
    .map(f => ({ name: f.name, isDir: f.kind === 'dir', size: f.size }))
    .sort((a, b) => Number(b.isDir) - Number(a.isDir) || nfc(a.name).localeCompare(nfc(b.name), 'fr'))
    .slice(0, MAX_ENTRIES)
}

async function openFolders($: Api, roots: FolderRoot[]) {
  return (await read($, expanded)) ?? roots.filter(r => r.kind === 'shared').map(r => r.path)
}

async function isShown($: Api) {
  return (await read($, bandShown)) && (await $.ui.panes()).some(p => p.id === SPACE)
}

let last = ''

/** Reads the disk again; skipped while the band is closed, unless `force`. */
export async function refreshFolders($: Api, force = false) {
  if (!force && !(await isShown($))) return
  const business = ((await $.env.get('OneDriveCommercial')) ?? '').replace(/\\/g, '/').replace(/\/+$/, '')
  const roots = await discover($, await getHome($), await readPinned($), business)
  const open = (await openFolders($, roots)).filter(p => roots.some(r => within(p, r.path)))
  const listings = Object.fromEntries(await Promise.all(open.map(async p => [p, await listing($, p)] as const)))
  const next: Folders = { roots, listings }
  const json = JSON.stringify(next)
  if (json === last) return
  last = json
  await update($, tree, () => next)
}

/** Makes `name` under `parent`; resolves its path, rejects with a sentence the person can act on. */
export async function createFolder($: Api, parent: string, raw: string): Promise<string> {
  const problem = nameProblem(raw)
  if (problem) throw new Error(problem)
  const path = join(parent, raw.trim())
  if (await $.fs.exists(path).catch(() => false)) throw new Error(`« ${raw.trim()} » existe déjà ici.`)
  const ran = async (argv: string[]) => ((await $.process.run(argv).catch(() => null))?.exitCode ?? 1) === 0
  // mkdir is a program on macOS and Linux; on Windows a command of cmd, which wants backslashes.
  const made =
    (await ran(['mkdir', path])) ||
    (/^[a-z]:\//i.test(path) && (await ran(['cmd', '/c', 'mkdir', path.replace(/\//g, '\\')])))
  if (!made) {
    // No processes here: $.fs.write makes the missing folders. $.fs has no delete, so the hidden marker
    // stays (the band hides dot files). ponytail: drop it once $.fs can remove a file.
    await $.fs.write(`${path}/.nexus-dossier`, '')
  }
  return path
}

export async function pin($: Api, raw: string): Promise<string> {
  const path = cleanPath(raw, await getHome($))
  if (!/^(\/|[a-z]:\/)/i.test(path)) throw new Error('Donne le chemin complet du dossier, par exemple ~/Documents/Projet.')
  const stat = await $.fs.stat(path, { resolve: true }).catch(() => null)
  if (stat?.kind !== 'dir') throw new Error(`Aucun dossier à « ${path} ».`)
  const list = await readPinned($)
  if (!list.includes(path)) await $.store.set(PINNED, [...list, path])
  await refreshFolders($, true)
  return path
}

export async function unpin($: Api, raw: string): Promise<string> {
  const path = cleanPath(raw, await getHome($))
  const list = await readPinned($)
  if (!list.includes(path)) throw new Error(`« ${path} » n'est pas épinglé.`)
  await $.store.set(PINNED, list.filter(p => p !== path))
  await update($, selected, s => (s && within(s, path) ? null : s))
  await refreshFolders($, true)
  return path
}

// ---------------------------------------------------------------- actions

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
function say($: Api, err: unknown) {
  return $.ui.toast(message(err))
}

/** Unfolds or folds the band, for this session and the next ones. */
export async function setBand($: Api, shown: boolean) {
  await update($, bandShown, () => shown)
  await $.store.set(HIDDEN_KEY, !shown)
  if (shown) await refreshFolders($, true)
}

export async function bandIsShown($: Api) {
  return read($, bandShown)
}

async function toggle($: Api, path: string) {
  await update($, selected, () => path)
  const roots = (await read($, tree)).roots
  const cur = await openFolders($, roots)
  // Closing a folder closes what it holds.
  const next = cur.includes(path) ? cur.filter(p => !within(p, path)) : [...cur, path]
  await update($, expanded, () => next)
  await refreshFolders($, true)
}

async function submitName($: Api, value: string) {
  const parent = await read($, creating)
  if (!parent) return
  try {
    const path = await createFolder($, parent, value)
    await update($, creating, () => null)
    await update($, expanded, cur => [...new Set([...(cur ?? []), parent])])
    await refreshFolders($, true)
    await $.ui.toast(`Dossier « ${nfc(base(path))} » créé.`)
  } catch (err) {
    await say($, err)
  }
}

async function finder($: Api, path: string) {
  const ran = await $.process.run(['open', path]).catch(() => null)
  if (ran?.exitCode !== 0) await $.ui.toast("Le Finder ne s'ouvre pas d'ici.")
}

// ---------------------------------------------------------------- hooks

let web = ONEDRIVE_WEB

export function configureFolders(options: PluginOptions) {
  web = String(options.oneDriveUrl ?? '').trim() || ONEDRIVE_WEB
}

// One session.start per mod: register.tsx's calls this.
export async function startFolders($: Api) {
  await $.command.register({
    name: FOLDERS,
    description: 'Déplier les dossiers partagés OneDrive / SharePoint à droite de « Ton espace »',
    argumentHint: '[ajouter <chemin> | retirer <chemin> | nouveau <nom>]',
  })
  const hidden = await $.store.get(HIDDEN_KEY)
  await update($, bandShown, () => !hidden)
  await refreshFolders($, true)
  $.clock.every(POLL_MS, () => refreshFolders($))
}

/** /nexus-dossiers with arguments: its answer. Without: null, and register.tsx unfolds the band. */
export async function folderCommand($: Api, raw: string): Promise<string | null> {
  const args = raw.trim()
  const verb = args.split(/\s+/)[0]?.toLowerCase() ?? ''
  const rest = args.slice(verb.length).trim()
  try {
    if (verb === 'ajouter' || verb === 'epingler' || verb === 'épingler') {
      if (!rest) return 'Usage : /nexus-dossiers ajouter <chemin du dossier>'
      return `Dossier épinglé : ${await pin($, rest)}`
    }
    if (verb === 'retirer') {
      if (!rest) return 'Usage : /nexus-dossiers retirer <chemin du dossier>'
      return `Dossier retiré du bandeau : ${await unpin($, rest)}`
    }
    if (verb === 'nouveau') {
      const parent = await read($, selected)
      if (!parent) return 'Choisis d’abord un dossier dans le bandeau, puis /nexus-dossiers nouveau <nom>.'
      const path = await createFolder($, parent, rest)
      await update($, expanded, cur => [...new Set([...(cur ?? []), parent])])
      await refreshFolders($, true)
      return `Dossier créé : ${path}`
    }
    if (verb) return `« ${verb} » : je connais ajouter, retirer et nouveau.`
  } catch (err) {
    return message(err)
  }
  return null
}

/**
 * The band, for the « Ton espace » pane `e` whose body is `total` cells wide: beside the space (`side`,
 * `width` cells taken from the right) or under it; null while folded.
 */
export async function drawFolders($: Api, e: RenderInput<'Pane'>, total: number) {
  if (!(await read($, bandShown))) return null
  const { Box, Text, Button, Input, Link } = $.ui.resolve(e)
  const { roots, listings } = await read($, tree)
  const sel = await read($, selected)
  const under = await read($, creating)
  const helping = await read($, adding)
  const open = new Set(await openFolders($, roots))
  const tty = e.surface === 'terminal'
  const fit = tty ? SIDE.terminal : SIDE.other
  const side = total >= fit.from
  const width = side ? fit.width : total
  // Inside the frame (2) and its padding (2).
  const inner = width - 4
  const showSizes = inner >= 56
  const pinnedRoot = roots.find(r => r.kind === 'pinned' && r.path === sel)

  const rows = (path: string, depth: number): JSX.Element[] => {
    if (!open.has(path)) return []
    const list = listings[path]
    const pad = 2 * depth
    if (list === undefined) return [<Text key={`l:${tag(path)}`} dimColor>{' '.repeat(pad)}…</Text>]
    if (list === null) return [<Text key={`x:${tag(path)}`} color="warning">{' '.repeat(pad)}Illisible ou pas encore synchronisé</Text>]
    if (!list.length) return [<Text key={`v:${tag(path)}`} dimColor>{' '.repeat(pad)}Vide</Text>]
    return list.flatMap(entry => {
      const child = join(path, entry.name)
      const label = nfc(entry.name)
      if (entry.isDir) {
        const isSel = child === sel
        return [
          <Box key={`r:${tag(child)}`} paddingLeft={pad}>
            <Button key={`d:${tag(child)}`} plain onPress={() => toggle($, child)}>
              <Text color={isSel ? 'suggestion' : undefined} weight={isSel ? 'bold' : undefined} wrap="truncate-end">
                {`${open.has(child) ? '▾' : '▸'} ${label}`}
              </Text>
            </Button>
          </Box>,
          ...rows(child, depth + 1),
        ]
      }
      const glyph = /\.bpmn$/i.test(label) ? '◇' : '·'
      return [
        <Box key={`r:${tag(child)}`} paddingLeft={pad} flexDirection="row" justifyContent="space-between" columnGap="xs">
          <Box flexGrow={1} flexShrink={1}>
            <Button key={`f:${tag(child)}`} plain onPress={() => $.prompt.fill({ text: `@"${child}" `, mode: 'insert' })}>
              <Text wrap="truncate-end">{`${glyph} ${label}`}</Text>
            </Button>
          </Box>
          {showSizes ? <Text dimColor>{size(entry.size)}</Text> : null}
        </Box>,
      ]
    })
  }

  const element = (
    <Box
      key="nexus-dossiers-band"
      flexDirection="column"
      width={width}
      flexShrink={0}
      gap="xs"
      paddingX={tty ? 1 : 'sm'}
      paddingY={tty ? 0 : 'sm'}
      borderStyle="round"
      borderColor={tty ? 'subtle' : '#80808033'}
    >
      <Box flexDirection="row" justifyContent="space-between" alignItems="center">
        <Text weight="bold" size="footnote" color="subtle">
          DOSSIERS PARTAGÉS
        </Text>
        <Button key="nexus-dossiers-hide" plain dimColor onPress={() => setBand($, false)}>
          Masquer
        </Button>
      </Box>

      <Box flexDirection="row" flexWrap="wrap" columnGap="xs" rowGap="xs">
        <Button key="nexus-dossiers-add" onPress={() => update($, adding, v => !v)}>
          + Partagé
        </Button>
        {sel ? (
          <Button key="nexus-dossiers-new" onPress={() => update($, creating, () => sel)}>
            + Dossier
          </Button>
        ) : null}
        {sel ? (
          <Button key="nexus-dossiers-finder" onPress={() => finder($, sel)}>
            Finder
          </Button>
        ) : null}
        {pinnedRoot ? (
          <Button key="nexus-dossiers-unpin" onPress={() => unpin($, pinnedRoot.path).catch(err => say($, err))}>
            Désépingler
          </Button>
        ) : null}
      </Box>

      {under ? (
        <Box flexDirection="column" gap="xs" borderStyle="round" borderColor="suggestion" paddingX="sm">
          <Text wrap="truncate-end">{`Nouveau dossier dans « ${nfc(base(under))} »`}</Text>
          <Input key="nexus-dossiers-name" placeholder="Nom du dossier" submitLabel="Créer" autoFocus onSubmit={value => submitName($, value)} />
          <Button key="nexus-dossiers-cancel" plain onPress={() => update($, creating, () => null)}>
            Annuler
          </Button>
        </Box>
      ) : null}

      {helping ? (
        <Box flexDirection="column" gap="xs">
          <Text weight="semibold">Ajouter un dossier partagé</Text>
          <Text>1. Ouvre OneDrive sur le Web, onglet « Partagés ».</Text>
          <Text>2. Sur le dossier : « Ajouter un raccourci à Mes fichiers ».</Text>
          <Text>3. Il apparaît ici dès que OneDrive l'a synchronisé.</Text>
          <Link href={web}>Ouvrir OneDrive</Link>
          <Text dimColor>Ou épingle un dossier de cet ordinateur :</Text>
          <Input
            key="nexus-dossiers-pin"
            placeholder="~/chemin/du/dossier"
            submitLabel="Épingler"
            onSubmit={value =>
              pin($, value)
                .then(path => $.ui.toast(`Dossier épinglé : ${nfc(base(path))}`))
                .catch(err => say($, err))
            }
          />
        </Box>
      ) : null}

      {roots.length ? null : (
        <Box flexDirection="column">
          <Text>Aucun dossier partagé trouvé dans OneDrive.</Text>
          <Text dimColor>« + Partagé » explique comment en ajouter un.</Text>
        </Box>
      )}

      {roots.map(root => {
        const isSel = root.path === sel
        return (
          <Box key={`root:${tag(root.path)}`} flexDirection="column">
            <Button key={`d:${tag(root.path)}`} plain onPress={() => toggle($, root.path)}>
              <Text weight="bold" color={isSel ? 'suggestion' : undefined} wrap="truncate-end">
                {`${open.has(root.path) ? '▾' : '▸'} ${root.label}`}
              </Text>
            </Button>
            <Box paddingLeft={2}>
              <Text dimColor size="footnote" wrap="truncate-end">
                {root.detail}
              </Text>
            </Box>
            <Box flexDirection="column" paddingLeft={2}>
              {rows(root.path, 0)}
            </Box>
          </Box>
        )
      })}

      {roots.length ? (
        <Text dimColor size="footnote">
          Un fichier pressé est cité dans ta question (@).
        </Text>
      ) : null}
    </Box>
  )
  return { element, side, width }
}
