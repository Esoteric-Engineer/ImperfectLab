// Shots from a prop (manifest `added_projectiles.shot`), launched by the game's own aimed launch (game/shot.s)
import { SHOT_FIELD, SHOT_PICK_VALUE, SHOT_RESTORE_VALUE } from '../game/dol'
import type * as ngbtool from '../mnroi/ngbtool'
import type * as ngmtool from '../mnroi/ngmtool'
import * as gun from './gun'
import { FIRE, PICK, SPAWN } from './projectiles'

export const FIELD = SHOT_FIELD
export const PICK_VALUE = SHOT_PICK_VALUE
export const RESTORE_VALUE = SHOT_RESTORE_VALUE
export const MARKER = 5
export const DAMAGE: [number, number] = [1, 1000]
export const DEFAULT_DAMAGE = 10
export const MOVES_MAX = 8
export const DEFAULT_MOVES = ['SuperThrow']
export const DEFAULT_COLOR = '#FFECAA'
const LAUNCH_PICK = 0x50
const RELEASE = 0x1f // the thrower lets go
const HELD = 0x59 // 1 while the thrower holds the victim, then 0
const AFTER_RELEASE = 0.3 // s

// The frame it fires: the clip's shot time, else the move's own launch, else just after a throw lets go, else halfway.
export function shotFrame(rec: ngbtool.Record, shot: number | null, fps: number): number {
  if (shot !== null) return Math.min(Math.max(shot, 0), rec.length)
  const fire = rec.events.find(([, t]) => t === FIRE)
  if (fire) return fire[0]
  const let_go = rec.events.filter(([, t, v]) => t === RELEASE || (t === HELD && v === 0)).map(([f]) => f)
  if (let_go.length) return Math.min(Math.max(...let_go) + AFTER_RELEASE * fps, rec.length)
  return rec.length / 2
}

// Launches field FIELD from MARKER at frame, then puts back the move's own pick, marker and launch effect for its own shots.
export function shotRecord(rec: ngbtool.Record, frame: number, launch: number | null): ngbtool.Record {
  const at = Math.min(Math.max(frame, 0), rec.length)
  const added: ngbtool.Event[] = [[at, PICK, PICK_VALUE, 0], [at, SPAWN, MARKER, 0], ...(launch !== null ? [[at, LAUNCH_PICK, launch + 1, 0] as ngbtool.Event] : []),
    [at, FIRE, 0, 0], [at, PICK, RESTORE_VALUE, 0]]
  return { ...rec, events: [...rec.events, ...added].sort((a, b) => a[0] - b[0]) }
}

export const fires = (rec: ngbtool.Record): boolean => rec.events.some(([, t, v]) => t === PICK && v === PICK_VALUE)

export function marker(render: ngmtool.Model, bone: number, model: Pick<ngmtool.Model, 'nodes'>, g: gun.Geometry) {
  render.attachments = [...render.attachments.filter(([, kind, index]) => !(kind === gun.MUZZLE_KIND && index === MARKER)),
    gun.muzzleAttachment(bone, model, g, MARKER)]
}

// Costume 1's template in each tuning slot, costume 2's in the last
export const fieldValues = (names: [string, string], slots: number): string[] => Array.from({ length: slots }, (_, s) => names[s === slots - 1 ? 1 : 0])