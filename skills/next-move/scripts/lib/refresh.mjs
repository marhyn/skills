// One refresh: read the sources, work out the facts, return the documents to store.
import { github, ref } from './github.mjs'
import { adapterFor } from './trackers/index.mjs'
import { addDays, dayStart, monday, previousWorkday, ymd } from './dates.mjs'
import { lastVerdict, mostUrgent, nextMove } from './rules.mjs'
import { createItems, groupPrs, placeItems } from './items.mjs'
import { period, week } from './weeks.mjs'

export async function refresh(cfg, planned, now = new Date()) {
  const warnings = []
  const me = cfg.github.login
  const adapter = adapterFor(cfg.tracker?.type)
  const gh = github(cfg.github, warnings, adapter.prFields)
  const tracker = adapter.create(cfg.tracker || {}, { gh, login: me, warnings })
  const review = cfg.review || {}
  const { keyRe, keysOf: keys } = tracker
  const goals = cfg.goals || []

  // ---------- read ----------
  const thisWeek = monday(now), lastWeek = addDays(thisWeek, -7)
  const today = dayStart(now), tomorrow = addDays(today, 1), yesterday = previousWorkday(now)
  const epicKeys = goals.flatMap((g) => g.epics || [])
  const isEpic = (t) => t.type === 'Epic' || epicKeys.includes(t.key)
  const [open, asked, mergedRecent, mergedOld, mine, movedThis, movedLast, movedToday, movedYesterday, ...epicKids] = await Promise.all([
    gh.open(),
    gh.askedOfMe(),
    gh.mergedSince(ymd(lastWeek)),
    gh.mergedBetween(ymd(addDays(now, -(cfg.mergedLookbackDays || 90))), ymd(lastWeek)),
    tracker.mine(),
    tracker.movedByMe(thisWeek, addDays(thisWeek, 7), 'moved this week'),
    tracker.movedByMe(lastWeek, thisWeek, 'moved last week'),
    tracker.movedByMe(today, tomorrow, 'moved today'),
    tracker.movedByMe(yesterday, today, 'moved yesterday'),
    ...epicKeys.map((k) => tracker.children(k)),
  ])
  const epicInfo = epicKeys.length ? await tracker.getMany(epicKeys, 'epics') : []
  const hidden = (t) => (cfg.hideTitles || []).some((r) => new RegExp(r, 'i').test(t))
  const visible = open.filter((p) => !hidden(p.title))
  await gh.settleMergeable(visible)

  const T = {}
  for (const t of [...mine, ...movedThis, ...movedLast, ...movedToday, ...movedYesterday, ...epicKids.flat(), ...epicInfo]) T[t.key] = t
  const wanted = new Set([...visible, ...asked, ...mergedRecent].flatMap(keys).concat(planned.flatMap((i) => i.keys || [])))
  await Promise.all([...wanted].filter((k) => !T[k]).map(async (k) => { for (const t of await tracker.get(k)) T[t.key] = t }))

  // ---------- goals ----------
  const parentOf = {}
  epicKeys.forEach((e, i) => epicKids[i].forEach((t) => { parentOf[t.key] = e }))
  const goalOf = (ks, title, repo = '') => {
    for (const k of ks) {
      const g = goals.find((g) => (g.epics || []).includes(parentOf[k]) || (g.epics || []).includes(k) || (g.keys || []).includes(k))
      if (g) return g.id
    }
    return goals.find((g) => g.match && new RegExp(g.match, 'i').test(`${title} ${repo}`))?.id || 'other'
  }

  // ---------- facts per PR ----------
  const reviewBy = async (pr, who) => {
    const r = lastVerdict(pr.reviews.nodes, who, review)
    return r && { by: who, at: r.submittedAt, ...r.v, changed: await gh.changedSince(pr, r.commit?.oid) }
  }
  const prFacts = async (pr) => {
    // No chain for the repo: GitHub's own signals decide, so everyone who reviewed counts.
    const chain = review.chains?.[pr.repository.nameWithOwner] || review.chains?.default || null
    const requested = pr.reviewRequests.nodes.map((n) => n.requestedReviewer?.login || n.requestedReviewer?.slug).filter(Boolean)
    const others = chain ? chain.filter((c) => c !== 'self') : [...new Set(pr.reviews.nodes.map((r) => r.author?.login))].filter((l) => l && l !== me)
    const self = chain?.includes('self') ? await reviewBy(pr, me) : null
    const peers = Object.fromEntries(await Promise.all(others.map(async (o) => [o, await reviewBy(pr, o)])))
    const last = pr.commits.nodes.at(-1)?.commit
    const state = {
      conflict: pr.mergeable === 'CONFLICTING', ci: last?.statusCheckRollup?.state || 'NONE', draft: pr.isDraft,
      ready: pr.labels.nodes.some((l) => l.name === review.readyLabel),
      decision: pr.reviewDecision, chain, peers, self, requested,
      handedOver: keys(pr).some((k) => (review.handoverStatuses || []).includes(T[k]?.status)),
    }
    return {
      ref: ref(pr), repo: pr.repository.name, num: pr.number, title: pr.title, url: pr.url, draft: pr.isDraft, ci: state.ci, conflict: state.conflict,
      reviews: [self && { ...self, by: 'you' }, ...Object.values(peers)].filter(Boolean),
      needsPeer: (chain ? others[0] : requested[0]) || null, next: nextMove(state), nextSolo: nextMove(state, { needPeers: false }),
      active: [last?.committedDate, pr.reviews.nodes.at(-1)?.submittedAt].filter(Boolean).sort().at(-1) || pr.updatedAt,
    }
  }
  const factsByRef = Object.fromEntries((await Promise.all(visible.map(prFacts))).map((f) => [f.ref, f]))

  // ---------- items ----------
  const live = planned.filter((i) => !i.done)
  // An item the user finished stays finished: its open PRs do not come back, and neither do its tickets for two weeks.
  // A newer PR on the same ticket is new work.
  const finished = planned.filter((i) => i.done)
  const justFinished = new Set(finished.filter((i) => i.done > ymd(addDays(now, -14))).flatMap((i) => i.keys || []))
  const { buckets, groups } = groupPrs(visible.filter((p) => !finished.some((i) => (i.prs || []).includes(ref(p)) || (ymd(new Date(p.createdAt)) <= i.done && keys(p).some((k) => (i.keys || []).includes(k))))), live, keys)
  const known = new Set([...buckets, ...groups].flatMap((b) => [...b.keys]))
  for (const t of mine) if (tracker.isActive(t) && !isEpic(t) && !known.has(t.key) && !justFinished.has(t.key)) groups.push({ prs: [], keys: new Set([t.key]) })
  for (const p of asked) if (![...buckets.map((b) => b.item), ...finished].some((i) => (i.prs || []).includes(ref(p)))) groups.push({ prs: [], keys: new Set(), ask: p })
  createItems(groups, { planned, ticket: (k) => T[k], keyRe, goalOf, now })
  const added = groups.map((g) => g.item)

  // ---------- facts per item ----------
  const mergedAll = [...mergedRecent, ...mergedOld]
  const askedByRef = new Map(asked.map((p) => [ref(p), p]))
  const facts = {}
  for (const b of [...buckets, ...groups]) {
    const it = b.item, prs = b.prs.map((p) => factsByRef[ref(p)])
    const merged = mergedAll.filter((p) => (it.prs || []).includes(ref(p)) || (keys(p).some((k) => b.keys.has(k)) && p.mergedAt > it.addedAt))
    const tickets = [...new Set([...b.keys, ...b.prs.flatMap(keys)])].map((k) => T[k]).filter(Boolean)
      .map((t) => ({ key: t.key, title: t.title, status: t.status, url: t.url, behind: tracker.tracksProgress && t.cat === 'new' && prs.length > 0 }))
    const isAsk = it.id.startsWith('review-'), ask = isAsk && askedByRef.get(it.prs[0])
    let next, nextSolo
    if (isAsk) next = nextSolo = ask ? { kind: 'review', text: `Review it for ${ask.author.login}` } : null
    else if (prs.length) { next = mostUrgent(prs.map((p) => p.next)); nextSolo = mostUrgent(prs.map((p) => p.nextSolo)) }
    else next = nextSolo = tickets.length ? { kind: 'work', text: tracker.tracksProgress ? 'Carry on, no PR yet' : 'No PR yet' } : { kind: 'todo', text: 'Do it' }
    facts[it.id] = {
      next, nextSolo, prs, tickets, needsPeer: prs.find((p) => p.needsPeer)?.needsPeer || null,
      merged: merged.map((p) => ({ ref: ref(p), url: p.url, at: p.mergedAt })),
      autoDone: isAsk ? !ask : !prs.length && merged.length > 0,
      active: prs.map((p) => p.active).sort().at(-1) || [...b.keys].map((k) => T[k]?.updatedAt).filter(Boolean).sort().at(-1) || null,
    }
  }
  const queue = placeItems(live, added, facts, { now, staleDays: cfg.staleDays || 60 })

  // ---------- tickets behind merged work ----------
  const openKeys = new Set(open.flatMap(keys))
  const behind = mine.filter((t) => !isEpic(t) && !openKeys.has(t.key) && !tracker.isSettled(t))
    .map((t) => ({ t, prs: mergedAll.filter((p) => keys(p).includes(t.key)) })).filter((x) => x.prs.length)
    .map(({ t, prs }) => ({ key: t.key, title: t.title, status: t.status, url: t.url, prs: prs.slice(0, 4).map((p) => ({ label: `${p.repository.name} #${p.number}`, url: p.url })) }))

  const goalFacts = [...goals, { id: 'other', title: 'Other' }].map((g) => ({
    id: g.id, title: g.title, collapsed: !!g.collapsed, tag: g.tag || g.title,
    epics: (tracker.url(g.epics?.[0] || '') ? g.epics || [] : []).map((k) => {
      const kids = epicKids[epicKeys.indexOf(k)]
      const count = (cat) => kids.filter((t) => t.cat === cat).length
      const done = count('done'), active = count('indeterminate')
      return { key: k, title: T[k]?.title || k, url: tracker.url(k), total: kids.length, done, active, left: kids.length - done - active, mine: kids.filter((t) => t.cat !== 'done' && tracker.isMine(t)).length }
    }),
  }))

  const inWeek = { open, merged: mergedRecent, items: live.concat(added), me, keys, keyRe, goalOf }
  const within = (moved) => ({ ...inWeek, moved: moved.filter((t) => !isEpic(t)) })
  const docs = [
    ['facts/current', { name: cfg.name, checkedAt: now.toISOString(), warnings, items: facts, goals: goalFacts, behind, totals: { openTickets: mine.length, hiddenPrs: open.length - visible.length }, ...(cfg.repoNames ? { repoNames: cfg.repoNames } : {}) }],
    [`weeks/${ymd(thisWeek)}`, week(thisWeek, within(movedThis))],
    [`weeks/${ymd(lastWeek)}`, week(lastWeek, within(movedLast))],
    ['facts/days', { today: period(today, tomorrow, within(movedToday)), yesterday: period(yesterday, today, within(movedYesterday)) }],
    ...added.map(({ id, ...data }) => [`items/${id}`, data]),
  ]
  return { docs, warnings, facts, queue, side: live.concat(added).filter((i) => i.section === 'side'), added, behind }
}
