import championsJson from './champions.json'
import teamsJson from './teams.json'
import playersJson from './players.json'
import patchesJson from './patches.json'
import coachesJson from './coaches.json'
import academyJson from './academy.json'
import intlJson from './intl.json'
import type { Champion, Coach, Player, Team, Patch } from '../types'

export const DDRAGON_VERSION: string = championsJson.version
export const CHAMPIONS = championsJson.champions as unknown as Champion[]
export const CHAMP_BY_ID: Record<string, Champion> = Object.fromEntries(CHAMPIONS.map((c) => [c.id, c]))
/** The ten LCK clubs (the league, the schedule and every list in the UI). */
export const TEAMS = teamsJson.teams as Team[]
/** Real clubs from the other major leagues that the international events draw on. */
export const INTL_TEAMS = intlJson.teams as unknown as Team[]
export const INTL_PLAYERS = intlJson.players as unknown as Player[]
/** Which international teams played each event in 2026 (the field for that event). */
export const INTL_FIELD = intlJson.events as Record<'firststand' | 'msi' | 'worlds', string[]>
export const TEAM_BY_ID: Record<string, Team> = Object.fromEntries([...TEAMS, ...INTL_TEAMS].map((t) => [t.id, t]))
export const PLAYERS = playersJson.players as unknown as Player[]
export const PLAYER_BY_ID: Record<string, Player> = Object.fromEntries([...PLAYERS, ...INTL_PLAYERS].map((p) => [p.id, p]))
export const PATCHES = patchesJson.patches as unknown as Patch[]
export const SEASON = teamsJson.season
import profilesJson from './profiles.json'
import type { PlayerProfileData } from '../types'
export const PROFILES = profilesJson as unknown as Record<string, PlayerProfileData>

/** Broadcast-style name: official team tag + IGN, e.g. "T1 Faker". */
export const proName = (p: Pick<Player, 'team' | 'ign'>) => `${TEAM_BY_ID[p.team]?.short ?? p.team} ${p.ign}`

export const COACHES = coachesJson as unknown as Coach[]
export const COACH_BY_TEAM: Record<string, Coach> = Object.fromEntries(COACHES.map((c) => [c.team, c]))
export const ACADEMY = academyJson as unknown as Player[]
/** First team + academy prospects. */
export const ALL_PLAYERS: Player[] = [...PLAYERS, ...ACADEMY]
export const ANY_PLAYER_BY_ID: Record<string, Player> = Object.fromEntries([...ALL_PLAYERS, ...INTL_PLAYERS].map((p) => [p.id, p]))
