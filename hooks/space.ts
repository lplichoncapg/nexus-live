import { atom, read, update } from 'claude-code'
import type { Hook } from 'claude-code'

// « Ton espace »: the pane register.tsx draws, with the BPMN preview at its left (preview.tsx) and the
// « Dossiers partagés » band at its right (folders.tsx). Opened from all three, so it lives here: a file
// each of them imports, and that imports none of them.
type Api = Parameters<Hook<'session.start'>>[0]

export const SPACE = 'nexus-live'
export const SPACE_TITLE = 'Ton espace, en direct'

// The scan reads each file's own atoms: these are the states register.tsx, folders.tsx and preview.tsx
// declare by the same keys and defaults.
/** « Masquer » was pressed: the band above the prompt offers the pane again. */
const isClosed = atom({ plugin: 'nexus-live', key: 'isClosed' } as const, false)
/** The « Dossiers partagés » band is unfolded at the right. */
const bandShown = atom({ plugin: 'nexus-live', key: 'bandShown' } as const, true)
/** The BPMN preview shows in the left column of the pane. */
const previewShown = atom({ plugin: 'nexus-live', key: 'previewShown' } as const, false)

// With the band at its right, or the preview at its left, the dock is asked for room for them
// (it stops at 45% of the terminal; narrower, the preview goes above the space, the band below it).
const WITH_BAND = 124
const WITH_PREVIEW = 170
const WITH_BOTH = 210

export async function openSpace($: Api) {
  await update($, isClosed, () => false)
  const band = await read($, bandShown)
  const preview = await read($, previewShown)
  const columns = preview ? (band ? WITH_BOTH : WITH_PREVIEW) : band ? WITH_BAND : undefined
  return $.ui.open({ id: SPACE, title: SPACE_TITLE, ...(columns ? { columns } : {}) })
}

// A close the mod makes itself skips its own ui.close hook: mark it here.
export async function hideSpace($: Api) {
  await update($, isClosed, () => true)
  return $.ui.close({ id: SPACE })
}
