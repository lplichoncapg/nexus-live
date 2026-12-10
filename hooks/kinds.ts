import type { DocKind } from '../types'

// What a file's tab shows, by its name: a BPMN diagram, markdown, text or code, a PNG picture, or (Office,
// PDF, CAD, archives…) a card to open it in its own app. A name the lists below do not know is read: text
// if it reads as text, a card if not.

export const BPMN_EXT = /\.(bpmn2?|bpmn20\.xml)$/i
export const isBpmn = (path: string) => BPMN_EXT.test(path)

const MARKDOWN = new Set(['md', 'markdown', 'mdx'])

/** Text a tab shows as code, with the name it goes by. */
const TEXT: Record<string, string> = {
  txt: 'Texte', text: 'Texte', log: 'Journal', csv: 'Tableau CSV', tsv: 'Tableau TSV', json: 'JSON', jsonl: 'JSON',
  geojson: 'JSON', xml: 'XML', xsd: 'Schéma XML', xsl: 'XSLT', yaml: 'YAML', yml: 'YAML', toml: 'TOML', ini: 'Réglages',
  cfg: 'Réglages', conf: 'Réglages', properties: 'Réglages', env: 'Réglages', html: 'Page HTML', htm: 'Page HTML',
  css: 'CSS', scss: 'CSS', svg: 'Image SVG', sql: 'SQL', sh: 'Script', bash: 'Script', zsh: 'Script', ps1: 'Script PowerShell',
  bat: 'Script', cmd: 'Script', py: 'Python', js: 'JavaScript', mjs: 'JavaScript', cjs: 'JavaScript', jsx: 'JavaScript',
  ts: 'TypeScript', tsx: 'TypeScript', java: 'Java', kt: 'Kotlin', scala: 'Scala', c: 'C', h: 'C', cpp: 'C++', hpp: 'C++',
  cs: 'C#', go: 'Go', rs: 'Rust', rb: 'Ruby', php: 'PHP', swift: 'Swift', r: 'R', m: 'MATLAB', vb: 'Visual Basic',
  vbs: 'Visual Basic', bas: 'Visual Basic', lua: 'Lua', pl: 'Perl', tex: 'LaTeX', bib: 'BibTeX', rst: 'Texte',
  adoc: 'AsciiDoc', dmn: 'Décision DMN', ics: 'Calendrier', vcf: 'Contact', srt: 'Sous-titres', gitignore: 'Réglages',
  // CAD exchange formats PLM teams pass around are text too.
  step: 'Modèle STEP', stp: 'Modèle STEP', igs: 'Modèle IGES', iges: 'Modèle IGES', ifc: 'Modèle IFC', dxf: 'Dessin DXF',
  obj: 'Modèle OBJ', plmxml: 'PLM XML',
}

/** Files no tab draws: shown as a card, opened in their app. */
const BINARY: Record<string, string> = {
  doc: 'Document Word', docx: 'Document Word', docm: 'Document Word', dot: 'Modèle Word', dotx: 'Modèle Word',
  rtf: 'Document RTF', odt: 'Document OpenDocument', pages: 'Document Pages',
  xls: 'Classeur Excel', xlsx: 'Classeur Excel', xlsm: 'Classeur Excel', xlsb: 'Classeur Excel', xltx: 'Modèle Excel',
  ods: 'Classeur OpenDocument', numbers: 'Classeur Numbers',
  ppt: 'Présentation PowerPoint', pptx: 'Présentation PowerPoint', pptm: 'Présentation PowerPoint',
  potx: 'Modèle PowerPoint', odp: 'Présentation OpenDocument', key: 'Présentation Keynote',
  pdf: 'Document PDF', vsd: 'Schéma Visio', vsdx: 'Schéma Visio', mpp: 'Planning Project', one: 'Bloc-notes OneNote',
  msg: 'Message Outlook', eml: 'E-mail', jpg: 'Image JPEG', jpeg: 'Image JPEG', gif: 'Image GIF', webp: 'Image WebP',
  heic: 'Image HEIC', tif: 'Image TIFF', tiff: 'Image TIFF', bmp: 'Image BMP', ico: 'Icône', psd: 'Image Photoshop',
  ai: 'Illustration', mp4: 'Vidéo', mov: 'Vidéo', avi: 'Vidéo', mkv: 'Vidéo', webm: 'Vidéo', mp3: 'Audio', wav: 'Audio',
  m4a: 'Audio', zip: 'Archive ZIP', '7z': 'Archive 7-Zip', rar: 'Archive RAR', gz: 'Archive', tgz: 'Archive', tar: 'Archive',
  dwg: 'Dessin AutoCAD', catpart: 'Pièce CATIA', catproduct: 'Assemblage CATIA', catdrawing: 'Plan CATIA',
  prt: 'Pièce CAO', asm: 'Assemblage CAO', sldprt: 'Pièce SolidWorks', sldasm: 'Assemblage SolidWorks',
  slddrw: 'Plan SolidWorks', jt: 'Modèle JT', '3dxml': 'Modèle 3DXML', stl: 'Modèle STL', fbx: 'Modèle FBX',
  glb: 'Modèle glTF', exe: 'Programme', msi: 'Installeur', dmg: 'Image disque', app: 'Application', db: 'Base de données',
  sqlite: 'Base de données', mdb: 'Base Access', accdb: 'Base Access', parquet: 'Données Parquet',
}

export type Kind = { kind: DocKind | 'sniff'; label: string }

const extOf = (name: string) => {
  const dot = name.lastIndexOf('.')
  return dot > 0 ? name.slice(dot + 1).toLowerCase() : name.startsWith('.') ? name.slice(1).toLowerCase() : ''
}

/** What `name`'s tab shows: `sniff` reads the file to tell text from bytes. */
export function kindOf(name: string): Kind {
  const ext = extOf(name)
  if (isBpmn(name)) return { kind: 'bpmn', label: 'Processus BPMN' }
  if (MARKDOWN.has(ext)) return { kind: 'markdown', label: 'Markdown' }
  if (ext === 'png') return { kind: 'image', label: 'Image PNG' }
  if (ext in TEXT) return { kind: 'text', label: TEXT[ext]! }
  if (ext in BINARY) return { kind: 'file', label: BINARY[ext]! }
  return { kind: 'sniff', label: ext ? `Fichier .${ext}` : 'Fichier' }
}

// ---------------------------------------------------------------- bytes

type B64 = { fromBase64(s: string): Uint8Array }
export const fromBase64 = (s: string) => (Uint8Array as unknown as B64).fromBase64(s)

/** A PNG's size from its first 24 bytes, or null when they are no PNG. */
export function pngSize(b: Uint8Array): { width: number; height: number } | null {
  const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]
  if (b.length < 24 || sig.some((v, i) => b[i] !== v)) return null
  const u32 = (i: number) => ((b[i]! << 24) | (b[i + 1]! << 16) | (b[i + 2]! << 8) | b[i + 3]!) >>> 0
  const width = u32(16)
  const height = u32(20)
  return width && height ? { width, height } : null
}

// Windows-1252's 0x80–0x9F, the rest being Latin-1: what Excel and Notepad write as « ANSI » in France.
const CP1252 = '€\u0081‚ƒ„…†‡ˆ‰Š‹Œ\u008dŽ\u008f\u0090‘’“”•–—˜™š›œ\u009džŸ'
const cp1252 = (b: Uint8Array) => {
  let s = ''
  for (const v of b) s += v >= 0x80 && v < 0xa0 ? CP1252[v - 0x80] : String.fromCharCode(v)
  return s
}
const utf16 = (b: Uint8Array, little: boolean) => {
  let s = ''
  for (let i = 0; i + 1 < b.length; i += 2) s += String.fromCharCode(little ? b[i]! | (b[i + 1]! << 8) : (b[i]! << 8) | b[i + 1]!)
  return s
}

/**
 * The text of `b` (a file's first bytes: `isCut` when it goes on), as a Code or Markdown element takes it:
 * UTF-8, UTF-16 with its mark, else Windows-1252; line ends as `\n`, other control characters gone. Null when
 * the bytes are no text (a NUL, or control characters all over).
 */
export function decodeText(b: Uint8Array, isCut: boolean): string | null {
  let s: string
  if (b[0] === 0xff && b[1] === 0xfe) s = utf16(b.subarray(2), true)
  else if (b[0] === 0xfe && b[1] === 0xff) s = utf16(b.subarray(2), false)
  else {
    const body = b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf ? b.subarray(3) : b
    if (body.includes(0)) return null
    s = new TextDecoder().decode(body)
    // A read cut mid-character leaves a U+FFFD at its very end: that one does not count.
    if (isCut) s = s.replace(/�{1,3}$/, '')
    if (s.includes('�')) s = cp1252(body)
  }
  if (s.includes('\u0000')) return null
  const controls = s.match(/[\u0001-\u0008\u000e-\u001f\u007f]/g)?.length ?? 0
  if (controls > Math.max(4, s.length / 100)) return null
  return s
    .replace(/\r\n?/g, '\n')
    .replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, '')
    .replace(/[\u2028\u2029]/g, '\n')
}

/** At most `max` characters of `s`, cut at a line's end; `isCut` when some were left. */
export function head(s: string, max: number): { text: string; isCut: boolean } {
  if (s.length <= max) return { text: s, isCut: false }
  const cut = s.lastIndexOf('\n', max)
  return { text: s.slice(0, cut > max / 2 ? cut : max), isCut: true }
}
