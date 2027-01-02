# Limitations

Game limits that shape what ImperfectLab builds, found on GVLE69 in Dolphin.<br />
The decomp's [`docs/characters.md`](https://github.com/Esoteric-Engineer/mnroi/blob/main/docs/characters.md) has the code behind them.

## Memory when a match loads

A match loads the two characters' models into whatever memory is left after boot. When it runs out, the game crashes on the versus loading screen and Dolphin reports `Invalid write to 0x0000000c, PC = 0x8023f35c`.
Large custom models and the aura tint (below) both use that memory.

## Detailed models in a match

Each frame the game poses both fighters into one 512 KB buffer (524,288 bytes). A model's vertices and its shadow's take 16 bytes for each vertex and each render vertex (a vertex with its own normal and UV).

- **Going over makes the game wait.** The buffer starts again from the beginning, and the unpatched game does so while the GPU is still drawing from it, which shows as lines between the fighters. Patched discs wait for the GPU first, which can cost some speed in those matches.
- **Which matches go over.** Stock fighters take 95,248 (Iron Man) to 219,504 bytes (Daredevil), so no stock match does. A custom fighter above 262,144 goes over against itself, and one above 304,784 also does against Daredevil.

## Aura tint

- **The power-mode glow keeps the base's color.** It belongs to the base's cast name, and its data has no reader yet.
- **Fire is redrawn on the grey sprite.** The game's fire sprite (`GE_PAR_FireSprite_04`) is orange in its texture, so a tint can't turn it another color: the copies draw `GE_PAR_FireSprite_grey` with the orange folded into their colors, as costume 2's fire already does (tested in Dolphin). A costume whose bundle lacks the grey sprite (Human Torch's, Iron Man's and Aftershock's costume 1) gets it from Human Torch's costume 2, 8,192 bytes of the memory a match loads into.
- **Flames on a Human Torch base tint only the idle and power-up effects.** His full tint is 127 bytes from growing the cache past the limit (below), and any flames take more.
- **A fully transparent tint hides rather than copies.** A color with opacity `00` points every effect the tint would change at one empty `controller` instead of a copy, so it takes a fraction of a tint's memory (Human Torch's costume 1 hidden and costume 2 tinted fits the game's cache). Only `damage`, `ctrldamage` and `spawner` blocks, and the controllers over them, are copied, so a hidden projectile still hits (tested in Dolphin, Human Torch against the Thing). Any other opacity is a tint and costs as much as any other color.
- **Opacity darkens fire on the grey sprite.** `GE_PAR_FireSprite_grey` is drawn additively (`shader add` in `shaders.nsa`), which ignores alpha, so on it (flames, and tinted fire) a color's opacity scales the color toward black, which adds nothing. Half opacity is half as bright (tested in Dolphin).
- **Effect memory.** Every effect is loaded into a 300,000-byte cache, 290,971 bytes of it used by the game. When a tint's copies don't fit the rest, the patch grows the cache in `main.dol` by what they need plus 2 KB, and that memory comes out of what a match has to load into.
- **A full tint (`all`) may grow it by at most 8,224 bytes**; a base whose full tint needs more is built with only its idle and power-up effects (`power`), which fits every base without growing it. Currently only affects Iron Man.
  Tested with custom models:

  | Base | Tint | Cache grown by | Match | Result |
  |---|---|---|---|---|
  | Johnny Ohm | all | 8,224 | mirror | loaded |
  | Human Torch | all | 8,224 | mirror | loaded |
  | Johnny Ohm | all | 11,296 | mirror | loaded |
  | Iron Man | all | 10,272 | vs Wolverine | crashed |
  | Iron Man | power | 0 | mirror | loaded |

  Johnny Ohm loaded at 11,296 where Iron Man crashed at 10,272: the models matter as much as the tint, so a very large model can still need `power` on another base.

What each base's full tint needs:

| Base | Full tint grows the cache by |
|---|---|
| Iron Man | 10,272 (falls back to `power`) |
| Johnny Ohm, Human Torch | 8,224 |
| Heatwave, Roekel | 7,200 |
| Aftershock, Biohazard, Storm | 5,152 |
| Defcon, Megalith | 4,128 |
| Daredevil, Elektra, Magneto, Paradox, Spider-Man, Venom, Wolverine | 0 |
| Thing | nothing to tint |

## Effects turned off

The **Effect parts** card on the **Aura** page (`aura.off`, [`FORMAT.md`](FORMAT.md#aura)):

- **Only what is seen goes.** Damage and the mark it leaves, what a hit puts on the opponent, camera shake and rumble stay.
- **An effect is off everywhere the base's tuning field starts it,** moves and cutscenes included. A borrowed move or cutscene set to its own character's effects keeps it only if an effect slot is free for it. An effect drawn inside another one still shows there.
- **Memory and space.** Most bases need 6 bytes of the effect cache. Effects with a hit or a shake inside take more: up to 3,462 bytes for all of Aftershock's. Anything but `power_aura` alone needs the character's own tuning file, so it takes a line in the [tuning list](#tuning).

## Effect sets

Character effect swaps, including Doctor Doom PSP (`aura.set` `doom`, [`FORMAT.md`](FORMAT.md#aura)):

### All characters

- **Arcs need a free effect slot.** Each arc is added to the character's tuning; when none is left the moves don't start it.
- **The base's other effects stay.** A borrowed move or cutscene that keeps the base's effects can start one that means something else on its own character, such as Iron Man's chest beam in Magneto's victory, unless it's turned off under **Effect parts**.

### Doctor Doom PSP

- **Converted, not copied.** The PSP stores effects as binary records the GameCube doesn't read, so each field was matched to its GameCube key on the effects the games share. The PSP draws energy beams thinner, so his arcs take the sizes of the GameCube's Johnny Ohm arcs, in Doom's colors, and without the PSP's beam texture, which the GameCube lacks.
- **Two-handed shots, a projectile swap's and moves borrowed on the Moves page keep their own launch points.** Only one-handed shots move to his right hand. With a projectile swap of Johnny Ohm's bolt from his right hand, every shot leaves that hand.
- **Effect memory.** The set takes 3,157 bytes of the effect cache, plus 6,120 more for the recolored copies on a Johnny Ohm base (which grows the cache by 3 KB). A full tint of the set and a Johnny Ohm base's effects together needs more than a match can spare, so there the base's effects keep the set's color.

## Motion trails

The ribbons on the **Aura** page (`trails`, [`FORMAT.md`](FORMAT.md)):

- **Straight between joints.** A ribbon runs straight from one joint to the next, so it doesn't follow a bent or bulky limb's outline.
- **Effect memory.** A color's ribbon and controllers take 206 bytes of the effect cache for the arms alone and 452 for every part, and two costumes of the same color share them. They count against what a full aura tint may grow the cache by.

## Glowing eyes

- **Replaces the base's eye markers.** Base effects drawn on the eyes (Storm's power-up arcs) follow the new eyes, and an Iron Man base's own glow is left out.
- **Effect memory.** A color takes 93 bytes of the effect cache (white at size 1 is Iron Man's own and takes none).

## Blood color

A character's `blood` ([`FORMAT.md`](FORMAT.md)):

- **Metal bases only bleed in finishers** (DefCon, Iron Man, Magneto and Van Roekel).
- **In a finisher, all the blood is the victim's color.**
- **Memory.** Each color takes 2,220 bytes of effect memory (see [Aura tint](#aura-tint)); costumes of one color share it. `blood.s` and its table move the start of the arena about 1.2 KB later (about 210 bytes more for each further character, or 320 with two colors).

## Cloth

The **Cloth** card on the **Aura** page (manifest [`cloth`](FORMAT.md#cloth)) uses the game's `cloth` effect:

- **Strips, not a mesh.** Each strip is a flat grid hung from two points. Its picture repeats on each segment across. The picture is at most 256 pixels a side and has no transparency.
- **Width.** A strip's top edge is pinned between its two points and narrows or widens below it toward `width`. Just under the top, a two-column strip is only about half as wide as its points are apart, so a cape or tail needs its own `width`.
- **Without `enhanced`**, a strip is as the game draws it:
  - It swings on its own, so gaps open between strips.
  - It can pass through the body: only its first edge keeps out of one ball, and tendrils and tails have none.
  - It shows from one side only.
  - All of its flare goes to the second point's side, so a cape leans that way.
  - It ends one row short of `length` (an eighth, with 8 rows).
  - Any color but white shows dark bands.
  - The picture is turned a quarter turn: only its right half is read, plus a little of the left at the bottom, skipping a thin band at each row.
- **With `enhanced`**, the picture is mirrored across each strip's middle.
- **Fading.** While Z-button stealth fades the character (`z_button.stealth.visible`), its cloth is hidden at any `visible`, because the game draws cloth without its transparency.
- **Collision with `enhanced`.** The cloth keeps out of rounded shapes around the torso, upper arms and legs, not the model itself.
  - Small parts can show through, and the head, forearms, hands and feet have no shape.
  - Points inside the body, or on both sides of the chest, don't work well.
  - It passes through the opponent, props, the floor, other pieces and itself.
- **Effect memory.** A piece takes about 175 bytes of the effect cache plus 30 for each strip (204 for a cape, 230 for an enhanced one, 264 for the three-strip tail, 414 for Elektra's 8-strip hair), twice that when the two costumes' colors differ. A block holds at most 28 records, so a piece of more than nine strips is split over two controllers.
- **Textures.** Each picture is added to the textures of each costume that shows its piece (a 128x128 picture adds 8 KB to each, or 16 KB with `enhanced`, which also needs one per color); Elektra's hair adds 2 KB when the base doesn't have it.

## Blade sheen

The **Blade sheen** card on the **Aura** page (`aura.glint`, [`FORMAT.md`](FORMAT.md)), for Wolverine and Elektra bases:

- **One sheen per hand.** A moved sheen plays once per hand, so Wolverine's one per claw becomes one per hand.
- **Hidden inside the model.** A sheen runs straight between its two points, so along a bone's own line it can't be seen. Set it a few centimeters off the surface.
- **Hits stay put.** The base's blade markers still place its power-mode hits, wherever the sheen runs.
- **Effect memory.** Moved on both hands, the sheen takes 253 bytes of the effect cache on Wolverine and 465 bytes on Elektra. Off takes 6 bytes at most.

## Projectile swap
The `projectile` swap (manifest [`projectile`](FORMAT.md#projectile)):

- **Every shot, not per move.** All tuning fields the base's moves launch from (90-93) get the copy. A carried object is still thrown from the hands.
- **The base's sound.** The shot plays the sound of the shot it replaces, as the character loads only its base's sound bank.
- **Damage and flight are the donor's.**
- **Memory.** About 780 bytes of effect memory per tinted copy (one when both costumes match), plus 2 KB per costume for the explosion texture only Iron Man's bundles have.
- **Launch bone.** The offset is fixed to the bone, so on a limb it turns with the limb during a move.
- **Johnny Ohm's bolt draws its beam back to a hand.** From a right-side bone it is his right-hand bolt, beamed to the right hand; from any other bone his left-hand one.
- **Beam ends.** A beam drawn to a hand marker the base's model lacks (Johnny Ohm's and Storm's) gets that marker on the donor's bone; with no such bone, the beam starts at the feet.

## Given projectile
`projectile` on Wolverine, Paradox, Daredevil or Aftershock (manifest [`projectile`](FORMAT.md#projectile)), as for a swap, and:

- **Only changed moves launch it:** moves taken from a base that shoots, and imported clips with a `shot` time, which launch from a hand (or `bone`). The rest stay melee.
- **No flight sound,** as there is no shot of the base's to take it from.
- **Daredevil's baton throws launch it too,** with the baton still flying. `base_moves.no_throw: in_hand` keeps the baton in the hand.

## Removed projectiles
`projectile.remove` (manifest [`projectile`](FORMAT.md#projectile)):

- **Shots only.** Each move that launches one loses its launch event (`0x04`), but its animation, charge-up effects, sounds and energy cost stay. Carried objects are still thrown.
- **The CPU still tries to use the moves as ranged attacks.**
- **Attack far in their place** (`melee`): the ground moves that shot play the base's attack far instead. Its event `0x1B` picks attack far's damage value, so a super attack hits as hard as attack far, and costs its super energy all the same. The lunge goes as far as attack far's does, so a ranged attack started from far away misses.
- **Air and wall moves keep their animation** without the shot (super jump attack, air ranged, swing, wire and wall attacks), as a ground lunge doesn't fit them.
- **Moves changed on the Moves page** (taken, imported, idle or stretched) keep their animation, without the shot.
- **Space.** Each animation that loses its shot is copied without it, as for swapped moves. A move that plays attack far adds nothing.

## Tuning

Every character with changed stats, a tint, a changed blade sheen or changed cutscenes gets its own tuning file. Each one listed in `Misc/nvblist.txt` takes 12,354 bytes when the game boots, and the list itself has room for about 53 more bytes (a line costs its two names plus 2, so `PLAYER <internal name>` costs the name's length plus 8).

So a patch of several characters fits only a few that need tuning: two with 10-letter internal names, five with 2-letter ones. The check on the **Multi-Character Patch** page adds the lines up before building. Characters with the base's or a swapped aura, the base's blade sheen, the base's gameplay and cutscenes, no long baton throw, no stretched super attack far, no changed pickup range and no recolored stretched lines need no line, so nine of those fit.

## Baton throw

A Daredevil-based character's `throw_reach` (`base_moves`, [`FORMAT.md`](FORMAT.md)):

- **What it hits.** The target must be in front, more than 4 m away and no more than 10 m above or below.
- **Clips on the throw moves.** A `move_anims` clip on `SuperAttackFar`, `RangedAttack` or `DodgeExitSuperAttack` holds still while the baton is out, so the move runs longer than the clip (about 27 frames at 35 m).
- **Memory and space.** The character has its own copy of Daredevil's animations (about 2.7 MB on the disc), so a match against Daredevil loads both. It needs its own tuning file, so it takes a line in the tuning list (above).
- **`main.dol` changes.** `fn_8019DB24` (animation time setter) is rewritten in place so that a baton that hits comes back from where it hit.

Turning the throw off (`no_throw`):

- **`in_hand`** pins the baton to the hand from the release. The baton's long hit volume stays on, so the move hits up close, and `attack_damage_throw` still applies.
- **`attack_far`** plays `Daredevil_MobilityAttack.nad` (the Attack far lunge) instead, with its damage. Super attack far still costs its energy.
- **The CPU still attempts to use these moves from afar.**
- **Memory** is the same as a swapped move.

Throwing from the air (`air_throw`, `air_throw_reach`):

- **Only the rising super jump attack throws.** Attack pressed later in the jump still plays `SuperJumpAttackDesc`.
- **It throws at the nearest other player**, aimed when the attack starts, so an opponent who moves away can still be missed.
- **Aim is limited to 45° up or down.**
- **Memory** is the same as a swapped move.
- **It doesn't come back early.** It flies its full reach whatever it hits, even with `throw_return`.

Bouncing back off a fighter (`throw_return`):

- **Only works for super attack far and super rise attack.**
- **A move swapped from another character** comes back only if its animation has Daredevil's return event (0x53).

Ricochet (`ricochet`):

- **The hand is empty while the baton is away**, and the ricochet throws can't start until it's back. Hits that rely on the baton land at the forearm.
- **The super rise attack doesn't ricochet.**
- **The baton doesn't steer.** It flies straight to each bounce, no farther than the throw reach (or 15 m, if that's longer), and bounces off whatever gets in the way.
- **Short throws often come straight back.** Past the minimum, a target can't be more than 1 m farther from the character than the baton is, and the detour can't exceed one and a half times the way back plus 6 m.
- **Low walls, railings and slopes can be missed:** walls are only looked for in twelve directions, level with the baton.
- **With `repeat_hits` off, an object it has already hit can still be in the way.** The baton bounces off it, which counts as a bounce but does no damage.
- **The minimum isn't always met.** With nothing in reach and no ground below, the baton comes back early.
- **The base's throw animations lose their follow-through**, ending 10 frames after the release.
- **Memory and space** are as for swapped moves, and it needs its own tuning file, so it takes a line in the tuning list (above).

## Holster

A Daredevil-based character's `holster` (`base_moves`, [`FORMAT.md`](FORMAT.md)):

- **Only power-on and power-off reach for it.** Any other move that has the prop somewhere else than the move before it (the ranged attack outside power mode, or a move set in hand outside it) slides it between the back and the hand while the game fades into the animation.
- **The arm reach is approximate.** Power-on and power-off keep their length (Wolverine's power-on is 10 frames), so the reach is quick and the arm can pass through the head or shoulder. The prop jumps from the back to the hand.
- **Animations that aren't the character's own** show the prop where the baton would be: cutscenes, and the victim's side of an opponent's throw.
- **Intros keep the prop on the back**, unless the intro has a new animation, which carries it on the baton bone (`R Forearm prop`).
- **Daredevil's own power-on** has flagged torso tracks (bone words `0x10000` and up) that the holster ignores, so the prop may sit a little off the back early in it.
- **The cable must be off**, since it is drawn from the forearm to the baton.
- **The fingers keep their grip** from the `IKClaws` clip, which the game plays over every animation, even with the prop on the back.
- **Memory and space** are as for swapped moves: the character has its own copy of the base's animations, and the baton's keys on the back add about 115 KB to it.

## Grip

A Daredevil-based character's `grip` (`base_moves`, [`FORMAT.md`](FORMAT.md)):

- **The prop doesn't move within the hand.** Daredevil's twirls are gone, and so is the baton resting along the forearm outside power mode.
- **A left-hand throw starts a little to the right of the body** before curving back.
- **Only the throws fly:** the baton throw, the super rise attack and the air throw. The super swing attack, the air attacks and the super block swing the baton up to 1.2 m out on its cable; with a grip it stays in the hand, so their hits reach less far.
- **In the left hand the prop is drawn on bone 59** (`L Forearm prop`). Animations that aren't the character's own, such as the victim's side of an opponent's throw, leave it where it is modeled, following the left forearm. In the right hand they show it where the baton would be, as with the holster.
- **A cutscene with a new animation** is left as that animation has it.
- **Left-hand throws can't aim up or down.** The game aims the far super attack and the air throw by bending the right arm, which the left-hand prop doesn't hang from, so its throws fly level and only hit opponents at about the same height.
- **The cable must be off in the left hand**, since it is drawn from the right forearm.
- **Memory and space** are as for swapped moves: the character has its own copy of the base's animations, and the prop's keys add about 280 KB to it (176 animations on a Captain America with imported moves).

A Daredevil-based character's `shield_throw` (`base_moves`, [`FORMAT.md`](FORMAT.md)):

- **Only the far super attack and the ranged attacks throw.** The dodge exit super attack and the super rise attack keep the prop in the hand and hit up close.
- **The thrown shield is silent in flight** and deals the PSP's 21 damage, which the baton throw damage doesn't change.
- **While it's away the prop is shrunk to nothing on its bone**, so the baton's up-close hit volume, if a move uses it then, sits at the forearm.

## Gun

A gun (`z_button.gun`, [`FORMAT.md`](FORMAT.md)).

- **Drawing takes 0.3 seconds** due to the reach animation.
- **The reach for a back holster is approximate.** It bends the upper arm and forearm toward the grip, so the arm can pass through the shoulder or head on the way.
- **A swapped part rides fixed on the hand** while the gun is holstered, so no animation moves it within the hand.
- **The air shot is Elektra's super jump attack** with the gun arm aimed, so its arc and timing are hers, and approximate on another skeleton. A burst fits the jump, so its bullets can come closer than in a ground shot.
- **The arm points straight ahead,** and the game aims each bullet itself, so a bullet at a target above or below leaves at an angle to the barrel.
- **Firing on the move.** From Stand, Walk and Run the shot plays on the arm alone over the game's own stand, walk or run (the motion set's `mix`), so the character moves and steers as usual. The game aims each bullet at the opponent and then turns the character back the way it was running, so a bullet fired while running away leaves at an angle to the barrel, behind the character.
- **The arm is aimed from the chest.** A shot keeps the arm's angles to the chest. Movement can affect the visual "steadiness" of the shot.
- **While a ground shot plays** the game's turn-around, start-to-run and idle animations are skipped (the legs go straight into the run), and the run's footstep sounds go quiet: the game mutes the base animation's sounds while another plays over it.
- **Shots from other states still stand.** An attack the game starts from somewhere other than Stand, Walk or Run (a dodge's exit attack, a combo already under way when Z is pressed, an attack while carrying something) fires the shot in place, as before.
- **The muzzle and barrel are guessed from the model** (the long side of the gun's outline, out of the end farther from the hand), so a gun of an unusual shape can come out aimed off.
- **Only the base's own sounds.** Each shot plays one of the sound events the base's animations play (`sound`), or none. A match loads only each fighter's own sound bank, so other characters' sounds aren't available, and an uploaded sound can't be added: how an event picks its samples from the bank is compiled code that hasn't been decoded. A sample replaced on the **Sounds** page changes every move that plays it, the gun's shot included.
- **Outside a match** the character's own animations carry the gun in its holster, which adds about 85 KB of keys on Wolverine. With `cutscenes` on, intros keep the base's own hand pose around the gun.
- **No rage while the gun is out.** From the draw until it is back in the holster, the character gains no rage, from its own hits or from hits it takes; rage still drains as usual. A bullet that lands after the gun is fully holstered still counts.
- **No muzzle flash on Megalith or Van Roekel.** Their own shots use all four launch-effect slots. On other bases, swapped moves can use up the free ones.
- **Storage.** Up to 4 characters can have a gun in one patch. `gun.s` and its table move the start of the arena 0x1d80 bytes later (0x1b0 more per extra character). The bullet's tuning field needs the character's own tuning file, so it takes a line in the tuning list (above), and the gun 253 bytes of the effect cache, 325 more with a muzzle flash and about as many again if costume 2's tint differs.

## Grenade

A grenade (`added_projectiles.grenade`, [`FORMAT.md`](FORMAT.md)).

- **It is drawn only in a throwing move, until its throw time.** A throw cut short hides it without throwing.
- **One throw per move.** A move with several launches throws one grenade, at the first launch event.
- **A throw keeps the move's own hits.** On Daredevil's baton attacks, the baton's return is left out of a throw, since it would skip past the release.
- **The arc is fixed:** 16 m/s ahead and 6 m/s up, aimed by the game at the opponent.
- **No launch effect.** A base whose shots draw one from field 94 gets an empty launch-effect slot for the throw; with none left (Megalith, Van Roekel) the throw draws the base's.
- **Storage.** `grenade.s` and its table move the start of the arena about 1.8 KB later (136 bytes more per extra character). The grenade's tuning field (177) needs the character's own tuning file, so it takes a line in the tuning list (above). The frag explosion takes 833 bytes of the effect cache; a stock explosion takes none, but its fireball texture comes from the owner's bundle into the character's.

## Shot from a prop

A shot from a held prop (`added_projectiles.shot`, [`FORMAT.md`](FORMAT.md)).

- **Aims at the opponent, as the game's own shots do.**
- **The end of the prop is guessed from the model,** as the gun's is: the end of the prop's long side farther from the hand that holds it as modeled.
- **One shot per move,** at one time.
- **Launch effect.** The gun's muzzle flash when the character's Z gun has one, else an empty slot; with none left (Megalith, Van Roekel), the base's.
- **Pierce covers only the projectile's own hit.** Its explosion and anything it spawns still hit the damage reduction value first.
- **Storage.** `shot.s` and its table move the start of the arena about 0.9 KB later (32 bytes more per piercing template). The shot's tuning field (178) needs the character's own tuning file, so it takes a line in the tuning list (above). The gun bullet takes about 260 bytes of the effect cache, a stock projectile as much as its swap does (above), twice when costume 2's color differs.

## Swapped moves

Moves taken from other bases (`moves`, [`FORMAT.md`](FORMAT.md)):

- **Only the animation changes.** Reach and sounds stay the base's, and the energy cost is the move's (below), not the animation's. Damage is one of the character's five values (below), though an animation that picks one brings its pick along. Effects stay the base's too unless taken (`move_effects`), and a cue the base has no effect for does nothing (the Thing's super throw on Daredevil has no hit flash).
- **A move has only the parts its donor has.** A forward or back dodge from a base other than Daredevil, Elektra or Spider-Man doesn't chain. A super jump attack from Venom, Megalith, Magneto or Van Roekel has no landing attack. A super wall attack without a loop lands with the character's normal wall attack landing.
- **Other body classes are approximate.** Their animations are mapped bone by bone, but limbs differ: a brute's grab on a male character holds the opponent at arm's length.
- **Memory and space.** The character has its own copy of the base's animations (about 1 to 3 MB on the disc), so a match against the base loads both.
- **Finishing moves are not moves.** They are cutscenes (below), not motion-set animations.
- **Taken effects (`theirs`) share the base's free effect slots with cutscene effects** (below). Moves get them first. A move with no free slot plays the base's effect of that number instead. The page and the patch notes say how many fit.
- **Taken lines are plain colored strands that start at the hand, not at a prop.** The textured strand (`primitive 5`) stretches its texture once along the line rather than repeating it, so only colors are offered.
- **A recolored line is a copy** of about 190 bytes per costume, out of the effect cache (above).
- **The super throw range** (`super_throw_range`) needs the character's own tuning file, so a line in the tuning list (above). A long range with a close grab slides the character over to the opponent.

## Imported move animations

Moves that play a clip from a glTF file (`move_anims`, [`FORMAT.md`](FORMAT.md)):

- **The clip has to be on the model's rig,** or on the game's own skeleton (a base's exported animations, edited). A clip from another rig (a Mixamo clip on a Biped model) is refused.
- **On the game's skeleton, only the body bones are the clip's.** Root's turn, and the markers and props (hand markers, palms, the Root marker the camera follows), stay the base's. Clips from another base of the same body class play bone for bone; another body class is approximate.
- **A base's exported animations are large:** about 8-10 MB (3 MB compressed) in the `.imperfect` file once imported.
- **Assign changed clips** finds a clip only if a body bone is more than 1 cm or 2° off, or a frame count differs; a smaller edit has to be picked on its move by hand.
- **Facing is guessed.** A file whose clips face another way than its rest pose needs a turn (`move_anim_files`); the import guesses it in steps of 90° and can guess wrong.
- **An added move's clip keeps the donor's events, sounds and timing** (gliding, wall climbing and running, the recoveries), though its hits can be timed from the clip. Its travel is the clip's.
- **Hit timing is the base's, stretched,** unless timed from the clip: a hit lands where the base's does in the move, not where the clip's swing does.
- **Timed hits are found by a heuristic,** right about 84% of the time against about 32% stretched. A step forward can pass for a kick; a body blow or shoulder charge has no strike to find; a move with more hits than the clip has strikes keeps the stretched timing for the rest.
- **Travel is the base's or the clip's, not both.** A clip that steps on its own steps on top of the base's travel, and one that stands still slides; a short clip on a long lunge travels less (at most 1.5 times the base's pace). With the clip's own, chained attacks fall short of an opponent they knock back.
- **Projectile launches, wires and lines aren't found in the clip;** they keep the stretched timing. A launch can be set by hand (on a base given a projectile, added), but the sounds and effects around it keep their times.
- **The fit is approximate.** Limb lengths stay the base's, so hands may sit a little off the body and feet may slide.
- **Fingers move only where the mapping maps them.**
- **No throws.**
- **Space:** each clip adds about as much as the base's version of the move, and the `.imperfect` file keeps the whole animation file.

## Idle moves

Moves that play the idle animation (`move_idle`, [`FORMAT.md`](FORMAT.md)):

- **A looping move plays the idle itself** at the idle's pace, so it doesn't restart every cycle or speed up with the run, and its own events go with it: running makes no footstep sounds, and a looping part of an attack (`WallAttackLoop`) doesn't hit.
- **A move that plays once still hits**, but from where the idle pose holds the fist or foot, so a punch can miss an opponent it used to reach.
- **The victim's side of a throw is unchanged**, so the opponent reacts to a throw the thrower doesn't make.
- **Memory and space** are as for swapped moves: the character has its own copy of the base's animations.

## Damage

The character's five damage values (`attack_damage_1` to `_5`, [`FORMAT.md`](FORMAT.md)):

- **Values, not moves.** The game has no damage per move. A motion starts with one of the five values, fixed by state in `fn_800DA884`, and its animation can switch to another (event `0x1B`). So changing a value changes every move that hits with it: the Thing's first value is his Attack 1, Attack 2 and Low attack.
- **Each CPU difficulty keeps its own copy** (lower for easy, higher for hard), scaled in proportion to the new value.
- **The opponent's damage taken still applies**, as does the game's per-difficulty multiplier.
- **A held object's swing** uses the object's strength, not these values.
- **Projectiles keep their damage.** They pass their own damage to the hit (`fn_800A0488`), so a ranged attack is unchanged.
- **Memory and space.** Changed values need the character's own tuning file, so they take a line in the tuning list (above).
- **The baton throw's own value** (`attack_damage_throw`) is a sixth value for one animation. The throw's event `0x1B` gets param 5, which `fn_800E1788` (rewritten in place) reads as tuning field 217, a field the game doesn't use. The value goes with the animation, so it covers every move that plays the throw: super attack far, ranged attack and dodge exit super attack.

## Energy costs

The character's energy costs (`energy_*`, [`FORMAT.md`](FORMAT.md)):

- **Costs, not moves.** `fn_800DA884` gives a super move its cost from a tuning field, so moves that share one can't be set apart.
- **0 is the super attack cost.** A super move that caches its cost (all but the super attack, super throw and super ranged attack) takes the super attack cost when its own is 0, so those go down to 0.1.
- **The wall-climb ranged attack is a super attack.** Spider-Man's and Venom's shot from a wall (Super + attack, `WallClimb`, `fn_800D05BC`) has no case in `fn_800DA884`, so it costs the super attack cost, not the ranged one. Flyers' shots while hovering (`fn_800D875C`) set no cost of their own.
- **The super attack cost has another reader.** `fn_8009D818` regenerates health (field 43, Wolverine's healing) only while energy is at least the super attack cost (see Health regeneration below).
- **Memory and space.** Changed costs need the character's own tuning file, so they take a line in the tuning list (above).

## Energy recharge

The character's energy recharge rates (`energy_regen`, `energy_charge`, [`FORMAT.md`](FORMAT.md)):

- **main.dol changes.** The game sets the held rate to 4 times the passive one (GLOBALS field 57) in `fn_8009D71C`. That function is rewritten to also add tuning field 245, which the game never reads otherwise. Characters that don't set it, the game's own included, are unchanged.
- **Memory and space.** Changed rates need the character's own tuning file, so they take a line in the tuning list (above).

## Health regeneration

The character's healing (`health_regen`, [`FORMAT.md`](FORMAT.md)):

- **Only while energy covers the super attack.** `fn_8009D818` adds the rate (tuning field 43) only while energy is at least the super attack cost (field 31), so `energy_super_attack` also changes when healing runs.
- **Each CPU difficulty keeps its own copy**, scaled in proportion. A base with no healing gets the same rate on every difficulty.

## Wall climbing and running

A base that can't climb walls or run on them given wall climbing (`wall_climb`) or wall running (`wall_run`, [`FORMAT.md`](FORMAT.md)):

- **The CPU climbs and runs too**, since every AI profile reads the same bits.
- **The animations are added like swapped moves:** the same memory cost, and other body classes are approximate.
- **No ranged attack on the wall** (`WallClimbRangedAttack`). Only Spider-Man and Venom have one, and it fires the base's own projectile.

## Wall rules

No running up walls (`wall_run_up: false`) and the super wall attack's range (`wall_dive_range`, [`FORMAT.md`](FORMAT.md)):

- **The super wall attack only.** The normal wall attack keeps the game's homing.
- **The game's own target.** The attack homes only on the fighter the game picked, and only when that fighter is in range. No other fighter in range is looked for.
- **Storage.** `wall.s` and its table move the start of the arena about 0.8 KB later (68 bytes per character with a range).

## Knockdown recovery

A base without `HugeReactFloorRecover` or `HugeReactWallRecover` given them (`moves`, [`FORMAT.md`](FORMAT.md)):

- **CPU use is unconfirmed.**
- **Only the floor and wall recoveries are offered.** All flyers already have `HugeReactAirRecover`.

The 20 knockback states missing from main.dol's state table (`fn_8008A8A4`), such as Wolverine's `HugeReactFloorRecover2` to `5`, are never played.

## Gliding

Flight turned into a glide (`glide`, [`FORMAT.md`](FORMAT.md)), for any base:

- **Only from the air, going down.** L is also the super run and the wall run, so a jump or wall run with L held turns into a glide only at its top.
- **The energy is flight's.** Gliding costs `energy_flight_min` per second and needs that much to start.
- **A base that doesn't fly can't glide while carrying something.**
- **The CPU may try to fly up** to an opponent above it, and gets no higher.
- **Air attacks and the shot in flight are the donor's animations;** what they do stays the base's.
- **The super air ranged attack flies on** at the glide's forward speed, where a flyer stops to fire. The other air attacks move as their animations do.

## Range grab

A character given a `range_grab` (`base_moves`, [`FORMAT.md`](FORMAT.md)):

- **Only props the base can lift,** unless `stats.gameplay.lift` is raised.
- **No line to the object** except on a Daredevil base.
- **The animation is added like a swapped move:** the same memory cost, and approximate on another body class (always on a female base).
- **Magneto's flight animation (`WirePullFly`) has the wrong effects on other bases,** such as Iron Man's beam, unless `move_effects.WirePullFly` is `none`.

**A `pickup_range` beyond the throw's reach does nothing.** The prop flies in on an arc at the base's throw speed, so on a Daredevil base one further than about 33 m (light), 24 m (medium) or 16 m (heavy) stays where it is.

Turning a base's ranged pickup off (`stats.gameplay.range_grab: false`, Spider-Man, Venom, Magneto and Bio-Hazard) clears ability bit 0x2000.

## Stretching limbs

Moves that stretch a limb out and back (`move_reach`, [`FORMAT.md`](FORMAT.md)):

- **A hit goes at most 1 m a frame**, as faster passes targets between frames, so a long reach slows the move: a 20 m super attack far takes 40 frames out and back.
- **A stretched super attack far needs the character's own tuning file**, since its distance is also its target range: a line in the tuning list (above). On a Daredevil base the arm hit the opponent about 10 m out. On a Spider-Man base it hit nothing, as his far attack is a web pull.
- **Daredevil's moves that hit with his baton's long volume hit from the stretched arm instead**, and a long baton throw can't be combined with a stretched super attack far or super rise attack.
- **The arm doesn't come back from where it hits.**
- **A stretched grab moves the thrower to `distance` from the opponent**, so a grab started nearer or farther shifts the thrower back or forward.
- **A long grab doesn't pull the opponent in.** Their side of the throw plays where they stood, and the hand follows the line's end on them, posed on a stand-in of their body class. It trails briefly when they're launched. Daredevil's opponent animation ends before his cable lets go, so the hand waits where they were.
- **A pickup's stretch shows only in the game**, not in the move preview.
- **Storage.** `pull.s` and its table move the start of the arena about 1.9 KB later (68 bytes more per extra character).
- **A swing's wire ends 3 m ahead and 10 m up** from where the character stood, wherever the wire actually lands.
- **A stretched jump only changes how the legs look**: how high and far it goes, its timing and the character's collision are the base's. The feet can pass through a ledge or thin floor at the peak, and the landing and falling animations are not stretched.
- **Memory and space** are as for swapped moves: the character has its own copy of the base's animations.

## Size

A character made bigger or smaller than its base (`model.size`, [`FORMAT.md`](FORMAT.md)):

- **What grows with it**: the model, the base's skeleton, hit regions and shadow, the attack volumes, every animation's bone offsets (so steps and lunges on the ground cover more or less ground), each motion's stride, and the collision body's radius and height (`act_` template `RADIUS` and `HEIGHT`), which the camera, lock-on and aura heights follow.
- **Travel off the ground stays the base's.** An animation whose root rises or falls (jumps, air attacks, dives, wall moves, swings, ledge pull-ups, being knocked into the air) moves the character as far as the base, since sized travel made air attacks miss and wouldn't meet the arena's ledges. So a big character jumps no higher than its base, and a small one as high.
- **What doesn't**: run and sprint speeds (`stats.gameplay.run_speed` and `sprint_speed` change them, and the legs keep pace with the ground either way), grab, aim and pickup ranges, which are measured to the opponent, and effects.
- **The collision body has a floor.** The game makes it at least 0.6 m plus its diameter tall, with a 0.6 m gap under it, so a very small character still takes up about 0.7 m.
- **Throws are approximate.** The opponent's side of a throw is played at their size, so a big thrower's hands land beyond them and a small one's short of them, and the throw's camera is the base's.
- **Cutscenes play on the sized skeleton** with the base's animations and camera.
- **Memory and space** are as for swapped moves: the character has its own copy of the base's animations, so a match against the base loads both.

## Cutscenes

Cutscenes and audio changed on the **Cutscenes** page (`cutscenes`, [`FORMAT.md`](FORMAT.md)):

- **Effects come from the base unless moved.** A cutscene's effects are looked up on the character's tuning file, so by default the base's effect plays, which can look weird.
- **`theirs` fits only so many effects.** It gives each effect a free slot in the character's tuning file, and a base has only 2 (Johnny Ohm) to 10 (Daredevil, Paradox, Elektra) of them. Taking every kind's effects from another base fits about 89% of them, a finisher's alone about 98%; the rest stay the base's. The page and the patch notes say how many fit.
- **`none` removes only the cutscene's own effects.** The character's always-on effects, such as a glow, still show.
- **Projectiles and sounds stay the base's.**
- **Other body classes are approximate.** Their animations are mapped bone by bone, but limbs differ, as for swapped moves. The victim's side of a finisher is unchanged.
- **New audio replaces the whole mix** (voice, music and sounds), except Thing's, Van Roekel's and Venom's finishers play a few of the base's sound effects, which stay.
- **The cutscene follows its new audio's length.** A longer track holds the final pose, a shorter one ends the cutscene early.
- **No audio** (`null`) is a silent track as long as the one it replaces, about 35 KB a second on the disc. The cutscene's own length stays.
- **One field of view per shot.** A lens animated within a shot shows only its value at the shot's start. Exporting lens keys from Blender bakes every frame, which softens camera cuts.
- **Extra tracks stay as they are.** Most cutscenes carry a second set of tracks on some bones (flagged in the bone word; purpose unknown). They are left out of the download and kept unchanged, though edits to those bones still show in the game.
- **Blender bakes on whole frames**, so a jump in pose between two chunks is smoothed over one frame. Camera cuts stay sharp only with **Sampling Animations** off when exporting.

## Sounds

Sounds replaced on the **Sounds** page (`sounds`, [`FORMAT.md`](FORMAT.md)):

- **Only the base's sound effects.** Each character's sound effects are one AEMS bank, `Sounds/SFX_<base>.abk`. Voices and taunts are streamed from files every character shares (`SFX_common.ast`, `Sounds/ASF/`), so they can't be changed for one character. A sound can only replace one the base already plays: the game's events pick a bank's sounds by their place in it.
- **The character's own bank.** The patch copies the base's bank with the new sounds as `Sounds/SFX_<internal name>.abk` and rewrites `fn_80114420`, which loads each player's bank, in place: it picks a new character's bank by the player's template name (`plr_<name>`), since a new character shares its base's type ID. A sound used for several slots is stored once, and one that replaces a looping sound loops in full.
- **A match against the base shares one set of sounds.** A bank's modules carry global AEMS IDs, and a copy keeps its base's, so the base's bank and the copy can't both be loaded. `fn_80114420` loads one bank per type ID, the first player's: in a match against the base, or against another character built on it, both fighters use the first player's sounds.
- **Memory.** A match loads both players' banks. A bank may be no larger than `SFX_Roekel.abk` (969,672 bytes), the largest character bank, since a Roekel mirror match loads two of those. Uploads are mono DSP ADPCM, about 12 KB a second at 22 kHz, so the room for new sound, beyond what the replaced sounds took, runs from none on Roekel to about 40 seconds on Daredevil.
- **Rates.** A sound with no rate in its bank header plays at 24,000 Hz (`fn_80258188`, the bank parser, sets it before reading the header).
- **The menu selection sound** (`ui.ready_voice`) can be up to 10 seconds.
- **Names.** The game has none, only each sound's place in its bank. The names on the **Sounds** page are our own, from `src/core/game/sounds.json` (base -> sound number -> name); an empty name shows only the number. They come from each bank's AEMS modules, whose roles (`CHAFX_step`, `CHAFX_Grunts`, ...) and mixer buses point at pools of the bank's sounds. A sound is named for the modules that can play it. Which game event plays which module is undecoded, so a name says what kind of sound it is, not which move plays it.
- **Used for.** `src/core/game/sound-uses.json` (same shape, only the sounds listed) holds what a sound has been identified as by listening; the page shows it in its own column.

## Z button

The action picked on the **Z-Button Actions** page (`z_button`, [`FORMAT.md`](FORMAT.md)):

- **CPU players never press it.** Their input class doesn't read the table.
- **Two players at once.** The rewrite has room for two active players, which a versus match never exceeds.
- **Stat Change.** Attack damage is set when a move starts (`fn_800DA884`), so a change applies from the next move, not partway through one. Run and sprint speed are read through the same tuning getter and change at once.
- **Change Size scales the skeleton, not the physics body.** The world matrix the bones are posed from (`fn_801A479C`) is scaled, so the model, its shadow, hit regions, attack volumes and where effects attach grow or shrink with it, on top of `model.size`. The collision radius and height that the camera, lock-on and CPU read are scaled too. The Havok body that pushes against walls and the opponent keeps its size.
- **What else stays the same while sized**: run and sprint speed, how high the character jumps, grab, aim and pickup ranges, effect sizes, and the throw positions.
- **Bullet Time slows the game's clock, not each thing in it.** `fn_801AF790` scales every frame's time by the world speed (on top of the game's own slow motion), and the character's own update (`fn_80094E04`, `fn_80074814`, `fn_800748A4`) is given the unslowed time. Its Havok body moves at 1 / the world speed during each physics step (`fn_80061A10`), so it covers full-speed ground and still collides, and its state timers (`fn_800BD2D0`, `fn_800BD3A8`) run at full speed.
- **What Bullet Time slows that belongs to the character**: its own projectiles, thrown objects and effects, which are separate objects. The match clock slows too. Sounds keep their speed and pitch.
- **Pushing while in Bullet Time is stronger.** The character's body moves faster within each physics step, so it shoves the opponent and props harder than usual.
- **A few of the character's own timeouts may run long**: those measured on the game clock outside the state timers.
- **The world speed has a floor of 25%.** Below it, the game takes physics steps only every few frames and movement stutters.
- **The Laser Beam is level.** `z_button.laser` fires along the character's facing and can't aim up or down. It never locks on to the opponent.
- **The character is rooted while firing.** It stands and turns with the stick but can't walk, run, jump or attack. Jumping, being hit or knocked down, or running out of energy ends the beam.
- **Damage comes in ticks**, five a second, as a plain punch's: a block stops a tick as it stops a punch, objects take the damage and can break. The beam stops at the first wall, fighter or object it hits.
- **The CPU reacts only after the first tick.** Before it, a CPU doesn't see the beam coming.
- **Width.** The beam hits a fighter its middle misses if the fighter's body touches the beam's width (0.25 m, times the character's size).
- **One tint for the whole beam.** Every piece is painted the chosen color and keeps only its own transparency, so the beam can't be two-toned. Iron Man's own costume 2 beam is dim, so a very dark color shows little.
- **Memory.** Each beam color takes about 2.4 KB of the effect cache (two colors when the costumes differ), counted with the aura tint's, and each costume's bundle gets about 10 KB of textures.
- **Impersonation copies the other player:** the first other one in a match of more, nobody in a match of one. In a mirror match the moves and model are the character's own.
- **Impersonated moves across body classes are approximate.**
- **Throws stay the character's own across body classes.**
- **Impersonated moves switch only between moves,** while the character stands, walks or runs. Releasing Z mid-air keeps the opponent's moves until landing.
- **The character's own taken moves, imported clips and gun shots** don't play while the opponent's moves are on.
- **The impersonated model is drawn, not swapped.** The character's skeleton, hit regions, attack volumes and camera stay. Across body classes the joints are approximate.
- **The character's own auras, flames and attached effects still show** on the impersonated model, and so does the opponent's damage-stage or Z costume.
- **The skin budget.** Drawing the opponent costs about 100-300 KB of the 512 KB a frame skins into; against a very large model the frame can run out and parts of a fighter draw wrong.
- **Impersonated attack damage and super move costs apply from the next move.** Health becomes theirs at the same fraction, and back on release.

## Damage stages

The textures each costume changes to as health runs down (`model.damage_stages`, [`FORMAT.md`](FORMAT.md)):

- **Every texture is loaded with the match.** Each picture a stage adds is a CMPR texture in that costume's bundle: 32 KB at 256x256, 128 KB at 512x512, on top of the memory above.
- **Each stage adds parts.** Each stage that changes something adds one more part to the costume, and each part is a block in `shaders.nsa`.
- **After Z's Costume Change is released, the costume returns to its damage stage a frame later.**

## Metallic finish

The `finish` of a material (`model.materials`, [`FORMAT.md`](FORMAT.md)):

- **The reflection is added to the texture.** A near-white texture turns flat white; one around 50% gray reads as metal.
- **The sphere map is loaded with the match.** A costume whose base bundle lacks the chosen map gets a copy, on top of the memory above: 2 KB (Spider-Man's), 8 KB (Wink's onyx, green onyx), 11 KB (blue onyx), 32 KB (polished chrome, soft steel, gold onyx) or 43 KB (Iron Man's). Each different map on a character is one more copy.

## Cel shading

The character's `cel` (`model.cel`, [`FORMAT.md`](FORMAT.md)):

- **The light is fixed to the camera**, from the upper left: the arena's lights don't move the shadows, and its ambient light only tints the character a little.
- **It is off while the character is faded**, as in Z's Stealth Mode: the game draws a see-through character with another shader.
- **Thrown props and effects aren't cel shaded**, only the character's own materials.
- **A material with a metallic finish isn't cel shaded**: the two use different shaders.
- **The strips are loaded with the match.** Each costume's is 8 KB, on top of the memory above.

## More characters

The roster tables in `main.dol` hold 20 records, and the 19th character takes the last one (a filler copy of the Thing). For a 20th and more, up to a 27th, the patch copies the three tables, grown to one record per character, into a new data section, and points their only four readers (`fn_80431CCC` and `fn_8044F070`) at the copies. `fn_8044F070` searches the order table up to a fixed index, which is raised with the count.

- **27 is the most the select screen shows.** Its grid is 9 tiles wide and 3 rows deep; the new characters fill the third row, and a 4th row would be off the screen.
- **The section takes 3,296 bytes (two characters) to 4,384 bytes (nine) from the memory a match loads into.** It sits where the arena used to start, `0x806809C0`, and the arena now starts after it. `OSInit` picks the arena start from `__ArenaLo`, or from `_stack_addr` when the disc's BI2 debug flag is below 2; Dolphin boots GVLE69 through the second, so both are moved.
- **`main.dol` no longer fits before the FST** (the disc leaves 64 bytes), so the FST moves after it and `boot.bin` points to it.
- **Each character adds its four HUD portraits to every `HUD/hud<LANG>.1.gsh`** (and its name banner to `hud<LANG>.2.gsh`), which the game loads for a match.