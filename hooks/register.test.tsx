import { expect, test } from 'claude-code/testing'

// Fictitious workspace, in the format nexus/store.py writes, one field per status.
const SOW = 'inbox/SOW_Aerolis_Falcon_signe.md'
const ARCHI = 'inbox/Aerolis_Architecture_SI_cible.md'
const src = (file: string, loc: string, quote: string) => ({ file, loc, quote })
const entry = (over: Record<string, unknown>) => ({
  value: null, sources: [], status: 'to_confirm', confidence: 0, suggestion: null,
  alternatives: [], default: null, note: null, by: 'agent', updatedAt: '2026-12-09T10:00:00+00:00', ...over,
})

const CATALOG = {
  total: 5,
  modules: [{ id: 'contract', label: 'Contrat et handover' }],
  fields: [
    { key: 'name', label: "Nom de l'espace", block: 'project', module: 'contract' },
    { key: 'client', label: 'Client', block: 'project', module: 'contract' },
    { key: 'cadence', label: 'Cadence', block: 'delivery', module: 'plan' },
    { key: 'method', label: 'Méthode', block: 'delivery', module: 'plan' },
    { key: 'targetTools', label: 'Outils cibles', block: 'context', module: 'tools' },
  ],
}

const WORKSPACE = {
  schema: 'nexus.workspace/0.1', slug: 'aerolis-falcon', internal: false, updatedAt: '2026-12-09T10:00:00+00:00',
  documents: [
    { id: 'D1', file: SOW, kind: 'sow', origin: 'capgemini', signed: true, date: '2026-11-20', rank: 2 },
    { id: 'D2', file: ARCHI, kind: 'architecture', origin: 'client', signed: false, date: '2026-09-15', rank: null },
  ],
  fields: {
    name: entry({ value: 'Aerolis · Falcon', status: 'found', confidence: 1, sources: [src(SOW, '§1', 'Programme : Falcon')] }),
    client: entry({ value: 'Aerolis', status: 'found', confidence: 1, sources: [src(SOW, '§1', 'Client : Aerolis')] }),
    cadence: entry({ suggestion: { value: '3 semaines', sources: [src(SOW, '§5', 'sprints de trois semaines environ')] } }),
    method: entry({ value: 'Agile', status: 'user', by: 'user', sources: [src('saisie utilisateur', 'conversation', 'agile')] }),
    targetTools: entry({
      status: 'disagreement',
      value: [{ tool: 'Windchill', version: '12.1', source: src(SOW, '§4', 'Windchill 12.1') }],
      alternatives: [{ value: 'Windchill 13.0', source: src(ARCHI, '§3', 'Windchill 13.0 visé en 2027') }],
      default: 'Windchill 12.1, 13.0 notée en trajectoire',
    }),
  },
  team: { proposed: [{ name: 'Julie Martin', role: 'Chef de projet', source: src(SOW, '§8', 'Julie Martin') }], members: [] },
  validated: [],
  checklist: [{ id: 'contract', label: 'Contrat et handover', found: 2, toConfirm: 1, validated: false }],
  stats: { found: 4, total: 5, documents: 2 },
  history: [{ id: 1 }],
}

const FILES: Record<string, string> = {
  'workspaces/current.json': JSON.stringify({ slug: 'aerolis-falcon' }),
  'workspaces/aerolis-falcon/workspace.json': JSON.stringify(WORKSPACE),
  'nexus/fields.json': JSON.stringify(CATALOG),
}

const PANE = {
  plugin: 'nexus-live',
  component: 'Pane',
  requestId: 'nexus-live',
  props: { title: 'Dashboard', isFocused: false, bodyColumns: 60, placement: 'dock', scroll: { offset: 0, bodyRows: 40 }, view: {} },
} as const

// The engine hands fs.read an absolute path, resolved against the session's folder.
const file = (path: string) => {
  const key = Object.keys(FILES).find(k => path.replace(/\\/g, '/').endsWith(k))
  if (!key) throw new Error('ENOENT')
  return key
}

const STORE_CALL = 'python nexus/store.py apply aerolis-falcon <<EOF\n{}\nEOF'

test('sans espace, le panneau attend /nexus-init', async ($, on) => {
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.exists', () => ({ value: false }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /^En attente de la création de l'espace…$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Lance \/nexus-init dans la conversation/ })).toBeTruthy()
    await ui.unmount()
  }
})

test('chaque statut est affiché, après un appel à nexus/store.py', async ($, on) => {
  on('fs.read', (_, e) => ({ value: FILES[file(e.path)]! }))
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    const has = async (text: RegExp, type = 'Text') => expect(await ui.find({ type, text }), `${surface} ${type} ${text}`).toBeTruthy()

    // En-tête
    await has(/^Aerolis · Falcon$/)
    await has(/Client : Aerolis · Programme : —/)
    await has(/4 informations trouvées sur 5 · 2 documents/)
    // found : valeur + badge de source, citation consultable
    await has(/^SOW · §1$/, 'Button')
    expect(await ui.find({ type: 'Text', text: /« Client : Aerolis »/ })).toBeFalsy()
    await ui.press({ key: 'client#0' })
    await has(/^« Client : Aerolis »$/)
    await has(/^inbox\/SOW_Aerolis_Falcon_signe\.md$/)
    await ui.press({ key: 'client#0' })
    expect(await ui.find({ type: 'Text', text: /« Client : Aerolis »/ })).toBeFalsy()
    // to_confirm avec suggestion
    await has(/^Suggestion :$/)
    await has(/^3 semaines$/)
    await has(/^SOW · §5$/, 'Button')
    await has(/^À confirmer$/)
    // user
    await has(/^Saisi par vous$/)
    // disagreement : valeurs, sources, proposition par défaut
    await has(/Windchill · 12\.1/)
    await has(/Désaccord entre documents/)
    await has(/Autre valeur : Windchill 13\.0/)
    await has(/^Architecture · §3$/, 'Button')
    await has(/Proposition par défaut : Windchill 12\.1, 13\.0 notée en trajectoire/)
    // Équipe, documents, checklist
    await has(/^En attente de ton accord$/)
    await has(/^Fait foi pour le contrat$/)
    await has(surface === 'terminal' ? /^2 infos$/ : /Nexus a trouvé 2 informations/)
    await has(/^À confirmer \(1\)$/)
    await ui.unmount()
  }
})

test('terminal : aucun aplat translucide, une seule source pour une liste qui en cite une', async ($, on) => {
  // Three tools from the same SOW section: the terminal cites it once, the desktop under each item.
  const tools = ['Windchill', 'CATIA V5', 'SAP ECC'].map(tool => ({ tool, source: src(SOW, '§4', tool) }))
  const ws = { ...WORKSPACE, fields: { ...WORKSPACE.fields, targetTools: entry({ value: tools, status: 'found', confidence: 1 }) } }
  const files: Record<string, string> = { ...FILES, 'workspaces/aerolis-falcon/workspace.json': JSON.stringify(ws) }
  on('fs.read', (_, e) => ({ value: files[file(e.path)]! }))
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  const term = await $.ui.mount({ ...PANE, surface: 'terminal', props: { ...PANE.props, bodyColumns: 80 } })
  const alpha = (await term.findAll({ type: 'Box' }))
    .map(b => (b.props as { backgroundColor?: unknown }).backgroundColor)
    .filter(c => typeof c === 'string' && /^#[0-9a-f]{8}$/i.test(c))
  expect(alpha).toEqual([])
  expect(await term.findAll({ type: 'Button', text: /^SOW · §4$/ })).toHaveLength(1)
  expect(await term.find({ type: 'Text', text: /^• CATIA V5$/ })).toBeTruthy()
  await term.unmount()

  const desk = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await desk.findAll({ type: 'Button', text: /^SOW · §4$/ })).toHaveLength(3)
  await desk.unmount()
})

test('« Mis à jour » marque un champ modifié depuis la lecture précédente', async ($, on) => {
  const files = { ...FILES }
  on('fs.read', (_, e) => ({ value: files[file(e.path)]! }))
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  const changed = structuredClone(WORKSPACE)
  changed.fields.client.updatedAt = '2026-12-09T10:05:00+00:00'
  files['workspaces/aerolis-falcon/workspace.json'] = JSON.stringify(changed)
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect((await ui.findAll({ type: 'Text', text: /^Mis à jour$/ })).length).toBe(1)
  await ui.unmount()
})

test('une écriture directe dans workspace.json est refusée', async ($, on) => {
  on('fs.read', () => {
    throw new Error('ENOENT')
  })
  on('fs.exists', () => ({ value: false }))
  on('tool.call', () => ({ result: {} }))
  const path = 'C:\\nexus-test\\nexus-init-mod\\workspaces\\aerolis-falcon\\workspace.json'

  const write = await $.tool.call({ tool: 'Write', file_path: path, content: '{}' })
  expect(write.deny).toMatch(/nexus\/store\.py/)
  const edit = await $.tool.call({ tool: 'Edit', file_path: path, old_string: 'a', new_string: 'b' })
  expect(edit.deny).toMatch(/Écriture directe refusée/)
  const bash = await $.tool.call({ tool: 'Bash', command: 'echo {} > workspaces/aerolis-falcon/workspace.json' })
  expect(bash.deny).toMatch(/Écriture directe refusée/)

  expect((await $.tool.call({ tool: 'Bash', command: 'cat workspaces/aerolis-falcon/workspace.json' })).deny).toBeUndefined()
  // Lire avec un script : un « > » de comparaison ou une redirection vers un autre fichier n'écrit pas l'espace.
  const ws = 'workspaces/aerolis-falcon/workspace.json'
  for (const command of [
    `python3 -c "import json; d=json.load(open('${ws}')); print(len(d['fields'])>3)"`,
    `head -n 5 ${ws} > /tmp/extrait.txt 2>&1`,
    `jq '.stats.found > 10' ${ws}`,
  ])
    expect((await $.tool.call({ tool: 'Bash', command })).deny, command).toBeUndefined()
  for (const command of [
    `python3 -c "open('${ws}', 'w').write('{}')"`,
    `jq . autre.json >> ${ws}`,
    `cat a.json 2> "${ws}"`,
    `sed -i 's/a/b/' ${ws}`,
  ])
    expect((await $.tool.call({ tool: 'Bash', command })).deny, command).toMatch(/Écriture directe refusée/)
  expect((await $.tool.call({ tool: 'Bash', command: STORE_CALL })).deny).toBeUndefined()
  expect((await $.tool.call({ tool: 'Write', file_path: 'C:\\nexus-test\\nexus-init-mod\\notes.md', content: 'x' })).deny).toBeUndefined()
})

// Le plan d'un espace : dates, jalons, WP et livrables, lus au 1er mars 2027 (semaine 8, après J1).
const PLANNED = {
  ...WORKSPACE,
  fields: {
    ...WORKSPACE.fields,
    startDate: entry({ value: '2027-01-11', status: 'found' }),
    endDate: entry({ value: '2027-12-17', status: 'found' }),
    milestones: entry({
      status: 'found',
      value: [
        { date: '2027-01-11', label: 'J0 — Lancement (kick-off)' },
        { date: '2027-02-26', label: 'J1 — Fin du cadrage, conception validée' },
        { date: '2027-05-28', label: 'J2 — Recette du pilote' },
        { date: '2027-10-04', label: 'J3 — Bascule en production' },
        { date: '2027-12-17', label: 'J4 — Clôture' },
      ],
    }),
    workPackages: entry({ status: 'found', value: [{ code: 'WP1', label: 'Cadrage et conception' }, { code: 'WP2', label: 'Configuration Windchill' }] }),
    deliverables: entry({
      status: 'found',
      value: [
        { label: 'Dossier de conception générale', wp: 'WP1', due: 'J1' },
        { label: 'PV de recette', wp: 'WP2', due: 'J3' },
      ],
    }),
  },
}
const MARCH_1 = Date.UTC(2027, 2, 1)

test('la vue programme lit le plan à la date du jour, sans inventer le réel', async ($, on) => {
  const files: Record<string, string> = { ...FILES, 'workspaces/aerolis-falcon/workspace.json': JSON.stringify(PLANNED) }
  on('fs.read', (_, e) => ({ value: files[file(e.path)]! }))
  on('clock.now', () => ({ value: MARCH_1 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface, props: { ...PANE.props, bodyColumns: 120 } })
    const has = async (text: RegExp, type = 'Text') => expect(await ui.find({ type, text }), `${surface} ${type} ${text}`).toBeTruthy()

    await has(/^◷ Semaine 8 sur 49 · au 01\/03\/2027$/)
    await has(/^Du 11\/01\/2027 au 17\/12\/2027$/)
    await has(/^Météo$/)
    await has(surface === 'terminal' ? /^à renseigner$/ : /^À renseigner$/)
    await has(surface === 'terminal' ? /^2 \/ 5 passés · prochain : J2 · Recette du pilote · 28\/05\/2027 · J-88$/ : /^Prochain : J2 · Recette du pilote · 28\/05\/2027 · J-88$/)
    // Le livrable de J1 est échu : signalé, sans dire qu'il est livré ou en retard.
    await has(/^« Dossier de conception générale » : échéance J1 du 26\/02\/2027 passée, statut à renseigner$/)
    await has(/^Échéance passée$/)
    await has(/^Cadence à confirmer$/)
    // Prévu au prorata du calendrier : 49 jours sur 340 ; WP1 finit à J1, WP2 à J3.
    await has(/prévu 100 %/)
    await has(/prévu 18 %/)
    if (surface === 'desktop') {
      await has(/^Prévu à date : 14 %$/)
      await has(/^Réel : à renseigner$/)
      expect((await ui.findAll({ type: 'Svg' })).length).toBeGreaterThanOrEqual(3)
    } else {
      await has(/14 % prévu · réel à renseigner/)
    }
    // Le cadrage reste en dessous.
    await has(/^CADRAGE DE L'ESPACE$/)
    await ui.unmount()
  }
})

test('sans dates, la vue programme attend le plan', async ($, on) => {
  on('fs.read', (_, e) => ({ value: FILES[file(e.path)]! }))
  on('clock.now', () => ({ value: MARCH_1 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /Les dates du programme ne sont pas encore connues/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Points d’attention$|Points d’attention/ })).toBeTruthy()
  await ui.unmount()
})

const BAND = {
  plugin: 'nexus-live',
  component: 'AbovePrompt',
  props: { hasSurvey: false, isCollapsed: false, isWorking: false, maxRows: 10, bodyColumns: 80, scroll: { offset: 0, bodyRows: 10 }, view: {} },
} as const

test('« Masquer » ferme le panneau, « Afficher l\'espace Nexus » le rouvre', async ($, on) => {
  const opened: string[] = []
  const closed: string[] = []
  on('fs.read', (_, e) => ({ value: FILES[file(e.path)]! }))
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  on('ui.open', (_, e) => {
    opened.push(e.id)
    return { value: { isPlaced: true } }
  })
  on('ui.close', (_, e) => {
    closed.push(e.id)
    return { value: undefined }
  })
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  for (const surface of ['terminal', 'desktop'] as const) {
    const band = async () => {
      const ui = await $.ui.mount({ ...BAND, surface })
      const button = await ui.find({ type: 'Button', text: "Afficher l'espace Nexus" })
      return { ui, button }
    }
    // Panneau ouvert : pas de bouton au-dessus de la saisie.
    let b = await band()
    expect(b.button).toBeFalsy()
    await b.ui.unmount()

    const pane = await $.ui.mount({ ...PANE, surface })
    await pane.press({ key: 'nexus-live-hide' })
    await pane.unmount()
    expect(closed.at(-1)).toBe('nexus-live')

    b = await band()
    expect(b.button).toBeTruthy()
    await b.ui.press({ key: 'nexus-live-show' })
    expect(opened.at(-1)).toBe('nexus-live')
    await b.ui.unmount()

    b = await band()
    expect(b.button).toBeFalsy()
    await b.ui.unmount()
  }
})

test("l'option « Dossier des espaces » lit un dossier partagé, avec le catalogue livré par le mod", { options: { workspacesDir: 'C:\\Users\\autre\\OneDrive - Exemple\\Nexus-partage\\workspaces\\' } }, async ($, on) => {
  const seen: string[] = []
  on('fs.read', (_, e) => {
    const path = e.path.replace(/\\/g, '/')
    seen.push(path)
    if (path.endsWith('/nexus/fields.json')) throw new Error('ENOENT') // hors du projet
    if (path.endsWith('nexus-live/fields.json')) return { value: FILES['nexus/fields.json']! }
    if (!path.includes('Nexus-partage/workspaces/')) throw new Error('ENOENT')
    return { value: FILES[file(path)]! }
  })
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  expect(seen.some(p => p.endsWith('Nexus-partage/workspaces/current.json'))).toBe(true)
  const ui = await $.ui.mount({ ...PANE, surface: 'desktop' })
  expect(await ui.find({ type: 'Text', text: /^Aerolis · Falcon$/ })).toBeTruthy()
  expect(await ui.find({ type: 'Text', text: /^Cadence$/ })).toBeTruthy()
  await ui.unmount()
})

test('« Fichiers partagés » liste les fichiers du dossier de l\'espace, sans les fichiers temporaires', async ($, on) => {
  const listed: string[] = []
  on('fs.read', (_, e) => ({ value: FILES[file(e.path)]! }))
  on('fs.list', (_, e) => {
    listed.push(e.path.replace(/\\/g, '/'))
    return {
      value: [
        { name: 'Planning_Aerolis_Falcon.xlsx', kind: 'file', size: 6870, mtimeMs: Date.UTC(2026, 11, 9, 10, 0), isLink: false },
        { name: '~$Planning_Aerolis_Falcon.xlsx', kind: 'file', size: 165, mtimeMs: 0, isLink: false },
        { name: 'archives', kind: 'dir', size: 0, mtimeMs: 0, isLink: false },
      ],
    }
  })
  on('clock.now', () => ({ value: 1_000 }))
  on('tool.call', () => ({ result: {} }))
  await $.tool.call({ tool: 'Bash', command: STORE_CALL })

  expect(listed.some(p => p.endsWith('workspaces/aerolis-falcon/fichiers'))).toBe(true)
  for (const surface of ['terminal', 'desktop'] as const) {
    const ui = await $.ui.mount({ ...PANE, surface })
    expect(await ui.find({ type: 'Text', text: /^Planning_Aerolis_Falcon\.xlsx$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /^XLSX$/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /Mis à jour le .* · 7 Ko/ })).toBeTruthy()
    expect(await ui.find({ type: 'Text', text: /~\$Planning/ })).toBeFalsy()
    expect(await ui.find({ type: 'Text', text: /archives/ })).toBeFalsy()
    await ui.unmount()
  }
})
