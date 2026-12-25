// Same-size edits to main.dol that turn the filler roster record 19 into a playable character, and grow the effect cache for a tint.
// More characters (up to 9, the select grid's third row) need records past the 20th, which the tables have no room for: patchMany moves them into a new data section.
// The roster tables (Game/unlockables.c in the decomp) hold 0x4C-byte records.
import { sha1 } from '@noble/hashes/legacy.js'
import { concat, cstring, encodeLatin1, equal, fromHex, i32be, i8, putF32be, putF32le, putU16be, putU32be, putU32le, toHex, u32be } from '../bytes'
import { LabError } from '../errors'

export const NORMAL_TABLE = 0x4c751c
export const ALT_TABLE = 0x4c7b0c
const ORDER_TABLE = 0x4c80fc
const RECORD = 0x4c
const RECORDS = 20
export const SLOT = 19

const LIMITS: [number, string, string][] = [
  [0x1007dc, '2c000012', '2c000013'],
  [0x101758, '2c000012', '2c000013'],
  [0x101760, '38000012', '38000013'],
  [0x101788, '2c000012', '2c000013'],
  [0x101790, '38000012', '38000013'],
]
// The same limits for n characters (18 + n), and fn_8044F070's search of the order table, which only needs raising once it has a 21st entry.
const byte = (v: number) => v.toString(16).padStart(2, '0')
const manyLimits = (n: number): [number, string, string][] => [
  ...LIMITS.map(([off, old, next]): [number, string, string] => [off, old, next.slice(0, 6) + byte(0x12 + n)]),
  [0x44c09c, '2c0a0013', '2c0a00' + byte(Math.max(0x13, 0x12 + n))],
]
// The select grid is 9 wide and 3 rows deep: 27 characters, 9 of them new.
export const MAX_NEW = 9
const FILLER: Record<number, string> = { [NORMAL_TABLE]: 'plr_thing', [ALT_TABLE]: 'plr_altThing' }
// fn_803A38DC allocates 300,000 bytes and its allocator fn_803A3460 checks the same limit.
const EFFECT_CACHE_SIZE: [number, string][] = [[0x3a048c, '3d200004612993e0'], [0x3a092c, '3c600004606393e0']]

// fn_8019DB24 (an animation's time setter) rewritten in place, setting the time forward to an event 0x7E's frame mirrors it about that frame (build/basemoves.ts).
const MIRROR_SKIP: [number, string, string] = [0x8019db24,
  '9421ffe87c0802a6bfc100109001001c7c3f0b787c7e1b78d03f0008c01f0008d01e0004801e001c2c0000004082000848000028801e0024' +
  '7c0903785520103a807e0020388000007c0503784bfd48a9480000084800000481610000800b00047c0803a6bbcbfff87d615b784e800020',
  '8083001c2884000041860048c0030004fc0100004081003c80a4003c80c4004034a5ffff4180002ca0e600042807007e40820010c0460000' +
  'fc0208004182000c38c6000c4bffffdcec410028ec21102ad02300044d86002080a3002454a5103a80630020388000004bfd488c60000000']

// fn_80198304 (creates the match's MC:BUN heap) rewritten in place: it asks for min(5,744,000, the VM heap's largest free block - 0x100) instead of a fixed 5,744,000, which crashes on the loading screen once the VM heap is fragmented.
const BUNDLE_FIT: [number, string, string] = [0x80198304,
  '9421fff07c0802a693e1000c900100147c3f0b78800d90983920ff9d7c004800408200243d20804a3869cc383c8000576084a580' +
  '38a0000148014cd17c601b78900d909881610000800b00047c0803a683ebfffc7d615b784e800020',
  '9421fff07c0802a690010014800d90982c00ff9d4082003838600002480a7a153c8000576084a5803863ff007c03200040800008' +
  '7c641b783d20804a3869cc3838a0000148014cc5906d9098800100147c0803a6382100104e800020']

// fn_802244BC restarts its full 512 KB skinned vertex buffer after GXDrawDone and GXInvalidateVtxCache instead of a warning, or the GPU draws the overwritten vertices as lines between the fighters.
const SKIN_WAIT: [number, string, string] = [0x802245c0, '3d20804a386923404cc631824bf585b1', '4bf6df054bf68b316000000060000000']

// gDebugEnable (fn_801041B0) returns "1" (lbl_80490464) instead of "0" (lbl_80490460).
const DEBUG_ENABLE: [number, string, string] = [0x801041d0, '38890460', '38890464']
// lbl_8048A314 fills debug player slots 0 and 1 (fn_80091174).
const DEBUG_PLAYER: [number, string, string] = [0x8048a314, '706c725f776f6c766572696e6500', '706c725f7370696465726d616e00']
// fn_800A4DF8 (scene load) skips both uses of a missing model (fn_801A1A84), not only the first, which read from 0.
const SCENE_NO_MODEL: [number, string, string] = [0x800a6800, '41820014', '41820038']

// fn_8009D71C (caches the energy regeneration rates) rewritten in place: the rate while holding R (+0x3D0) also adds tuning field 245, which only ImperfectLab sets.
const CHARGE_RATE: [number, string, string] = [0x8009d71c,
  '9421fff07c0802a6bfc10008900100147c3f0b787c7e1b787fc3f3783880002d48014149fc000890d01e03cc7fc3f3783880002b48014135fc000890d01e03c47fc3f378' +
  '3880002c48014121fc000890d01e03c8806d91e83880003938a00000483965a5fc000890c1be03ccec000372d01e03d081610000800b00047c0803a6bbcbfff87d615b784e800020',
  '9421fff07c0802a6bfc10008900100147c7e1b783880002d48014151d03e03cc7fc3f3783880002b48014141d03e03c47fc3f3783880002c48014131d03e03c8806d91e8' +
  '3880003938a00000483965b9c1be03ccec010372d01e03d07fc3f378388000f548014105c01e03d0ec00082ad01e03d0800100147c0803a6bbc10008382100104e80002060000000']

// fn_800E1788's event 0x1B (sets the hit's damage, +0x3F8, from tuning field 22 + param) rewritten in place: param 5 reads tuning field 217, which only ImperfectLab sets.
const THROW_DAMAGE: [number, string, string] = [0x800e2338,
  '801f00102c0000024182007c28000002418100182c000000418200242c000001418200404800003c2c0000034182007c2c00000441820098480000287e639b78' +
  '4bfea2697c701b787e038378388000164bfcf4fdfc000890d01303f8480000947e639b784bfea2457c6f1b787de37b78388000174bfcf4d9fc000890d01303f8' +
  '480000707e639b784bfea2217c6e1b787dc37378388000184bfcf4b5fc000890d01303f84800004c7e639b784bfea1fd907f0038807f0038388000194bfcf491' +
  'fc000890d01303f8480000287e639b784bfea1d9907f003c807f003c3880001a4bfcf46dfc000890d01303f848000004',
  '7e639b784bfea2a5809f00102804000440810018280400053880001740820010388000d948000008388400164bfcf521d03303f8480000bc' +
  '60000000'.repeat(46)]

// fn_80114420 (loads each player's SFX bank) rewritten in place from sfxbanks.s: own banks for new characters, one bank per type ID.
const SFX_BANKS: [number, number, string] = [0x80114420, 0x3b4, '7298b504a7cb5aa56a512407733250e5f641ca5b']
const SFX_BANKS_CODE =
  '9421ffc07c0802a6bf21002490010044800d815c2c0000004182013c800d88302c000000408201303c608055386326ac3c8080493884771c4805e1fd7c7f1b783c608055386321104831e3dd2c030000408200203c608055386321104831e3f52c0300004082000c2c1f0000408200e8' +
  '3bc000003ba000003c60805538632110483204617c1e1800408000cc3c608055386321107fc4f3784831d3057c7c1b784831ba6d4bf867297c7b1b78281b001f41810018380000017c00d8307fa900394082008c7fbd03783f4080113b5a45e8881a00002c00000041820048387c0004' +
  '7f44d3784805e1517c791b784800007d387c00047f44d3784805e13d4800006d2c030000418200142c1900004182000c480000594bffffbc7f44d37848000024281b0012418100283d2080113929459c5760103a7c89002e2c04000041820010806d88a838a00001483432153bde0001' +
  '4bffff28800100447c0803a6bb210024382100404e800020881a00003b5a00012c0000004082fff44e800020'
// The game's bank names in .rodata, by type ID.
const SFX_BANK_NAMES: [number, number, string][] = [
  [1, 0x8049790c, 'SFX_Wolv1'], [2, 0x80497900, 'SFX_Iron2'], [3, 0x80497924, 'SFX_Spidey'], [4, 0x80497930, 'SFX_Venom'],
  [5, 0x804979a0, 'SFX_Magneto'], [6, 0x80497978, 'SFX_Elektra'], [7, 0x804979b8, 'SFX_Storm'], [8, 0x804979c4, 'SFX_Torch'],
  [9, 0x8049796c, 'SFX_Devil'], [10, 0x80497918, 'SFX_Thing'], [11, 0x804979ac, 'SFX_Roekel'], [12, 0x80497954, 'SFX_Brigade'],
  [13, 0x80497960, 'SFX_DefCon'], [14, 0x804979d0, 'SFX_Wink'], [15, 0x80497944, 'SFX_AfterShk'], [16, 0x8049793c, 'SFX_Ohm'],
  [17, 0x80497984, 'SFX_Hazmat'], [18, 0x80497990, 'SFX_Heatwave'],
]

export const soundBankName = (internal: string) => `SFX_${internal}`

export function gameSoundBank(typeId: number): string {
  const row = SFX_BANK_NAMES.find(([id]) => id === typeId)
  if (!row) throw new LabError(`no sound bank belongs to type ID ${typeId}`)
  return row[2]
}

export function soundBanks(dol: Uint8Array, internals: string[]): Uint8Array {
  const out = dol.slice()
  const [va, size, digest] = SFX_BANKS
  const at = fileOffset(out, va)
  if (toHex(sha1(out.subarray(at, at + size))) !== digest) throw new LabError(`main.dol differs from GVLE69 at 0x${at.toString(16).toUpperCase()}`)
  const code = fromHex(SFX_BANKS_CODE)
  const table = new Uint8Array(19 * 4)
  for (const [id, name, text] of SFX_BANK_NAMES) {
    if (cstring(out, fileOffset(out, name), fileOffset(out, name) + 0x10) !== text) throw new LabError(`main.dol has no ${text} at 0x${name.toString(16).toUpperCase()}`)
    putU32be(table, 4 * id, name)
  }
  const strings = encodeLatin1(internals.map((n) => [...entityNames(n), soundBankName(n)].join('\0') + '\0').join('') + '\0')
  if (code.length + table.length + strings.length > size) throw new LabError(`fn_80114420 has no room for ${internals.length} characters' sound banks`)
  const body = new Uint8Array(size)
  body.set(code)
  body.set(table, code.length)
  body.set(strings, code.length + table.length)
  out.set(body, at)
  return out
}

const TABLE_REFS: [number, number, number][] = [
  [0x42ece4, 0x42ece8, 0x804ca51c], [0x42ecf8, 0x42ecfc, 0x804cab0c], [0x42ed0c, 0x42ed18, 0x804cb0fc], [0x44c0a8, 0x44c0b8, 0x804cb0fc],
]
// The moved tables go where the arena started, and the arena starts after them.
// OSInit sets its start to __ArenaLo, or to _stack_addr rounded up when booted with a BI2 debug flag below 2.
// Only these two pairs change, the stack itself stays.
export const ARENA_LO = 0x806809c0
const ARENA_REFS: [number, number, number][] = [[0x177bc4, 0x177bc8, ARENA_LO], [0x177bfc, 0x177c00, 0x806809a0]]
const sectionSize = (records: number) => (2 * RECORD * records + 4 * records + 0x1f) & ~0x1f

export interface NewCharacter {
  internal: string
  display: string
  stats: number[]
  altStats: number[]
}

export interface RosterRecord {
  name: string
  key: string
  stats: number[]
  unlocked: number
}

export function recordOffset(table: number, index: number): number {
  return table + RECORD * index
}

export function readRecord(dol: Uint8Array, table: number, index: number): RosterRecord {
  const o = recordOffset(table, index)
  return {
    name: cstring(dol, o, o + 0x20),
    key: cstring(dol, o + 0x20, o + 0x40),
    stats: Array.from({ length: 6 }, (_, i) => i8(dol, o + 0x40 + i)),
    unlocked: i32be(dol, o + 0x48),
  }
}

export function entityNames(internal: string): [string, string] {
  const low = internal.toLowerCase()
  return ['plr_' + low, 'plr_alt' + low.charAt(0).toUpperCase() + low.slice(1)]
}

function field(text: string, size = 0x20): Uint8Array {
  const b = encodeLatin1(text)
  if (b.length >= size) throw new LabError(`${JSON.stringify(text)} does not fit a ${size}-byte field`)
  const out = new Uint8Array(size)
  out.set(b)
  return out
}

function put(out: Uint8Array, off: number, old: Uint8Array, next: Uint8Array) {
  if (!equal(out.subarray(off, off + old.length), old) || old.length !== next.length) {
    throw new LabError(`main.dol differs from GVLE69 at 0x${off.toString(16).toUpperCase()}`)
  }
  out.set(next, off)
}

// The size both lis/ori pairs load, or null when they differ.
export function readEffectCache(dol: Uint8Array): number | null {
  const sizes = EFFECT_CACHE_SIZE.map(([off]) => (((u32be(dol, off) & 0xffff) << 16) | (u32be(dol, off + 4) & 0xffff)) >>> 0)
  return sizes.every((s) => s === sizes[0]) ? sizes[0] : null
}

export function growEffectCache(dol: Uint8Array, size: number): Uint8Array {
  const out = dol.slice()
  for (const [off, old] of EFFECT_CACHE_SIZE) {
    const next = fromHex(old)
    next.set([size >>> 24, (size >>> 16) & 255], 2)
    next.set([(size >>> 8) & 255, size & 255], 6)
    put(out, off, fromHex(old), next)
  }
  return out
}

export function mirrorSkip(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = MIRROR_SKIP
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function bundleFit(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = BUNDLE_FIT
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function skinWait(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = SKIN_WAIT
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function debugEnable(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = DEBUG_ENABLE
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function debugFixes(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  for (const [va, old, next] of [DEBUG_PLAYER, SCENE_NO_MODEL]) put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function chargeRate(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = CHARGE_RATE
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

export function throwDamage(dol: Uint8Array): Uint8Array {
  const out = dol.slice()
  const [va, old, next] = THROW_DAMAGE
  put(out, fileOffset(out, va), fromHex(old), fromHex(next))
  return out
}

// fn_800FB488's button bindings: a count, then 0x50-byte records (room for 32) of up to four {min, max, type, button} steps, a timeout and the action they set.
// Z (button 5) gets a copy of Block's record (step type 3, set while held) for the unused action 19.
const BINDINGS_COUNT = 0x804cc80c
const BINDINGS = 0x804cc810
const BINDING = 0x50
const GAME_BINDINGS = 18
const Z_BUTTON = 5
const Z_LOGICAL = 19
export const Z_ACTIONS = ['stealth', 'costume', 'stats', 'size', 'bullet', 'gun', 'laser', 'impersonate'] as const
export type ZAction = (typeof Z_ACTIONS)[number]
export const Z_SECONDS: [number, number] = [1, 60]
export const Z_SIZE: [number, number] = [0.1, 3.0]
export const Z_SLOW: [number, number] = [0.25, 0.9]

// fn_80137494 (the AI debug display, never called in retail) rewritten from zactions.s, then its table.
const Z_CODE: [number, number, string] = [0x80137494, 0x858, '33246b517b202fa554e0792f4a66b6d4c5a84712']
const Z_ACTIONS_CODE =
  '9421ffc07c0802a690010044bea100147fbfeb78807f05b42c030000418202dc83c300e42c1e0000418202d0813f00088389004c3b600000813f000c2c090000418200088369004c4800152d3fa0800b3bbd18b8801d00007c00f000418201943bbd0018801d00007c00f00041820184' +
  '2c1c0000418202842c1b00004082027c7fc3f3784bf4e9d52c0300004082026c3b0000003c60805538632110482fd3d17c181800408002543c608055386321107f04c378482fa2757c771b78482f89dd3b1800017c03f0004082ffcc3f4080133b5a79e83aba000c801a000470090010' +
  '418200083ab5001c70090100418200083ab5000870090020418200083ab5000470090040418200083ab50004881500002c000000418201e4387700047ea4ab784803b0a12c030000418200347ea4ab78480001f57c952378387700044803b0852c030000418200187ea4ab78480001d9' +
  '38840003549a003a4bffff7cc03a00003d208008c0096cc4fc0100004182001c7fc3f3784bf4f1293d208008c0096cc4fc010000408101743fa0800b3bbd18b8380000027c0903a63d20805981293c2c801d00002c00000041820020801d00047c004850280000fa408000103bbd0018' +
  '4200ffe04800013493dd0000801a0000901d0008801a0004901d000c935d0010801e0308901d00143b200001480000842c1c0000418200707fc3f3784bf4e85d2c03000040820060c03d00083d208008c0096cc4fc0100004182003c3d208059c0493c38c07e0328ec6300b2ec230824' +
  '801d000c700000014082000cc09e03ccec2408ba7fc3f3784bf4d3852c030000418200143d20805980093c2c901d0004480000983b200000933d0000835d0010c03a00083d208008c0096cc8fc010000418200142c19000040820008fc2000904800007d801d000c700000084182000c' +
  '7f23cb7848001131801d000c7000001041820030813a00242c09ffff41820024801e0308540007322c1900004082000c813d0014712900307c004b78901e0308801d000c7000002041820008480114ed2c1900004082ff60baa10014800100447c0803a6382100404e800020807e01bc' +
  '2c0300004d8200203d208008c0496cc44806e36888040000388400012c0000004082fff44e800020380000002c0400004d8200203d20800b392918b8394000027d4903a6814900007c0a20004082002c3d408059814a3c2c800900047d40505038000000280a00fa408000108149000c' +
  '7d4a283940820010392900184200ffc84e800020380000014e8000207d8802a67c641b7838a000044bffff917d8803a67c0303784e8000209421fff07c0802a690010014906100084bf793fd2c030000418200148081000838a000044bffff5d68030001800100147c0803a638210010' +
  '4e8000207d8802a67c641b7838a000024bffff397d8803a62c0000004182000838600000816100004e8000207d8802a638a000024bffff157d8803a62c00000040820008480279b0386000014e8000205408103a38a00010280000044081002038a001003900001c2c04006841820010' +
  '390000202c04009d408200407d8802a67c8b23787c641b784bfffec17d8803a67d645b782c00000041820020812900103929000c7c29442e3d208008c0096cc4fc0100004c8000204bf79f587d8802a67c641b7838a000104bfffe817d8803a62c0000004d82002081290010c0490020' +
  '3d408008c00a6cc4fc0200004d8000209421ffe091810024d0210008d041000c388000864bf79efd3d208008c0096cc8ec000828c021000c3d208008c0496cc4fc00100040810010c0410008ec2100b2ec210024800100247c0803a6382100204e8000204825b815813d00303c09c080' +
  '7c00fe707d290078913d00307fa3eb784828b2ec'
const Z_UPDATE = 0x80137494
const Z_INVULNERABLE = 0x80137830
const Z_AIR_GRAB = 0x8013784c
const Z_AI_EXIT = 0x80137888
const Z_AI_SKIP = 0x801378b0
const Z_CLOTH = 0x801379c8
// fn_803C2CB4 (the cloth effect's update), hooked to hide the cloth while its owner is faded.
const CLOTH_UPDATE: [number, string] = [0x803c2ccc, '7fa3eb78']
// fn_80138868 and fn_80148B50 (only called by the AI debug display) rewritten from zactions.s's .costume and .grow.
const Z_COSTUME: [number, number, string] = [0x80138868, 0x1bc, '61e8152bdf47e9ccfa6ade46acca4702b944d154']
const Z_COSTUME_CODE =
  '9421ffd07c0802a690010034bee1000c7c7f1b78809e01bc2c0400004182009080a4000083a400ac8b8500048b650008380000037f7b0396834500882c1c00004182006c833d00003b0000007c18d800408000505700103a7efa002e7c17c80041820020387900283897002848039d81' +
  '2c0300004182000c3b1800014bffffd07c18da142c1f0000408200087c00da145400103a7d3a002e80090014901900143bbd00043b9cffff4bffff94bae1000c800100347c0803a6382100304e8000207d8802a6c02302ec7c641b7838a000404bffee957d8803a62c0000004d820020' +
  '3d208013c0092a98ec2100244e8000207d8802a63be000003d20800b392918b81c1f00187c89002e38a000404bffee592c00000041820048812401802c0900004182003c81290050c00900d0ec000072d00900d0c00900d4ec000072d00900d4c00900d8ec0000728004018c2c000000' +
  '40820008ec00102ad00900d83bff00012c1f00024180ff947d8803a64e800020000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000' +
  '3d2080548009337c812933807c004840408100083b800000480101b8'
const Z_GROW: [number, number, string] = [0x80148b50, 0x1e0, 'df1294d9c898ae4c8244d1f6ccc7d315012fa7d6']
const Z_GROW_CODE =
  '3d208014392989d839400000380000027c0903a6816900002c0b000041820028c0090004c0290010ec000072c02b0044fc000800408200107c0b20004d820020480000087d2a4b78392900184200ffc8392000002c0500004d8200207d4953794d820020908900003d608008c00b6cc8' +
  'd0090004c0040044d0090010c004004cd00900144e8000207d8802a67fc4f37838a000004bffff6d7d8803a62c0900004d820020c0290004c0490008c069000c3d408059c08a3c38ec630132ec020828fc800210fc04180040810010fc801850fc6020eeec41182ad0490004c0090010' +
  'ec0000b2d01e0044c0090014ec0000b2d01e004cc00900083d408008c02a6cc8fc0208004c820020fc0008004c82002038000000900900004e8000207d8802a67fc4f3787f25cb784bfffed97d8803a62c0900004d8200203d408008c04a6cc8fc2010902c19000041820040801a0004' +
  '700b0010395a000c41820008394a001c700b010041820008394a0008c02a0000ec011028fc0002103d408008c06a6cccec0000f2d009000cd02900084e8000207d8802a6809f00083884ff8838a000004bfffe617d8803a62c09000041820024c0290004393f000c3800000c7c0903a6' +
  'c4090004ec000072d00900004200fff4801e00b04e800020'
const Z_POSE = 0x80148ce0
const Z_RATE = 0x80138928
// fn_80132838 (the AI debug draw, which returns at once in retail) rewritten from zactions.s's .time, starting with blr.
const Z_TIME: [number, number, string] = [0x80132838, 0x274, 'f42b178c70b6270f34a756ab2f73b0dc90bf8c4f']
const Z_TIME_CODE =
  '4e8000209421ffe07c0802a690010024bfc100187c7f1b783d208008c0096cc8d00100083bc000003d20800b392918b81c1e00187c89002e38a0004048004f592c0000004182004881290010800900043949000c700b001041820008394a001c700b010041820008394a0008700b0020' +
  '41820008394a0004c02a0000c0010008fc01000040800008d02100083bde00012c1e00024180ff943d208013c0292a98c0410008c07f00303d408008c08a6cccec630132ec020828fc800210fc04180040810010fc801850fc6020eeec41182ad0492a98c03f0058ec2100b2bbc10018' +
  '800100247c0803a6382100204e800020809e0744808400283d80800c398c9534480000207c641b783d808007398c4954480000107c641b783d808007398c4d647d6802a638a0004048004e6d7d6803a67d8903a62c0000004d8204209421ffe0916100243d20805980093c3490010008' +
  'c0093c38d001000cc0493c3cd04100103d408013c02a2a98ec000824d0093c38ec420072d0493c3c3d408013c02a2a9cec000072fc00001ed80100188001001c90093c344e8004213d2080598001000890093c348001000c90093c388001001090093c3c800100247c0803a638210020' +
  '4e8000209421ffe07c0802a69001002493e1001c90610008d021000c3d208013c0492a983d208008c0296cc8fc02080041820018ec211024d02100103d208008c0496cc448005f1d80610008c021000c481f547d3d208013c0292a983d208008c0496cc8fc01100041820024c0410010' +
  'ec420828c061000cec4200f23d208013c0692aa0ec4200f248005ed983e1001c800100247c0803a6382100204e8000203f800000447a0000c1a00000'
const Z_SCALE = 0x8013283c
const Z_OWN_SLOT = 0x80132928
const Z_OWN_LOGIC = 0x8013293c
const Z_OWN_POSE = 0x8013294c
const Z_STEP = 0x801329fc
// fn_800B1884 (a tuning float: attack damage, run and sprint speed) and fn_80086C80 (damage taken) rewritten in place from zactions.s;
// they also hold its slots and constants.
const Z_TUNING: [number, string, string] = [0x800b1884,
  '9421ffe87c0802a6bfa1000c9001001c7c3f0b787c7d1b787c9e2378801d016c2c000000408200103d208049c029ba6848000020807d016c7fc4f37880bd01704838245dfc000890fc2000904800000481610000800b00047c0803a6bbabfff47d615b784e800020',
  '3804ffea2800008741810008480860448003016c2c0000004182001080a301707c030378483824783d208008c0296cc44e80002000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000060000000']
const Z_TAKEN: [number, string, string] = [0x80086c80,
  '9421ffe87c0802a6bfa1000c9001001c7c3f0b787c7e1b787c9d2378381d00867fc3f3787c0403784802abddfc0008903d208049c1a98758ec0d0028fc2000904800000481610000800b00047c0803a6bbabfff47d615b784e800020',
  '9421fff07c0802a69001001493e1000c7c7f1b78388400864802abed3d208008c0096cc8ec2008287fe3fb78480b0c9583e1000c800100147c0803a6382100104e800020000000003f80000040800000600000006000000060000000']
// fn_80085F4C (is the actor invulnerable) keeps its bit test and asks zactions.s otherwise.
const INVULNERABLE: [number, string] = [0x80085f4c, '9421fff093e1000c7c3f0b787c691b7881690304556007fe7c030378480000048161000083ebfffc7d615b784e800020']
// {site, old instruction, target}: fn_800FB944 (human input update), fn_800E07A4 (air grab), fn_80150200 and fn_80461948 (AI target),
// fn_8014F8BC (AI enemy choice), fn_801A479C (a model's bones posed from its actor's world matrix), fn_801AF790 (the time scale),
// fn_80094E04 (slot update), fn_80074814 and fn_800748A4 (actor passes), fn_80061A10 (Havok step), fn_800BD2D0 and fn_800BD3A8 (state timers).
const Z_HOOKS: [number, string, number][] = [
  [0x800fba50, '48000008', Z_UPDATE], [0x800e09cc, '4bfd028d', Z_AIR_GRAB], [0x80150240, '81610000', Z_AI_EXIT],
  [0x804619b0, '81610000', Z_AI_EXIT], [0x8014fa14, '4800f865', Z_AI_SKIP], [0x801a483c, '801e00b0', Z_POSE],
  [0x801afb8c, '48285ac5', Z_SCALE], [0x80094e88, '480246ad', Z_OWN_SLOT], [0x8007487c, '480000d9', Z_OWN_LOGIC],
  [0x800748f8, '4800046d', Z_OWN_POSE], [0x80061af0, '482c63d5', Z_STEP], [0x800bd30c, '4bfc86f9', Z_RATE], [0x800bd3e4, '4bfc8621', Z_RATE],
]

export const Z_VISIBLE: [number, number] = [0, 0.95]

export interface ZCharacter {
  internal: string
  seconds: number
  regen: boolean
  undetected: boolean
  untouchable: boolean
  visible: number
  costume: boolean
  staged?: boolean
  damage: (number | null)[]
  taken: number | null
  lift: string | null
  run: number | null
  sprint: number | null
  size: number | null
  slow: number | null
  gun: boolean
  laser?: boolean
  impersonate?: { moves: boolean; model: boolean; stats: boolean } | null
}

const LIFT_BITS: Record<string, number> = { light: 0, medium: 0x10, heavy: 0x20 }
const changesStats = (c: ZCharacter) => c.damage.some((v) => v !== null) || c.taken !== null || c.lift !== null || c.run !== null || c.sprint !== null

const branch = (from: number, to: number, link: boolean) => (0x48000000 | ((to - from) & 0x3fffffc) | (link ? 1 : 0)) >>> 0
const word = (v: number) => {
  const b = new Uint8Array(4)
  putU32be(b, 0, v)
  return b
}

function unchanged(dol: Uint8Array, [va, size, digest]: [number, number, string]): number {
  const at = fileOffset(dol, va)
  if (toHex(sha1(dol.subarray(at, at + size))) !== digest) throw new LabError(`main.dol differs from GVLE69 at 0x${at.toString(16).toUpperCase()}`)
  return at
}

function zTable(chars: ZCharacter[]): Uint8Array {
  const parts: Uint8Array[] = []
  for (const c of chars) {
    if (c.seconds !== 0 && !(c.seconds >= Z_SECONDS[0] && c.seconds <= Z_SECONDS[1])) throw new LabError(`a full energy bar lasts ${Z_SECONDS[0]} to ${Z_SECONDS[1]} seconds, not ${c.seconds}`)
    if (c.visible !== 1 && !(c.visible >= Z_VISIBLE[0] && c.visible <= Z_VISIBLE[1])) throw new LabError(`a faded character is ${Z_VISIBLE[0] * 100}% to ${Z_VISIBLE[1] * 100}% visible, not ${c.visible * 100}%`)
    if (c.damage.length !== 5) throw new LabError('Z-button stats need five attack damage values')
    if (c.lift !== null && !Object.hasOwn(LIFT_BITS, c.lift)) throw new LabError(`lifting strength is light, medium or heavy, not ${c.lift}`)
    for (const v of [c.run, c.sprint]) if (v !== null && !(v > 0)) throw new LabError(`a Z run or sprint speed is above 0, not ${v}`)
    if (c.size !== null && !(c.size >= Z_SIZE[0] && c.size <= Z_SIZE[1])) throw new LabError(`a Z size is ${Z_SIZE[0]} to ${Z_SIZE[1]} times the character's, not ${c.size}`)
    if (c.slow !== null && !(c.slow >= Z_SLOW[0] && c.slow <= Z_SLOW[1])) throw new LabError(`Bullet Time's world speed is ${Z_SLOW[0] * 100}% to ${Z_SLOW[1] * 100}%, not ${c.slow * 100}%`)
    const stats = changesStats(c)
    const speeds = c.run !== null || c.sprint !== null
    const names = encodeLatin1(entityNames(c.internal).join('\0') + '\0')
    const at = (stats ? 40 : 12) + (speeds ? 8 : 0) + (c.size !== null ? 4 : 0) + (c.slow !== null ? 4 : 0)
    const entry = new Uint8Array(at + ((names.length + 3) & ~3))
    putF32be(entry, 0, c.seconds)
    putU32be(entry, 4, (c.regen ? 1 : 0) | (c.undetected ? 2 : 0) | (c.untouchable ? 4 : 0) | (c.costume ? (c.staged ? 512 : 8) : 0) | (stats ? 16 : 0) | (c.size !== null ? 32 : 0) | (c.slow !== null ? 64 : 0) | (c.gun ? 128 : 0) | (speeds ? 256 : 0) | (c.laser ? LASER_FLAG : 0) |
      (c.impersonate?.moves ? IMP_MOVES : 0) | (c.impersonate?.model ? IMP_MODEL : 0) | (c.impersonate?.stats ? IMP_STATS : 0))
    putF32be(entry, 8, c.visible)
    if (stats) {
      c.damage.forEach((v, i) => putF32be(entry, 12 + 4 * i, v ?? -1))
      putF32be(entry, 32, c.taken ?? -1)
      putU32be(entry, 36, c.lift === null ? 0xffffffff : LIFT_BITS[c.lift])
    }
    if (speeds) {
      putF32be(entry, 40, c.run ?? -1)
      putF32be(entry, 44, c.sprint ?? -1)
    }
    if (c.size !== null) putF32be(entry, at - (c.slow !== null ? 8 : 4), c.size)
    if (c.slow !== null) putF32be(entry, at - 4, c.slow)
    entry.set(names, at)
    parts.push(entry)
  }
  parts.push(new Uint8Array(16))
  return concat(parts)
}

export function zActions(dol: Uint8Array, chars: ZCharacter[]): Uint8Array {
  const out = dol.slice()
  const block = fileOffset(out, BINDINGS)
  if (u32be(out, block) !== 1 || u32be(out, block + 0x48) !== 0) throw new LabError(`main.dol differs from GVLE69 at 0x${block.toString(16).toUpperCase()}`)
  const z = out.slice(block, block + BINDING)
  putU32be(z, 0x10, Z_BUTTON)
  putU32be(z, 0x48, Z_LOGICAL)
  put(out, fileOffset(out, BINDINGS + BINDING * GAME_BINDINGS), new Uint8Array(BINDING), z)
  put(out, fileOffset(out, BINDINGS_COUNT), word(GAME_BINDINGS), word(GAME_BINDINGS + 1))

  const code = fromHex(Z_ACTIONS_CODE)
  const table = zTable(chars)
  if (code.length + table.length > Z_CODE[1]) throw new LabError(`fn_80137494 has no room for ${chars.length} characters' Z-button actions`)
  const body = new Uint8Array(Z_CODE[1])
  body.set(code)
  body.set(table, code.length)
  out.set(body, unchanged(out, Z_CODE))
  for (const [fn, hex] of [[Z_COSTUME, Z_COSTUME_CODE], [Z_GROW, Z_GROW_CODE], [Z_TIME, Z_TIME_CODE]] as const) {
    const more = new Uint8Array(fn[1])
    more.set(fromHex(hex))
    out.set(more, unchanged(out, fn))
  }

  const [fn, old] = INVULNERABLE
  // lwz r0,0x304(r3); clrlwi. r0,r0,31; beq +12; li r3,1; blr; b invulnerable
  const next = concat([fromHex('80030304540007ff4182000c386000014e800020'), word(branch(fn + 0x14, Z_INVULNERABLE, false)), fromHex('60000000'.repeat(6))])
  put(out, fileOffset(out, fn), fromHex(old), next)
  for (const [site, instruction, target] of Z_HOOKS) put(out, fileOffset(out, site), fromHex(instruction), word(branch(site, target, true)))
  for (const [fva, before, after] of [Z_TUNING, Z_TAKEN]) put(out, fileOffset(out, fva), fromHex(before), fromHex(after))
  put(out, fileOffset(out, CLOTH_UPDATE[0]), fromHex(CLOTH_UPDATE[1]), word(branch(CLOTH_UPDATE[0], Z_CLOTH, false)))
  return out
}

// gun.s, in a text section of its own where the arena started (the arena then starts after it), then its table.
const GUN_CODE =
  '9421ffb07c0802a690010054bec10020dbe1004883bf00087fdcf3783d80801a398cd5e07d8903a64e80042148000f65389dff887c9d237848000f1d7d3b4b79418202087d785b78813c000088090009895b00037c005040418001f0835c0064881b0000540030327f3a02147fa4eb78' +
  '38a000803d808013398c77cc7d8903a64e8004217c1703782c170000408200107f03c37848000e5d7c771b7848001a2d3bebffc4881b000470000002418200243d2080548009337c812933807c004840408100103ae00001c01f0010d018000c3d20805980693c2c8018001090780010' +
  '7c6018502803006440810008386000643c004330900100189061001cc8210018c81f0028fc210028fc200818c01b006cec210032c058000c2c1700004182001cec42082ac01f0010fc02004040810020fc40009048000018ec420828c01f0000fc02004040800008fc400090d058000c' +
  'ecc2102a3ae00000c01f000cfc020040418000103ae00001c01f0018ecc03028ece6302ac01f001cece03828ed0601b2efe801f27f23cb78389b001888bb000254a530327cba2a14480000c9c01f0000fc1f0040408100147f83e3787f64db787f25cb7848000f292c17000041820070' +
  '893b0001552930327d3a4a143929fffc3959fffc380000107c0903a684090004940a00044200fff88adb0007281600ff4182003c56c330327c7a1a14389b00e088bb000254a530327cba2a1448000055807c00a856c020367c630214389b011056c530327cba2a14480000e5807c00a8' +
  '881b0000540020367c630214389b000c7f25cb78480000c9cbe10048bac10020800100547c0803a6382100504e8000207ca92b787c8a23787c6b1b78380000047c0903a6c02a0000c04a0004c06a0008c0090000ec810032c0090010ec82203ac0090020ec83203ac0090004eca10032' +
  'c0090014eca2283ac0090024eca3283ac0090008ecc10032c0090018ecc2303ac0090028ecc3303a4240001cd08b0000d0ab0004d0cb0008394a000c396b00104bffff94c0090030ec84002ac0090034eca5002ac0090038ecc6002ad08b0000d0ab0004d0cb00084e800020c0240000' +
  'c0440004c0640008394000007c05542eec810032396a00107c055c2eec82203a396a00207c055c2eec83203a396a00307c055c2eec84002a7c83552e394a00042c0a000c4180ffc84e8000202c0500004082002428040005418201602804001341820158280400224180000c28040025' +
  '40810148280400604180001028040063408100384800010c280400274180010428040040418100fc2804002e418200f428040036418200ec2804003a418200e42804003d418200dc9421ffc07c0802a690010044bfa10034906100089081000c90a1001090c10014d0210018d041001c' +
  'd061002048000b9d8081000848000b597d3f4b79418200708081000838a000803d808013398c77cc7d8903a64e8004212c000000418200503bc0014e8001000c2800003640810018280000604182001028000061418200083bc0014f80610008480000d92c0300003860ffff41820058' +
  '8081000848000af18001000c900b000893c1000c806100088081000c80a1001080c10014c0210018c041001cc0610020bba10034800100447c0803a6382100409421ffb83d808009398c7cec7d8903a64e800420bba10034800100447c0803a6382100404e8000209421ffc07c0802a6' +
  '90010044bfa10034906100089081000c90a1001090c10014d0210018d041001cd06100207c641b7848000a5d2c0900004182ff7480610008480005bd480005994082ff643860ffff800100447c0803a6382100404e8000209421ffe07c0802a690010024bfc100187c7f1b787c641b78' +
  '48000a157d3e4b78c00b000c3c003f8090010008c0210008fc00080038600000408200587d635b78480009c52c03000038600000408200447fe3fb78c03e00083d808008398c4b687d8903a64e8004212c03000038600000418200207fe3fb78c03e00083d808008398c4a607d8903a6' +
  '4e80042138600001bbc10018800100247c0803a6382100204e8000209421ffe07c0802a690010024906100089081000c48000825806100088081000c800100247c0803a63821002028040001418001b028040002418101a89421ffe07c0802a690010024bf8100107c7f1b787c9c2378' +
  '480009717fe3fb783d80800d398cc5e07d8903a64e8004217c7e1b787c641b78480009157d3d4b794182014c93eb00147fc4f37838a000803d808013398c77cc7d8903a64e8004212c000000418201282c1c0001418201087fc3f3784800044948000425418200f82c03014f418200f0' +
  '881d000470000001418200247fe3fb78388000013d80800d398cc1487d8903a64e8004212c030000408200187fe3fb787f84e378480000fd2c030000418200b0881f0008280000024180009c28000004418100947fe3fb783d80800d398cda207d8903a64e8004212c03000040820078' +
  '7fc3f3784bfffe252c030000418200707fc4f3784800084138000000900b0008480013a97d695b787fc3f378881f00083880014e28000002418200143880015128000003418200083880015038a0000038c00000c029fff4c049fff8c069fffc3d808009398c7ce87d8903a64e800421' +
  '4800000c386000014800000838600000bb810010800100247c0803a6382100204e8000207fe3fb787f84e378bb810010800100247c0803a6382100209421ffe03d80800d398cc0c07d8903a64e8004209421ffe03d80800d398cc0c07d8903a64e8004202c0500044082010c88030008' +
  '280000024180010028000004418100f89421ffd07c0802a690010034bfa10024906100089081000c90a1001090c1001490e100187c7f1b78480007797fe3fb783d80800d398cc5e07d8903a64e8004217c7e1b787c641b784800071d2c090000418200807d3d4b787fc3f37848000279' +
  '480002554082006c38000056981f0409881d011c981f040a38000000901f041438000003981f040b38000015981f040c7fe3fb783880000038a0000038c0000138e000003d80800f398c0c707d8903a64e80042138000000981f040abba10024800100347c0803a6382100304e800020' +
  '806100088081000c80a1001080c1001480e10018bba10024800100347c0803a6382100309421ffd03d80800d398cdf887d8903a64e8004209421ffe07c0802a69001002493e1001c906100089081000c7c7f1b787c641b784800063d2c09000041820048812b00142c0900004182003c' +
  '88090008280000024180003028000004418100287fe3fb784800017d480001594082001883e1001c800100247c0803a6382100204e800020806100088081000c83e1001c800100247c0803a6382100209421ffe83d80800a398caecc7d8903a64e8004203804ffff2c00005641820024' +
  '386000002c0000004d800020386000032c0000034d8100207c0303784e8000203800000090030414386000564e8000209421fff07c0802a69001001493e1000c7c7f1b78480000e12c03014e4182000c2c03014f408200247fe4fb78480005592c09000041820014800b00082c000000' +
  '418200087c03037883e1000c800100147c0803a6382100104e8000209421ffe07c0802a69001002490610008d021000c8001000c2c000000408100344800054580810008480005012c09000041820020800b000c2c00000040810014800100247c0803a6382100204e80002080610008' +
  'c021000c800100247c0803a6382100209421fff03d808008398c6a307d8903a64e8004202c03014e4d8200202c0301504d8200202c0301524d8200202c0301514e8000209421fff03d80800a398cb0507d8903a64e8004208803040b28000003408202d48803040c28000015408202c8' +
  '9421ff607c0802a6900100a4bee1007c906100089081000c90a1001090c1001490e100187c781b78480004797f03c3783d80800d398cc5e07d8903a64e8004217c7e1b787c641b784800041d7d3d4b79418202507d7c5b788b7d01202c1b000041820240813c00182c0900004182001c' +
  '3d408059800a3c2c7c0900502c0000003860000041800208393804083941001b380000107c0903a68c0900019c0a00014200fff8393e0074394100283800000c7c0903a684090004940a00044200fff848000f193bebffc438000001900b00943b4000003b2000002c1a000041820114' +
  '3921001b39580408380000107c0903a68c0900019c0a00014200fff83800000090180414574918387d29ea14c0c90130c0e90134c021003cc0410040c0610044ec8608bceca6107aecc3382aed010072ed0240baed0340faed240132ed25497aed2649bac01f0024fc080040408100a4' +
  'fc0900404081009cfd404034c19f000cc1bf0014ed6a02b2ed6b0232ed6b6b3ced4a02f2ed6a02b2ed6b0232ed6b6b3ced4a02f2ed6a02b2ed6b0232ed6b6b3ced4a02f2ed0802b2fd404834c19f000cc1bf0014ed6a02b2ed6b0272ed6b6b3ced4a02f2ed6a02b2ed6b0272ed6b6b3c' +
  'ed4a02f2ed6a02b2ed6b0272ed6b6b3ced4a02f2ed0802b2ec840232eca50232ecc60232d09e0088d0be008cd0de0090806100088081000c80a1001080c1001480e10018480000d52c1a0000408200087c791b783b5a00017c1ad8004180febc39210028395e00743800000c7c0903a6' +
  '84090004940a00044200fff848000d9d38000000900b00943d408059814a3c2c801d01242c000000418200147c0052154082000838000001901c0018801d01282c0000004182001438000001901c001c38000000901c00207f23cb78bae1007c800100a47c0803a6382100a04e800020' +
  '806100088081000c80a1001080c1001480e10018bae1007c800100a47c0803a6382100a09421fe903d80800f398c0c747d8903a64e8004209421fe903d80800f398c0c747d8903a64e8004207d8802a648000ce97d8803a6800b00942c0000004182000c38000000901f0050801f0018' +
  '4e8000209421ffe07c0802a690010024bfa100147c7f1b78480001797fe3fb783d80800d398cc5e07d8903a64e8004217c7e1b787c641b784800011d2c0900004182009c7d7d5b78801d001c2c0000004182008c881f0008280000024180008028000004418100787fc3f3784bfffc59' +
  '4bfffc35418200682c03014f4182006038000000901d001c813d0004800901283d408059814a3c2c7c0052154082000838000001901d002048000c217d695b787fc3f3783880015238a0000038c00000c029fff4c049fff8c069fffc3d808009398c7ce87d8903a64e800421bba10014' +
  '800100247c0803a6382100204e8000208003001c2c0000004082002c812300202c090000418200183c60805980033c2c7c0900502c0000004180000c386000004e800020386000014e800020812300182c0900004182ffbc3d408059800a3c2c7c0900502c0000004080ffa838600001' +
  '4e8000207d4802a648000b717d4803a6396b0004380000047c0903a6812b00007c0920004082000c812b00044e800020396b00244200ffe8392000004e8000209421ffd07c0802a690010034bf21001448000b297d7f5b783d20805980093c2c813f00007c00480041820110901f0000' +
  '3bc000002c1e0004408001001f9e00247f9cfa143b2000003b4000003c608055386321103d808043398c49007d8903a64e8004217c1e1800408000983c608055386321107fc4f3783d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b78' +
  '837f00983b5f009c2c1b000040810050387d0004389a00a03d808017398c26547d8903a64e8004212c03000041820034387d0004389a00c03d808017398c26547d8903a64e8004212c030000418200143b5a01b03b7bffff4bffffb03b400000801c00047c00c8004182002038000000' +
  '901c000c901c0010901c0014901c001c901c0020901c0024933c0004935c00083bde00014bffff00bb210014800100347c0803a6382100304e8000209421fe807c0802a690010184bee1015083a30064838300a87c9e23787cbb2b788b5e000338610010389e004888be000554a53032' +
  '7cbd2a14480004c538610020389e005488be000654a530327cbd2a14480004ad38610030389e006088be000154a530327cbd2a144800049538610040389e00607f65db7848000485386100403881004038a10030480004c1386100403881003038a10040fc20f890480004d138610050' +
  '3881002038a100104800049d3881005048000505d0210108386100603881003038a100204800048138810060480004e9d021010c386100603881004038a1001048000465386100703881006048000531c01f0020fc0100404081023cc0410108c061010cec821828fc802210ec84002a' +
  'eca2182aeca50028fc01204040800008fc202090fc01284040810008fc202890d02101103881005038a1007048000451fc200850386100803881005038a10070480004193861008038810080480004c1c01f0020fc010040408101ccc0410108c061010cc0810110eca200b2eca4293a' +
  'eca328fcecc20132ecc6302aeca53024c0ff0010fc05384040810008fca03890fd003850fc05404040800008fca04090d0a10114ecc5397cc03f0000c01f0024fc06004040810044fd203034c19f000cc1bf0014ed690272ed6b01b2ed6b6b3ced2902f2ed690272ed6b01b2ed6b6b3c' +
  'ed2902f2ed690272ed6b01b2ed6b6b3ced2902f2ec260272ec2100b2d0210118c0210114ec2100b2386100903881001038a1007048000345c0210118386100903881009038a1008048000331c0210110386100a03881001038a100704800031d386100b038810050480003c5386100c0' +
  '3881009038a10010480002dd386100c0388100c0480003a9386100d0388100b038a100c04800066d386100e0388100d04800048d7fa3eb78389e007038a100e038c100107f47d3787f88e3784800018d386100303881003038a100e038c10010480003e1386100b03881003038a10090' +
  '48000275386100b0388100b048000341386100c0388100a038a1009048000259386100c0388100c048000325386100d0388100b038a100c0480005e9386100e0388100d0480004097fa3eb78389e008038a100e038c100907f47d3787f88e37848000109893e0001552930327efd4a14' +
  '38c0000038e000007c37342e7c5b3c2eec6100b2390600107c37442e392700107c5b4c2eec6118ba390600207c37442e392700207c5b4c2eec6118ba1d4600037d4a3a14394a01207c61552e38e700042c07000c4180ffb438c600042c06000c4180ffa4386100d0388101204800040d' +
  'c0230000c0430004c0630008c083000cc01f0010eca0f828ec212ffaec4207f2ec6307f2ec8407f2d0230000d0430004d0630008d083000c48000559386100e0388100d04800032938610030389e00607ee5bb78480000f57fa3eb78389e009038a100e038c100307f47d3787f88e378' +
  '48000019bae10150800101847c0803a6382101804e8000209421ffc07c0802a690010044bec100107c781b787c9923787cba2b787cdb33787cfc3b787d1d43783bc000007c1ee0004080007c57c9e8fe7d3948ae57ca077e7d295430712900014182005c57c930327ef84a143ac00000' +
  '7c77b2147c641b787f45d37838df0000480002013ad600102c1600304180ffe4387700307c641b787f45d3787f66db78480001e157c920367c7d4a147c641b787f45d3787f66db78480001c93bde00014bffff84bac10010800100447c0803a6382100404e800020c0240000c0440004' +
  'c064000838c0000038e600307c053c2e7c85342eec81013a38e600107c053c2eec82203a38e600207c053c2eec83203a7c83352e38c600042c06000c4180ffcc4e80002038c000007c04342e7c45342eec0010287c03352e38c600042c06000c4180ffe84e80002038c000007c05342e' +
  '7c44342eec01103a7c03352e38c600042c06000c4180ffe84e800020c0240000c0050000ec210032c0440004c0050004ec22083ac0440008c0050008ec22083a4e8000207c8523787d4802a64bffffd17d4803a6c01f0024fc0100404181000cc03f00004e800020fc400834c19f000c' +
  'c1bf0014ed6200b2ed6b0072ed6b6b3cec4202f2ed6200b2ed6b0072ed6b6b3cec4202f2ed6200b2ed6b0072ed6b6b3cec4202f2ec2100b24e8000207c8523787d4802a64bffff697d4803a6c01f0024fc0100404181000cc03f00004e800020fc400834c19f000cc1bf0014ed6200b2' +
  'ed6b0072ed6b6b3cec4202f2ed6200b2ed6b0072ed6b6b3cec4202f2ed6200b2ed6b0072ed6b6b3cec4202f2ec2100b238c000007c04342eec0000b27c03352e38c600042c06000c4180ffec4e800020c1460000c1660004c1860008c0240000ec215028c0440004ec425828c0640008' +
  'ec636028c0050000ec81503ac005000cec82203ac0050018ec83203ac0050004eca1583ac0050010eca2283ac005001ceca3283ac0050008ecc1603ac0050014ecc2303ac0050020ecc3303ad0830000d0a30004d0c300084e800020c0240000c0440004c0640008c084000ceca2102a' +
  'ecc3182aece4202aed020172ed2301b2ed4401f2c01f0010ed69502aed605828d1630000ed68502aed605828d1630010ed68482aed605828d1630020ed0201b2ed2101f2ed68482ad1630004ed684828d163000ced0201f2ed2101b2ed684828d1630008ed68482ad1630018ed0301f2' +
  'ed210172ed68482ad1630014ed684828d163001c4e800020c0240000c0440010c0640020c01f0010ec80082aec84102aec84182aeca0082aeca51028eca51828ecc00828ecc6102aecc61828ece00828ece71028ece7182ac0240014c044001ced011028ed21102ac0240018c0440008' +
  'ed411028ed61102ac0240004c044000ced811028eda1102a38c00000fc202090fc0508404081000c38c00001fc202890fc0608404081000c38c00002fc203090fc0708404081000838c000032c06000040820018d0830000d1030004d1430008d183000c4800004c2c06000140820018' +
  'd1030000d0a30004d1a30008d163000c480000302c06000240820018d1430000d1a30004d0c30008d123000c48000014d1830000d1630004d1230008d0e3000cc0230000c01f0000fc0100404080007438c000007c23342efc2008507c23352e38c600042c0600104180ffec48000054' +
  'c0240000c0440004c0640008c0850000c0a50004c0c50008c01f0010ece1013aece2397aece339bad0e30000ec0201b2ec03017cd0030004ec030132ec0101bcd0030008ec010172ec02013cd003000cc0230000c0430004c0630008c083000ceca10072eca228baeca328faeca4293a' +
  'c01f0024fc05004041810020c03f0010c05f0000d0230000d0430004d0430008d043000c4e800020fcc02834c19f000cc1bf0014ed6601b2ed6b0172ed6b6b3cecc602f2ed6601b2ed6b0172ed6b6b3cecc602f2ed6601b2ed6b0172ed6b6b3cecc602f2ec2101b2ec4201b2ec6301b2' +
  'ec8401b2d0230000d0430004d0630008d083000c4e8000207c0802a6429f00057d6802a67c0803a6396b004c4e8000200000000000000000000000003f0000003f8000003fc00000400000004040000038d1b7172b8cbccc433000000000000041f0000040f00000bf800000'
export const GUN_POSE = 0, GUN_PLAY = 0x35c, GUN_PRESSED = 0x5cc, GUN_EVENT = 0x7d4, GUN_STOP = 0x8f8, GUN_PICK = 0x994, GUN_MOTION = 0x9d0,
  GUN_RAGE = 0xa2c, GUN_LAUNCH = 0xad8, GUN_NOLOCK = 0xddc, GUN_DATA = 0x1b1c
const GUN_PLAYERS = 4
// The slots per player, the burst flag, the count, then the entries, as gun.s's header lays them out.
const GUN_SLOT = 36
export const GUN_COUNT = 8 + GUN_SLOT * GUN_PLAYERS, GUN_ENTRIES = GUN_COUNT + 4
// main.dol's entries add the burst after the fields they share with gunTableLE's
export const GUN_ENTRY_SIZE = 0x1b0, GUN_ENTRY_SIZE_LE = 0x120
export const GUN_PELLETS = 16
// fn_801A479C's bl fn_8019D5E0, and the first instructions of fn_80097CE8, fn_800CC0BC, fn_8009B04C, fn_800CDF84, fn_8009AEC8 and fn_80086A2C.
const GUN_POSE_SITE: [number, string] = [0x801a4a08, '4bff8bd9']
const GUN_PLAY_SITE: [number, string] = [0x80097ce8, '9421ffb8']
const GUN_PRESSED_SITE: [number, string] = [0x800cc0bc, '9421ffe0']
const GUN_MOTION_SITE: [number, string] = [0x8009b04c, '9421fff0']
const GUN_EVENT_SITE: [number, string] = [0x800cdf84, '9421ffd0']
const GUN_STOP_SITE: [number, string] = [0x8009aec8, '9421ffe8']
const GUN_RAGE_SITE: [number, string] = [0x80086a2c, '9421fff0']
// fn_800F0C70's first instruction, and its lwz r0, 24(r31) once the target is picked: only with a burst gun.
const GUN_LAUNCH_SITE: [number, string] = [0x800f0c70, '9421fe90']
const GUN_NOLOCK_SITE: [number, string] = [0x800f0fd4, '801f0018']
// fn_800E1788's event 0x4E (the projectile pick) asks gun_pick instead.
const GUN_PICK_SITE: [number, string] = [0x800e1efc, '813f00103809ffff2c0000004180001c813f00103809ffff2c00000340810008380000034800000838000000']
// Event 0x4E with this value picks tuning field 176 (90 + 86), which no character sets, for the bullet.
export const GUN_PICK_VALUE = 87
export const GUN_FIELD = 176
// The shots standing, in the air, running and walking.
export const GUN_MOTIONS = { ground: 'action1', air: 'action2', run: 'action3', walk: 'action4' }
export const GUN_RELOAD = 'action5'

export interface GunCharacter {
  internal: string
  bone: number
  hand: number
  anchor: number
  nodes: number
  automatic: boolean
  energy: number
  bind: [number, number, number]
  k: number[] // 4x3 row-vector transform from the anchor's skin matrix to the gun's
  swap: { bone: number; bind: [number, number, number]; k: number[] } | null
  upper: number
  fore: number
  arm: [number, number, number][]
  draw: number
  moves: number[][]
  burst?: { fan: [number, number][]; cooldown: number; reload: number } | null // pellets' [tan, rise], ms, ms
  cutscenes?: boolean // in the hand through every cutscene
  flash?: number // the shots' launch-effect index (field 94 + it), 0 none
}

export const GUN_DRAW = 0.3

function gunTable(guns: GunCharacter[]): Uint8Array {
  const out = new Uint8Array(GUN_ENTRIES + GUN_ENTRY_SIZE * guns.length)
  putU32be(out, GUN_COUNT, guns.length)
  gunEntries(out, GUN_ENTRIES, guns, putF32be, GUN_ENTRY_SIZE)
  guns.forEach((g, i) => {
    const o = GUN_ENTRIES + GUN_ENTRY_SIZE * i
    if (g.cutscenes) out[o + 4] |= 2
    if (!g.burst) return
    const n = g.burst.fan.length
    if (n < 2 || n > GUN_PELLETS) throw new LabError(`a burst fires 2 to ${GUN_PELLETS} pellets, not ${n}`)
    out[o + 0x120] = n
    putU32be(out, o + 0x124, g.burst.cooldown)
    putU32be(out, o + 0x128, g.burst.reload)
    g.burst.fan.forEach(([t, r], j) => { putF32be(out, o + 0x130 + 8 * j, t); putF32be(out, o + 0x134 + 8 * j, r) })
  })
  return out
}

export function gunTableLE(guns: GunCharacter[]): Uint8Array {
  const out = new Uint8Array(4 + GUN_ENTRY_SIZE_LE * guns.length)
  putU32le(out, 0, guns.length)
  gunEntries(out, 4, guns, putF32le, GUN_ENTRY_SIZE_LE)
  return out
}

function gunEntries(out: Uint8Array, at: number, guns: GunCharacter[], putF32: (d: Uint8Array, o: number, v: number) => void, size: number) {
  guns.forEach((g, i) => {
    const o = at + size * i
    if (g.k.length !== 12 || (g.swap && g.swap.k.length !== 12)) throw new LabError('a gun holster is a 4x3 matrix')
    if (g.arm.length !== 3 || g.moves.length !== 3) throw new LabError("a gun's arm is an upper arm, forearm and hand")
    if (g.moves.some((bones) => bones.some((b) => b >= 128))) throw new LabError("the gun's arm has a bone past the 128 a reach can move")
    out.set([g.bone, g.hand, g.anchor, g.nodes, g.automatic ? 1 : 0, g.upper, g.fore, g.swap?.bone ?? 0xff], o)
    putF32(out, o + 8, g.energy)
    g.bind.forEach((v, j) => putF32(out, o + 0xc + 4 * j, v))
    g.k.forEach((v, j) => putF32(out, o + 0x18 + 4 * j, v))
    g.arm.flat().forEach((v, j) => putF32(out, o + 0x48 + 4 * j, v))
    putF32(out, o + 0x6c, 1 / (1000 * g.draw))
    g.moves.forEach((bones, j) => bones.forEach((b) => { out[o + 0x70 + 0x10 * j + (b >> 3)] |= 1 << (b & 7) }))
    entityNames(g.internal).forEach((name, j) => out.set(field(name), o + 0xa0 + 0x20 * j))
    if (g.swap) {
      g.swap.k.forEach((v, j) => putF32(out, o + 0xe0 + 4 * j, v))
      g.swap.bind.forEach((v, j) => putF32(out, o + 0x110 + 4 * j, v))
    }
    if (g.flash !== undefined && (g.flash < 0 || g.flash > 3)) throw new LabError(`a launch-effect index is 0 to 3, not ${g.flash}`)
    out[o + 0x11c] = g.flash ?? 0
  })
}

// Needs zActions first: the gun is drawn while the character's Z slot is live (gun.s calls its stealth_test).
// body in a new text section where the arena started, which then starts after it.
// A free text section, or with none free, the last added one grown, when it ends at both the file's end and the arena.
function textSection(dol: Uint8Array, body: Uint8Array): [Uint8Array, number] {
  const size = (body.length + 0x1f) & ~0x1f
  const lo = arenaLo(dol)
  const at = (dol.length + 0x1f) & ~0x1f
  const slots = [2, 3, 4, 5, 6], length = (i: number) => u32be(dol, 0x90 + 4 * i)
  const slot = slots.find((i) => !length(i))
  const grow = slot === undefined ? slots.find((i) => length(i) && u32be(dol, 4 * i) + length(i) === at && u32be(dol, 0x48 + 4 * i) + length(i) === lo) : undefined
  if (slot === undefined && grow === undefined) throw new LabError('main.dol has no free text section')
  const out = new Uint8Array(at + size)
  out.set(dol)
  out.set(body, at)
  if (grow !== undefined) putU32be(out, 0x90 + 4 * grow, length(grow) + size)
  else {
    putU32be(out, 4 * slot!, at)
    putU32be(out, 0x48 + 4 * slot!, lo)
    putU32be(out, 0x90 + 4 * slot!, size)
  }
  for (const [lis, addi] of ARENA_REFS) retarget(out, lis, addi, address(out, lis, addi), lo + size)
  return [out, lo]
}

export function gun(dol: Uint8Array, guns: GunCharacter[]): Uint8Array {
  if (guns.length > GUN_PLAYERS) throw new LabError(`main.dol has room for ${GUN_PLAYERS} characters' guns, not ${guns.length}`)
  const [out, lo] = textSection(dol, concat([fromHex(GUN_CODE), gunTable(guns)]))
  const [pose, poseOld] = GUN_POSE_SITE
  put(out, fileOffset(out, pose), fromHex(poseOld), word(branch(pose, lo + GUN_POSE, true)))
  for (const [[site, old], to] of [[GUN_PLAY_SITE, GUN_PLAY], [GUN_PRESSED_SITE, GUN_PRESSED], [GUN_MOTION_SITE, GUN_MOTION], [GUN_EVENT_SITE, GUN_EVENT],
    [GUN_STOP_SITE, GUN_STOP], [GUN_RAGE_SITE, GUN_RAGE]] as const) {
    put(out, fileOffset(out, site), fromHex(old), word(branch(site, lo + to, false)))
  }
  if (guns.some((g) => g.burst)) {
    put(out, fileOffset(out, GUN_LAUNCH_SITE[0]), fromHex(GUN_LAUNCH_SITE[1]), word(branch(GUN_LAUNCH_SITE[0], lo + GUN_LAUNCH, false)))
    put(out, fileOffset(out, GUN_NOLOCK_SITE[0]), fromHex(GUN_NOLOCK_SITE[1]), word(branch(GUN_NOLOCK_SITE[0], lo + GUN_NOLOCK, true)))
  }
  const [pick, pickOld] = GUN_PICK_SITE
  put(out, fileOffset(out, pick), fromHex(pickOld), pickCall(pick, lo + GUN_PICK))
  return out
}

// The pick site's code once it asks fn (r3 = controller, r4 = value) for the pick.
const pickCall = (pick: number, fn: number) =>
  concat([fromHex('7e639b78809f0010'), word(branch(pick + 8, fn, true)), fromHex('7c601b784800001c'), fromHex('60000000'.repeat(6))])

// props.s, in a text section of its own like the gun's, then its table.
const PROPS_CODE =
  '9421ffb07c0802a690010054be81001083bf00087fdcf378480003e5818b00047d8903a64e800421480002b1389dff884800026d7d3b4b7941820140813c000088090009895b00407c0050404180012c835c0064387dff88480002317c781b783ae00000' +
  '881b00417c1700004080010c56f630323ad600447ed6da143a8000003aa000ff393b0144895b00422c0a000040810034a00900007c00c0004082001c880900027c00b800408200103a8000018aa900034800001039290004394affff4bffffcc88760000' +
  '546330327c7a1a142c1400004182006888b60001281500ff41820018393503447c1b48ae280000ff418200087c05037854a530327cba2a14281500ff418200181c950030388401c47c84da144800007948000038380000107c0903a63925fffc3943fffc' +
  '84090004940a00044200fff8480000183896001088b6000254a530327cba2a144800004188160000807c00a8540920367c634a14540530327cba2a1438960004480000cd3af700014bfffef0ba810010800100547c0803a6382100504e8000207ca92b78' +
  '7c8a23787c6b1b78380000047c0903a6c02a0000c04a0004c06a0008c0090000ec810032c0090010ec82203ac0090020ec83203ac0090004eca10032c0090014eca2283ac0090024eca3283ac0090008ecc10032c0090018ecc2303ac0090028ecc3303a' +
  '4240001cd08b0000d0ab0004d0cb0008394a000c396b00104bffff94c0090030ec84002ac0090034eca5002ac0090038ecc6002ad08b0000d0ab0004d0cb00084e800020c0240000c0440004c0640008394000007c05542eec810032396a00107c055c2e' +
  'ec82203a396a00207c055c2eec83203a396a00307c055c2eec84002a7c83552e394a00042c0a000c4180ffc84e8000209421fff03d80800a398cb0507d8903a64e8004207d4802a64800015d7d4803a6396b0008380000047c0903a6812b00007c092000' +
  '4082000c812b00044e800020396b00084200ffe8392000004e8000209421ffd07c0802a690010034bf210014480001157d7f5b783d20805980093c2c813f00007c004800418200e8901f00003bc000002c1e0004408000d857dc18387f9cfa143b200000' +
  '3b4000003c608055386321103d808043398c49007d8903a64e8004217c1e1800408000983c608055386321107fc4f3783d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b78837f00283b5f002c2c1b0000' +
  '40810050387d00047f44d3783d808017398c26547d8903a64e8004212c03000041820034387d0004389a00203d808017398c26547d8903a64e8004212c030000418200143b5a03503b7bffff4bffffb03b400000933c0008935c000c3bde00014bffff28' +
  'bb210014800100347c0803a6382100304e8000207c0802a6429f00057d6802a67c0803a6396b00104e800020'
export const PROPS_POSE = 0, PROPS_DATA = 0x414
const PROPS_PLAYERS = 4
export const PROPS_NEXT = 4, PROPS_COUNT = 8 + 8 * PROPS_PLAYERS, PROPS_ENTRIES = PROPS_COUNT + 4
export const PROPS_ENTRY_SIZE = 0x350, PROPS_MAX = 4, PROPS_LINES = 32, PROPS_GRIPS = 8
const PROPS_AT = 0x44, PROPS_LINES_AT = 0x144, PROPS_GRIPS_AT = 0x1c4
export const PROPS_GRIP_HANDS_AT = 0x344

export interface PropsCharacter {
  internal: string
  nodes: number
  props: { bone: number; hand: number; anchor: number; bind: [number, number, number]; k: number[] }[]
  lines: { prop: number; motion: number; grip: number | null; hand?: number }[] // hand: a grip's own hand bone, not the prop's
  grips: number[][] // 4x3 row-vector transforms from the hand's skin matrix to the prop's
}

function propsTable(chars: PropsCharacter[]): Uint8Array {
  const out = new Uint8Array(PROPS_ENTRIES + PROPS_ENTRY_SIZE * chars.length)
  putU32be(out, PROPS_COUNT, chars.length)
  chars.forEach((c, i) => {
    const o = PROPS_ENTRIES + PROPS_ENTRY_SIZE * i
    if (c.props.length > PROPS_MAX) throw new LabError(`a character holds at most ${PROPS_MAX} props, not ${c.props.length}`)
    if (c.lines.length > PROPS_LINES) throw new LabError(`props are held in at most ${PROPS_LINES} states, not ${c.lines.length}`)
    if (c.grips.length > PROPS_GRIPS) throw new LabError(`props have at most ${PROPS_GRIPS} grips of their own, not ${c.grips.length}`)
    if ([...c.props.flatMap((p) => p.k), ...c.grips.flat()].length !== 12 * (c.props.length + c.grips.length)) throw new LabError('a prop holster or grip is a 4x3 matrix')
    entityNames(c.internal).forEach((name, j) => out.set(field(name), o + 0x20 * j))
    out.set([c.nodes, c.props.length, c.lines.length], o + 0x40)
    c.props.forEach((p, j) => {
      const at = o + PROPS_AT + 0x40 * j
      out.set([p.bone, p.hand, p.anchor], at)
      p.bind.forEach((v, n) => putF32be(out, at + 4 + 4 * n, v))
      p.k.forEach((v, n) => putF32be(out, at + 0x10 + 4 * n, v))
    })
    c.lines.forEach((l, j) => {
      const at = o + PROPS_LINES_AT + 4 * j
      if (l.prop >= c.props.length || (l.grip !== null && l.grip >= c.grips.length)) throw new LabError('a prop line names a prop or grip the character lacks')
      out.set([l.motion >> 8, l.motion & 0xff, l.prop, l.grip ?? 0xff], at)
    })
    c.grips.flat().forEach((v, n) => putF32be(out, o + PROPS_GRIPS_AT + 4 * n, v))
    out.fill(0xff, o + PROPS_GRIP_HANDS_AT, o + PROPS_GRIP_HANDS_AT + PROPS_GRIPS)
    for (const l of c.lines) {
      if (l.hand === undefined) continue
      if (l.grip === null) throw new LabError('a prop held in another hand needs a grip of its own')
      if (l.hand >= c.nodes) throw new LabError(`a prop's hand bone ${l.hand} is past the ${c.nodes} bones its model needs`)
      out[o + PROPS_GRIP_HANDS_AT + l.grip] = l.hand
    }
  })
  return out
}

// Chains after the gun's hook, if any.
export function props(dol: Uint8Array, chars: PropsCharacter[]): Uint8Array {
  const [out, lo] = textSection(dol, concat([fromHex(PROPS_CODE), propsTable(chars)]))
  const [pose] = GUN_POSE_SITE
  const at = fileOffset(out, pose), old = u32be(out, at)
  if ((old & 0xfc000003) >>> 0 !== 0x48000001) throw new LabError(`main.dol has no pose call at 0x${pose.toString(16)}`)
  const next = (pose + (((old & 0x3fffffc) << 6) >> 6)) >>> 0
  putU32be(out, fileOffset(out, lo + PROPS_DATA + PROPS_NEXT), next)
  put(out, at, word(old), word(branch(pose, lo + PROPS_POSE, true)))
  return out
}

// grenade.s, in a text section of its own like the props', then its table.
const GRENADE_CODE =
  '9421ffc07c0802a690010044bf01001083bf00087fdcf378480005d5818b00047d8903a64e8004214800048d389dff88480004497d3b4b7941820118835b00042c1a00004182010c813c000088090009895a00617c005040418000f8387dff8848000405' +
  '7c781b783800000090010008c00100082c18000041820010813d0144812900b0c00900303d20805983293c2cc03b0010d01b0010801b00087c00c0004082000cfc0008404080000c931b0008933b000c801b000c7f20c850393a0068895a00622c0a0000' +
  '4081002ca00900007c00c00040820014a00900027c190040418000704800001039290004394affff4bffffd4881a0060807c0064540930327c634a14809c00a8540920367c844a1438000000900300009003000490030008900300109003001490030018' +
  '900300209003002490030028800400009003003080040004900300348004000890030038bb010010800100447c0803a6382100404e8000209421ffd07c0802a690010034bf2100107c7f1b78480004757d7e5b78801f002c740001004082011c801f0290' +
  '740000404082011083be00bc3b9e00c02c1d000040810100387f02b0389c00403d808017398c26547d8903a64e8004212c030000418200103b9c00883bbdffff4bffffd0837f00243d20805983493c2c393e005c3b200000380000087c0903a680090000' +
  '7c00f80040820010800900047c00d8004182004c2c19000040820024800900002c00000041820014800900087c00d05028003a98418000087d394b783929000c4200ffbc2c1900004182006893f90000937900049359000848000058800900087c00d050' +
  '815c00647c0050404180004438000000900900007fe3fb78388000003d80800a398cf0107d8903a64e8004217fe3fb783880000038a000003d80800b398ce3987d8903a64e800421480000187fe3fb783d80800a398cf51c7d8903a64e800421bb210010' +
  '800100347c0803a6382100304e8000203804ffff2c000057418200487d4802a6480003117d4803a6818b00082c0c00004182000c7d8903a64e8004203804ffff386000002c0000004d800020386000032c0000034d8100207c0303784e80002038600057' +
  '4e8000209421ffe07c0802a690010024bf8100107c7f1b78480002b57d7e5b7883be00bc3b9e00c02c1d000040810030387f02b0389c00403d808017398c26547d8903a64e8004212c030000418200143b9c00883bbdffff4bffffd03b8000007f83e378' +
  'bb810010800100247c0803a6382100204e8000209421fff07c0802a69001001493e1000c83e3029057ff077a4bffff757c63fb7883e1000c800100147c0803a6382100104e8000209421ffd07c0802a690010034906100109081001490a1001890c1001c' +
  '90e100207fc3f3784bffff352c030000806100108081001480a1001880c1001c80e100204182003c3800000090060004900600089006000c90060010900600189006001c90060020900600249006002c3c003f8090060000900600149006002880010034' +
  '7c0803a6382100303d80800b398cd0dc7d8903a64e8004209421fff03d80800a398cb0507d8903a64e8004207d4802a6480001717d4803a6396b000c380000047c0903a6812b00007c0920004082000c7d695b784e800020396b00144200ffe839200000' +
  '4e8000209421ffd07c0802a690010034bf210014480001297d7f5b783d20805980093c2c813f00007c004800418200fc901f00003bc000002c1e0004408000ec1f9e00147f9cfa143b2000003b4000003c608055386321103d808043398c49007d8903a6' +
  '4e8004217c1e1800408000983c608055386321107fc4f3783d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b78837f00bc3b5f00c02c1b000040810050387d00047f44d3783d808017398c26547d8903a6' +
  '4e8004212c03000041820034387d0004389a00203d808017398c26547d8903a64e8004212c030000418200143b5a00883b7bffff4bffffb03b400000801c000c7c00c8004182000c3800ffff901c0014933c000c935c00103bde00014bffff14bb210014' +
  '800100347c0803a6382100304e8000207c0802a6429f00057d6802a67c0803a6396b00104e800020'
export const GRENADE_POSE = 0, GRENADE_TICK = 0x164, GRENADE_PICK = 0x2cc, GRENADE_HIT = 0x398, GRENADE_SPAWN = 0x3cc, GRENADE_DATA = 0x604
const GRENADE_PLAYERS = 4, GRENADE_FUSES = 8
export const GRENADE_NEXT_POSE = 4, GRENADE_NEXT_PICK = 8
export const GRENADE_COUNT = 12 + 20 * GRENADE_PLAYERS + 12 * GRENADE_FUSES, GRENADE_ENTRIES = GRENADE_COUNT + 4
export const GRENADE_ENTRY_SIZE = 0x88, GRENADE_THROWS = 8
// Event 0x4E with this value picks tuning field 177 (90 + 87), which no character sets, for the grenade.
export const GRENADE_PICK_VALUE = 88
export const GRENADE_FIELD = 177
// fn_80074954's bl fn_8009F51C, a projectile's update once a frame.
const GRENADE_TICK_SITE: [number, string] = [0x80074ce8, '4802a835']
// fn_8009FF54's two flag-4 tests (fn_800A0E04) and fn_8009F010's explosion spawn (fn_800AD0DC)
export const GRENADE_HIT_SITES: [number, string][] = [[0x800a02c0, '48000b45'], [0x800a03e4, '48000a21']]
export const GRENADE_SPAWN_SITE: [number, string] = [0x8009f130, '4800dfad']

export interface GrenadeCharacter {
  internal: string
  explosion: string // template name
  bone: number
  nodes: number
  fuse: number // ms
  throws: { motion: number; ms: number }[] // ms into each motion when it leaves the hand
}

function grenadeTable(chars: GrenadeCharacter[]): Uint8Array {
  const out = new Uint8Array(GRENADE_ENTRIES + GRENADE_ENTRY_SIZE * chars.length)
  putU32be(out, GRENADE_COUNT, chars.length)
  chars.forEach((c, i) => {
    const o = GRENADE_ENTRIES + GRENADE_ENTRY_SIZE * i
    if (c.throws.length > GRENADE_THROWS) throw new LabError(`a grenade is thrown in at most ${GRENADE_THROWS} motions, not ${c.throws.length}`)
    entityNames(c.internal).forEach((name, j) => out.set(field(name), o + 0x20 * j))
    out.set(field(c.explosion), o + 0x40)
    out.set([c.bone, c.nodes, c.throws.length], o + 0x60)
    putU32be(out, o + 0x64, c.fuse)
    c.throws.forEach((t, j) => {
      putU16be(out, o + 0x68 + 4 * j, t.motion)
      putU16be(out, o + 0x6a + 4 * j, Math.min(Math.max(Math.round(t.ms), 0), 0xffff))
    })
  })
  return out
}

// Chains after the gun's and the props' pose hooks and the gun's pick, if any.
export function grenade(dol: Uint8Array, chars: GrenadeCharacter[]): Uint8Array {
  const [out, lo] = textSection(dol, concat([fromHex(GRENADE_CODE), grenadeTable(chars)]))
  const data = lo + GRENADE_DATA
  const [pose] = GUN_POSE_SITE
  const at = fileOffset(out, pose), old = u32be(out, at)
  if ((old & 0xfc000003) >>> 0 !== 0x48000001) throw new LabError(`main.dol has no pose call at 0x${pose.toString(16)}`)
  putU32be(out, fileOffset(out, data + GRENADE_NEXT_POSE), (pose + (((old & 0x3fffffc) << 6) >> 6)) >>> 0)
  put(out, at, word(old), word(branch(pose, lo + GRENADE_POSE, true)))
  const [tick, tickOld] = GRENADE_TICK_SITE
  put(out, fileOffset(out, tick), fromHex(tickOld), word(branch(tick, lo + GRENADE_TICK, true)))
  for (const [site, was] of GRENADE_HIT_SITES) put(out, fileOffset(out, site), fromHex(was), word(branch(site, lo + GRENADE_HIT, true)))
  const [spawn, spawnOld] = GRENADE_SPAWN_SITE
  put(out, fileOffset(out, spawn), fromHex(spawnOld), word(branch(spawn, lo + GRENADE_SPAWN, true)))
  chainPick(out, lo + GRENADE_PICK, data + GRENADE_NEXT_PICK)
  return out
}

// Puts fn at the pick site, or before the pick hook already there, whose address goes to next.
function chainPick(out: Uint8Array, fn: number, next: number) {
  const [pick, pickOld] = GUN_PICK_SITE
  const p = fileOffset(out, pick)
  if (equal(out.subarray(p, p + pickOld.length / 2), fromHex(pickOld))) {
    put(out, p, fromHex(pickOld), pickCall(pick, fn))
    return
  }
  const call = u32be(out, p + 8)
  if ((call & 0xfc000003) >>> 0 !== 0x48000001) throw new LabError(`main.dol has no pick call at 0x${(pick + 8).toString(16)}`)
  putU32be(out, fileOffset(out, next), (pick + 8 + (((call & 0x3fffffc) << 6) >> 6)) >>> 0)
  put(out, p + 8, word(call), word(branch(pick + 8, fn, true)))
}

// shot.s, then its table
const SHOT_CODE =
  '3804ffff2c000058418200502c000059418200a07d4802a6480002d57d4803a6818b00002c0c00004182000c7d8903a64e8004203804ffff386000002c0000004d800020386000032c0000034d8100207c0303784e8000207d4802a648000291480000a1' +
  '2c09000040820008480000bd7d4803a69069000088030409980900048803040a980900058803040b980900068803040c9809000780030414900900083800000090030414386000584e8000207d4802a648000239480000497d4803a62c0900004082000c' +
  '886304094e800020880900059803040a880900069803040b880900079803040c80090008900304143800000090090000886900044e800020392b000439800008800900007c0018004d8200203929000c358cffff4082ffec392000004e800020392b0004' +
  '39800008800900002c0000004d8200203929000c358cffff4082ffec392b00044e8000209421ff807c0802a690010084bf81007080010088900100088001008c9001000c80010090900100108001009490010014906100209081002490a1002890c1002c' +
  '90e1003091010034912100389141003cd0210040d04100443ba000007c7e1b782c030000418200b4880300002c000007408200a82c040000418200a0880400002c00000440820094480001157d7f5b78839f00683bff006c2c1c00004081007c80610024' +
  '386300bc7fe4fb783d808017398c26547d8903a64e8004212c030000418200103bff00203b9cffff4bffffcc3ba00001c01e032cd001004838000000901e032c806d91e83880000338a000003d808043398c3d207d8903a64e8004214800009dc00b0064' +
  'ec21002ac0010040ec000824d0010040806100208081002480a1002880c1002c80e1003081010034812100388141003cc0210040c0410044480000492c1d00004182002cc01e031ced800028fc00600040800008fc006090c1a10048fc0d000040810008' +
  'fda00090d1be032cbb810070800100847c0803a6382100804e8000209421ff503d808003398cfd547d8903a64e8004207d8802a6429f00057d6802a67d8803a6396b00104e800020'
export const SHOT_PICK = 0, SHOT_PIERCE = 0x150, SHOT_DATA = 0x304
const SHOT_SLOTS = 8
export const SHOT_NEXT_PICK = 0, SHOT_ONE = 4 + 12 * SHOT_SLOTS, SHOT_COUNT = SHOT_ONE + 4, SHOT_ENTRIES = SHOT_COUNT + 4
// event 0x4E value 89 launches through field 178; 90 puts the move's own pick, marker and energy back
export const SHOT_PICK_VALUE = 89, SHOT_RESTORE_VALUE = 90
export const SHOT_FIELD = 178
export const SHOT_PIERCE_SITE: [number, string] = [0x8002fd50, '9421ff50']

export interface ShotCharacter {
  internal: string
  pierce: string[] // template names whose hits on fighters go to health, not the shield
}

export function shot(dol: Uint8Array, chars: ShotCharacter[]): Uint8Array {
  const pierce = [...new Set(chars.flatMap((c) => c.pierce))]
  const table = new Uint8Array(SHOT_ENTRIES + 0x20 * pierce.length)
  putU32be(table, SHOT_ONE, 0x3f800000)
  putU32be(table, SHOT_COUNT, pierce.length)
  pierce.forEach((name, i) => table.set(field(name), SHOT_ENTRIES + 0x20 * i))
  const [out, lo] = textSection(dol, concat([fromHex(SHOT_CODE), table]))
  chainPick(out, lo + SHOT_PICK, lo + SHOT_DATA + SHOT_NEXT_PICK)
  if (pierce.length) {
    const [site, was] = SHOT_PIERCE_SITE
    put(out, fileOffset(out, site), fromHex(was), word(branch(site, lo + SHOT_PIERCE, false)))
  }
  return out
}

// wall.s, then its table
const WALL_CODE =
  '9421fff07c0802a69001001493e1000c7c7f1b783d80800d398c14f07d8903a64e8004212c030002408200387fe3fb783d80800d398cc5e07d8903a64e8004212c0300003800000041820008800303087400000438600002418200083860000083e1000c80010014' +
  '7c0803a6382100104e8000209421ffa07c0802a690010064bf61004c801f00382c000045408202247f43d3783d80800d398cc5e07d8903a64e8004217c7e1b79418202083c608055386321103d808043398c49007d8903a64e8004217c7d1b783b8000007c1ce800' +
  '408001e03c608055386321107f84e3783d808043398c17bc7d8903a64e8004217c7b1b783d808043398cff2c7d8903a64e8004217c03f0004182000c3b9c00014bffffbc480001b5838b000c3bab00102c1c00004081018c387b00047fa4eb783d808017398c2654' +
  '7d8903a64e8004212c03000041820030387b0004389d00203d808017398c26547d8903a64e8004212c030000418200103bbd00443b9cffff4bffffb0c01d0040ec000032d0010008807f00082c030000418200b4388100103d80800b398c16d87d8903a64e800421' +
  '7fc3f3783d80800b398c17247d8903a64e800421c0210010c0030000ec210028c0410014c0030004ec420028c0610018c0030008ec630028480000f1c00b0004fc03000040800058ec210072ec2208bac00b0008fc01000040810044c0010008fc01000041810038' +
  '7fc3f378388100103d808006398ca8287d8903a64e800421387a0430388100103d808043398cdc847d8903a64e800421480000787fc3f3783d80800b398c17247d8903a64e8004217c641b78387a04303d808043398cdc847d8903a64e80042148000061c02b0000' +
  'c01a0438ec000828d01a04387fc3f3783d80800b398c17507d8903a64e8004217c641b78387a043048000031c02b00003d808043398cfe087d8903a64e800421bb61004c800100647c0803a638210060813a03ac4e8000207d8802a6429f00057d6802a67d8803a6' +
  '396b00104e800020'
export const WALL_PICK = 0, WALL_AIM = 0x74, WALL_DATA = 0x2e0
export const WALL_COUNT = 12, WALL_ENTRIES = 16, WALL_ENTRY = 0x44
export const NO_WALL_RUN_UP_BIT = 0x40000
// the bl Controller_FindRunWall of each wall run start
export const WALL_PICK_SITES: [number, string][] = [[0x800c2fa8, '4800e549'], [0x800c5554, '4800bf9d'], [0x800c5e54, '4800b69d']]
// fn_800E339C's lwz r9,0x3ac(r26), after the wall attack is aimed
export const WALL_AIM_SITE: [number, string] = [0x800e3660, '813a03ac']

export interface WallDiveCharacter {
  internal: string
  range: number // m across
}

export function walls(dol: Uint8Array, noUp: boolean, dives: WallDiveCharacter[]): Uint8Array {
  if (dives.length > MAX_NEW) throw new LabError(`main.dol has room for ${MAX_NEW} characters' wall dive ranges, not ${dives.length}`)
  if (!noUp && !dives.length) throw new LabError('no wall rules to add')
  const table = new Uint8Array(WALL_ENTRIES + WALL_ENTRY * dives.length)
  putF32be(table, 0, 40)
  putF32be(table, 4, -0.5)
  putF32be(table, 8, 0.25)
  putU32be(table, WALL_COUNT, dives.length)
  dives.forEach((d, i) => {
    const at = WALL_ENTRIES + WALL_ENTRY * i
    entityNames(d.internal).forEach((n, k) => table.set(field(n), at + 0x20 * k))
    putF32be(table, at + 0x40, d.range)
  })
  const [out, lo] = textSection(dol, concat([fromHex(WALL_CODE), table]))
  if (noUp) for (const [site, was] of WALL_PICK_SITES) put(out, fileOffset(out, site), fromHex(was), word(branch(site, lo + WALL_PICK, true)))
  if (dives.length) put(out, fileOffset(out, WALL_AIM_SITE[0]), fromHex(WALL_AIM_SITE[1]), word(branch(WALL_AIM_SITE[0], lo + WALL_AIM, true)))
  return out
}

// blood.s, then its table
const BLOOD_CODE =
  '7c0802a64800028d90ab0000900b00043d80803a398cf8e47d8903a64e8004214800027138000000900b0000800b00047c0803a64e8000209421fff07c0802a69001001448000055800100147c0803a6382100109421ffe03d808039398c3a647d8903a64e8004209421fff07c0802a6' +
  '9001001448000025800100147c0803a6382100109421ffd03d80803a398c20dc7d8903a64e8004202c0400004d8200207c0802a6480001ed7c0803a6818b00002c0c0000408200303d808054818c33582c0c00004d820020818c0004758c00104d8200203d808054818c47902c0c0000' +
  '4d8200209421ffb090010054bf410038906100089081000c90a1001090c1001490e100189101001c9121002091410024d82100287d7f5b787d9e63783ba00000801f00087c1d0000408001307f9dea14387f00107c63e22e7c63fa148081000c3d808017398c24ac7d8903a64e800421' +
  '2c0300004182000c3bbd00014bffffc43c608055386321103d808043398c49007d8903a64e8004217c7d1b783b4000007c1ae800408000d43c608055386321107f44d3783d808043398c17bc7d8903a64e8004217c7b1b783d808043398cff2c7d8903a64e8004217c03f0004182000c' +
  '3b5a00014bffffbc83bf00087fbdea143b5d0013575a003a7f5afa1483df000c2c1e000040810074387b00047f44d3783d808017398c26547d8903a64e8004212c0300004182003c387b0004389a00203d808017398c26547d8903a64e8004212c030000418200183b5a00407f5aea14' +
  '7f5aea143bdeffff4bffffa87f9cea14387a00407c03e22e2c0000004182000c7c00fa149001000c806100088081000c80a1001080c1001480e100188101001c8121002081410024c8210028bb410038800100547c0803a6382100504e8000207d8802a6429f00057d6802a67d8803a6' +
  '396b00104e800020'
export const BLOOD_HIT = 0, BLOOD_FIND = 0x38, BLOOD_MAKE = 0x68, BLOOD_DATA = 0x2a8
export const BLOOD_NAMES = 8, BLOOD_COUNT = 12, BLOOD_LIST = 16, BLOOD_COPIES = 0x40
// the bl fn_8039F8E4 of a hit's effects
export const BLOOD_HIT_SITE: [number, string] = [0x80033174, '4836c771']
// the first instructions of fn_80393A60 (find an effect by name) and fn_803A20D8 (start one)
export const BLOOD_FIND_SITE: [number, string] = [0x80393a60, '9421ffe0']
export const BLOOD_MAKE_SITE: [number, string] = [0x803a20d8, '9421ffd0']

export interface BloodCharacter {
  internal: string
  copies: [Map<string, string>, Map<string, string>] // the game's effect -> its copy, per costume
}

export function blood(dol: Uint8Array, chars: BloodCharacter[]): Uint8Array {
  if (!chars.length) throw new LabError('no blood colors to add')
  if (chars.length > MAX_NEW) throw new LabError(`main.dol has room for ${MAX_NEW} characters' blood colors, not ${chars.length}`)
  const names = [...new Set(chars.flatMap((c) => c.copies.flatMap((m) => [...m.keys()])))]
  const entries = (BLOOD_LIST + 2 * names.length + 3) & ~3, size = BLOOD_COPIES + 4 * names.length
  const pool: string[] = []
  const at = new Map<string, number>()
  let end = entries + size * chars.length
  const offset = (name: string | undefined) => {
    if (name === undefined) return 0
    if (!at.has(name)) {
      at.set(name, end)
      pool.push(name)
      end += name.length + 1
    }
    return at.get(name)!
  }
  const list = names.map(offset), copies = chars.map((c) => c.copies.map((m) => names.map((n) => offset(m.get(n)))))
  if (end > 0xffff) throw new LabError(`the blood colors' names take ${end} bytes, more than their table can hold`)
  const table = new Uint8Array(end)
  putU32be(table, BLOOD_NAMES, names.length)
  putU32be(table, BLOOD_COUNT, chars.length)
  list.forEach((v, k) => putU16be(table, BLOOD_LIST + 2 * k, v))
  chars.forEach((c, i) => {
    const e = entries + size * i
    entityNames(c.internal).forEach((n, k) => table.set(field(n), e + 0x20 * k))
    copies[i].flat().forEach((v, k) => putU16be(table, e + BLOOD_COPIES + 2 * k, v))
  })
  for (const n of pool) table.set(encodeLatin1(n), at.get(n)!)
  const [out, lo] = textSection(dol, concat([fromHex(BLOOD_CODE), table]))
  put(out, fileOffset(out, BLOOD_HIT_SITE[0]), fromHex(BLOOD_HIT_SITE[1]), word(branch(BLOOD_HIT_SITE[0], lo + BLOOD_HIT, true)))
  put(out, fileOffset(out, BLOOD_FIND_SITE[0]), fromHex(BLOOD_FIND_SITE[1]), word(branch(BLOOD_FIND_SITE[0], lo + BLOOD_FIND, false)))
  put(out, fileOffset(out, BLOOD_MAKE_SITE[0]), fromHex(BLOOD_MAKE_SITE[1]), word(branch(BLOOD_MAKE_SITE[0], lo + BLOOD_MAKE, false)))
  return out
}

// cel.s, for charlight materials whose strip is named cel_*
const CEL_CODE =
  '818300182c0c000041820014816c00386d6b6365280b6c5f418200143d808022398c49e87d8903a64e8004207c0802a6900100049421ff90bec100487c781b787c9923787cba2b787cdb33787d9c63783fa080593bbd4e008bdd000e38000000' +
  '981d000e480002993d20806781290788812900a8912100403d407f7f614a7f7f5529f87e7d2950383d407070394a70707d2952149121004438810044480002b9480002d53d408067814ac560394a004039210010380000037c0903a6c00a0000' +
  'c02a0004c04a0008c06b0000c08b0004c0ab0008ec0000f2ec01013aec02017ad0090000c06b000cec0200f2d0090010394a0010392900044200ffc4380000009001002c9001003090010034900100383c003f009001001c3c003f809001003c' +
  '386100103880004338a000003d808019398c01947d8903a64e80042139210020380000037c0903a6c0090000fc000050d0090000392900044200fff03c003f809001002c386100103880004638a000003d808019398c01947d8903a64e800421' +
  '387c0008388000013d808019398ce51c7d8903a64e8004213fe080593bff4f3c7fe3fb783880000d3d808022398cb9407d8903a64e8004213bff004c7fe3fb787f84e37838a000003d808043398cf42c7d8903a64e8004217fe3fb7838800023' +
  '3d808022398cb9407d8903a64e8004217fe3fb78388000083d808022398cb4007d8903a64e800421386000023880000038a0000138c0002138e00001390000463d808019398cd1047d8903a64e800421386000023880000238a0000238c00004' +
  '3d808019398cf7947d8903a64e80042138000080981f000638800003480000617f03c3787f24cb787f45d3787f66db783d808022398c49e87d8903a64e8004217c781b7838800002480000359bdd000e4800006d38810040480000bd38000000' +
  '901d00007f03c378bac1004838210070800100047c0803a64e8000207ec802a67c9723787fa3eb7838a000003d808045398c82b07d8903a64e8004217fa3eb787ee4bb783d808045398c81f47d8903a64e8004217ec803a64e8000207ec802a6' +
  '8afd000c7fa3eb78388000ff3d808047398ced587d8903a64e8004217fa3eb787ee4bb783d808047398ced587d8903a64e8004217fa3eb787ee4bb783d808047398ced587d8903a64e8004217ec803a64e8000207ec802a6386000043d808019' +
  '398cd9507d8903a64e8004217ec803a64e8000207d8802a6429f00057d6802a67d8803a6396b00104e800020be8c154d3e9bb2ffbe938ef3bef7ced9'
// the bl fn_802249E8 of charlight's draw (fn_8023BC54)
export const CEL_SITE: [number, string] = [0x8023be50, '4bfe8b99']

export function cel(dol: Uint8Array): Uint8Array {
  const [out, lo] = textSection(dol, fromHex(CEL_CODE))
  put(out, fileOffset(out, CEL_SITE[0]), fromHex(CEL_SITE[1]), word(branch(CEL_SITE[0], lo, true)))
  return out
}

// health.s, in a text section of its own like the gun's, then its table: each player's costume shows its damage stage.
const HEALTH_CODE =
  '9421ffc07c0802a690010044bee1001c480003297d7f5b783d20805980093c2c813f00007c00480041820164901f00003bc000002c1e00044080015457dc20367f9cfa143b9c00043b2000003b4000003b6000003c608055386321103d808043398c49007d8903a64e800421' +
  '7c1e1800408000a03c608055386321107fc4f3783d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b7941820068837901bc831f00443b5f00482c18000040810050387d0004389a00103d808017398c26547d8903a64e800421' +
  '2c03000041820034387d0004389a00303d808017398c26547d8903a64e8004212c030000418200143b5a00503b18ffff4bffffb03b400000801c00007c00c8004082001c801c00047c00d80040820010801c00087c00d00041820018933c0000937c0004935c00083800ffff' +
  '901c000c2c1a0000418200382c1b0000418200307f23cb787f44d37848000045801c000c7c00180041820018907c000c7c641b787f63db7888ba000e480000d93bde00014bfffeacbae1001c800100447c0803a6382100407fc3f3784e8000209421ffe07c0802a690010024' +
  '93e1001c93c100187c7f1b787c9e2378881e000d2c0000ff4182002c7fe4fb7838a002003d808013398c77cc7d8903a64e8004212c0000004182000c887e000d48000050887e000cc03f031cc05f0320ec021028fc02000040810038ec211024392000007fcaf378c06a0000' +
  'fc01180041810010887e000c7c634a143863000139290001394a00042c0900034180ffdc83c1001883e1001c800100247c0803a6382100204e8000209421ffd07c0802a690010034bec100087c9623788123000083a300ac8b8900048b690008834900882c050000418200a0' +
  '7c162800408000987c1b2b967d4029d67c0ad800408200887c1b0379418200807ed6d9d62c1c000041820074833d00002c1900004182005c3b0000007c18d800408000505700103a7efa002e7c17c8004182002c38790028389700283d808017398c26547d8903a64e800421' +
  '2c0300004182000c3b1800014bffffc47c18b2145400103a7d3a002e80090014901900143bbd00043b9cffff4bffff8cbac10008800100347c0803a6382100304e8000207c0802a6429f00057d6802a67c0803a6396b00104e800020'
export const HEALTH_POSE = 0, HEALTH_DATA = 0x350
const HEALTH_PLAYERS = 4
// The clock, then {actor, model instance, entry, block shown} per player, then the count and the entries.
export const HEALTH_COUNT = 4 + 16 * HEALTH_PLAYERS, HEALTH_ENTRIES = HEALTH_COUNT + 4
export const HEALTH_ENTRY_SIZE = 0x50
export const HEALTH_STAGES = 3
// fn_801A479C's mr r3, r30, after the model's frame stamp and before the bones are posed.
const HEALTH_SITE: [number, string] = [0x801a4814, '7fc3f378']

export interface HealthCharacter {
  internal: string
  stages: number[] // falling fractions of max health
  kept: number // the untouched copies' block
  z: number | null
}

function healthTable(chars: HealthCharacter[]): Uint8Array {
  const out = new Uint8Array(HEALTH_ENTRIES + HEALTH_ENTRY_SIZE * chars.length)
  putU32be(out, HEALTH_COUNT, chars.length)
  healthEntries(out, HEALTH_ENTRIES, chars, putF32be)
  return out
}

export function healthTableLE(chars: HealthCharacter[]): Uint8Array {
  const out = new Uint8Array(4 + HEALTH_ENTRY_SIZE * chars.length)
  putU32le(out, 0, chars.length)
  healthEntries(out, 4, chars, putF32le)
  return out
}

function healthEntries(out: Uint8Array, at: number, chars: HealthCharacter[], putF32: (d: Uint8Array, o: number, v: number) => void) {
  chars.forEach((c, i) => {
    const o = at + HEALTH_ENTRY_SIZE * i
    if (!c.stages.length || c.stages.length > HEALTH_STAGES) throw new LabError(`a costume has 1 to ${HEALTH_STAGES} damage stages, not ${c.stages.length}`)
    c.stages.forEach((v, j) => {
      if (!(v > 0 && v < 1) || (j && !(v < c.stages[j - 1]))) throw new LabError('damage stages start below full health and fall')
    })
    if (c.kept < 1 || (c.z !== null && (c.z < 1 || c.z >= c.kept))) throw new LabError("a costume's Z twins come after its own materials and before the untouched copies")
    for (let j = 0; j < HEALTH_STAGES; j++) putF32(out, o + 4 * j, c.stages[j] ?? -1)
    out.set([c.kept, c.z ?? 0xff, c.kept + 1 + c.stages.length], o + 0xc)
    entityNames(c.internal).forEach((name, j) => out.set(field(name), o + 0x10 + 0x20 * j))
  })
}

// A character with Z twins needs zActions first: its stage gives way to them while Z holds them.
export function health(dol: Uint8Array, chars: HealthCharacter[]): Uint8Array {
  if (!chars.length || chars.length > MAX_NEW) throw new LabError(`main.dol has room for 1 to ${MAX_NEW} characters' damage stages, not ${chars.length}`)
  const zCode = fromHex(Z_ACTIONS_CODE), zAt = fileOffset(dol, Z_CODE[0])
  if (chars.some((c) => c.z !== null) && !equal(dol.subarray(zAt, zAt + zCode.length), zCode)) {
    throw new LabError('a damaged Z costume needs the Z-button actions in main.dol first')
  }
  const [out, lo] = textSection(dol, concat([fromHex(HEALTH_CODE), healthTable(chars)]))
  const [site, old] = HEALTH_SITE
  put(out, fileOffset(out, site), fromHex(old), word(branch(site, lo + HEALTH_POSE, true)))
  return out
}

const LASER_CODE =
  '9421ffe07c0802a69001002493e1001c93c100187c7f1b784800002d7c7e1b787fe3fb78480002457fc3f37883c1001883e1001c800100247c0803a6382100204e8000209421ffd03d808007398c49587d8903a64e8004209421ffe07c0802a69001002493e1001c93c100187c7f1b78' +
  '7c9e23784800007dd02100082c1e000040820054809f00e4480009352c09000041820044809f00e438a004003d808013398c77cc7d8903a64e8004212c00000041820024881f00082800000241800018280000044181001048000b49c02bffc848000008c021000883c1001883e1001c' +
  '800100247c0803a6382100204e8000209421ffd83d80800d398cc1d87d8903a64e8004209421ffd07c0802a690010034bfa10024dbe100187c7f1b783d808040398c85c87d8903a64e800421ffe0089048000ae13bcbffc83bab0004c03f019cc01e000cfc01004041800104fc40081e' +
  'd84100088001000c3d2043309121001090010014c8610010c89e0030fc632028fc601818ec211828c01e0024ec210028fc200a10c01e0028fc010040408000c0380000047c0903a6801d00087000000141820040c03f0020c01d0020ec210028ec410072c03f0024c01d0024ec210028' +
  'ec41107ac03f0028c01d0028ec210028ec41107ac01e002cfc020040418000103bbd00404200ffb44800006438000000901f01dc901f00e0c03d0014c05d0018c01e0000c07e000cd03f0130d05f0134d01f0138fc800850d05f00e4d09f00e8d01f00ecd03f00f4d05f00f8d01f00fc' +
  'd01f0104d01f0108d07f010cc03d000cfc1f084040810008ffe00890fc20f890cbe10018bba10024800100347c0803a6382100304e8000209421ff007c0802a690010104bf0100c0dbe100e07c7f1b78480007857fe4fb78480007357d3d4b79418205b07d7e5b78480009793b8bffc8' +
  '7fe4fb7838a004003d808013398c77cc7d8903a64e8004217c1b0378801f030470000100418200083b600000835f03dc2c1a00004082000c3b60000048000014881a000828000002418200083b6000002c1b000040820064801e000870090001418205405400003c901e00087fe3fb78' +
  '389d00607000000241820008389d008038a000003d808039398c3a607d8903a64e8004212c03000041820508812300c8a80901b8818901bc7c6302147d8903a64e800421480004ec7f43d3783880000038a100204bfffd8dc01c0014fc0100404081011cc01c0000d001002838610020' +
  '7c641b7848000801c01c0010fc010040408100fcc01f0088d0010090c01f008cd0010094c01c0000d0010098386100907c641b78480007d1c01c0010fc010040408100cc3d208059c0e93c38c01d0010ece70032c01c0020fc07004040810008fce00090c0210090c0410094c0610020' +
  'c0810024eca100f2eca2293aecc10132ecc230fced0701f2c01c0004c13c000ced08483cfc0540404180000c388100204800003cc01c0000fc06004040800008fce03850ed210232ed2249fced4101f2ed42523ad1210090d1410094386100907c641b7848000731388100907c992378' +
  '7fe3fb783d808006398ca9b87d8903a64e800421c0190000d01a0440c0190004d01a0444c0190008d01a04487fe3fb783d80800a398cad807d8903a64e8004217c781b787fe3fb783d80800b398c16687d8903a64e8004217c671b787f03c3783880004338a0000038de00203d80801a' +
  '398c51047d8903a64e8004212c03000040820024c01f00a8d01e0020c01f00acd01e0024c01f00b0c03c001cec00082ad01e0028c01f0088d01e0014c01f008cd01e0018c01c0000d01e001c387e00147c641b7848000661386100403d808043398c4db47d8903a64e8004217fe3fb78' +
  '3d80800b398c24ac7d8903a64e8004217c671b78387e0020389e0014c03d000038a0200038c100403900000039200000394000003d808005398ca7587d8903a64e8004213b600000c01d0000d01e000c2c03000041820050386100403d808043398c4e0c7d8903a64e800421c01c0000' +
  'fc01004040800008fc200090c01d0000fc01004040800008d03e000c386100403d808005398c8a747d8903a64e8004217c7b1b78801e0008700900014082006060000001901e0008c01d0008d01e00107fe3fb78389d00607000000241820008389d008038a000ff38c000ff3d808039' +
  '398c3d0c7d8903a64e8004212c0300004182001c812300c8a80901c8818901cc7c6302147d8903a64e8004213d208059c0093c38c03e0010ec21002ac05d0008fc0110404080000cd03e0010480001d4ec211028fc01104041800008c03c0000d03e001038610030389e002038be0014' +
  'c03e000c480004cd2c1b000041820078881b00002c000000418200582c000007418200502c0000024182000c2c000008408200387f63db787fe4fb7838a0000180dd0014c03d000438e10030391e0014c05c0000392000003d80800a398c2f947d8903a64e8004213b60000048000018' +
  '7c1bf8004182fff47f63db7838810030480001493b0000003c608055386321103d808043398c49007d8903a64e8004217c1818004080010c3c608055386321107f04c3783d808043398c17bc7d8903a64e8004213d808043398cff2c7d8903a64e8004213b1800017c791b794182ffac' +
  '7c19f8004182ffa47c19d8004182ff9cc03900a8c01e0020ec210028c05900acc01e0024ec420028c07e0014c09e0018eca100f2eca2293ac01c0000fc05004040800008fca00090c01e000cfc05004040810008fca00090ec23097cec44117cecc10072ecc230bac0f90044c01d000c' +
  'ece7002aece701f2fc0638404181ff2cc11e0028c13900b0c01d000ced490028fc0850404180ff14c179004ced49582aed4a002afc0850404181ff0038610030389e002038be0014fc202890480003357f23cb7838810030480000214bfffedccbe100e0bb0100c0800101047c0803a6' +
  '382101004e8000209421ffc07c0802a690010044934100389361003c7c7a1b787c9b2378801a03047000010040820128813a03dc2c0900004182003880090018700001004182002cc03a0088c05e0014ec6100b2c03a008cc05e0018ec6118bafc601850c01c0018fc030040408000e8' +
  '38000000900100089001000c380000ff90010010900100147f43d3787fe4fb7838a0000180dd0014c03d00047f67db78391e0014813d001839400001c05c00003d808003398cfd507d8903a64e800421c01c0000fc0100404081008c801a03047000010040820080801a03dc2c000000' +
  '418200747fe3fb783d80800b398c13d87d8903a64e8004217c7b1b78807a03dc812303aca8090130818901347c630214809d001c38bf00a838c00001c03c000c38e000007f68db7839200000394000007d8903a64e8004217f43d3787fe4fb7838a000013d808004398c15887d8903a6' +
  '4e8004218361003c83410038800100447c0803a6382100404e8000207d4802a6480002517d4803a6392000002c0400004d820020396b0004380000047c0903a6812b00007c0920004082000c812b00044e800020396b00404200ffe8392000004e8000209421ffd07c0802a690010034' +
  'bf010010480001fd7d7f5b783d20805980093c2c813f00007c00480041820120901f00003bc000002c1e0004408001101f9e00407f9cfa143b2000003b4000003b0000003c608055386321103d808043398c49007d8903a64e8004217c1e1800408000a43c608055386321107fc4f378' +
  '3d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b78837f01043b5f01082c1b000040810058387d0004389a00203d808017398c26547d8903a64e8004212c03000041820040387d0004389a00403d808017398c26547d8903a64e800421' +
  '3b0000022c0300004182001c3b0000003b5a00a03b7bffff4bffffa83b4000003b000000801c00047c00c8004182001038000000901c000c901c0014933c0004935c0008801c000c540007fa7c00c378901c000c3bde00014bfffef0bb010010800100347c0803a6382100304e800020' +
  '38c000007c05342e7c44342eec01103a7c03352e38c600042c06000c4180ffe84e800020c0240000ec210072c0040004ec20083ac0040008ec20083ac01c0010fc0100404181000cc03c00004e800020fc400834c19c0004c1bc0008ed6200b2ed6b0072ed6b6b3cec4202f2ed6200b2' +
  'ed6b0072ed6b6b3cec4202f2ed6200b2ed6b0072ed6b6b3cec4202f2ec2100b238c000007c04342eec0000b27c03352e38c600042c06000c4180ffec4e8000207c0802a6429f00057d6802a67c0803a6396b00484e800020000000003f0000003fc000003f8000002b8cbccc3e4ccccd' +
  '3e99999a3f99999a3f0000003e0000003b83126f3f8000004330000000000000'
export const LASER_TICK = 0, LASER_MOVE = 0x58, LASER_LENGTH = 0x104, LASER_DATA = 0x0c60
const LASER_PLAYERS = 4
const LASER_SLOT = 0x40
// Per player {actor, entry, state, length, time to the next tick, direction, origin}, then the count and the entries.
export const LASER_COUNT = 4 + LASER_SLOT * LASER_PLAYERS, LASER_ENTRIES = LASER_COUNT + 4
export const LASER_ENTRY_SIZE = 0xa0
export const LASER_FLAG = 1024
// Hook sites: fn_80074954 (entity logic), fn_800CC1D4 (controller stick), and the dyngeom length getter fn_803F85C8 in its vtable.
const LASER_TICK_SITE: [number, string] = [0x80074954, '9421ffd0']
const LASER_MOVE_SITE: [number, string] = [0x800cc1d4, '9421ffd8']
const LASER_LENGTH_SITE: [number, string] = [0x8050f168 + 0xc4, '803f85c8']
// Turn is rad/s. Damage flags are fn_8002FD50's, a plain punch's: 0x50 (fn_800DA884) is needed for a hit reaction, 0x10000000
// is what fn_800E6D54 adds to a melee hit.
export const LASER_TICK_SECONDS = 0.2
export const LASER_RADIUS = 0.25
export const LASER_TURN = 4.5
const LASER_DAMAGE_TYPE = 0
const LASER_DAMAGE_FLAGS = 0x10000050
// HitReactLight, as event 0x1A value 0 sets a punch's (fn_800E1788).
const LASER_REACTION = 0x69

export interface LaserCharacter {
  internal: string
  range: number // the ray's length, m
  damage: number // per second
  size: number // the character's own size, for the beam's width
  effects: [string, string] // costume 1's and 2's effect
}

function laserEntries(out: Uint8Array, at: number, chars: LaserCharacter[], putF32: (d: Uint8Array, o: number, v: number) => void,
  putU32: (d: Uint8Array, o: number, v: number) => void) {
  chars.forEach((c, i) => {
    const o = at + LASER_ENTRY_SIZE * i
    if (!(c.range > 0) || !(c.damage > 0)) throw new LabError("a laser's range and damage are above 0")
    for (const name of c.effects) if (!name || name.length > 31) throw new LabError(`a laser effect is named in 1 to 31 characters, not ${name}`)
    putF32(out, o, c.range)
    putF32(out, o + 4, c.damage * LASER_TICK_SECONDS)
    putF32(out, o + 8, LASER_TICK_SECONDS)
    putF32(out, o + 0xc, LASER_RADIUS * c.size)
    putF32(out, o + 0x10, LASER_TURN)
    putU32(out, o + 0x14, LASER_DAMAGE_TYPE)
    putU32(out, o + 0x18, LASER_DAMAGE_FLAGS)
    putU32(out, o + 0x1c, LASER_REACTION)
    entityNames(c.internal).forEach((name, j) => out.set(field(name), o + 0x20 + 0x20 * j))
    c.effects.forEach((name, j) => out.set(field(name), o + 0x60 + 0x20 * j))
  })
}

function laserTable(chars: LaserCharacter[]): Uint8Array {
  const out = new Uint8Array(LASER_ENTRIES + LASER_ENTRY_SIZE * chars.length)
  putU32be(out, LASER_COUNT, chars.length)
  laserEntries(out, LASER_ENTRIES, chars, putF32be, putU32be)
  return out
}

export function laserTableLE(chars: LaserCharacter[]): Uint8Array {
  const out = new Uint8Array(4 + LASER_ENTRY_SIZE * chars.length)
  putU32le(out, 0, chars.length)
  laserEntries(out, 4, chars, putF32le, putU32le)
  return out
}

// Needs zActions first: laser.s calls its stealth_test.
export function laser(dol: Uint8Array, chars: LaserCharacter[]): Uint8Array {
  if (!chars.length || chars.length > MAX_NEW) throw new LabError(`main.dol has room for 1 to ${MAX_NEW} characters' lasers, not ${chars.length}`)
  const zCode = fromHex(Z_ACTIONS_CODE), zAt = fileOffset(dol, Z_CODE[0])
  if (!equal(dol.subarray(zAt, zAt + zCode.length), zCode)) throw new LabError('the laser needs the Z-button actions in main.dol first')
  const [out, lo] = textSection(dol, concat([fromHex(LASER_CODE), laserTable(chars)]))
  for (const [[site, old], to] of [[LASER_TICK_SITE, LASER_TICK], [LASER_MOVE_SITE, LASER_MOVE]] as const) {
    put(out, fileOffset(out, site), fromHex(old), word(branch(site, lo + to, false)))
  }
  const [vt, old] = LASER_LENGTH_SITE
  put(out, fileOffset(out, vt), fromHex(old), word(lo + LASER_LENGTH))
  return out
}

// airthrow.s, in a text section of its own, then its table
const AIR_THROW_CODE =
  '9421ffd07c0802a690010034bf61001c7ffefb7883be00582c1d0000408200907e0383783d80800d398cc5e07d8903a64e8004217c7c1b7941820074480001c52c03000041820068801e00142c00003b408200547f83e378480002a17c7b1b79418200443ba00001937e003c' +
  '7e0383787f64db7838a000013d80800d398c98bc7d8903a64e8004217f83e378389b00a83d808006398ca8287d8903a64e8004214800000c7f83e37848000335818100347d8803a67fa0eb78bb61001c382100304e8000202c05007f418200189421fec03d808005618c8c98' +
  '7d8903a64e8004209421fff07c0802a690010014806402143d80800b398ccfa87d8903a64e8004212c03000041820008480002d5800100147c0803a6382100104e800020801f00142c00003b408200cc9421ffc07c0802a690010044bf8100307e0383783d80800d398cc5e0' +
  '7d8903a64e8004217c7c1b794182008c480000ad7c7d1b794182008083df003c2c1e000041820074c01e00a8c05c00a8ec001028d0010010c01e00acc05c00acec001028d0010014c01e00b0c05c00b0ec001028c05d0040ec001028d0010018380000009001001c38610010' +
  '3d808043398cec547d8903a64e8004213800000090010008c0010008fc0100004081000cc021001848000008c03f0080bb810030800100447c0803a6382100403d80801c398ce3c47d8903a64e8004209421ffd07c0802a690010034bf2100147c7f1b78480002257d7e5b78' +
  '3ba000003b2000003c608055386321103d808043398c49007d8903a64e8004217c1d1800408000a03c608055386321107fa4eb783d808043398c17bc7d8903a64e8004217c7c1b783d808043398cff2c7d8903a64e8004213bbd00017c03f8004082ffa8837e00003b5e0004' +
  '2c1b000040810054387c00047f44d3783d808017398c26547d8903a64e8004212c03000041820030387c0004389a00203d808017398c26547d8903a64e8004212c030000418200103b5a00443b7bffff4bffffb07f59d3787f23cb78bb210014800100347c0803a638210030' +
  '4e8000209421ffd07c0802a690010034bf8100207c7f1b783bc000003ba000003c007f7f900100083c608055386321103d808043398c49007d8903a64e8004217c1e18004080008c3c608055386321107fc4f3783d808043398c17bc7d8903a64e8004213d808043398cff2c' +
  '7d8903a64e8004213bde00017c7c1b794182ffac7c1cf8004182ffa4c03c00a8c01f00a8ec210028ec210072c05c00acc01f00acec420028ec2208bac05c00b0c01f00b0ec420028ec2208bac0010008fc0100404080ff68d02100087f9de3784bffff5c7fa3eb78bb810020' +
  '800100347c0803a6382100304e8000209421fff07c0802a690010014806301bc2c03000041820038806300b02c0300004182002c386300943880000038a0000090a10008c0210008fc4008903d808044398c667c7d8903a64e800421800100147c0803a6382100104e800020' +
  '7c0802a6429f00057d6802a67c0803a6396b00104e800020'
export const AIR_GATE = 0, AIR_EVENT = 0xc4, AIR_ELEV = 0x11c
const AIR_ENTRY_SIZE = 0x44
// fn_800DDCB4's aim gate and arcsine call, fn_80058C94's first instruction
const AIR_GATE_SITE: [number, string] = [0x800de74c, '801f0058']
const AIR_ELEV_SITE: [number, string] = [0x800de8f4, '480dfad1']
const AIR_EVENT_SITE: [number, string] = [0x80058c94, '9421fec0']

export interface AirThrowCharacter {
  internal: string
  drop: number // club height above the thrower, less aim height above the target
}

export function airThrow(dol: Uint8Array, chars: AirThrowCharacter[]): Uint8Array {
  return moveHooks(dol, chars, [])
}

function airTable(chars: AirThrowCharacter[]): Uint8Array {
  const table = new Uint8Array(4 + AIR_ENTRY_SIZE * chars.length)
  putU32be(table, 0, chars.length)
  chars.forEach((c, i) => {
    const o = 4 + AIR_ENTRY_SIZE * i
    entityNames(c.internal).forEach((name, j) => table.set(field(name), o + 0x20 * j))
    putF32be(table, o + 0x40, c.drop)
  })
  return table
}

const SHIELD_CODE =
// SHIELD_CODE_BEGIN
  '9421ffc07c0802a690010044bf4100287c7f1b787cbe2b787c9a23783d808005398c03b87d8903a64e8004217c7d1b79418200e87fc4f378480009a97d3c4b79418200d87d7b5b78387c0040388000003d808010398cd5fc7d8903a64e8004217c03f80041820024387c006038800000' +
  '3d808010398cd5fc7d8903a64e8004217c03f80040820094801d0024901b000838000001901b000c3d20805981293c2c913b0010c01d00a8d01b0020c01d00acd01b0024c01d00b0d01b0028c03c00d4c01a0010d01b0014ec000072d0010010c01a0014d01b0018ec000072d0010014' +
  'c01a0018d01b001cec000072d0010018380000009001001c38000005901b000c7fa3eb78388100103d808006398c5cb07d8903a64e8004217fa3eb78bb410028800100447c0803a6382100404e8000209421ffc07c0802a690010044bf0100207fd8f378833f00083b39ff88480008d1' +
  '7f24cb784800088d7d3b4b79418201047d7c5b783fa0805983bd3c2c801c002c7c00e8004182001c93bc002c7f23cb787f64db787f85e3787fa6eb78480000ed801c000c70000001418200c88138000088090009895b00a27c005040418000b481380064881b00a0540030327d290214' +
  '3c0038d16000b71790010008c02100083c003f7f6000f97290010008c0e10008c05b00c8c07b00ccc09b00d0394000007ca9542eeca500b2396a00107cc95c2eeca628fa396a00207cc95c2eeca6293a396a00307cc95c2eecc531fa7cc95d2e394a00042c0a000c4180ffc839400003' +
  '7d4903a6c0090000ec000072d0090000c0090004ec000072d0090004c0090008ec000072d0090008392900104200ffd8818100447d8803a6bb01002038210040801e00ec4e8000209421ffc07c0802a690010044bf4100207c7f1b787c9e23787cbd2b787cdc3378801d000c70000001' +
  '418200f03b400001807d00083d80800b398ccfa87d8903a64e8004217c7b1b794182009c801b002c7400010040820090801d00107f40e050801e00bc7c1a000040800060801e00ac7c1a0000418000287fe3fb787fc4f3787f65db78480000a9c01e00a8ec000032fc0100404c401382' +
  '4182002c881e00a12c000000418200747fe3fb787fc4f3787fa5eb787f66db787f47d378480000ad480000583b4000007f63db783880000038a000003d80800b398ce3987d8903a64e80042138000000901d0008901d000c2c1a0000418200247fe3fb78389e008038a0001588de00a3' +
  '3d808039398c3d0c7d8903a64e800421bb410020800100447c0803a6382100404e800020c04300a8c00500a8ec420028c06300acc00500acec630028c08300b0c00400a4ec84002ac00500b0ec840028ec2200b2ec2308faec24093a4e8000209421ffb07c0802a690010054bf61003c' +
  '7c7f1b787c9e23787cbd2b787cdc33787cfb3b78801d000c700900024082014070090004408200647f83e378388100103d808006398c70507d8903a64e8004212c03000041820044480001a94182003c386100103d808043398cec547d8903a64e800421c0010010d01d0014c0010014' +
  'd01d0018c0010018d01d001c801d000c60000004901d000c801c029070000800408200b8801e00b87c1b0000408000acc03c00a8c01d0020ec210028c05c00acc01d0024ec420028c07c00b0c01d0028ec630028ec210072ec2208baec2308fac01e00b4ec000032fc0100404080006c' +
  '801d000c70000004418200f47f83e378388100103d808006398c70507d8903a64e8004212c030000418200d4c0210010c01d0014ec210032c0410014c01d0018ec22083ac0410018c01d001cec22083a3c0000006000000090010008c0010008fc01004040800098801d000c60000002' +
  '901d000c38000000901c02987fe3fb787fc4f3787f85e3784bfffe4dd0410010d0610014d0810018380000009001001c4800007141820058386100103d808043398cec547d8903a64e800421c03e00b0c0010010ec000072d0010010c0010014ec000072d0010014c0010018ec000072' +
  'd00100187f83e378388100103d808006398c5cb07d8903a64e800421bb61003c800100547c0803a6382100504e800020c0210010ec210072c0410014ec2208bac0410018ec2208ba3c003586600037bd90010008c0010008fc0100403800000040810008380000012c0000004e800020' +
  '2c1e0001408200682c030000418200609421ffe07c0802a690010024906100107fa3eb783d80800d398cc5e07d8903a64e8004217c641b7941820024480003852c09000041820018800b000c700000014182000c380000009001001080610010800100247c0803a6382100207c601b78' +
  '4e8000209421ffe07c0802a6900100243d808008398ce6987d8903a64e800421d02100107f84e378480003292c0900004182003c800b000c7000000140820030807c03dc2c030000418200248003001870000100c00900c441820008c00900c0c0210010ec210032d0210010c0210010' +
  '800100247c0803a6382100204e8000202c0400334082008c9421ffd07c0802a690010034bf8100107c7f1b787cbe2b787cdd3378d0210020d0410024d06100287c641b784800029d3860ffff2c09000041820010800b000c70000001408200307fe3fb78388000337fc5f3787fa6eb78' +
  'c0210020c0410024c06100283d808009398c7ce87d8903a64e800421bb810010800100347c0803a6382100304e8000203d808009398c7ce87d8903a64e8004209421ffc07c0802a690010044bf8100307c7f1b787c9e23783d80800a398cfd047d8903a64e8004217fc3f3783d80800b' +
  '398c0c587d8903a64e8004212c03000041820170809f0024480001997d3d4b79418201607d7c5b78881d00a12c000000408201503d20805981293c2c801c00307c00f00040820014801c00347c0048502c0000fa4180012c93dc0030913c00347fe3fb78388100203d808006398c7050' +
  '7d8903a64e8004212c03000041820104c01f00a8c03e00a8ec000828d0010010c01f00acc03e00acec000828d001001438000000900100189001001c4bfffd5541820034386100103d808043398cec547d8903a64e800421480000cd3c0000006000000090010008c0010008fc010040' +
  '41800044c0010020fc000050d0010010c0010024fc000050d001001438000000900100184bfffcfd41820078386100103d808043398cec547d8903a64e80042148000075ec21082ac07d00d8c0010020c0410010ec0100bcec0000f2d0010020c0010024c0410014ec0100bcec0000f2' +
  'd0010024c0010028ec0000f2d0010028380000009001002c7fe3fb78388100203d808006398c5cb07d8903a64e800421bb810030800100447c0803a6382100404e800020c0210020c0010010ec210032c0410024c0010014ec22083a4e8000207d4802a6480001cd7d4803a6396b0004' +
  '380000047c0903a6812b00082c090000418200207c09200040820018812b000c712900014182000c812b00044e800020396b00384200ffd4392000004e8000207d4802a64800017d7d4803a6396b0004380000047c0903a6812b00007c0920004082000c812b00044e800020396b0038' +
  '4200ffe8392000004e8000209421ffd07c0802a690010034bf210014480001357d7f5b783d20805981293c2c815f00007c09500041820108913f00003bc000002c1e0004408000f81f9e00387f9cfa143b9c00043b2000003b4000003c608055386321103d808043398c49007d8903a6' +
  '4e8004217c1e1800408000983c608055386321107fc4f3783d808043398c17bc7d8903a64e8004217c7d1b783d808043398cff2c7d8903a64e8004217c791b78837f00e43b5f00e82c1b000040810050387d0004389a00003d808017398c26547d8903a64e8004212c03000041820034' +
  '387d0004389a00203d808017398c26547d8903a64e8004212c030000418200143b5a00dc3b7bffff4bffffb03b400000801c00007c00c8004182001438000000901c0008901c000c901c002c933c0000935c00043bde00014bffff08bb210014800100347c0803a6382100304e800020' +
  '7c0802a6429f00057d6802a67c0803a6396b00104e800020'
// SHIELD_CODE_END
export const SHIELD_SPAWN = 0x0, SHIELD_POSE = 0x130, SHIELD_PRESSED = 0x620, SHIELD_DAMAGE = 0x694, SHIELD_PLAY = 0x710, SHIELD_HIT = 0x7b0
const SHIELD_PLAYERS = 4, SHIELD_SLOT = 0x38, SHIELD_ENTRY_SIZE = 0xdc
// Hooks in fn_800F0C70 (spawn), fn_801A479C (pose), fn_800CC0BC (press), fn_8002FD50 (damage), fn_800DDCB4 (motion start) and fn_8009FF54 (hit)
const SHIELD_PLAY_SITE: [number, string] = [0x800de9bc, '4bfb932d']
const SHIELD_SPAWN_SITE: [number, string] = [0x800f14d8, '4bf5eee1']
const SHIELD_POSE_SITE: [number, string] = [0x801a4a0c, '801e00ec']
const SHIELD_PRESSED_SITE: [number, string] = [0x800cc124, '7c601b78']
const SHIELD_DAMAGE_SITE: [number, string] = [0x80030188, '4804e511']
const SHIELD_HIT_SITE: [number, string] = [0x800a033c, '4bfff9c9']
// fn_8009F51C stops a projectile that has hit (0x800); the PSP's (fn_1499fc) only one that also sticks (0x4000)
export const SHIELD_FREEZE: [number, string, string] = [0x8009f54c, '48001a697c601b782c00000041820010', '801e0290700048002c00480040820010']

export interface ShieldCharacter {
  internal: string
  templates: [string, string] // costume 1's, costume 2's
  glint: string // effect played on the arm when the shield is back
  bone: number // the prop's drawn bone
  flyBack: boolean
  marker: number // kind-21 marker index on the prop
  chest: number // catch point above the feet
  radius: number
  minMs: number
  speed: number
  out: number
  outMs: number
  lifeMs: number
  blocking: number // damage taken while blocking, and otherwise
  hit: number
  bind: [number, number, number] // the prop bone's, which the hidden prop shrinks to
  throwSpeed: number
  bounce: number // speed kept off a fighter, whose body the shield's passes through
}

function shieldTable(chars: ShieldCharacter[]): Uint8Array {
  const table = new Uint8Array(4 + SHIELD_SLOT * SHIELD_PLAYERS + 4 + SHIELD_ENTRY_SIZE * chars.length)
  const base = 4 + SHIELD_SLOT * SHIELD_PLAYERS
  putU32be(table, base, chars.length)
  shieldEntries(table, base + 4, chars, putU32be, putF32be)
  return table
}

// Little-endian: u32 count, then the entries
export function shieldTableLE(chars: ShieldCharacter[]): Uint8Array {
  const table = new Uint8Array(4 + SHIELD_ENTRY_SIZE * chars.length)
  putU32le(table, 0, chars.length)
  shieldEntries(table, 4, chars, putU32le, putF32le)
  return table
}

type Put = (d: Uint8Array, o: number, v: number) => void
function shieldEntries(table: Uint8Array, at: number, chars: ShieldCharacter[], putU32: Put, putF32: Put) {
  chars.forEach((c, i) => {
    const o = at + SHIELD_ENTRY_SIZE * i
    entityNames(c.internal).forEach((name, j) => table.set(field(name), o + 0x20 * j))
    c.templates.forEach((name, j) => table.set(field(name), o + 0x40 + 0x20 * j))
    table.set(field(c.glint), o + 0x80)
    table.set([c.bone, c.flyBack ? 1 : 0, c.bone + 1, c.marker], o + 0xa0)
    putF32(table, o + 0xa4, c.chest)
    putF32(table, o + 0xa8, c.radius)
    putU32(table, o + 0xac, c.minMs)
    putF32(table, o + 0xb0, c.speed)
    putF32(table, o + 0xb4, c.out)
    putU32(table, o + 0xb8, c.outMs)
    putU32(table, o + 0xbc, c.lifeMs)
    putF32(table, o + 0xc0, c.blocking)
    putF32(table, o + 0xc4, c.hit)
    c.bind.forEach((v, k) => putF32(table, o + 0xc8 + 4 * k, v))
    putF32(table, o + 0xd4, c.throwSpeed)
    putF32(table, o + 0xd8, c.bounce)
  })
}

// batonreturn.s, then its table
const RETURN_CODE =
  '9421fff07c0802a6900100147fc3f3783d80800d398cc5e07d8903a64e8004212c0300004182000848000031800100147c0803a6382100102c0300003d80800e4182000c618c81c848000008618c82a87d8903a64e8004209421ffd07c0802a690010034bf2100147c7f1b78480000e5' +
  '7d7e5b783ba000003b2000003c608055386321103d808043398c49007d8903a64e8004217c1d1800408000a03c608055386321107fa4eb783d808043398c17bc7d8903a64e8004217c7c1b783d808043398cff2c7d8903a64e8004213bbd00017c03f8004082ffa8837e00003b5e0004' +
  '2c1b000040810054387c00047f44d3783d808017398c26547d8903a64e8004212c03000041820030387c0004389a00203d808017398c26547d8903a64e8004212c030000418200103b5a00403b7bffff4bffffb07f59d3787f23cb78bb210014800100347c0803a6382100304e800020' +
  '7c0802a6429f00057d6802a67c0803a6396b00104e800020'
// fn_800E7A4C's fighter-hit branch to its epilogue
const RETURN_SITE: [number, string] = [0x800e7ee0, '480003c8']
const RETURN_ENTRY_SIZE = 0x40

function returnTable(internals: string[]): Uint8Array {
  const table = new Uint8Array(4 + RETURN_ENTRY_SIZE * internals.length)
  putU32be(table, 0, internals.length)
  internals.forEach((internal, i) => entityNames(internal).forEach((name, j) => table.set(field(name), 4 + RETURN_ENTRY_SIZE * i + 0x20 * j)))
  return table
}

// glide.s: no table, the actor's +0x308 says who glides
const GLIDE_CODE =
  '9421fff07d8802a691810014807f00c8480002dd380000014182000838000000818100147d8803a6382100104e8000209421fff07d8802a6918100147ee3bb78480002ad3800000040820008801f004c818100147d8803a6382100104e8000209421fff07d8802a691810014' +
  '7ee3bb784800027d4182001038000000901f0018901f0044818100147d8803a6382100107ee3bb784e800020c03700dc81940308558c03194d820020ec410828fc0110004c810020fc2010904e8000209421fff07d8802a6918100147e038378480002213800000040820008' +
  '801f000c818100147d8803a6382100104e8000209421ffd07d8802a691810034906100082c0300004182008c7fc3f378480001e5418200807fc3f3783d80800d398cc5e07d8903a64e8004219061000c388100103d808006398c70507d8903a64e8004212c03000041820014' +
  'c0210018ec410828fc011000418100348061000c81630198396b01d0a92b00007c634a14818b00047d8903a63d208049c029d1944e8004212c0300004182000c380000009001000880610008818100347d8803a638210030816100004e8000209421ffc07d8802a691810044' +
  '90610008dbe10038480001354182010c806100083d80800d398cc5e07d8903a64e8004219061000c3d80800a398cb04c7d8903a64e8004212c030063408200dc806100083880000038a100103d80800d398cc1d47d8903a64e8004213d208049c049d178ec021028fc011000' +
  '40810008fc201090fc01000040800008fc200090ffe008908061000c388000c93d80800b398c18847d8903a64e800421efff00728061000c388100203d808006398c70507d8903a64e8004212c030000418200488061000c3d80800b398c17507d8903a64e800421c0030000' +
  'ec0007f2d0010020c0030004ec0007f2d00100248061000c388100203d808006398c5cb07d8903a64e800421cbe10038818100447d8803a6382100404e800020cbe1003880610008818100447d8803a6382100403d80800c398ce6387d8903a64e8004209421fff07d8802a6' +
  '918100143d80800d398cc5e07d8903a64e8004212c0300004182000c8063030854630318818100147d8803a6382100102c0300004e800020'
export const GLIDE_BIT = 0x80000
// each site and the offset of its hook in GLIDE_CODE
const GLIDE_HOOKS: [[number, string], number][] = [
  [[0x800c16f8, '38000001'], 0x0], [[0x800d3508, '801f004c'], 0x30], [[0x800d3608, '7ee3bb78'], 0x60],
  [[0x800d3810, 'c03700dc'], 0x98], [[0x800d4798, '801f000c'], 0xbc], [[0x800cbfd0, '81610000'], 0xec],
  [[0x800d402c, '4bfea60d'], 0x1a4],
]

// airthrow.s, shield.s, batonreturn.s (each followed by its table) and glide.s in one text section
export function moveHooks(dol: Uint8Array, air: AirThrowCharacter[], shields: ShieldCharacter[], returns: string[] = [], glide = false): Uint8Array {
  if (air.length > MAX_NEW) throw new LabError(`main.dol has room for ${MAX_NEW} characters' air throws, not ${air.length}`)
  if (shields.length > MAX_NEW) throw new LabError(`main.dol has room for ${MAX_NEW} characters' shield throws, not ${shields.length}`)
  if (returns.length > MAX_NEW) throw new LabError(`main.dol has room for ${MAX_NEW} characters' baton returns, not ${returns.length}`)
  if (!air.length && !shields.length && !returns.length && !glide) throw new LabError('no move hooks to add')
  const airPart = air.length ? concat([fromHex(AIR_THROW_CODE), airTable(air)]) : new Uint8Array(0)
  const shieldPart = shields.length ? concat([fromHex(SHIELD_CODE), shieldTable(shields)]) : new Uint8Array(0)
  const returnPart = returns.length ? concat([fromHex(RETURN_CODE), returnTable(returns)]) : new Uint8Array(0)
  const [out, lo] = textSection(dol, concat([airPart, shieldPart, returnPart, glide ? fromHex(GLIDE_CODE) : new Uint8Array(0)]))
  const hooks: [[number, string], number, boolean][] = []
  if (air.length) hooks.push([AIR_GATE_SITE, lo + AIR_GATE, true], [AIR_ELEV_SITE, lo + AIR_ELEV, true], [AIR_EVENT_SITE, lo + AIR_EVENT, false])
  const sh = lo + airPart.length
  if (shields.length) {
    hooks.push([SHIELD_SPAWN_SITE, sh + SHIELD_SPAWN, true], [SHIELD_POSE_SITE, sh + SHIELD_POSE, true], [SHIELD_PRESSED_SITE, sh + SHIELD_PRESSED, true],
      [SHIELD_DAMAGE_SITE, sh + SHIELD_DAMAGE, true], [SHIELD_PLAY_SITE, sh + SHIELD_PLAY, true], [SHIELD_HIT_SITE, sh + SHIELD_HIT, true])
  }
  if (returns.length) hooks.push([RETURN_SITE, sh + shieldPart.length, false])
  const gl = sh + shieldPart.length + returnPart.length
  if (glide) for (const [site, at] of GLIDE_HOOKS) hooks.push([site, gl + at, true])
  for (const [[site, old], to, link] of hooks) put(out, fileOffset(out, site), fromHex(old), word(branch(site, to, link)))
  if (shields.length) put(out, fileOffset(out, SHIELD_FREEZE[0]), fromHex(SHIELD_FREEZE[1]), fromHex(SHIELD_FREEZE[2]))
  return out
}

const IMP_CODE =
// IMP_CODE_BEGIN
  '9421ffb07c0802a690010054bec100283d808013398c74947d8903a64e800421839d05b42c1c00004182011483dc00e42c1e0000418201087fc4f37838a038003d808013398c77cc7d8903a64e8004213b6000002c0000004182000c8369000c737b38007fc3f378480001e57d3a4b79' +
  '408200182c1b0000418200c4480000d52c1a0000418200b83d20805981293c2c913a0008833a0004831a000c73602000418200147300000440820018480003094800001073000004418200084800037d831a000c571807fa736010004182000863180002931a000c8afc00083af7fffe' +
  '3d2080548009337c812933807c004840408100083ae00000736008004182001c73000001408200282817000241810020480003754800001873000001418200102817000241810008480004b9801a000c7c00db7940820008901a0000bac10028800100547c0803a6382100504e800020' +
  '7ec802a6480010713d408059814a3c2c380000027c0903a67d695b78800900002c0000004182003c392900304200fff0380000027c0903a67d695b78800900087c005050280000fa40800018392900304200ffec3b4000007ec803a64e8000207d3a4b78380000003920000c7d2903a6' +
  '393afffc940900044200fffc3b0000003c608055386321103d808043398c49007d8903a64e8004217c181800408000543c608055386321107f04c3783d808043398c17bc7d8903a64e8004213d808043398cff2c7d8903a64e8004213b1800012c0300004182ffac7c03f0004182ffa4' +
  '907a000493da00007ec803a64e8000203b4000007ec803a64e8000207d8802a648000f757d8803a6380000027c0903a67d695b78800900007c0018004d820020392900304200fff0392000004e8000207d8802a648000f417d8803a63d408059814a3c2c380000027c0903a67d695b78' +
  '800900007c00180040820014800900087c005050280000fa4d800020392900304200ffe0392000004e8000207d8802a648000ef57d8803a63d408059814a3c2c380000027c0903a67d695b78818900002c0c00004182002c8009000c7000000241820020818c01bc7c0c180040820014' +
  '800900087c005050280000fa4d800020392900304200ffc8392000004e8000207d0802a6814303084bffff157d0803a62c090000418200388009000c700c000441820010554a07328189001c7d4a6378700c0001418200183d802410618c20837d4a6078818900187d4a63787d435378' +
  '4e800020ec010828fc01000040810020ec620824c01e031cec0000f2d01e031cc01e032cec0000f2d01e032cd05e03204e8000207ee802a6801e030870000030901a001c7f23cb784bffff6970630030801e0308540007327c001b78901e0308c05903207f23cb784bfffe652c090000' +
  '418200148009000c7000000441820008c0490020c03e0320d03a00204bffff79801a000c60000004901a000c7fc3f3783d80800a398cd71c7d8903a64e8004217ee803a64e8000207ee802a6801a000c540007b8901a000c801e030854000732813a001c7c004b78901e0308c03e0320' +
  'c05a00204bffff217fc3f3783d80800a398cd71c7d8903a64e8004217ee803a64e8000207ee802a682d901c07f23cb784bfffdbd2c090000418200148009000c700000014182000882c900102c16000041820128801e01c07c00b0004182011c901a001092da00147ec3b3783d808044' +
  '398c39087d8903a64e80042192de01c07f23cb784bfffe4d3d202410612920837c634838801e03087c0a4838915a00187c0048787c001b78901e0308801901ac901a0024801a000c60000001901a000c807e0200809902007c032000418200ac80be01bc2c050000418200a080a50000' +
  '28030002408100083860000028040002408100083880000048000c6d1c8400037c841a141c840058388403847c8b2214392b069c39400000380000027c0903a6800900007c00f000418200282c000000408200087d2a4b78392900184200ffe47d4953782c09000040820008392b069c' +
  '93c900009329000490a9000892c9000c801a00109009001090890014801a000c60000008901a000c7ee803a64e8000207ee802a6801a000c5400003c54000776901a000c807a0014801e01c07c0018004082000c801a0010901e01c03d808009398cf53c7d8903a64e8004213d202410' +
  '61292083801e03087c004878815a00187c005378901e03087ee803a64e8000207f0802a6801a000c70000004418200084bfffde9801a000c70000001418200084bffff8138000000901a000c901a00007f0803a64e8000207ce802a64bfffc057ce803a6380000002c0900004d820020' +
  '8149000c714600054d82002038c00001280400ff41810028548ce8fe398c00607d8b60ae5486077e7d8c3430718c000138c000014182000838c000047d4630394d82002081490004818a016c2c0c00004d82002080aa01702c0500054182001480a301702c0500054082000838a00000' +
  '380000014e8000207d0802a64bffff6d7d0803a62c000000418200187d8363783d808043398c3d207d8903a64e8004203804ffea3d80800b398c18887d8903a64e8004207d0802a64bffff317d0803a62c000000418200187d8363783d808043398c3d707d8903a64e8004209421ffe8' +
  '3d80800b398c18f07d8903a64e8004207d0802a64bfffef57d0803a62c000000418200087d4353789421ffe83d80800b398ccd247d8903a64e8004209421ffc07c0802a690010044906100089081000c90a1001090c1001490e100189101001c912100204bfffaad2c09000041820044' +
  '8009000c7000000141820038800301ac9001002480090024900301ac48000049480000318121000880010024900901ac800100447c0803a6382100404e80002048000025800100447c0803a6382100409421ffc03d808011398ccdd07d8903a64e800420806100088081000c80a10010' +
  '80c1001480e100188101001c812100204e8000209421ffc07c0802a690010044bec10018906100087c761b78480009497d7b5b783b8000001c1c00307f5b021483da00002c1e00004182001c7c1eb00041820010801a00047c00b000408200084bfffd913b9c00012c1c00024180ffcc' +
  '393b069c380000027c0903a6814900007c0ab00041820010814900047c0ab0004082000c3940000091490000392900184200ffdc80610008bac10018800100447c0803a6382100409421fff03d808009398c76187d8903a64e800420819e00102c0c000041820054801f00282c000000' +
  '408200387d4802a64800088d7d4803a6816b06cc2c0b000041820020801f0024280000584080002c7c0b00ae280000ff41820020901f0024898c0009801f00247c0060404080000c380000014e8000203d80801a398cce647d8803a64e800020801f001c2c00000041820014819e0028' +
  'a18c01587c006000418200387d4802a6480008157d4803a6816b06cc2c0b000041820020801f0014280000584080001c7c0b00ae280000ff41820010901f0014801f00144e8000203d80801a398cd5a47d8803a64e8000207d4802a6480007c97d4803a6816b06cc800900002c0b0000' +
  '4d82002028000058408000207c0b00ae280000ff41820014819e0028898c00097c0060404d8000203d80801a398cd0f87d8803a64e8000209421ffd07c0802a690010034bf410018839e0010837f00184800001c9421ffd07c0802a690010034bf410018839e0028837e001c48000749' +
  '7d7d5b7838000000901d06cc2c1c00004182006c3b5d069c801a00002c0000004182004c801a00087c00e00040820040807a000c7f64db7838a00001480000592c03000041820028807a00107f64db7838a00000480000412c03000040820010801a0014901d06cc480000143b5a0018' +
  '381d06cc7c1a00404180ffa0bb410018800100347c0803a638210030380000004e8000202c0300004182008880c3002438e300282c0600004182007881070024812700282c080000418200542c0900004182004c7d0903a6800900047c002000408200342c0500004182004081490000' +
  '280a017341810034554ce8fe398c03547d9d60ae554a077e7d8c5430718c000141820018392900184200ffc038e7002c38c6ffff4bffff90386000014e800020386000004e8000207d0802a6809f000828040173418100a04800060d548ce8fe398c03547d8b60ae5480077e7d8c0430' +
  '718c00014182008080bf00142c050000408200247fc3f3784bfff6992c090000418200648009000c70000008418200584800004c7d695b7838c00002800900002c000000418200288009000c700000084182001c800900147c00280040820010800900047c00f0004182001439290030' +
  '34c6ffff4082ffc84800000c80090010901f00147d0803a6380000004e8000209421ffd07c0802a690010034bf2100147c7f1b787c9e23787cbd2b787cdc33787cfb3b784bfff6492c090000418200487d394b7883490004835a01bc2c1a0000418200347fe3fb78480001317f43d378' +
  '7fc4f3787fa5eb787fe6fb787f67db787f48d3787fe9fb787f2acb7848000131480000287fe3fb787fc4f3787fa5eb787f86e3787f67db783d80801a398c42907d8903a64e800421bb210014800100347c0803a6382100304e8000209421ffd07c0802a690010034bf2100147c7f1b78' +
  '7c9e23787cbd2b787cdc33787cfb3b787cc333784bfff5992c090000418200647d394b7881290004834901bc2c1a0000418200508129022c2c0900004182004491210008801f0004740000404082000c7f83e37848000065806100087fc4f3787fa5eb787f86e3787f67db787f48d378' +
  '7fe9fb787f2acb7848000065480000287fe3fb787fc4f3787fa5eb787f86e3787f67db783d80801a398c42907d8903a64e800421bb210014800100347c0803a6382100304e80002080030004740000404c8200207fc4f37857a507383d80801a398c479c7d8903a64e8004209421ffa0' +
  '7c0802a690010064bdc100107c7f1b787c9e23787cbd2b787cdc33787cfb3b787d1a43787d394b787d58537882fa00008ad7000956c930323929017f7d2900d0552900367c21496e3aa100103a810170380000003920001c7d2903a63935fffc940900044200fffc92f500003c000040' +
  '90150004929500648078000080630200280300024081000838600000809800048084020028040002408100083880000048000325392b00807e6920ae1c8400037c841a141c840050388400847e4b2214813c00008a290009821c006481fc00a839c00000813c00b02c09000041820008' +
  '81c9008838600000809700807e85a3787c03b0004080011038c0ffff7c039800408000147cd218ae7c0688004180000838c0ffff88e400207ce707742c0600004180001054c830327d1042144800001c2c0700004180001054e830327d144214480000087e088378392000107d2903a6' +
  '3928fffc3945fffc85690004956a00044200fff8c0240000c0440004c06400082c0600004180002c2c0e00004182002454c920367d2e4a14c0090000ec21002ac0090004ec42002ac0090008ec63002a2c0700004080002c392000002c060000418000087cc93378552920367d2f4a14' +
  'c0890000c0a90004c0c900084800001c54e930327d344a14c0890030c0a90034c0c9003848000195d0850030d0a50034d0c50038386300013884003038a500404bfffef038600000809700807e89a3787c03b0004080003cc0240010c0440014c0640018c0890030c0a90034c0c90038' +
  '48000149d0890030d0a90034d0c900383863000138840030392900404bffffc4393f00643941007c380000107c0903a684090004940a00044200fff8801f0048900100c080190048901f004838a00000480000757fe3fb787fc4f3787fa5eb787ea6ab787f67db783d80801a398c4290' +
  '7d8903a64e8004217c731b7838a00001480000453921007c395f0064380000107c0903a684090004940a00044200fff8800100c0901f00487e639b7880210000b9c10010800100647c0803a6382100604e80002038c0000038e100cc7fe8fb782c0600004182001054c9103a7d3f4a14' +
  '8109000c2c0800004082000c38e7002048000048392800f8380000087c0903a62c0500004082002885490004954700044200fff83800ffff9008010c9008011090080114900801184800001085470004954900044200fff838c600012c0600054180ff8c4e800020c0090000ec81203a' +
  'c0090004eca1283ac0090008ecc1303ac0090010ec82203ac0090014eca2283ac0090018ecc2303ac0090020ec83203ac0090024eca3283ac0090028ecc3303a4e8000207c0802a6429f00057d6802a67c0803a6396b00104e800020'
// IMP_CODE_END
export const IMP_FRAME = 0x0, IMP_TUNING = 0x708, IMP_INT = 0x744, IMP_NAME = 0x780, IMP_VOICE = 0x7ac, IMP_RELEASE = 0x864, IMP_TRACK = 0x91c, IMP_CLIP = 0xa48, IMP_PLAY = 0xba8, IMP_DRAW = 0xc60, IMP_SHADOW = 0xd0c, IMP_CLIP2 = 0xa64, IMP_TRACK2 = 0x990, IMP_WORD = 0x9f8, IMP_DATA = 0x11dc
export const IMP_MOVES = 2048, IMP_MODEL = 4096, IMP_STATS = 8192
const IMP_RECORDS = 0x60
export const IMP_STATBITS = IMP_RECORDS, IMP_BASES = IMP_STATBITS + 32, IMP_MAPS = IMP_BASES + 4, IMP_MAPLEN = 80
export const IMP_THROWBITS = IMP_MAPS + 9 * IMP_MAPLEN, IMP_AMAPS = IMP_THROWBITS + 48, IMP_AMAPLEN = 88
const IMP_CONTEXTS = IMP_AMAPS + 9 * IMP_AMAPLEN, IMP_SIZE = IMP_CONTEXTS + 2 * 0x18 + 4
const MOTION_STATES = 0x174
// Hook sites and the instructions they replace; impersonate.s's routine headers say what each one is.
const IMP_TUNING_SITE: [number, string] = [0x800b1884, '3804ffea']
const IMP_INT_SITE: [number, string] = [0x800b18ec, '9421ffe8']
const IMP_NAME_SITE: [number, string] = [0x800acd20, '9421ffe8']
const IMP_VOICE_SITE: [number, string] = [0x8010cdcc, '9421ffc0']
const IMP_RELEASE_SITE: [number, string] = [0x80097614, '9421fff0']
const IMP_TRACK_SITE: [number, string] = [0x8019c878, '38000001']
const IMP_CLIP_SITE: [number, string] = [0x8019c7dc, '38000000']
const IMP_PLAY_SITE: [number, string] = [0x80097d18, '38000000']
const IMP_CLIP2_SITES: [number, string][] = [[0x8019d180, '38000000'], [0x8019cee8, '38000000']]
const IMP_TRACK2_SITE: [number, string] = [0x8019d244, '801f0014']
const IMP_WORD_SITES: [number, string][] = [[0x8019d050, '80090000'], [0x8019d07c, '80090000'], [0x8019d098, '80090000']]
const IMP_DRAW_SITE: [number, string] = [0x80024f3c, '4817f355']
const IMP_SHADOW_SITE: [number, string] = [0x8001aea8, '481893e9']
// zActions's bl z_update in fn_800FB944.
const IMP_FRAME_SITE = 0x800fba50

export interface ImpersonationData {
  stats: number[] // the tuning fields Impersonation's stats take, all below 256
  bases: [number, number, number] // each body class's base nodes
  maps: number[][][] // [opponent class][player class][opponent node]: the player's node, or 0xff for the parent's rotation
  throws: string[] // the motion states that stay the player's own across body classes
  clipMaps: number[][][] // [clip class][player class][clip bone]: the player's bone, or 0xff to drop the track
}

// fn_8008A8A4 fills the motion-state names (lbl_8054F1F0) at boot, each as:
// lis rA, 0x8055; addi r9, rA, -0xE10; lis rB, hi; addi r0, rB, lo; stw r0, 4 * index(r9).
export function motionStates(dol: Uint8Array): Map<string, number> {
  const out = new Map<string, number>()
  const from = fileOffset(dol, 0x8008a8a4), to = fileOffset(dol, 0x8008f3a0)
  for (let o = from; o + 20 <= to; o += 4) {
    const [a, b, c, d, e] = [0, 4, 8, 12, 16].map((k) => u32be(dol, o + k))
    if (a >>> 26 !== 15 || (a & 0xffff) !== 0x8055 || b >>> 26 !== 14 || (b & 0xffff) !== 0xf1f0) continue
    if (c >>> 26 !== 15 || d >>> 26 !== 14 || ((d >>> 21) & 31) !== 0 || e >>> 26 !== 36 || ((e >>> 21) & 31) !== 0) continue
    const at = ((c & 0xffff) << 16) + ((d << 16) >> 16)
    const index = ((e & 0xffff) << 16 >> 16) / 4
    out.set(cstring(dol, fileOffset(dol, at >>> 0), fileOffset(dol, at >>> 0) + 64), index)
  }
  return out
}

function impersonationTable(dol: Uint8Array, d: ImpersonationData): Uint8Array {
  const out = new Uint8Array(IMP_SIZE)
  for (const f of d.stats) {
    if (!(Number.isInteger(f) && f >= 0 && f < 256)) throw new LabError(`an impersonated stat is a tuning field below 256, not ${f}`)
    out[IMP_STATBITS + (f >> 3)] |= 1 << (f & 7)
  }
  d.bases.forEach((n, k) => {
    if (n > IMP_MAPLEN) throw new LabError(`a body class has at most ${IMP_MAPLEN} base nodes to map, not ${n}`)
    out[IMP_BASES + k] = n
  })
  for (let co = 0; co < 3; co++) {
    for (let cs = 0; cs < 3; cs++) {
      const map = d.maps[co][cs]
      if (map.length !== d.bases[co]) throw new LabError('an impersonation map has one entry per base node of the opponent\'s class')
      out.set(map, IMP_MAPS + (co * 3 + cs) * IMP_MAPLEN)
      const clips = d.clipMaps[co][cs]
      if (clips.length !== IMP_AMAPLEN) throw new LabError(`a clip map has one entry for each of ${IMP_AMAPLEN} bones`)
      out.set(clips, IMP_AMAPS + (co * 3 + cs) * IMP_AMAPLEN)
    }
  }
  const states = motionStates(dol)
  for (const name of d.throws) {
    const i = states.get(name)
    if (i === undefined || i >= MOTION_STATES) throw new LabError(`main.dol has no motion state ${name}`)
    out[IMP_THROWBITS + (i >> 3)] |= 1 << (i & 7)
  }
  return out
}

// impersonationTable without its code addresses
export function impersonationTableXbox(dol: Uint8Array, d: ImpersonationData): Uint8Array {
  const t = impersonationTable(dol, d)
  return t.slice(IMP_THROWBITS, IMP_AMAPS + 9 * IMP_AMAPLEN)
}

// Needs zActions first: impersonate.s takes over its hook and calls its z_update and stealth_test.
export function impersonate(dol: Uint8Array, d: ImpersonationData): Uint8Array {
  const zCode = fromHex(Z_ACTIONS_CODE), zAt = fileOffset(dol, Z_CODE[0])
  if (!equal(dol.subarray(zAt, zAt + zCode.length), zCode)) throw new LabError('Impersonation needs the Z-button actions in main.dol first')
  const [out, lo] = textSection(dol, concat([fromHex(IMP_CODE), impersonationTable(dol, d)]))
  put(out, fileOffset(out, IMP_FRAME_SITE), word(branch(IMP_FRAME_SITE, Z_UPDATE, true)), word(branch(IMP_FRAME_SITE, lo + IMP_FRAME, true)))
  for (const [[site, old], to, link] of [[IMP_TUNING_SITE, IMP_TUNING, false], [IMP_INT_SITE, IMP_INT, false], [IMP_NAME_SITE, IMP_NAME, false], [IMP_VOICE_SITE, IMP_VOICE, false], [IMP_RELEASE_SITE, IMP_RELEASE, false],
    [IMP_TRACK_SITE, IMP_TRACK, true], [IMP_CLIP_SITE, IMP_CLIP, true], [IMP_PLAY_SITE, IMP_PLAY, true], [IMP_DRAW_SITE, IMP_DRAW, true], [IMP_SHADOW_SITE, IMP_SHADOW, true],
    ...IMP_CLIP2_SITES.map((s) => [s, IMP_CLIP2, true] as const), [IMP_TRACK2_SITE, IMP_TRACK2, true], ...IMP_WORD_SITES.map((s) => [s, IMP_WORD, true] as const)] as const) {
    put(out, fileOffset(out, site), fromHex(old), word(branch(site, lo + to, link)))
  }
  return out
}

function checkStats(values: number[]) {
  if (values.length !== 6 || !values.every((v) => v >= 0 && v <= 10)) throw new LabError('stats must be six values from 0 to 10')
}

export function patch(dol: Uint8Array, internal: string, display: string, stats: number[], altStats: number[]): Uint8Array {
  const out = dol.slice()
  for (const [off, old, next] of LIMITS) put(out, off, fromHex(old), fromHex(next))
  const names: Record<number, string> = { [NORMAL_TABLE]: entityNames(internal)[0], [ALT_TABLE]: entityNames(internal)[1] }
  for (const [table, values] of [[NORMAL_TABLE, stats], [ALT_TABLE, altStats]] as [number, number[]][]) {
    checkStats(values)
    const o = recordOffset(table, SLOT)
    put(out, o, field(FILLER[table]), field(names[table]))
    put(out, o + 0x20, field('~kT_THING'), field(display))
    put(out, o + 0x40, out.slice(o + 0x40, o + 0x48), new Uint8Array([...values.map((v) => v & 255), 0, 0]))
  }
  put(out, ORDER_TABLE + 4 * SLOT, new Uint8Array(4), new Uint8Array([0, 0, 0, SLOT]))
  return out
}

const ha = (v: number) => ((v + 0x8000) >>> 16) & 0xffff

function retarget(out: Uint8Array, lis: number, addi: number, old: number, next: number) {
  const [a, b] = [u32be(out, lis), u32be(out, addi)]
  if (a >>> 26 !== 15 || b >>> 26 !== 14 || (a & 0xffff) !== ha(old) || (b & 0xffff) !== (old & 0xffff)) {
    throw new LabError(`main.dol differs from GVLE69 at 0x${lis.toString(16).toUpperCase()}`)
  }
  putU32be(out, lis, ((a & 0xffff0000) | ha(next)) >>> 0)
  putU32be(out, addi, ((b & 0xffff0000) | (next & 0xffff)) >>> 0)
}

function address(dol: Uint8Array, lis: number, addi: number): number {
  return ((u32be(dol, lis) << 16) + ((u32be(dol, addi) << 16) >> 16)) >>> 0
}

// The file offset that loads at a virtual address.
export function fileOffset(dol: Uint8Array, va: number): number {
  for (let i = 0; i < 18; i++) {
    const off = u32be(dol, 4 * i), at = u32be(dol, 0x48 + 4 * i), size = u32be(dol, 0x90 + 4 * i)
    if (size && at <= va && va < at + size) return off + va - at
  }
  throw new LabError(`main.dol loads nothing at 0x${va.toString(16).toUpperCase()}`)
}

// Where the roster tables are, by what fn_80431CCC reads: [normal, alternate, order] as file offsets.
export function tables(dol: Uint8Array): [number, number, number] {
  return TABLE_REFS.slice(0, 3).map(([lis, addi]) => fileOffset(dol, address(dol, lis, addi))) as [number, number, number]
}

export function arenaLo(dol: Uint8Array): number {
  return address(dol, ARENA_REFS[0][0], ARENA_REFS[0][1])
}

export function patchMany(dol: Uint8Array, chars: NewCharacter[]): Uint8Array {
  if (chars.length < 2 || chars.length > MAX_NEW) throw new LabError(`the roster section holds 2 to ${MAX_NEW} new characters, not ${chars.length}`)
  const records = RECORDS + chars.length - 1
  const size = sectionSize(records)
  const slot = (() => {
    for (let i = 7; i < 18; i++) if (!u32be(dol, 0x90 + 4 * i)) return i
    throw new LabError('main.dol has no free data section')
  })()
  const at = (dol.length + 0x1f) & ~0x1f
  const out = new Uint8Array(at + size)
  out.set(dol)
  for (const [off, old, next] of manyLimits(chars.length)) put(out, off, fromHex(old), fromHex(next))

  const section = out.subarray(at)
  for (const [k, table] of [NORMAL_TABLE, ALT_TABLE].entries()) {
    const base = RECORD * records * k
    const filler = recordOffset(table, SLOT)
    put(out, filler, field(FILLER[table]), field(FILLER[table]))
    section.set(dol.subarray(table, table + RECORD * RECORDS), base)
    chars.forEach((c, i) => {
      const values = k ? c.altStats : c.stats
      checkStats(values)
      const o = base + RECORD * (SLOT + i)
      section.set(field(entityNames(c.internal)[k]), o)
      section.set(field(c.display), o + 0x20)
      section.set([...values.map((v) => v & 255), 0, 0], o + 0x40)
      putU32be(section, o + 0x48, 1)
    })
  }
  const order = 2 * RECORD * records
  put(out, ORDER_TABLE + 4 * SLOT, new Uint8Array(4), new Uint8Array(4))
  section.set(dol.subarray(ORDER_TABLE, ORDER_TABLE + 4 * RECORDS), order)
  chars.forEach((_, i) => putU32be(section, order + 4 * (SLOT + i), SLOT + i))

  putU32be(out, 4 * slot, at)
  putU32be(out, 0x48 + 4 * slot, ARENA_LO)
  putU32be(out, 0x90 + 4 * slot, size)
  const moved = [ARENA_LO, ARENA_LO + RECORD * records, ARENA_LO + order]
  TABLE_REFS.forEach(([lis, addi, old], i) => retarget(out, lis, addi, old, moved[Math.min(i, 2)]))
  for (const [lis, addi, old] of ARENA_REFS) retarget(out, lis, addi, old, ARENA_LO + size)
  return out
}