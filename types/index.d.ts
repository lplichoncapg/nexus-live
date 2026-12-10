// Read-only view of workspaces/<slug>/workspace.json, as nexus/store.py writes it.

export type Source = { file: string; loc: string; quote: string }

export type Item = { source?: Source; [key: string]: unknown }

export type Status = 'found' | 'to_confirm' | 'disagreement' | 'user'

export type Entry = {
  value: string | Item[] | null
  sources: Source[]
  status: Status
  confidence?: number
  suggestion: { value: string | Item[]; sources: Source[] } | null
  alternatives: { value: string; source: Source }[]
  default: string | null
  note: string | null
  by?: string | null
  updatedAt: string | null
}

export type Doc = {
  id?: string
  file: string
  kind: string
  origin: string
  signed?: boolean
  date?: string
  rank: number | null
}

export type Person = { name: string; role?: string; source?: Source }

export type ChecklistItem = {
  id: string
  label: string
  found: number
  toConfirm: number
  validated: boolean
}

export type Workspace = {
  slug: string
  internal: boolean
  updatedAt: string | null
  documents: Doc[]
  fields: Record<string, Entry>
  team: { proposed: Person[]; members: Person[] }
  checklist: ChecklistItem[]
  stats: { found: number; total: number; documents: number }
}

export type FieldDef = { key: string; label: string; block: string; module: string }

export type Catalog = { total: number; fields: FieldDef[] }

/** A file of <slug>/fichiers/, as the shared folder lists it. */
export type SharedFile = { name: string; size: number; mtimeMs: number }

/** What the pane draws: the workspace (without history), the catalog, the fields marked « Mis à jour », the shared files. */
export type View = { ws: Workspace | null; catalog: Catalog | null; flash: string[]; files: SharedFile[] }

/**
 * A folder at the top of the « Dossiers partagés » band: a OneDrive shortcut (macOS), a pinned path,
 * the OneDrive folder itself (Windows), the SharePoint libraries (macOS).
 */
export type FolderRoot = { kind: 'shared' | 'pinned' | 'account' | 'library'; path: string; label: string; detail: string }

/** One entry of a listed folder, hidden and lock files left out. */
export type FolderEntry = { name: string; isDir: boolean; size: number }

/** What the band draws: its roots and the listing of each open folder (null: unreadable). */
export type Folders = { roots: FolderRoot[]; listings: Record<string, FolderEntry[] | null> }

/** A rectangle in BPMN DI pixels, origin top left: [x, y, width, height]. */
export type Bounds = [x: number, y: number, width: number, height: number]

/** How a BPMN element is drawn. */
export type BpmnShape = 'start' | 'end' | 'event' | 'task' | 'gateway' | 'data' | 'store' | 'note'

export type BpmnNode = {
  id: string
  shape: BpmnShape
  /** The XML tag without its prefix: userTask, exclusiveGateway, boundaryEvent… */
  tag: string
  name: string
  /** The deepest lane listing it, if any. */
  lane: string | null
  box: Bounds
  /** Where the file puts its name (events, gateways, data), if it says. */
  label: Bounds | null
  /** An event's definition: message, timer, terminate, error, signal… */
  marker: string | null
  /** A boundary or start event that does not interrupt (drawn dashed). */
  isNonInterrupting: boolean
}

export type BpmnFlow = {
  id: string
  kind: 'sequence' | 'message' | 'association' | 'data'
  from: string
  to: string
  name: string
  /** The file's waypoints; null, the drawing routes it. */
  points: [x: number, y: number][] | null
  label: Bounds | null
}

export type BpmnLane = { id: string; name: string; box: Bounds | null; depth: number }
export type BpmnPool = { id: string; name: string; box: Bounds | null }

/** A BPMN 2.0 file read for the preview. `isLaidOut` false: the file had no DI, the boxes were computed. */
export type BpmnModel = {
  title: string
  pools: BpmnPool[]
  lanes: BpmnLane[]
  nodes: BpmnNode[]
  flows: BpmnFlow[]
  isLaidOut: boolean
  /** Element types the preview does not draw, and how many elements had no place in the drawing. */
  skipped: string[]
  unplaced: number
}

/** The file a BPMN tab shows, its model, or why there is none. */
export type Preview = { path: string | null; name: string; model: BpmnModel | null; error: string | null; mtimeMs: number }

/** One BPMN document's tab: its file, and the first column of the diagram the terminal shows. */
export type BpmnTab = { file: Preview; pan: number }

declare module 'claude-code' {
  interface PluginState {
    'nexus-live': {
      view: Shaped<View>
      quote: string | null
      isClosed: boolean
      folders: Shaped<Folders>
      /** Open folders; null until the person toggles one (the shared roots are then open). */
      expanded: string[] | null
      selected: string | null
      /** The folder a « Nouveau dossier » field is open under. */
      creating: string | null
      /** The « Ajouter un dossier partagé » help is shown. */
      adding: boolean
      /** The band is unfolded at the right of « Dashboard » and of each document's tab. */
      bandShown: boolean
      /** The BPMN documents open, by the id of their tab. */
      bpmnTabs: Shaped<Record<string, BpmnTab>>
      /** The last BPMN file opened: what /nexus-apercu alone opens again. */
      lastBpmn: string | null
      previewMode: 'diagram' | 'steps'
      previewZoom: 'normal' | 'compact'
      /** A .bpmn file Claude just read or wrote, offered above the prompt. */
      suggested: string | null
    }
  }
}
