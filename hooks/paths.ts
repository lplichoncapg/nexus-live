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
