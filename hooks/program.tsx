import type { Hook, RenderInput } from 'claude-code'

import type { Catalog, Entry, Source, Workspace } from '../types'

// « Vue programme » at the top of « Dashboard »: the plan the workspace holds (dates, jalons, WP, livrables),
// read against today's date. What the workspace does not hold yet (météo, avancement réel, statut des
// livrables) is shown as « à renseigner », never made up.
type Api = Parameters<Hook<'session.start'>>[0]

// Tinted fills over whatever lies behind: readable in light and dark alike. Text takes the theme's own colors.
export const BLUE = '#3b82f6'
const GREEN = '#22c55e'
const GREY = '#7c8794'
const FONT = 'Segoe UI, system-ui, sans-serif'
export type Tone = 'accent' | 'success' | 'warning' | 'danger' | 'neutral'
export const TONES: Record<Tone, { text: string; tint: string; line: string }> = {
  accent: { text: 'suggestion', tint: '#3b82f61f', line: '#3b82f647' },
  success: { text: 'success', tint: '#22c55e1f', line: '#22c55e47' },
  warning: { text: 'warning', tint: '#f59e0b24', line: '#f59e0b52' },
  danger: { text: 'error', tint: '#ef44441a', line: '#ef444452' },
  neutral: { text: 'subtle', tint: '#8080801a', line: '#80808033' },
}

const DAY = 86_400_000
const ISO = /^\d{4}-\d{2}-\d{2}$/
const MONTHS = ['janv.', 'févr.', 'mars', 'avr.', 'mai', 'juin', 'juil.', 'août', 'sept.', 'oct.', 'nov.', 'déc.']
// Where a field lives on the space, by the catalog's block.
const AREA: Record<string, string> = { project: 'Projet', delivery: 'Plan projet', context: 'Contexte', team: 'Équipe' }

export const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? 's' : ''}`
export const xml = (s: string) => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)
export const frDate = (s: unknown) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s ?? ''))
  return m ? `${m[3]}/${m[2]}/${m[1]}` : String(s ?? '')
}
const pad = (n: number) => String(n).padStart(2, '0')
/** A plan date (UTC midnight) as dd/mm/yyyy. */
const dayOf = (t: number) => {
  const d = new Date(t)
  return `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`
}
const at = (s: unknown) => (ISO.test(String(s ?? '')) ? Date.parse(String(s)) : NaN)
const clamp01 = (x: number) => Math.max(0, Math.min(1, x))
const str = (v: unknown) => (v == null ? '' : String(v))
const items = (f?: Entry) => (Array.isArray(f?.value) ? f.value : [])
/** Whole days from `now` to `t`, rounded up: 0 the same day, negative once past. */
export const daysTo = (t: number, now: number) => Math.ceil((t - now) / DAY)

/** « J1 — Fin du cadrage » → code J1, name « Fin du cadrage ». A label without a code keeps it whole. */
export function splitLabel(label: string) {
  const m = /^\s*([A-Z]{1,3}\d+[a-z]?)\s*[—–-]\s*(.+)$/.exec(label)
  return m ? { code: m[1]!, name: m[2]!.trim() } : { code: '', name: label.trim() }
}

export type Milestone = { code: string; name: string; t: number; passed: boolean; source?: Source }
export type Due = { label: string; wp: string; due: string; t: number; source?: Source }
export type WpPlan = { code: string; label: string; count: number; end: number; endCode: string; planned: number }
export type Plan = {
  start: number
  end: number
  now: number
  /** Share of the calendar gone by, 0 to 100: the « prévu » of a plan that holds no weights. */
  planned: number
  /** 0 before the start, then 1 to `weeks`. */
  week: number
  weeks: number
  milestones: Milestone[]
  next: Milestone | null
  deliverables: Due[]
  wps: WpPlan[]
}

/** The plan read against `now`, or null while the workspace knows neither the dates nor two jalons. */
export function planOf(ws: Workspace, now: number): Plan | null {
  const F = ws.fields
  const milestones = items(F.milestones)
    .map(m => ({ ...splitLabel(str(m.label)), t: at(m.date), passed: false, source: m.source }))
    .filter(m => Number.isFinite(m.t))
    .sort((a, b) => a.t - b.t)
  const s0 = at(F.startDate?.value)
  const e0 = at(F.endDate?.value)
  const start = Number.isFinite(s0) ? s0 : (milestones[0]?.t ?? NaN)
  const end = Number.isFinite(e0) ? e0 : (milestones.at(-1)?.t ?? NaN)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null
  for (const m of milestones) m.passed = m.t <= now
  const byCode = new Map(milestones.filter(m => m.code).map(m => [m.code, m.t]))
  const deliverables = items(F.deliverables)
    .map(d => ({ label: str(d.label), wp: str(d.wp), due: str(d.due), t: byCode.get(str(d.due)) ?? at(d.due), source: d.source }))
    .sort((a, b) => (Number.isFinite(a.t) ? a.t : Infinity) - (Number.isFinite(b.t) ? b.t : Infinity))
  const share = (until: number) => Math.round(clamp01((now - start) / (until - start)) * 100)
  // A WP has no dates of its own: it is due when its last deliverable is, else at the end of the programme.
  const wps = items(F.workPackages).map(w => {
    const code = str(w.code)
    const mine = deliverables.filter(d => d.wp === code)
    const last = mine.filter(d => Number.isFinite(d.t) && d.t > start).at(-1)
    const until = last?.t ?? end
    return { code, label: str(w.label), count: mine.length, end: until, endCode: last?.due ?? '', planned: share(until) }
  })
  const weeks = Math.max(1, Math.ceil((end - start) / (7 * DAY)))
  const week = now < start ? 0 : Math.min(weeks, Math.floor((now - start) / (7 * DAY)) + 1)
  return {
    start, end, now, planned: share(end), week, weeks, milestones,
    next: milestones.find(m => !m.passed) ?? null, deliverables, wps,
  }
}

export type Point = { tone: Tone; text: string; area: string }

/** What deserves a look, most pressing first: contradictions, passed deadlines, the next jalon, open questions. */
export function attentionOf(ws: Workspace, catalog: Catalog, plan: Plan | null): Point[] {
  const def = (key: string) => catalog.fields.find(f => f.key === key)
  const label = (key: string) => def(key)?.label ?? key
  const area = (key: string) => AREA[def(key)?.block ?? ''] ?? 'Espace'
  const fields = Object.entries(ws.fields)
  const out: Point[] = []
  for (const [k, f] of fields)
    if (f.status === 'disagreement') out.push({ tone: 'danger', text: `${label(k)} : les documents se contredisent`, area: area(k) })
  if (plan) {
    for (const d of plan.deliverables)
      if (Number.isFinite(d.t) && d.t <= plan.now)
        out.push({ tone: 'warning', text: `« ${d.label} » : échéance ${d.due} du ${dayOf(d.t)} passée, statut à renseigner`, area: 'Livrables' })
    const n = plan.next
    const j = n ? daysTo(n.t, plan.now) : Infinity
    if (n && j <= 21)
      out.push({ tone: 'accent', text: `${n.code || 'Jalon'} ${j <= 0 ? "aujourd'hui" : `dans ${plural(j, 'jour')}`} : ${n.name}`, area: 'Jalons' })
  }
  for (const [k, f] of fields) if (f.status === 'to_confirm') out.push({ tone: 'warning', text: `${label(k)} à confirmer`, area: area(k) })
  const proposed = ws.team.proposed.length
  if (proposed)
    out.push({ tone: 'neutral', text: `${plural(proposed, 'personne')} proposée${proposed > 1 ? 's' : ''}, en attente de ton accord`, area: 'Équipe' })
  if (!ws.team.members.length) out.push({ tone: 'neutral', text: "Aucun membre dans l'équipe pour l'instant", area: 'Équipe' })
  return out
}

// ---------------------------------------------------------------- drawings (desktop)

/** Ring of a percentage, with a word under the figure. */
export function percentSvg(pct: number, caption: string): string {
  const r = 34, c = 2 * Math.PI * r, part = clamp01(pct / 100)
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 88 88" width="88" height="88" font-family="${FONT}">` +
    `<circle cx="44" cy="44" r="${r}" fill="none" stroke="${GREY}40" stroke-width="7"/>` +
    `<circle cx="44" cy="44" r="${r}" fill="none" stroke="${BLUE}" stroke-width="7" stroke-linecap="round" ` +
    `stroke-dasharray="${(c * part).toFixed(1)} ${c.toFixed(1)}" transform="rotate(-90 44 44)"/>` +
    `<text x="44" y="47" text-anchor="middle" font-size="18" font-weight="700" fill="${BLUE}">${Math.round(pct)} %</text>` +
    `<text x="44" y="61" text-anchor="middle" font-size="9.5" fill="${GREY}">${xml(caption)}</text></svg>`
}

const dotColor = (m: Milestone, plan: Plan) => (m.passed ? GREEN : m === plan.next ? BLUE : GREY)

/** The jalons as gates on a line: passed in green, the next one ringed in blue, the rest grey. */
export function gatesSvg(plan: Plan): string | null {
  const ms = plan.milestones
  if (ms.length < 2) return null
  const W = 260, P = 18
  const x = (i: number) => P + (i * (W - 2 * P)) / (ms.length - 1)
  const lastPassed = ms.filter(m => m.passed).length - 1
  const dots = ms.map((m, i) => {
    const cx = x(i).toFixed(1)
    const tip = `<title>${xml(dayOf(m.t))} — ${xml([m.code, m.name].filter(Boolean).join(' · '))}</title>`
    const dot = m.passed
      ? `<circle cx="${cx}" cy="18" r="6" fill="${GREEN}"/>`
      : m === plan.next
        ? `<circle cx="${cx}" cy="18" r="6.5" fill="${BLUE}2e" stroke="${BLUE}" stroke-width="2.5"/>`
        : `<circle cx="${cx}" cy="18" r="5.5" fill="none" stroke="${GREY}" stroke-width="1.5"/>`
    const weight = m === plan.next ? ' font-weight="700"' : ''
    return `<g>${tip}${dot}<text x="${cx}" y="44" text-anchor="middle" font-size="11"${weight} fill="${dotColor(m, plan)}">` +
      `${xml(m.code || String(i + 1))}</text></g>`
  })
  const done = lastPassed > 0 ? `<line x1="${x(0)}" y1="18" x2="${x(lastPassed).toFixed(1)}" y2="18" stroke="${GREEN}" stroke-width="2"/>` : ''
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} 52" width="${W}" height="52" font-family="${FONT}">` +
    `<line x1="${x(0)}" y1="18" x2="${x(ms.length - 1)}" y2="18" stroke="${GREY}59" stroke-width="2"/>${done}${dots.join('')}</svg>`
}

/** The « prévu » line over the calendar, the jalons on its foot, and today's mark. */
export function curveSvg(plan: Plan): string {
  const W = 640, H = 260, L = 44, R = 20, T = 30, B = 44
  const { start, end, now } = plan
  const x = (t: number) => L + ((t - start) / (end - start)) * (W - L - R)
  const y = (p: number) => T + (1 - p / 100) * (H - T - B)
  const parts: string[] = []
  for (const p of [0, 25, 50, 75, 100]) {
    parts.push(`<line x1="${L}" y1="${y(p)}" x2="${W - R}" y2="${y(p)}" stroke="${GREY}33"/>`)
    parts.push(`<text x="${L - 8}" y="${y(p) + 4}" text-anchor="end" font-size="10.5" fill="${GREY}">${p} %</text>`)
  }
  const months: number[] = []
  const d = new Date(start)
  for (let t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); t < end; ) {
    months.push(t)
    const n = new Date(t)
    t = Date.UTC(n.getUTCFullYear(), n.getUTCMonth() + 1, 1)
  }
  const step = months.length > 12 ? 2 : 1
  months.forEach((t, i) => {
    const mx = x(t).toFixed(1)
    parts.push(`<line x1="${mx}" y1="${y(0)}" x2="${mx}" y2="${y(0) + 4}" stroke="${GREY}80"/>`)
    if (i % step === 0)
      parts.push(`<text x="${mx}" y="${H - B + 20}" text-anchor="middle" font-size="10.5" fill="${GREY}">${MONTHS[new Date(t).getUTCMonth()]}</text>`)
  })
  parts.push(`<line x1="${x(start)}" y1="${y(0)}" x2="${x(end)}" y2="${y(100)}" stroke="${GREY}" stroke-width="2" stroke-dasharray="6 5"/>`)
  for (const m of plan.milestones) {
    if (m.t < start || m.t > end) continue
    const cx = x(m.t), cy = y(0)
    parts.push(
      `<g><title>${xml(dayOf(m.t))} — ${xml([m.code, m.name].filter(Boolean).join(' · '))}</title>` +
        `<polygon points="${cx},${cy - 6} ${cx + 6},${cy} ${cx},${cy + 6} ${cx - 6},${cy}" fill="${dotColor(m, plan)}"/></g>`,
    )
  }
  if (now >= start && now <= end) {
    const nx = x(now), ny = y(plan.planned)
    const left = nx > W / 2
    parts.push(`<line x1="${nx}" y1="${T - 8}" x2="${nx}" y2="${y(0)}" stroke="${GREY}" stroke-dasharray="3 3"/>`)
    parts.push(`<text x="${nx}" y="${T - 12}" text-anchor="middle" font-size="11" font-weight="600" fill="${GREY}">Aujourd'hui</text>`)
    parts.push(`<circle cx="${nx}" cy="${ny}" r="5" fill="${BLUE}"/>`)
    parts.push(
      `<text x="${left ? nx - 10 : nx + 10}" y="${ny - 8}" text-anchor="${left ? 'end' : 'start'}" font-size="12" font-weight="600" fill="${BLUE}">` +
        `${plan.planned} % prévu</text>`,
    )
  } else {
    const before = now < start
    parts.push(
      `<text x="${before ? L + 8 : W - R - 8}" y="${T + 4}" text-anchor="${before ? 'start' : 'end'}" font-size="11.5" font-weight="600" fill="${BLUE}">` +
        `${before ? `Lancement le ${xml(dayOf(start))} · dans ${plural(daysTo(start, now), 'jour')}` : 'Programme terminé au calendrier'}</text>`,
    )
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" font-family="${FONT}">${parts.join('')}</svg>`
}

// ---------------------------------------------------------------- the section

export type Kit = {
  tty: boolean
  cols: number
  chip: (text: string, tone: Tone) => JSX.Element
  card: (title: string, meta: JSX.Element | null, children: JSX.Element[]) => JSX.Element
}

const todayText = (now: number) => {
  const d = new Date(now)
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()}`
}

export function timingText(plan: Plan): string {
  const today = todayText(plan.now)
  if (plan.week === 0) return `Avant le lancement · J-${daysTo(plan.start, plan.now)} · au ${today}`
  if (plan.now > plan.end) return `Programme terminé le ${dayOf(plan.end)} · au ${today}`
  return `Semaine ${plan.week} sur ${plan.weeks} · au ${today}`
}

const nextText = (m: Milestone, now: number) => {
  const j = daysTo(m.t, now)
  return `${[m.code, m.name].filter(Boolean).join(' · ')} · ${dayOf(m.t)} · ${j <= 0 ? "aujourd'hui" : `J-${j}`}`
}

export async function drawProgram($: Api, e: RenderInput<'Pane'>, ws: Workspace, catalog: Catalog, kit: Kit): Promise<JSX.Element> {
  const el = $.ui.resolve(e)
  const { Box, Text, Progress } = el
  const Svg = 'Svg' in el ? el.Svg : null // the terminal draws no Svg
  const { tty, cols, chip, card } = kit
  const now = await $.clock.now()
  const plan = planOf(ws, now)
  const points = attentionOf(ws, catalog, plan)
  const F = ws.fields

  const shown = points.slice(0, 6)
  const attention = card('Points d’attention', chip(String(points.length), points.length ? 'warning' : 'success'), [
    ...(shown.length
      ? shown.map((p, i) => (
          <Box key={`a:${i}`} flexDirection="row" columnGap="sm" paddingY="xs" alignItems="flex-start">
            <Text color={TONES[p.tone].text}>●</Text>
            <Box flexGrow={1} flexShrink={1}>
              <Text>{p.text}</Text>
            </Box>
            <Text dimColor size="footnote">{p.area}</Text>
          </Box>
        ))
      : [<Text key="a:none" dimColor italic>Rien à signaler.</Text>]),
    ...(points.length > shown.length
      ? [<Text key="a:more" dimColor size="footnote">et {plural(points.length - shown.length, 'autre point')} dans le cadrage ci-dessous</Text>]
      : []),
  ])

  const facts = [
    F.phase?.value != null ? `Phase : ${str(F.phase.value)}` : null,
    F.method?.value != null ? `Méthode : ${str(F.method.value)}` : null,
    typeof F.cadence?.value === 'string' ? `Cadence : ${F.cadence.value}` : null,
    plan ? `Du ${dayOf(plan.start)} au ${dayOf(plan.end)}` : null,
  ].filter((s): s is string => !!s)
  const intro = (
    <Box key="p:intro" flexDirection="column" gap="xs">
      {facts.map((f, i) => (
        <Text key={`p:f${i}`} dimColor size="footnote">{f}</Text>
      ))}
      {plan && <Text weight="semibold">◷ {timingText(plan)}</Text>}
    </Box>
  )

  if (!plan) {
    return (
      <Box flexDirection="column" gap="md">
        {card('Vue programme', null, [
          intro,
          <Text key="p:none" dimColor italic>
            Les dates du programme ne sont pas encore connues : la vue se remplira dès que l'espace aura une date de début et de
            fin, ou ses jalons.
          </Text>,
        ])}
        {attention}
      </Box>
    )
  }

  const passed = plan.milestones.filter(m => m.passed).length
  const late = plan.deliverables.filter(d => Number.isFinite(d.t) && d.t <= now)
  const coming = plan.deliverables.find(d => Number.isFinite(d.t) && d.t > now)
  const nDel = plan.deliverables.length

  const wpRows = plan.wps.map(w => (
    <Box key={`w:${w.code}`} flexDirection={cols >= (tty ? 60 : 50) ? 'row' : 'column'} columnGap="md" paddingY="xs" alignItems={tty ? undefined : 'center'}>
      <Box flexDirection="column" width={cols >= (tty ? 60 : 50) ? '45%' : undefined} flexShrink={0}>
        <Text weight="semibold" wrap="truncate-end">{w.code} · {w.label}</Text>
        <Text dimColor size="footnote">
          {plural(w.count, 'livrable')}
          {w.endCode ? ` · fin visée ${w.endCode}, ${dayOf(w.end)}` : ''}
        </Text>
      </Box>
      <Box flexGrow={1} flexShrink={1}>
        <Progress label={`${w.code} prévu à date`} value={w.planned} max={100} valueText={`prévu ${w.planned} %`} color={TONES.accent.text} />
      </Box>
    </Box>
  ))

  const echeances = card('Échéances des livrables', chip(String(nDel), 'neutral'), nDel
    ? plan.deliverables.map((d, i) => {
        const j = Number.isFinite(d.t) ? daysTo(d.t, now) : null
        return (
          <Box key={`e:${i}`} flexDirection="row" columnGap="sm" paddingY="xs" alignItems="center">
            <Box flexDirection="column" flexGrow={1} flexShrink={1}>
              <Text weight="semibold">{d.label}</Text>
              <Text dimColor size="footnote">
                {[d.wp, d.due, j !== null ? dayOf(d.t) : null].filter(Boolean).join(' · ')}
              </Text>
            </Box>
            {j === null ? null : j <= 0 ? chip('Échéance passée', 'warning') : j <= 30 ? chip(`J-${j}`, 'accent') : null}
          </Box>
        )
      })
    : [<Text key="e:none" dimColor italic>Aucun livrable dans le plan.</Text>])

  if (tty) {
    // Terminal: one card of figures, then the WP bars, the points and the deadlines; no drawings.
    const fact = (label: string, value: JSX.Element) => (
      <Box key={`k:${label}`} flexDirection="row" columnGap="sm">
        <Box width={11} flexShrink={0}>
          <Text dimColor>{label}</Text>
        </Box>
        <Box flexGrow={1} flexShrink={1}>{value}</Box>
      </Box>
    )
    return (
      <Box flexDirection="column" gap="md">
        {card('Vue programme', null, [
          intro,
          fact('Météo', <Text dimColor italic>à renseigner</Text>),
          fact('Avancement', <Progress label="Prévu à date" value={plan.planned} max={100} valueText={`${plan.planned} % prévu · réel à renseigner`} color={TONES.accent.text} />),
          fact('Livrables', <Text>{plural(nDel, 'prévu')}{late.length ? ` · ${late.length} échu${late.length > 1 ? 's' : ''}` : ''}{coming ? ` · prochain : ${coming.label} (${coming.due})` : ''}</Text>),
          fact('Jalons', <Text>{passed} / {plan.milestones.length} passés{plan.next ? ` · prochain : ${nextText(plan.next, now)}` : ''}</Text>),
        ])}
        {wpRows.length ? card('Work packages', <Text dimColor>prévu à date</Text>, wpRows) : null}
        {attention}
        {echeances}
      </Box>
    )
  }

  // Desktop: four figure cards in a row (two by two when narrow), the curve with the WP, the points beside it.
  const kpiWidth = cols >= 100 ? '23%' : cols >= 56 ? '47%' : '100%'
  const kpi = (key: string, title: string, children: JSX.Element[]) => (
    <Box key={key} flexDirection="column" gap="xs" width={kpiWidth} flexGrow={1} paddingX="md" paddingY="sm" backgroundColor={TONES.neutral.tint} borderStyle="round" borderColor={TONES.neutral.line}>
      <Text dimColor size="footnote" weight="semibold">{title}</Text>
      {children}
    </Box>
  )
  const gates = gatesSvg(plan)
  const kpis = (
    <Box key="p:kpis" flexDirection="row" flexWrap="wrap" columnGap="sm" rowGap="sm">
      {kpi('k:meteo', 'Météo', [
        <Text key="m1" size="heading" weight="bold" color={TONES.neutral.text}>À renseigner</Text>,
        <Text key="m2" dimColor size="footnote">La météo hebdomadaire n'est pas encore suivie dans l'espace.</Text>,
      ])}
      {kpi('k:avancement', 'Avancement', [
        <Box key="a1" flexDirection="row" columnGap="md" alignItems="center">
          {Svg && <Svg source={percentSvg(plan.planned, 'prévu')} alt={`${plan.planned} % prévu à date`} width={88} height={88} />}
          <Box flexDirection="column" flexShrink={1} gap="xs">
            <Text>Prévu à date : <Text weight="bold">{plan.planned} %</Text></Text>
            <Text dimColor>Réel : à renseigner</Text>
            <Text dimColor size="footnote">{plan.week ? `Semaine ${plan.week} sur ${plan.weeks}` : `Lancement dans ${plural(daysTo(plan.start, now), 'jour')}`}</Text>
          </Box>
        </Box>,
      ])}
      {kpi('k:livrables', 'Livrables', [
        <Text key="l1" size="title" weight="bold">{nDel} <Text dimColor size="footnote">{nDel > 1 ? 'prévus' : 'prévu'}</Text></Text>,
        <Progress key="l2" label="Livrables à échéance passée" value={late.length} max={nDel || 1} valueText={`${late.length} échu${late.length > 1 ? 's' : ''} sur ${nDel}`} color={TONES.warning.text} />,
        <Text key="l3" dimColor size="footnote">
          {coming ? `Prochain : ${coming.label} · ${coming.due} · ${dayOf(coming.t)}` : 'Aucune échéance à venir'}
        </Text>,
        <Text key="l4" dimColor size="footnote">Statut de livraison : à renseigner</Text>,
      ])}
      {kpi('k:jalons', 'Jalons', [
        <Text key="j1" size="title" weight="bold">{passed} / {plan.milestones.length} <Text dimColor size="footnote">passés</Text></Text>,
        ...(gates && Svg ? [<Svg key="j2" source={gates} alt={`${passed} jalons passés sur ${plan.milestones.length}`} isInteractive />] : []),
        <Text key="j3" dimColor size="footnote">{plan.next ? `Prochain : ${nextText(plan.next, now)}` : 'Tous les jalons sont passés'}</Text>,
      ])}
    </Box>
  )
  const curve = card('Avancement · prévu', <Text dimColor size="footnote">- - prévu · ◆ jalons · réel à renseigner</Text>, [
    ...(Svg ? [<Svg key="c:svg" source={curveSvg(plan)} alt={`Avancement prévu au prorata du calendrier : ${plan.planned} % à date`} isInteractive />] : []),
    <Text key="c:note" dimColor size="caption">Le prévu suit le calendrier, du lancement à la clôture ; un WP finit avec son dernier livrable.</Text>,
    ...wpRows,
  ])
  const sideBySide = cols >= 100
  return (
    <Box flexDirection="column" gap="md">
      {card('Vue programme', null, [intro])}
      {kpis}
      <Box flexDirection={sideBySide ? 'row' : 'column'} columnGap="md" rowGap="md" alignItems="flex-start">
        <Box flexDirection="column" width={sideBySide ? '62%' : undefined} flexGrow={sideBySide ? 2 : undefined} flexShrink={1}>
          {curve}
        </Box>
        <Box flexDirection="column" width={sideBySide ? '36%' : undefined} flexGrow={sideBySide ? 1 : undefined} flexShrink={1}>
          {attention}
        </Box>
      </Box>
      {echeances}
    </Box>
  )
}
