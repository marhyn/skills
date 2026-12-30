// Where a workspace lives: <home>/<workspace>/config.json, with its data beside it in data/.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export class UserError extends Error {}

export const home = () => process.env.NEXT_MOVE_HOME || join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'next-move')

export const workspaces = () => existsSync(home())
  ? readdirSync(home(), { withFileTypes: true }).filter((d) => d.isDirectory() && existsSync(join(home(), d.name, 'config.json'))).map((d) => d.name).sort()
  : []

// Every mistake in a config, in words. Empty when it is fine.
export function configProblems(cfg) {
  const out = [], list = (v) => Array.isArray(v) && v.every((x) => typeof x === 'string')
  const need = (ok, text) => { if (!ok) out.push(text) }
  const pattern = (v, name) => { try { if (v !== undefined) new RegExp(v, 'i') } catch { out.push(`${name} is not a valid pattern`) } }
  const optionalList = (v, name) => need(v === undefined || list(v), `${name} must be a list of names`)
  if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) return ['it must be one JSON object']
  need(typeof cfg.github?.login === 'string' && cfg.github.login, 'github.login is missing')
  optionalList(cfg.github?.orgs, 'github.orgs')
  need([undefined, 'local', 'artifact'].includes(cfg.store), 'store is "local" or "artifact"')
  const t = cfg.tracker
  need([undefined, 'none', 'jira', 'github-issues'].includes(t?.type), 'tracker.type is "none", "jira" or "github-issues"')
  if (t?.type === 'jira') {
    need(/^https:\/\//.test(t.site || ''), 'tracker.site is missing, for example https://example.atlassian.net')
    need(list(t.projects) && t.projects.length, 'tracker.projects needs at least one project key')
  }
  for (const k of ['activeStatuses', 'okAfterMerge', 'activeLabels', 'okAfterMergeLabels']) optionalList(t?.[k], `tracker.${k}`)
  const r = cfg.review || {}
  for (const [repo, chain] of Object.entries(r.chains || {})) need(list(chain) && chain.length, `review.chains["${repo}"] must be a list such as ["self", "sam"]`)
  pattern(r.fixPattern, 'review.fixPattern')
  pattern(r.cleanPattern, 'review.cleanPattern')
  optionalList(cfg.hideTitles, 'hideTitles')
  if (list(cfg.hideTitles)) cfg.hideTitles.forEach((x) => pattern(x, `hideTitles "${x}"`))
  need(cfg.goals === undefined || Array.isArray(cfg.goals), 'goals must be a list')
  const ids = (Array.isArray(cfg.goals) ? cfg.goals : []).map((g, n) => {
    need(g?.id && g?.title, `goals[${n}] needs an id and a title`)
    optionalList(g?.epics, `goals[${n}].epics`)
    optionalList(g?.keys, `goals[${n}].keys`)
    pattern(g?.match, `goals[${n}].match`)
    return g?.id
  })
  need(new Set(ids).size === ids.length, 'two goals share an id')
  return out
}

export function readConfig(file) {
  let cfg
  try { cfg = JSON.parse(readFileSync(file, 'utf8')) } catch (e) { throw new UserError(`Cannot read ${file}: ${e.message}`) }
  const problems = configProblems(cfg)
  if (problems.length) throw new UserError(`${file} has a problem:\n${problems.map((p) => '  ' + p).join('\n')}`)
  return cfg
}

export function openWorkspace(name = process.env.NEXT_MOVE_WORKSPACE) {
  const all = workspaces()
  if (!name && all.length > 1) throw new UserError(`Which workspace? Add -w with one of: ${all.join(', ')}`)
  const pick = name || all[0]
  if (!pick) throw new UserError(`No workspace yet. Create ${join(home(), '<name>', 'config.json')} first.`)
  if (!all.includes(pick)) throw new UserError(`No workspace "${pick}". ${all.length ? `There is: ${all.join(', ')}` : 'There are none yet.'}`)
  const dir = join(home(), pick)
  return { name: pick, dir, cfg: readConfig(join(dir, 'config.json')) }
}
