import type { Hook } from 'claude-code'

type Api = Parameters<Hook<'session.start'>>[0]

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
export async function getHome($: Api) {
  return (home ??= ((await $.env.get('HOME')) || (await $.env.get('USERPROFILE')) || '').replace(/\\/g, '/'))
}

/**
 * Opens `path`, a file or a folder, in the app the system gives it (Finder, Word, Excel…); false when nothing
 * could start it (a cloud session, no such program).
 */
export async function openInApp($: Api, path: string) {
  if (/^[a-z]:\//i.test(path)) {
    // Windows: explorer opens a file in its app, a folder in a window; it answers 1 even when it did.
    return (await $.process.run(['explorer.exe', path.replace(/\//g, '\\')]).catch(() => null)) !== null
  }
  for (const opener of ['open', 'xdg-open']) {
    const ran = await $.process.run([opener, path]).catch(() => null)
    if (ran) return ran.exitCode === 0
  }
  return false
}
