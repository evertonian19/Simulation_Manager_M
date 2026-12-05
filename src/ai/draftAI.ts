import { CHAMPIONS, CHAMP_BY_ID } from '../data'
import { analyzeComp, typeMatchup } from '../engine/compAnalysis'
import { currentStep, firstOf, slotPlayers, unavailable, type DraftState, type StepKind } from '../engine/draft'
import { banRate, banResponseLift, banRoleP, banSlotPrior, blindFit, duoShare, poolShare, protectLift, SERIES_BAN_REPEAT, targetBanRate, pickSlotPrior, pickSlotShare, compNeeds, compZ, denyP, draftPlan, earlyShare, flex, lanePool, laneEdge, presence, roleProb, canPlayRole, nextRoleProb, synergy, teamBan, teamFirst, teamLift, teamPick } from './draftBrain'
import { TIER_SCORE, metaFit, tierOf } from '../engine/meta'
import type { Rng } from '../engine/rng'
import type { Patch, Player, Pos, Side } from '../types'

type Roster = Player[]
/** Weights of the measured patterns against the champion scores (calibrated so the AI's role-by-slot table matches the real one: scripts/draft-report.ts). */
const OFF_ROLE_PENALTY = 1000
const ROLE_BONUS = 6, ARCH_K = 0.7, BAN_ROLE_K = 1.5
const PICK_PRIOR = 0.8 // share of the measured slot coverage drawn directly for picks (the rest is the AI's own scoring)
const PRIOR_SHARE = 1 // how much of the measured slot coverage is drawn directly (1 = all of it)
const RESP_K = 0.5, PROTECT_K = 0.4, TARGET_K = 3, SERIES_DRAW = 0.7, BLIND_K = 1.6 // measured response / protect / target / series carry-over / blind-vs-counter terms (calibrated in scripts/draft-report.ts)
const PICK_SLOT_K = 1.2, DUO_K = 230, OPEN_NOISE = 3 // priors per slot and duo pairs from real drafts; the opening pick is a wider draw (68 different B1 champions in real drafts)

const fit = (champId: string, p: Player) => {
  const c = CHAMP_BY_ID[champId]
  const posFit = c.positions[0] === p.role ? 1 : c.positions.includes(p.role) ? 0.85 : 0.3
  const mastery = p.pool[champId] ?? Math.max(20, p.overall - 50)
  return (mastery / 100) * posFit
}

/** Roles that existing picks have not yet claimed (greedy best-fit assignment). */
export function openPlayers(picks: string[], roster: Roster): Roster {
  const left = [...roster]
  for (const id of picks) {
    let bi = 0, bs = -1
    left.forEach((p, i) => { const s = fit(id, p); if (s > bs) { bs = s; bi = i } })
    left.splice(bi, 1)
  }
  return left
}

export interface AiCtx {
  d: DraftState; side: Side; patch: Patch; rng: Rng
  /** Overrides the current draft step (used to fill skipped picks after the draft ended). */
  kind?: StepKind
  mine: Roster; theirs: Roster
}

const canPlay = (champId: string, p: Player) => CHAMP_BY_ID[champId].positions.includes(p.role)

/**
 * Role- and comp-aware ban. Only champions the opponent can still use matter: once they have locked a role
 * (e.g. their support), champions that only fit that role are worthless to ban. Late bans focus on the open
 * roles and on champions that would complete a comp that counters ours.
 */
export function banChoice({ d, side, patch, rng, mine, theirs }: Omit<AiCtx, 'kind'>): string {
  const enemy: Side = side === 'blue' ? 'red' : 'blue'
  const taken = unavailable(d)
  const theirPicks = d.picks[enemy], myPicks = d.picks[side]
  const theirOpen = openPlayers(theirPicks, theirs)
  const myOpen = openPlayers(myPicks, mine)
  const late = theirPicks.length >= 2
  const theirComp = theirPicks.length ? analyzeComp(theirPicks) : null
  const myComp = myPicks.length >= 2 ? analyzeComp(myPicks) : null
  const myWho = slotPlayers(myPicks, mine)
  let pool = CHAMPIONS.filter((c) => !taken.has(c.id))
  const relevant = pool.filter((c) => theirOpen.some((p) => canPlay(c.id, p)))
  if (relevant.length) pool = relevant // never spend a ban on a champion only their filled roles could play

  // this ban's plan: one emphasis (the others still count a little) so the same matchup does not repeat itself and teams ban what suits them
  const emph = rng.int(0, 3)
  const W = [0, 1, 2, 3].map((k) => (k === emph ? 1.6 : 0.5) * rng.range(0.8, 1.2)) // star, meta, flex, protect
  const sigOf = (p: Player) => Object.entries(p.pool).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([id]) => id)
  const theirSig = new Map<string, number>() // champion -> how central it is to an enemy player's pool (best player's mastery advantage)
  for (const p of theirOpen) sigOf(p).forEach((id, k) => theirSig.set(id, Math.max(theirSig.get(id) ?? 0, ((p.pool[id] ?? 0) / 100) * (1 - 0.15 * k) * (0.7 + p.overall / 300))))
  const mySig = mine.flatMap((p) => sigOf(p).map((id) => ({ id, role: p.role })))
  const T = late ? 0.35 : 0.55
  const myTeam = mine[0]?.team ?? '', theirTeam = theirs[0]?.team ?? ''
  const slot = d.step < 12 ? d.step : d.step - 6 // ban slot: B1 R1 B2 R2 B3 R3 R4 B4 R5 B5
  const enemyRoles = slotPlayers(theirPicks, theirs).map((p) => p.role), myRoles = myWho.map((p) => p.role)

  // measured: real teams fill a ban slot from a short list of champions (the top 14 cover a share of all bans of that slot): draw from it first when the AI's own plan is not what decides
  const prior = banSlotPrior(slot)
  if (prior.list.length && rng.chance(prior.coverage * PRIOR_SHARE)) {
    const open = prior.list.filter((x) => pool.some((c) => c.id === x.c))
    const tot = open.reduce((a, x) => a + x.share, 0)
    if (tot > 0) { let r = rng.next() * tot; for (const x of open) { r -= x.share; if (r <= 0) return x.c } }
  }
  const prevBans = new Set(d.prev?.[myTeam]?.bans ?? []), prevLost = !!d.prev?.[myTeam]?.lost
  // series: real teams repeat 40-45% of their previous game's bans (a little more after a win); the meta alone explains less than half of it
  const again = pool.filter((c) => prevBans.has(c.id))
  if (again.length && rng.chance(SERIES_DRAW * (prevLost ? SERIES_BAN_REPEAT.loss : SERIES_BAN_REPEAT.win) / 0.43)) return again[rng.int(0, again.length - 1)].id
  const scored = pool.map((c) => {
    // how well the enemy's open players can use it (only roles it can actually be played in)
    const usable = theirOpen.filter((p) => canPlay(c.id, p))
    const enemyUse = Math.max(0, ...usable.map((p) => fit(c.id, p)))
    // in the late phase the thinner a role's pool is, the more a ban there hurts
    const scarcity = late && usable.length ? 1 + 0.3 * (1 - Math.min(1, theirOpen.length / 3)) : 1
    const own = Math.max(0, ...myOpen.filter((p) => canPlay(c.id, p)).map((p) => fit(c.id, p)))
    let s = TIER_SCORE[tierOf(patch, c.id)] * (late ? 0.4 : 0.5) + enemyUse * 2.4 * scarcity - own * 0.8
    s += presence(c.id) * (late ? 0.8 : 1.0) * W[1] + banRate(c.id) * (late ? 1 : 2.5) * W[1] // what pro teams actually contest
    // measured: which roles real teams ban at this slot (first rotation), and in the second rotation the open roles of the enemy, more so the ones we already filled
    s += BAN_ROLE_K * Math.log(Math.max(0.03, late ? denyP(c.id, enemyRoles, myRoles) / 0.5 : banRoleP(slot, c.id) / 0.2))
    if (!late) {
      s += teamBan(myTeam, c.id) * 3.5 // habits: the bans this team keeps reaching for
      s += teamPick(theirTeam, c.id) * 2.5 * W[0] // and what the opponent likes to play
      s += (theirSig.get(c.id) ?? 0) * 1.2 * W[0] // the enemy's signature picks (the measured ban rate by pool rank below does most of this)
      s += flex(c.id) * 1.4 * W[2] // flex picks hide the enemy's lanes
      for (const m of mySig) if (m.id !== c.id) s += Math.max(0, laneEdge(c.id, m.id, m.role)) * 8 * W[3] // answers to our own signature picks
    }
    if (late && usable.length) {
      // ban the answer to our laners and the partner that completes their duos (they have Xayah -> Rakan)
      myWho.forEach((p, i) => { if (theirOpen.some((q) => q.role === p.role)) s += Math.max(0, laneEdge(c.id, myPicks[i], p.role)) * 10 })
      for (const e of theirPicks) s += Math.max(0, synergy(c.id, e)) * 20
    }
    // measured: after the enemy showed X teams ban Y (answers and partners), and they ban the counters of what they hold themselves
    if (late) s += RESP_K * Math.log(banResponseLift(theirPicks, c.id)) + PROTECT_K * Math.log(protectLift(myPicks, c.id))
    // measured: the more of an enemy player's games a champion makes up, the more often it is banned (per role); mastery stands in for the player's share
    for (const p of theirOpen) {
      if (!canPlay(c.id, p) || !(p.pool[c.id] > 0)) continue
      s += TARGET_K * targetBanRate(p.role, poolShare(p.pool, c.id)) * W[0]
    }
    if (late && theirComp) {
      const withC = analyzeComp([...theirPicks, c.id])
      s += (withC.dmgBalance - theirComp.dmgBalance) * 1.2 // completes their damage mix
      if (myComp) s += typeMatchup(withC.type, myComp.type) * 4 // makes their comp counter ours
    }
    return { id: c.id, s: s + T * -Math.log(-Math.log(Math.max(1e-9, rng.next()))) } // Gumbel noise = sampling from a softmax
  })
  return scored.sort((a, b) => b.s - a.s)[0].id
}

export function aiChoose(ctx: AiCtx): string {
  const kind = ctx.kind ?? currentStep(ctx.d)!.kind
  return kind === 'ban' ? banChoice(ctx) : pickChoice(ctx)
}

/**
 * Pro-style pick: comfort and patch power, then what a real draft cares about: priority picks and flex early,
 * lane counters when the enemy laner is known (and blind-pick safety when it is not), synergy with allies,
 * comp needs (frontline / engage / damage mix) and denying what the enemy's open players want.
 */
export const pickChoice = (ctx: Omit<AiCtx, 'kind'>): string => pickWithRole(ctx).id
/** The pick and the role (the roster player) it was made for. */
export function pickWithRole({ d, side, patch, rng, mine, theirs }: Omit<AiCtx, 'kind'>): { id: string; role: Pos } {
  const enemy: Side = side === 'blue' ? 'red' : 'blue'
  const taken = unavailable(d)
  const pool = CHAMPIONS.filter((c) => !taken.has(c.id))
  const myPicks = d.picks[side], theirPicks = d.picks[enemy]
  const open = openPlayers(myPicks, mine), theirOpen = openPlayers(theirPicks, theirs)
  const enemyByRole: Partial<Record<Pos, string>> = {}
  slotPlayers(theirPicks, theirs).forEach((p, i) => { enemyByRole[p.role] = theirPicks[i] })
  const idx = myPicks.length, enemyLeft = 5 - theirPicks.length
  const opp = theirPicks.length ? analyzeComp(theirPicks) : null
  const needsBase = compNeeds(myPicks)
  const myTeam = mine[0]?.team ?? '', theirTeam = theirs[0]?.team ?? ''
  const plan = draftPlan(myTeam, theirTeam, patch.id, d.locked, mine) // the comp type this team builds this game (drawn from its real mix)
  const slot = Math.min(9, d.picks.blue.length + d.picks.red.length) // B1 R1 R2 B2 B3 R3 R4 B4 B5 R5
  const takenRoles = mine.map((p) => p.role).filter((r) => !open.some((q) => q.role === r))
  const roleP = nextRoleProb(side === firstOf(d), takenRoles, slot, plan, myTeam, open.map((p) => p.role)) // measured: the role real teams take next given what they already have
  // the role this pick goes to is drawn from the measured distribution (a draft is not decided by the argmax: real teams open ADC 13% of the time too)
  const target = (() => { let r = rng.next(); for (const [role, pr] of Object.entries(roleP)) { r -= pr; if (r <= 0) return role } return open[0]?.role })()
  const zBase = myPicks.length ? compZ(myPicks)[plan] : 0
  // measured: real teams open each slot from a short list of champions; draw from it (champions the target role can play, weighted by the roster player's fit)
  const prior = pickSlotPrior(slot), tp = open.find((p) => p.role === target)
  if (tp && prior.list.length && rng.chance(prior.coverage * PICK_PRIOR)) {
    const cand = prior.list.filter((x) => !taken.has(x.c) && CHAMP_BY_ID[x.c]?.positions.includes(tp.role)).map((x) => ({ id: x.c, w: x.share * (0.25 + fit(x.c, tp)) }))
    const tot = cand.reduce((a, x) => a + x.w, 0)
    if (tot > 0) { let r = rng.next() * tot; for (const x of cand) { r -= x.w; if (r <= 0) return { id: x.id, role: tp.role } } }
  }

  let best = '', bestRole: Pos = open[0]?.role ?? 'TOP', bestScore = -Infinity
  for (const c of pool) {
    const comp = analyzeComp([...myPicks, c.id])
    const shared =
      TIER_SCORE[tierOf(patch, c.id)] * 0.55 + metaFit(patch, c) * 1.2 +
      myPicks.reduce((a, m) => a + synergy(c.id, m), 0) * 10 +
      (compNeeds([...myPicks, c.id]) - needsBase) +
      (opp ? typeMatchup(comp.type, opp.type) * 14 : 0) +
      presence(c.id) * 1.5 + (idx <= 1 ? flex(c.id) * 0.9 + presence(c.id) * 0.8 : 0) + BLIND_K * blindFit(c.id, slot) + // measured: blind picks early, answers late

      (idx <= 2 && TIER_SCORE[tierOf(patch, c.id)] >= 3 ? Math.max(0, ...theirOpen.map((q) => fit(c.id, q))) * 0.9 : 0) + // deny
      // priority picks: the champions pros take in the first three pick slots (share measured per champion)
      (slot <= 2 ? (earlyShare(c.id) - 0.3) * 2.5 * Math.min(1, presence(c.id) / 0.3) : 0) +
      // the comp type the team is building
      ARCH_K * (compZ([...myPicks, c.id])[plan] - zBase) +
      // the team's own habits and its plan for the game
      PICK_SLOT_K * Math.min(1, pickSlotShare(slot, c.id) / 0.06) + DUO_K * myPicks.reduce((a, m) => a + duoShare(c.id, m), 0) + // the champions real teams take in this slot, and the duos they take together
      teamPick(myTeam, c.id) * 2 + teamLift(myTeam, c.id) * 14 + (idx === 0 ? teamFirst(myTeam, c.id) * 5 : 0) + 0
    let cBest = -Infinity, cRole: Pos = open[0]?.role ?? 'TOP'
    for (const p of open) {
      const role = p.role
      const foe = enemyByRole[role]
      let s = shared + fit(c.id, p) * 4 + roleProb(c.id, role) * 1.2 + (role === target ? ROLE_BONUS : 0) // role by slot, drawn from the measured distribution
      if (!canPlayRole(c.id, role)) s -= OFF_ROLE_PENALTY // hard rule: a champion nobody plays in this role is never picked for it (kept finite so a draft with no legal option still resolves)
      if (foe) {
        s += laneEdge(c.id, foe, role) * 18 // counter-pick against a revealed laner
      } else if (enemyLeft > 0 && theirOpen.some((q) => q.role === role)) {
        // blind pick: the enemy can still answer, so avoid champions with a nasty counter among the popular ones
        let worst = 0
        for (const x of lanePool(role)) if (x !== c.id && !taken.has(x)) worst = Math.min(worst, laneEdge(c.id, x, role) * Math.min(1, presence(x) / 0.25))
        s += worst * 9
      }
      if (s > cBest) { cBest = s; cRole = role }
    }
    const total = cBest + rng.range(0, slot === 0 ? OPEN_NOISE : 1.4) // seeded noise so drafts vary
    if (total > bestScore) { bestScore = total; best = c.id; bestRole = cRole }
  }
  return { id: best || pool[0].id, role: bestRole }
}

export type { Pos }

/** After the draft: every team that skipped a pick gets the AI's best available champion for each missing slot. */
export function fillMissingPicks(d: DraftState, patch: Patch, rng: Rng, rosters: Record<Side, Roster>): DraftState {
  let cur = d
  for (const side of ['blue', 'red'] as Side[]) {
    while (cur.picks[side].length < 5) {
      const enemy: Side = side === 'blue' ? 'red' : 'blue'
      const id = aiChoose({ d: cur, side, patch, rng, mine: rosters[side], theirs: rosters[enemy], kind: 'pick' })
      cur = {
        ...cur, picks: { ...cur.picks, [side]: [...cur.picks[side], id] },
        autoFilled: { ...cur.autoFilled, [side]: [...cur.autoFilled[side], id] },
      }
    }
  }
  return cur
}
