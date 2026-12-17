// Event 0x4e picks what the next 0x04 launches: param k is index min(max(k - 1, 0), 3) (fn_800E1788, +0x409), the template in tuning field 90 + index (fn_800F0C70); a move that picks none launches field 90.
import type * as ngbtool from '../mnroi/ngbtool'
import * as tuning from './tuning'

export const PICK = 0x4e
export const FIRE = 0x04
// Event 0x4f k: the next launch leaves from the kind-21 marker with index k (the hands' are 1 and 2, the gun's muzzle 3).
export const SPAWN = 0x4f
export const SPAWN_KIND = 21
export const LAUNCH_INDEX = 4
export const HAND_INDEX = 1
export const FIELDS = [90, 91, 92, 93]

const index = (k: number) => Math.min(Math.max(k - 1, 0), FIELDS.length - 1)

export function pickAt(rec: ngbtool.Record): number | null {
  const fire = rec.events.find(([, t]) => t === FIRE)
  if (!fire) return null
  const picks = rec.events.filter(([f, t]) => t === PICK && f <= fire[0])
  return picks.length ? index(picks[picks.length - 1][2]) : 0
}

export function filled(tun: tuning.Tuning): boolean[] {
  return FIELDS.map((fid) => Array.from({ length: tuning.SLOTS }, (_, s) => tun.value(fid, s)).some(Boolean))
}

export function repick(rec: ngbtool.Record, to: number): ngbtool.Record {
  const events = rec.events.map((e): ngbtool.Event => (e[1] === PICK ? [e[0], PICK, to + 1, e[3]] : e))
  const fire = rec.events.find(([, t]) => t === FIRE)
  if (to !== 0 && fire && !rec.events.some(([f, t]) => t === PICK && f <= fire[0])) events.unshift([0, PICK, to + 1, 0])
  const same = events.length === rec.events.length && events.every((e, i) => e[2] === rec.events[i][2])
  return same ? rec : { ...rec, events }
}

export function target(theirs: ngbtool.Record, own: ngbtool.Record | undefined, has: boolean[]): number | null {
  const at = pickAt(theirs)
  if (at === null || !has.some(Boolean)) return null
  const mine = own ? pickAt(own) : null
  if (mine !== null && has[mine]) return mine
  return has[at] ? at : has.indexOf(true)
}

// A shot's every launch leaves from marker index, with a spawn event before the first launch when it has none.
export function respawn(rec: ngbtool.Record, index: number): ngbtool.Record {
  const fire = rec.events.find(([, t]) => t === FIRE)
  if (!fire) return rec
  const events = rec.events.map((e): ngbtool.Event => (e[1] === SPAWN ? [e[0], SPAWN, index, e[3]] : e))
  if (!rec.events.some(([f, t]) => t === SPAWN && f <= fire[0])) events.unshift([0, SPAWN, index, 0])
  const same = events.length === rec.events.length && events.every((e, i) => e[2] === rec.events[i][2])
  return same ? rec : { ...rec, events }
}
export const firstShot = (rec: ngbtool.Record): number | null => rec.events.find(([, t]) => t === FIRE)?.[0] ?? null

// Moves the launches so the first is at frame; picks and spawns before it stay before it.
export function retime(rec: ngbtool.Record, frame: number): ngbtool.Record {
  const first = firstShot(rec)
  if (first === null) return rec
  const to = Math.min(Math.max(frame, 0), rec.length), shift = to - first
  const events = rec.events.map((e): ngbtool.Event => {
    if (e[1] === FIRE) return [Math.min(Math.max(e[0] + shift, 0), rec.length), FIRE, e[2], e[3]]
    if ((e[1] === PICK || e[1] === SPAWN) && e[0] <= first) return [Math.min(e[0], to), e[1], e[2], e[3]]
    return e
  })
  return { ...rec, events: events.sort((a, b) => a[0] - b[0]) }
}

export function addShot(rec: ngbtool.Record, frame: number, spawn: number): ngbtool.Record {
  const at = Math.min(Math.max(Math.round(frame), 0), rec.length)
  const events: ngbtool.Event[] = [...rec.events, [at, SPAWN, spawn, 0], [at, FIRE, 0, 0]]
  return { ...rec, events: events.sort((a, b) => a[0] - b[0]) }
}

export function strip(rec: ngbtool.Record): ngbtool.Record {
  if (!rec.events.some(([, t]) => t === FIRE)) return rec
  return { ...rec, events: rec.events.filter(([, t]) => t !== FIRE && t !== PICK && t !== SPAWN) }
}