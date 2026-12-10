import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { cleanPath, tag } from './folders'
import { docId } from './preview'

// A fictitious Mac: one OneDrive account holding a shortcut to Julie Martin's « Projet-X », plus the SharePoint libraries.
const HOME = '/Users/test'
const CLOUD = `${HOME}/Library/CloudStorage`
const ACCOUNT = `${CLOUD}/OneDrive-Exemple`
const SHARE = `${ACCOUNT}/Fichiers de MARTIN, Julie - Projet-X`
const LIBS = `${CLOUD}/OneDrive-Bibliothèquespartagées-OneDrive-Exemple`
const PINNED = `${HOME}/Bureau/Essais`
// macOS hands some names back decomposed: « Réunions » as R + e + ◌́.
const NFD = 'Réunions'

type Node = [name: string, kind: 'file' | 'dir', size?: number]
const disk = (): Record<string, Node[]> => ({
  [CLOUD]: [['.DS_Store', 'file'], ['OneDrive-Exemple', 'dir'], ['OneDrive-Bibliothèquespartagées-OneDrive-Exemple', 'dir']],
  [ACCOUNT]: [['Documents', 'dir'], ['Fichiers de MARTIN, Julie - Projet-X', 'dir'], ['Fichiers de conversation Microsoft Teams', 'dir']],
  [SHARE]: [
    ['.849C9593-D756-4E56-8D6E-42412F2A707B', 'file'],
    ['~$Plan.docx', 'file', 162],
    ['Plan.docx', 'file', 20_480],
    ['processus', 'dir'],
    [NFD, 'dir'],
    ['Archives', 'dir'],
  ],
  [`${SHARE}/processus`]: [['demande-de-modification.bpmn', 'file', 5_200]],
  [`${SHARE}/Archives`]: [],
  [`${SHARE}/${NFD}`]: [],
  [LIBS]: [['00_Templates', 'dir']],
  [PINNED]: [['notes.md', 'file', 300]],
})

// The band is drawn in « Dashboard »: under it at 60 cells, at its right from 80 on the terminal.
const BAND = {
  plugin: 'nexus-live',
  component: 'Pane',
  requestId: 'nexus-live',
  props: { title: 'Dashboard', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const
const wide = (cols: number) => ({ ...BAND, props: { ...BAND.props, bodyColumns: cols } })

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

const run = ($: Engine, args: string) =>
  $.command.run({ command: 'nexus-dossiers', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })

/** Stubs the disk, the store and the side effects; returns what the mod did. */
function machine(on: On, seed: Record<string, unknown> = {}, env: Record<string, string> = { HOME }) {
  const tree = disk()
  const store: Record<string, unknown> = { ...seed }
  const did = { runs: [] as string[][], toasts: [] as string[], fills: [] as string[], opened: [] as string[] }
  const entry = ([name, kind, size = 0]: Node) => ({ name, kind, size, mtimeMs: 0, isLink: false })
  // The engine hands fs.* an absolute path: on macOS or Linux it reads C:/… as relative to the session's
  // folder; on Windows it gives /Users/… the session's drive and backslashes. Back to the tree's own keys.
  const find = (path: string) => {
    const cut = path.lastIndexOf('/')
    return tree[path.slice(0, cut)]?.find(n => n[0] === path.slice(cut + 1))
  }
  const at = (raw: string) => {
    const path = raw.replace(/\\/g, '/')
    if (path.includes('C:/') && !path.startsWith('C:/')) return path.slice(path.indexOf('C:/'))
    const posix = path.replace(/^[A-Za-z]:(?=\/)/, '')
    return path in tree || find(path) ? path : posix in tree || find(posix) ? posix : path
  }
  // Nothing sits beneath the plugin: each hook here stands for the engine.
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.panes', () => ({ value: did.opened.map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
  on('env.get', (_, e) => ({ value: env[e.name] }))
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.list', (_, e) => {
    const list = tree[at(e.path)]
    if (!list) throw new Error('ENOENT')
    return { value: list.map(entry) }
  })
  on('fs.exists', (_, e) => ({ value: at(e.path) in tree || !!find(at(e.path)) }))
  on('fs.stat', (_, e) => {
    const path = at(e.path)
    const node = path in tree ? ([path, 'dir'] as Node) : find(path)
    if (!node) throw new Error('ENOENT')
    return { value: { kind: node[1], size: 0, mtimeMs: 0, isLink: false } }
  })
  on('store.get', (_, e) => ({ value: store[e.key] }))
  on('store.set', (_, e) => {
    store[e.key] = e.value
    return { value: undefined }
  })
  // Windows (no HOME): mkdir is no program there, only a command of cmd.
  const isWindows = !env.HOME
  on('process.run', (_, e) => {
    did.runs.push([...e.argv])
    if (isWindows && e.argv[0] === 'mkdir') throw new Error('ENOENT')
    if (e.argv[0] === 'mkdir' || (e.argv[0] === 'cmd' && e.argv[2] === 'mkdir')) {
      const path = at(e.argv[e.argv.length - 1]!)
      const cut = path.lastIndexOf('/')
      tree[path.slice(0, cut)]!.push([path.slice(cut + 1), 'dir'])
      tree[path] = []
    }
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false, stream: 'stdout' } }
  })
  on('ui.toast', (_, e) => {
    did.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    did.opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('prompt.fill', (_, e) => {
    did.fills.push(e.text)
    return { isFilled: true }
  })
  return { tree, store, did }
}

const start = ($: Engine) =>
  $.session.start({ cwd: '/Users/test/projet', surface: 'terminal', isInteractive: true })

test('le bandeau liste les dossiers partagés OneDrive, dossiers d’abord, sans fichiers cachés', async ($, on) => {
  const { did } = machine(on)
  await start($)
  // No pane of its own: « Dashboard » and the document tabs carry it.
  expect(did.opened).toEqual(['nexus-live'])

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...BAND, surface })
    const texts = (await ui.findAll({ type: 'Text' })).map(t => t.text)
    const has = (text: string) => expect(texts, `${surface} ${text}`).toContain(text)
    has('▾ Projet-X')
    has('partagé par MARTIN, Julie')
    has('▸ Bibliothèques SharePoint')
    has('Exemple')
    // NFD on disk, NFC on screen.
    has('▸ Réunions')
    // Folders first, in French order, then files.
    const order = ['▸ Archives', '▸ processus', '▸ Réunions', '· Plan.docx'].map(t => texts.indexOf(t))
    expect(order.every(i => i >= 0)).toBe(true)
    expect([...order].sort((a, b) => a - b)).toEqual(order)
    // Hidden, lock and Teams files stay out; the libraries stay closed.
    expect(texts.some(t => /~\$Plan|849C9593|Teams|00_Templates/.test(t ?? ''))).toBe(false)
    if (surface === 'terminal') {
      // The terminal paints a fill's alpha as an opaque color: none here.
      const fills = (await ui.findAll({ type: 'Box' })).map(b => b.props.backgroundColor).filter(Boolean)
      expect(fills.filter(c => /^#[0-9a-f]{8}$/i.test(String(c)))).toEqual([])
    }
    await ui.unmount()
  }
})

test('ouvrir un dossier, puis y créer un sous-dossier ; un nom refusé par SharePoint ne crée rien', async ($, on) => {
  const { did } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  const processus = `${SHARE}/processus`

  await ui.press({ key: `d:${tag(processus)}` })
  expect(await ui.find({ type: 'Text', text: '▾ processus' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: '◇ demande-de-modification.bpmn' })).toBeTruthy()

  await ui.press({ key: 'nexus-dossiers-new' })
  expect(await ui.find({ type: 'Text', text: 'Nouveau dossier dans « processus »' })).toBeTruthy()

  await ui.input({ key: 'nexus-dossiers-name', text: 'Revue: v2', kind: 'submit' })
  expect(did.runs).toEqual([])
  expect(did.toasts.at(-1)).toMatch(/SharePoint refuse ces caractères/)

  await ui.input({ key: 'nexus-dossiers-name', text: 'Revue', kind: 'submit' })
  expect(did.runs).toEqual([['mkdir', `${processus}/Revue`]])
  expect(did.toasts.at(-1)).toBe('Dossier « Revue » créé.')
  expect(await ui.find({ type: 'Text', text: '▸ Revue' })).toBeTruthy()
  expect(await ui.find({ type: 'Input', key: 'nexus-dossiers-name' })).toBeFalsy()

  // Same name twice: refused before mkdir.
  await ui.press({ key: 'nexus-dossiers-new' })
  await ui.input({ key: 'nexus-dossiers-name', text: 'Revue', kind: 'submit' })
  expect(did.runs.length).toBe(1)
  expect(did.toasts.at(-1)).toBe('« Revue » existe déjà ici.')
  await ui.unmount()
})

test('un fichier pressé s’ouvre dans son onglet, sans rien citer', async ($, on) => {
  const { did } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  await ui.press({ key: `f:${tag(`${SHARE}/Plan.docx`)}` })
  expect(did.opened.at(-1)).toBe(docId(`${SHARE}/Plan.docx`))
  expect(did.fills).toEqual([])
  await ui.unmount()
})

test('/nexus-dossiers ajouter, retirer et nouveau', async ($, on) => {
  const { store, did } = machine(on)
  await start($)

  const added = await run($, 'ajouter "~/Bureau/Essais/"')
  expect(added.text).toBe(`Dossier épinglé : ${PINNED}`)
  expect(store['pinned-folders']).toEqual([PINNED])
  const ui = await $.ui.mount({ ...BAND, surface: 'terminal' })
  expect(await ui.find({ type: 'Text', text: '▸ Essais' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: 'épinglé' })).toBeTruthy()

  expect((await run($, 'ajouter /nulle/part')).text).toBe('Aucun dossier à « /nulle/part ».')
  expect((await run($, 'nouveau Revue')).text).toMatch(/Choisis d’abord un dossier/)

  // A folder pressed in the band is where « nouveau » creates.
  await ui.press({ key: `d:${tag(PINNED)}` })
  expect((await run($, 'nouveau Revue')).text).toBe(`Dossier créé : ${PINNED}/Revue`)
  expect(did.runs).toEqual([['mkdir', `${PINNED}/Revue`]])

  expect((await run($, 'retirer ~/Bureau/Essais')).text).toBe(
    `Dossier retiré du bandeau : ${PINNED}`,
  )
  expect(store['pinned-folders']).toEqual([])
  expect(await ui.find({ type: 'Text', text: '▸ Essais' })).toBeFalsy()
  await ui.unmount()
})

test('à droite du Dashboard quand il y a la place, dessous sinon', async ($, on) => {
  machine(on)
  await start($)
  for (const [cols, width] of [[120, 32], [79, 79]] as const) {
    const ui = await $.ui.mount({ ...wide(cols), surface: 'terminal' })
    const band = await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })
    expect(band?.props.width, `${cols} colonnes`).toBe(width)
    // The space is still drawn beside or above it.
    expect(await ui.find({ type: 'Text', text: /^En attente de la création de l'espace…$/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('« Masquer » replie le bandeau pour les sessions suivantes ; /nexus-dossiers le déplie', async ($, on) => {
  const { store } = machine(on)
  await start($)
  const ui = await $.ui.mount({ ...wide(120), surface: 'terminal' })
  await ui.press({ key: 'nexus-dossiers-hide' })
  expect(store['folders-hidden']).toBe(true)
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeFalsy()
  expect(await ui.find({ type: 'Button', key: 'nexus-dossiers-show' })).toBeTruthy()

  expect((await run($, '')).text).toBe('Dossiers partagés dépliés à droite de chaque onglet.')
  expect(store['folders-hidden']).toBe(false)
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeTruthy()
  await ui.unmount()
})

test('replié dans une session précédente, il le reste', async ($, on) => {
  machine(on, { 'folders-hidden': true })
  await start($)
  const ui = await $.ui.mount({ ...wide(120), surface: 'desktop' })
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeFalsy()
  await ui.press({ key: 'nexus-dossiers-show' })
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeTruthy()
  await ui.unmount()
})

test('Windows : le dossier OneDrive de %OneDriveCommercial%, fermé tant qu’on ne l’ouvre pas', async ($, on) => {
  // No HOME there, no ~/Library/CloudStorage either.
  const { tree, did } = machine(on, {}, { USERPROFILE: 'C:\\Users\\test', OneDriveCommercial: 'C:\\Users\\test\\OneDrive - Exemple' })
  delete tree[CLOUD]
  tree['C:/Users/test/OneDrive - Exemple'] = [['Nexus-partage', 'dir']]
  await start($)
  const ui = await $.ui.mount({ ...BAND, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: '▸ OneDrive' })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: 'Exemple' })).toBeTruthy()
  await ui.press({ key: `d:${tag('C:/Users/test/OneDrive - Exemple')}` })
  expect(await ui.find({ type: 'Text', text: '▸ Nexus-partage' })).toBeTruthy()

  // « + Dossier » : mkdir is missing, cmd makes it, with backslashes.
  await ui.press({ key: 'nexus-dossiers-new' })
  await ui.input({ key: 'nexus-dossiers-name', text: 'Revue', kind: 'submit' })
  expect(did.runs.at(-1)).toEqual(['cmd', '/c', 'mkdir', 'C:\\Users\\test\\OneDrive - Exemple\\Revue'])
  expect(did.toasts.at(-1)).toBe('Dossier « Revue » créé.')
  expect(await ui.find({ type: 'Text', text: '▸ Revue' })).toBeTruthy()
  await ui.unmount()
})

test('un chemin collé ou glissé est nettoyé', () => {
  expect(cleanPath('"~/Bureau/Essais/"', '/Users/test')).toBe('/Users/test/Bureau/Essais')
  expect(cleanPath('/Users/test/Fichiers\\ de\\ MARTIN,\\ Julie\\ -\\ Projet\\ \\(X\\)', '/Users/test')).toBe(
    '/Users/test/Fichiers de MARTIN, Julie - Projet (X)',
  )
  expect(cleanPath('C:\\Users\\test\\OneDrive - Exemple\\', '')).toBe('C:/Users/test/OneDrive - Exemple')
})
