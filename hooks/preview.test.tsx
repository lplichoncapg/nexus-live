import { expect, test } from 'claude-code/testing'
import type { TestBody } from 'claude-code/testing'

import { tag } from './folders'
import { docId } from './preview'

// A fictitious Mac: a process file in the project, and one in a OneDrive shortcut the band lists.
const HOME = '/Users/test'
const FILE = `${HOME}/Projet/processus/revue.bpmn`
const CLOUD = `${HOME}/Library/CloudStorage`
const ACCOUNT = `${CLOUD}/OneDrive-Exemple`
const SHARE = `${ACCOUNT}/Fichiers de MARTIN, Julie - Projet-X`
const SHARED_FILE = `${SHARE}/revue.bpmn`

// Two lanes, a loop back (« non »), a terminate end; laid out as bpmn-js writes it (its DI).
const REVUE = `<?xml version="1.0" encoding="UTF-8"?>
<bpmn:definitions xmlns:bpmn="http://www.omg.org/spec/BPMN/20100524/MODEL" xmlns:bpmndi="http://www.omg.org/spec/BPMN/20100524/DI" xmlns:dc="http://www.omg.org/spec/DD/20100524/DC" xmlns:di="http://www.omg.org/spec/DD/20100524/DI" id="Defs">
  <bpmn:collaboration id="Collab">
    <bpmn:participant id="Pool" name="Revue &amp; publication" processRef="Proc" />
  </bpmn:collaboration>
  <bpmn:process id="Proc" name="Revue de plan">
    <bpmn:laneSet id="Lanes">
      <bpmn:lane id="L1" name="Demandeur"><bpmn:flowNodeRef>S</bpmn:flowNodeRef><bpmn:flowNodeRef>T1</bpmn:flowNodeRef></bpmn:lane>
      <bpmn:lane id="L2" name="Réviseur"><bpmn:flowNodeRef>G</bpmn:flowNodeRef><bpmn:flowNodeRef>T2</bpmn:flowNodeRef><bpmn:flowNodeRef>E</bpmn:flowNodeRef></bpmn:lane>
    </bpmn:laneSet>
    <bpmn:startEvent id="S" name="Plan reçu" />
    <bpmn:userTask id="T1" name="Déposer le plan" />
    <bpmn:exclusiveGateway id="G" name="Conforme ?" />
    <bpmn:serviceTask id="T2" name="Publier" />
    <bpmn:endEvent id="E" name="Publié"><bpmn:terminateEventDefinition /></bpmn:endEvent>
    <bpmn:sequenceFlow id="F1" sourceRef="S" targetRef="T1" />
    <bpmn:sequenceFlow id="F2" sourceRef="T1" targetRef="G" />
    <bpmn:sequenceFlow id="F3" name="oui" sourceRef="G" targetRef="T2" />
    <bpmn:sequenceFlow id="F4" name="non" sourceRef="G" targetRef="T1" />
    <bpmn:sequenceFlow id="F5" sourceRef="T2" targetRef="E" />
  </bpmn:process>
  <bpmndi:BPMNDiagram id="Diagram">
    <bpmndi:BPMNPlane id="Plane" bpmnElement="Collab">
      <bpmndi:BPMNShape id="Pool_di" bpmnElement="Pool" isHorizontal="true"><dc:Bounds x="100" y="50" width="700" height="300" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="L1_di" bpmnElement="L1" isHorizontal="true"><dc:Bounds x="130" y="50" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="L2_di" bpmnElement="L2" isHorizontal="true"><dc:Bounds x="130" y="200" width="670" height="150" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="S_di" bpmnElement="S"><dc:Bounds x="180" y="107" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="170" y="150" width="56" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T1_di" bpmnElement="T1"><dc:Bounds x="260" y="85" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="G_di" bpmnElement="G" isMarkerVisible="true"><dc:Bounds x="410" y="250" width="50" height="50" /><bpmndi:BPMNLabel><dc:Bounds x="398" y="307" width="74" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="T2_di" bpmnElement="T2"><dc:Bounds x="530" y="235" width="100" height="80" /></bpmndi:BPMNShape>
      <bpmndi:BPMNShape id="E_di" bpmnElement="E"><dc:Bounds x="700" y="257" width="36" height="36" /><bpmndi:BPMNLabel><dc:Bounds x="696" y="300" width="44" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNShape>
      <bpmndi:BPMNEdge id="F1_di" bpmnElement="F1"><di:waypoint x="216" y="125" /><di:waypoint x="260" y="125" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F2_di" bpmnElement="F2"><di:waypoint x="360" y="125" /><di:waypoint x="435" y="125" /><di:waypoint x="435" y="250" /></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F3_di" bpmnElement="F3"><di:waypoint x="460" y="275" /><di:waypoint x="530" y="275" /><bpmndi:BPMNLabel><dc:Bounds x="486" y="257" width="18" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F4_di" bpmnElement="F4"><di:waypoint x="410" y="275" /><di:waypoint x="310" y="275" /><di:waypoint x="310" y="165" /><bpmndi:BPMNLabel><dc:Bounds x="352" y="257" width="20" height="14" /></bpmndi:BPMNLabel></bpmndi:BPMNEdge>
      <bpmndi:BPMNEdge id="F5_di" bpmnElement="F5"><di:waypoint x="630" y="275" /><di:waypoint x="700" y="275" /></bpmndi:BPMNEdge>
    </bpmndi:BPMNPlane>
  </bpmndi:BPMNDiagram>
</bpmn:definitions>`
// The same process as some tools save it: no DI, the preview lays it out itself.
const BARE = REVUE.replace(/<bpmndi:BPMNDiagram[\s\S]*<\/bpmndi:BPMNDiagram>/, '')

const toBase64 = (b: Uint8Array) => (b as unknown as { toBase64(): string }).toBase64()

type Engine = Parameters<TestBody>[0]
type On = Parameters<TestBody>[1]

/** A document's tab, drawn `bodyColumns` wide: at 160 the band at its right leaves the diagram 127. */
const PANE = (surface: 'terminal' | 'desktop', bodyColumns = 160, path = FILE) =>
  ({
    plugin: 'nexus-live',
    component: 'Pane',
    requestId: docId(path),
    surface,
    props: { title: 'revue.bpmn', isFocused: true, bodyColumns, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
  }) as const
const isDoc = (o: Record<string, unknown>) => String(o.id).startsWith('nexus-doc-')
const ABOVE = {
  plugin: 'nexus-live',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const
const SPACE = {
  plugin: 'nexus-live',
  component: 'Pane',
  requestId: 'nexus-live',
  surface: 'terminal',
  props: { title: 'Dashboard', isFocused: false, bodyColumns: 120, placement: 'dock', scroll: { offset: 0, bodyRows: 60 }, view: {} },
} as const

const run = ($: Engine, args: string) =>
  $.command.run({ command: 'nexus-apercu', args, origin: { kind: 'composer' }, presentation: { isFullscreen: true, columns: 200 } })
const start = ($: Engine) => $.session.start({ cwd: `${HOME}/Projet`, surface: 'terminal', isInteractive: true })

/** Stubs the disk and the surface; `write` saves a file anew (a later mtime), as an editor would. */
function machine(on: On, files: Record<string, string | Uint8Array> = { [FILE]: REVUE }) {
  const disk: Record<string, string | Uint8Array> = { [SHARED_FILE]: REVUE, ...files }
  const mtime: Record<string, number> = Object.fromEntries(Object.keys(disk).map(k => [k, 1_000]))
  const dirs: Record<string, [string, 'file' | 'dir'][]> = {
    [CLOUD]: [['OneDrive-Exemple', 'dir']],
    [ACCOUNT]: [['Fichiers de MARTIN, Julie - Projet-X', 'dir']],
    [SHARE]: [['revue.bpmn', 'file']],
  }
  const did = { opens: [] as Record<string, unknown>[], fills: [] as string[], toasts: [] as string[], runs: [] as string[][] }
  const open = new Set<string>()
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.panes', () => ({ value: [...open].map(id => ({ id, title: id, isShown: true, isFocused: false, isPlaced: true })) }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? HOME : undefined }))
  on('fs.read', (_, e) => {
    if (!(e.path in disk)) throw new Error('ENOENT')
    const data = disk[e.path]!
    if (e.as !== 'bytes') return { value: typeof data === 'string' ? data : new TextDecoder().decode(data) }
    const all = typeof data === 'string' ? new TextEncoder().encode(data) : data
    const from = e.offset ?? 0
    return { value: { base64: toBase64(all.subarray(from, from + (e.length ?? all.length))) } }
  })
  on('process.run', (_, e) => {
    did.runs.push([...e.argv])
    return { value: { exitCode: 0, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  on('fs.list', (_, e) => {
    const list = dirs[e.path]
    if (!list) throw new Error('ENOENT')
    return { value: list.map(([name, kind]) => ({ name, kind, size: 5_000, mtimeMs: 0, isLink: false })) }
  })
  on('fs.exists', (_, e) => ({ value: e.path in disk || e.path in dirs }))
  on('fs.stat', (_, e) => {
    if (e.path in dirs) return { value: { kind: 'dir', size: 0, mtimeMs: 0, isLink: false, realPath: e.path } }
    if (!(e.path in disk)) throw new Error('ENOENT')
    const data = disk[e.path]!
    const size = typeof data === 'string' ? new TextEncoder().encode(data).length : data.length
    return { value: { kind: 'file', size, mtimeMs: mtime[e.path]!, isLink: false, realPath: e.path } }
  })
  on('store.get', () => ({ value: undefined }))
  on('store.set', () => ({ value: undefined }))
  on('ui.toast', (_, e) => {
    did.toasts.push(e.text)
    return { value: undefined }
  })
  on('ui.open', (_, e) => {
    did.opens.push({ ...e })
    open.add(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    open.delete(e.id)
    return { value: undefined }
  })
  on('prompt.fill', (_, e) => {
    did.fills.push(e.text)
    return { isFilled: true }
  })
  on('tool.call', () => ({ result: {} }))
  const write = (path: string, text: string | Uint8Array) => {
    disk[path] = text
    mtime[path] = (mtime[path] ?? 0) + 1_000
  }
  return { did, write, open }
}

const texts = async (ui: { findAll: (q: { type: string }) => Promise<{ text?: string }[]> }) =>
  (await ui.findAll({ type: 'Text' })).map(t => t.text ?? '')

/** The Box that holds the element keyed `key`, among those drawn. */
const parentOf = async (ui: { findAll: (q: { type: string }) => Promise<{ props: Record<string, unknown>; children: unknown[] }[]> }, key: string) =>
  (await ui.findAll({ type: 'Box' })).find(b => b.children.some(c => keyOf(c) === key))
// A child as drawn carries its key among its props.
const keyOf = (c: unknown) => (c && typeof c === 'object' ? (c as { props?: { key?: string } }).props?.key : undefined)
const wide = (cols: number, surface: 'terminal' | 'desktop' = 'terminal') => ({ ...SPACE, surface, props: { ...SPACE.props, bodyColumns: cols } })

test('/nexus-apercu ouvre chaque fichier dans un onglet à son nom, à côté du Dashboard', async ($, on) => {
  const OTHER = `${HOME}/Projet/processus/autre.bpmn`
  const { did } = machine(on, { [FILE]: REVUE, [OTHER]: REVUE })
  await start($)
  expect(did.opens.find(o => o.id === 'nexus-live')).toMatchObject({ title: 'Dashboard' })
  const answer = await run($, '"~/Projet/processus/revue.bpmn"')
  expect(answer.text).toBe('Aperçu de revue.bpmn ouvert dans son onglet.')
  expect(did.opens.at(-1)).toMatchObject({ id: docId(FILE), title: 'revue.bpmn', columns: 210, focus: true })
  // A second file, a second tab; the first one again, its own tab.
  await run($, OTHER)
  expect(did.opens.at(-1)).toMatchObject({ id: docId(OTHER), title: 'autre.bpmn' })
  await run($, FILE)
  expect(did.opens.at(-1)).toMatchObject({ id: docId(FILE) })
  expect(new Set(did.opens.filter(isDoc).map(o => o.id)).size).toBe(2)
  expect(docId(FILE)).toMatch(/^nexus-doc-[a-z0-9]{14}$/)
})

test('chaque onglet garde les dossiers partagés à droite, jusqu’à « Masquer »', async ($, on) => {
  machine(on)
  await start($)
  await run($, FILE)
  const ui = await $.ui.mount(PANE('terminal', 120))
  const outer = await parentOf(ui, 'nexus-dossiers-band')
  expect(outer?.props.flexDirection).toBe('row')
  expect(keyOf(outer?.children.at(-1))).toBe('nexus-dossiers-band')
  // 120 cells: 32 for the band, 87 for the diagram.
  expect(await texts(ui)).toContain('Colonnes 1 à 87 sur 116 : < et > déplacent la vue.')

  await ui.press({ key: 'nexus-dossiers-hide' })
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeFalsy()
  expect((await texts(ui)).some(t => t.startsWith('Colonnes '))).toBe(false)
  // Folded in every tab, the Dashboard too.
  const space = await $.ui.mount(wide(120))
  expect(await space.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeFalsy()
  await space.unmount()
  await ui.press({ key: 'nexus-dossiers-show' })
  expect(await ui.find({ type: 'Box', key: 'nexus-dossiers-band' })).toBeTruthy()
  await ui.unmount()

  // Narrow, the band goes under the diagram.
  const narrow = await $.ui.mount(PANE('terminal', 70))
  const holder = await parentOf(narrow, 'nexus-dossiers-band')
  expect(holder?.props.flexDirection).toBe('column')
  expect(keyOf(holder?.children[0])).toBe('nexus-doc')
  await narrow.unmount()
})

test('« Agrandir » donne tout l’écran à l’onglet ; « Fermer » le referme', async ($, on) => {
  const { did, open } = machine(on)
  await start($)
  await run($, FILE)
  const id = docId(FILE)
  let ui = await $.ui.mount(PANE('terminal'))
  await ui.press({ key: 'nexus-doc-expand' })
  expect(did.opens.at(-1)).toMatchObject({ id, title: 'revue.bpmn', placement: 'full', focus: true })
  // Escape leaves the whole window for the tabs: it does not close the tab.
  expect(did.opens.at(-1)?.closeOnEscape).toBe(undefined)

  await ui.press({ key: 'nexus-doc-close' })
  expect(open.has(id)).toBe(false)
  expect(await texts(ui)).toContain('Cet onglet n’est plus ouvert. /nexus-apercu chemin/vers/fichier en ouvre un.')
  await ui.unmount()

  // /nexus-apercu alone opens the last one again.
  expect((await run($, '')).text).toBe('Aperçu de revue.bpmn ouvert dans son onglet.')
  ui = await $.ui.mount(PANE('terminal'))
  expect(await ui.find({ type: 'Box', key: 'nexus-doc' })).toBeTruthy()
  await ui.unmount()
})

test('un fichier introuvable, illisible ou qui n’est pas du BPMN n’ouvre rien et dit pourquoi', async ($, on) => {
  const { did } = machine(on, {
    [`${HOME}/Projet/page.bpmn`]: '<html><body/></html>',
    [`${HOME}/Projet/coupe.bpmn`]: '<bpmn:definitions><bpmn:process',
  })
  await start($)
  expect((await run($, '')).text).toBe('Indique le fichier : /nexus-apercu chemin/vers/fichier')
  expect((await run($, '~/nulle/part.bpmn')).text).toBe('Pas d’aperçu pour part.bpmn : fichier introuvable.')
  expect((await run($, `${HOME}/Projet/page.bpmn`)).text).toBe(
    'Pas d’aperçu pour page.bpmn : ce n’est pas un fichier BPMN 2.0 (pas de <definitions>).',
  )
  expect((await run($, `${HOME}/Projet/coupe.bpmn`)).text).toMatch(/^Pas d’aperçu pour coupe\.bpmn : XML illisible : /)
  expect(did.opens.some(isDoc)).toBe(false)
})

test('terminal : le schéma en cases, couloirs, flux, passerelle et libellés', async ($, on) => {
  machine(on)
  await start($)
  await run($, FILE)
  const ui = await $.ui.mount(PANE('terminal'))
  const all = await texts(ui)
  const has = (re: RegExp) => expect(all.some(t => re.test(t)), String(re)).toBe(true)
  has(/^◇ revue\.bpmn$/)
  has(/^Revue & publication · 2 couloirs · 5 éléments · \d+ Ko · modifié le /)
  has(/^ ?Revue & publication/)
  has(/─ Demandeur ─/)
  has(/─ Réviseur ─/)
  has(/\(○\)─+▶│ +plan +├/)
  has(/│ +Publier +│/)
  has(/<✕>─+▶│ +├─+▶\(●\)/)
  has(/\bnon\b/)
  has(/\boui\b/)
  has(/Conforme \?/)
  has(/Plan reçu/)
  // The terminal draws no Svg.
  expect(await ui.find({ type: 'Svg' })).toBeFalsy()
  // Wide enough: no panning.
  expect(await ui.find({ type: 'Button', key: 'nexus-bpmn-right' })).toBeFalsy()
  await ui.unmount()
})

test('desktop : le schéma en SVG, sans grille de cases', async ($, on) => {
  machine(on)
  await start($)
  await run($, FILE)
  const ui = await $.ui.mount(PANE('desktop'))
  const svg = await ui.find({ type: 'Svg' })
  expect(svg).toBeTruthy()
  const source = String(svg!.props.source)
  expect(source.startsWith('<svg')).toBe(true)
  expect(source).toContain('<marker id="seq"')
  expect(source).toContain('Publier')
  expect(source).toContain('Réviseur')
  expect(source).toContain('Revue &amp; publication')
  expect(svg!.props.isInteractive).toBe(true)
  expect(String(svg!.props.alt)).toBe('Schéma BPMN « Revue & publication » : 5 éléments, 2 couloirs')
  // Each tag holds each attribute once: a repeated one makes the whole SVG unreadable.
  for (const t of source.matchAll(/<[a-zA-Z]+((?:\s+[\w:-]+="[^"]*")*)\s*\/?>/g)) {
    const names = [...t[1]!.matchAll(/\s([\w:-]+)=/g)].map(m => m[1])
    expect(new Set(names).size, t[0]).toBe(names.length)
  }
  expect((await texts(ui)).some(t => /\(○\)/.test(t))).toBe(false)
  await ui.press({ key: 'nexus-doc-close' })
  await ui.unmount()
})

test('« Étapes » liste le processus couloir par couloir, avec où mène chaque flux', async ($, on) => {
  machine(on)
  await start($)
  await run($, FILE)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount(PANE(surface))
    await ui.press({ key: 'nexus-bpmn-mode' })
    const all = await texts(ui)
    for (const t of ['● Demandeur', '○ Plan reçu', '→ Déposer le plan', '● Réviseur', '◇ Conforme ?', 'oui → Publier · non → Déposer le plan', '● Publié'])
      expect(all, `${surface} ${t}`).toContain(t)
    expect(await ui.find({ type: 'Svg' })).toBeFalsy()
    await ui.press({ key: 'nexus-bpmn-mode' })
    await ui.unmount()
  }
})

test('plus large que le panneau : < et > déplacent la vue, « Plus petit » resserre', async ($, on) => {
  machine(on)
  await start($)
  await run($, FILE)
  const ui = await $.ui.mount(PANE('terminal', 60))
  const span = async () => (await texts(ui)).find(t => t.startsWith('Colonnes ')) ?? ''
  expect(await span()).toBe('Colonnes 1 à 60 sur 116 : < et > déplacent la vue.')
  await ui.press({ key: 'nexus-bpmn-right' })
  expect(await span()).toMatch(/^Colonnes 37 à 96 sur 116/)
  await ui.press({ key: 'nexus-bpmn-right' })
  expect(await span()).toMatch(/^Colonnes 57 à 116 sur 116/)
  await ui.press({ key: 'nexus-bpmn-left' })
  expect(await span()).toMatch(/^Colonnes 21 à 80 sur 116/)

  await ui.press({ key: 'nexus-bpmn-zoom' })
  const [, total] = /sur (\d+)/.exec(await span()) ?? []
  expect(Number(total)).toBeLessThan(116)
  expect(await span()).toMatch(/^Colonnes 1 à 60 /)
  await ui.unmount()
})

test('une modification par Claude est redessinée ; une version illisible garde la précédente', async ($, on) => {
  const { write } = machine(on)
  await start($)
  await run($, FILE)

  write(FILE, REVUE.replace('name="Publier"', 'name="Diffuser"'))
  await $.tool.call({ tool: 'Edit', file_path: FILE, old_string: 'Publier', new_string: 'Diffuser' })
  let ui = await $.ui.mount(PANE('terminal'))
  expect((await texts(ui)).some(t => /│ +Diffuser +│/.test(t))).toBe(true)
  await ui.unmount()

  write(FILE, '<bpmn:definitions><bpmn:process')
  await $.tool.call({ tool: 'Write', file_path: FILE, content: '…' })
  ui = await $.ui.mount(PANE('terminal'))
  const all = await texts(ui)
  expect(all.some(t => /│ +Diffuser +│/.test(t))).toBe(true)
  expect(all.some(t => /^La dernière version ne se lit pas \(XML illisible : .*\) : aperçu de la précédente\.$/.test(t))).toBe(true)
  await ui.unmount()
})

test('sans mise en page dans le fichier, le schéma est disposé par l’aperçu', async ($, on) => {
  machine(on, { [FILE]: BARE })
  await start($)
  await run($, FILE)
  const ui = await $.ui.mount(PANE('terminal'))
  const all = await texts(ui)
  expect(all).toContain('Le fichier ne dit pas où placer les éléments : disposition calculée.')
  expect(all.some(t => /\(○\)─+▶│ +plan +├/.test(t))).toBe(true)
  expect(all.some(t => /─ Réviseur ─/.test(t))).toBe(true)
  await ui.unmount()
})

test('un .bpmn lu par Claude est proposé au-dessus du prompt', async ($, on) => {
  const { did } = machine(on)
  await start($)
  let band = await $.ui.mount(ABOVE)
  expect(await band.find({ type: 'Button', key: 'nexus-bpmn-open' })).toBeFalsy()
  await band.unmount()

  await $.tool.call({ tool: 'Read', file_path: `${HOME}/Projet/notes.md` })
  await $.tool.call({ tool: 'Read', file_path: FILE })
  band = await $.ui.mount(ABOVE)
  expect(await band.find({ type: 'Text', text: 'revue.bpmn' })).toBeTruthy()
  await band.press({ key: 'nexus-bpmn-later' })
  expect(await band.find({ type: 'Button', key: 'nexus-bpmn-open' })).toBeFalsy()
  await band.unmount()

  await $.tool.call({ tool: 'Read', file_path: FILE })
  band = await $.ui.mount(ABOVE)
  await band.press({ key: 'nexus-bpmn-open' })
  expect(did.opens.at(-1)).toMatchObject({ id: docId(FILE), title: 'revue.bpmn' })
  expect(await band.find({ type: 'Button', key: 'nexus-bpmn-open' })).toBeFalsy()
  await band.unmount()

  // Open, its tab follows the file instead of offering it again.
  await $.tool.call({ tool: 'Read', file_path: FILE })
  band = await $.ui.mount(ABOVE)
  expect(await band.find({ type: 'Button', key: 'nexus-bpmn-open' })).toBeFalsy()
  await band.unmount()
})

test('dans le bandeau, un .bpmn pressé s’ouvre dans son onglet ; « Citer » le met dans la question', async ($, on) => {
  const { did } = machine(on)
  await start($)
  const space = await $.ui.mount(wide(200))
  await space.press({ key: `f:${tag(SHARED_FILE)}` })
  expect(did.opens.at(-1)).toMatchObject({ id: docId(SHARED_FILE), title: 'revue.bpmn', focus: true })
  expect(did.fills).toEqual([])
  // The Dashboard draws no diagram.
  expect(await space.find({ type: 'Box', key: 'nexus-doc' })).toBeFalsy()
  await space.unmount()

  const ui = await $.ui.mount(PANE('terminal', 160, SHARED_FILE))
  expect(await ui.find({ type: 'Text', text: /◇ revue\.bpmn/ })).toBeTruthy()
  await ui.press({ key: 'nexus-doc-cite' })
  expect(did.fills).toEqual([`@"${SHARED_FILE}" `])
  await ui.unmount()
})

const latin1 = (s: string) => Uint8Array.from([...s].map(c => c.charCodeAt(0)))
const hasText = async (ui: Parameters<typeof texts>[0], re: RegExp) => (await texts(ui)).some(t => re.test(t))

test('Markdown, texte et code s’ouvrent dans leur onglet, tels quels', async ($, on) => {
  const NOTES = `${HOME}/Projet/notes.md`
  const CSV = `${HOME}/Projet/pièces.csv`
  const README = `${HOME}/Projet/LISEZMOI`
  // Excel's « CSV (séparateur : point-virgule) » in France: Windows-1252, CRLF.
  machine(on, { [NOTES]: '# Revue\n\n- point **un**\n', [CSV]: latin1('Pièce;Quantité\r\nVis;12\r\n'), [README]: 'Lire d’abord.\n' })
  await start($)
  expect((await run($, NOTES)).text).toBe('Aperçu de notes.md ouvert dans son onglet.')
  let ui = await $.ui.mount(PANE('terminal', 160, NOTES))
  expect((await ui.find({ type: 'Markdown' }))?.props.text).toBe('# Revue\n\n- point **un**\n')
  expect(await hasText(ui, /^Markdown · 3 lignes · \d+ o · modifié le /)).toBe(true)
  await ui.unmount()

  await run($, CSV)
  ui = await $.ui.mount(PANE('terminal', 160, CSV))
  const code = await ui.find({ type: 'Code' })
  expect(code?.props.source).toBe('Pièce;Quantité\nVis;12\n')
  expect(code?.props.path).toBe('pièces.csv')
  expect(await hasText(ui, /^Tableau CSV · 2 lignes/)).toBe(true)
  await ui.unmount()

  // No extension: read, and text.
  await run($, README)
  ui = await $.ui.mount(PANE('desktop', 160, README))
  expect((await ui.find({ type: 'Code' }))?.props.source).toBe('Lire d’abord.\n')
  expect(await hasText(ui, /^Texte · 1 ligne/)).toBe(true)
  await ui.unmount()
})

test('Word, PDF, binaire : une fiche, « Ouvrir » dans son application, « Citer » dans la question', async ($, on) => {
  const PLAN = `${SHARE}/Plan.docx`
  const BIN = `${HOME}/Projet/mesures.bin`
  const { did } = machine(on, { [PLAN]: Uint8Array.from([0x50, 0x4b, 3, 4, 0, 0, 1, 2]), [BIN]: Uint8Array.from([1, 0, 2, 0, 3]) })
  await start($)
  expect((await run($, PLAN)).text).toBe('Aperçu de Plan.docx ouvert dans son onglet.')
  let ui = await $.ui.mount(PANE('terminal', 160, PLAN))
  expect(await ui.find({ type: 'Text', text: /▣ Plan\.docx/ })).toBeTruthy()
  expect(await hasText(ui, /^Document Word · 8 o · modifié le /)).toBe(true)
  expect(await texts(ui)).toContain(`Dossier : ${SHARE}`)
  await ui.press({ key: 'nexus-doc-open' })
  expect(did.runs.at(-1)).toEqual(['open', PLAN])
  await ui.press({ key: 'nexus-doc-cite' })
  expect(did.fills).toEqual([`@"${PLAN}" `])
  await ui.unmount()

  // A name nothing knows: read, and bytes.
  await run($, BIN)
  ui = await $.ui.mount(PANE('terminal', 160, BIN))
  expect(await hasText(ui, /^Fichier \.bin · 5 o/)).toBe(true)
  expect(await ui.find({ type: 'Code' })).toBeFalsy()
  await ui.unmount()
})

test('une image PNG s’affiche à la largeur de l’onglet', async ($, on) => {
  const LOGO = `${HOME}/Projet/logo.png`
  // 800 × 400 pixels, as its IHDR says.
  const png = new Uint8Array(64)
  png.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 0x20, 0, 0, 1, 0x90])
  machine(on, { [LOGO]: png })
  await start($)
  await run($, LOGO)
  const ui = await $.ui.mount(PANE('desktop', 160, LOGO))
  const img = await ui.find({ type: 'Image' })
  expect(img?.props.source).toEqual({ png: toBase64(png) })
  expect(img?.props.rows).toBe(Math.round(Number(img?.props.columns) / 4))
  expect(await hasText(ui, /^Image PNG · 800 × 400 px · 64 o/)).toBe(true)
  await ui.unmount()
})
