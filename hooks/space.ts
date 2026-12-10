import { atom, read, update } from 'claude-code'
import type { Hook } from 'claude-code'

// The mod's tabs in the dock: « Dashboard », the pane register.tsx draws (the space, with the « Dossiers
// partagés » band of folders.tsx at its right), and one tab per BPMN document open (preview.tsx), the band
// at its right too. Opened from all three, so it lives here: a file each of them imports, and that imports
// none of them.
type Api = Parameters<Hook<'session.start'>>[0]

export const SPACE = 'nexus-live'
export const SPACE_TITLE = 'Dashboard'
/** A document's tab: this, then a hash of its path. */
export const DOC = 'nexus-bpmn-'
export const isDocPane = (id: string) => id.startsWith(DOC)

// The scan reads each file's own atoms: these are the states register.tsx and folders.tsx declare by the
// same keys and defaults.
/** « Masquer » was pressed: the band above the prompt offers the pane again. */
const isClosed = atom({ plugin: 'nexus-live', key: 'isClosed' } as const, false)
/** The « Dossiers partagés » band is unfolded at the right. */
const bandShown = atom({ plugin: 'nexus-live', key: 'bandShown' } as const, true)

// With the band at its right, the dock is asked for room for both; a document's tab asks for more, for
// the diagram. The dock stops at 45% of the terminal: narrower, the diagram scrolls sideways.
const WITH_BAND = 124
export const DOC_COLUMNS = 210

export async function openSpace($: Api) {
  await update($, isClosed, () => false)
  return $.ui.open({ id: SPACE, title: SPACE_TITLE, ...((await read($, bandShown)) ? { columns: WITH_BAND } : {}) })
}

// A close the mod makes itself skips its own ui.close hook: mark it here.
export async function hideSpace($: Api) {
  await update($, isClosed, () => true)
  return $.ui.close({ id: SPACE })
}
