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
      /** The band is unfolded at the right of « Ton espace ». */
      bandShown: boolean
    }
  }
}
