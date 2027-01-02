# The shield throw (`base_moves.shield_throw`), in the Daredevil-base text section after airthrow.s, as game/dol.ts (daredevil) adds it.
# Assembled with --defsym RICOCHET=1 it also runs the baton ricochet (`base_moves.ricochet`, mode 2), with longer slots and entries.
# Position-independent like gun.s: game functions are called through ctr and `data` is found from the pc.
#   powerpc-eabi-as -mgekko -mregnames -o shield.o shield.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e sh_spawn \
#     --defsym fn_800503B8=0x800503B8 --defsym fn_800FD5FC=0x800FD5FC --defsym fn_800ACFA8=0x800ACFA8 \
#     --defsym fn_800AE398=0x800AE398 --defsym fn_80393D0C=0x80393D0C --defsym fn_80067050=0x80067050 \
#     --defsym fn_80065CB0=0x80065CB0 --defsym fn_8042EC54=0x8042EC54 --defsym fn_8007E698=0x8007E698 \
#     --defsym Entity_GetActor=0x800CC5E0 --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC \
#     --defsym fn_8042FF2C=0x8042FF2C --defsym strcmp=0x80172654 --defsym fn_80097CE8=0x80097CE8 \
#     --defsym fn_8009FD04=0x8009FD04 --defsym fn_800B0C58=0x800B0C58 --defsym fn_8009FF54=0x8009FF54 \
#     --defsym fn_8009B04C=0x8009B04C --defsym fn_8004A758=0x8004A758 --defsym fn_8004AB18=0x8004AB18 \
#     --defsym fn_80065D60=0x80065D60 --defsym fn_8010CDCC=0x8010CDCC --defsym fn_8009FDF0=0x8009FDF0 \
#     --defsym Actor_GetController=0x80085954 --defsym Controller_IsDown=0x800CCC28 \
#     --defsym Controller_GetState=0x800CC6DC -o shield.elf shield.o
#   powerpc-eabi-objcopy -O binary -j .text shield.elf shield.bin
# `data`: {u32 clock ms of the last refresh, PLAYERS x slot, u32 count, count x entry}, entries written by dol.ts.
	.text
	.globl sh_spawn, sh_pose, sh_pressed, sh_damage, sh_play, sh_hit
	.set PLAYERS, 4
	.ifdef RICOCHET
	.globl sh_touch, sh_wall, sh_air
	.set SLOT, 0xc0
	.set ENTRY, 0x100
	.else
	.set SLOT, 0x38
	.set ENTRY, 0xdc
	.endif
	.set S_ACTOR, 0
	.set S_ENTRY, 4
	.set S_ID, 8
	.set S_FLAGS, 12
	.set S_START, 16
	.set S_DIR, 20
	.set S_FROM, 32
	.set S_TICK, 44
	.set S_HIT, 48               # the fighter it last bounced off, and when
	.set S_HIT_MS, 52
	.set F_AWAY, 1
	.set F_BACK, 2
	.set F_DIR, 4
	.set E_NAME, 0
	.set E_ALT, 0x20
	.set E_TPL, 0x40
	.set E_TPL_ALT, 0x60
	.set E_GLINT, 0x80
	.set E_BONE, 0xa0
	.set E_MODE, 0xa1
	.set E_NODES, 0xa2
	.set E_MARKER, 0xa3
	.set E_CHEST, 0xa4
	.set E_RADIUS, 0xa8
	.set E_MIN_MS, 0xac
	.set E_SPEED, 0xb0
	.set E_OUT, 0xb4
	.set E_OUT_MS, 0xb8
	.set E_LIFE_MS, 0xbc
	.set E_BLOCKING, 0xc0
	.set E_HIT, 0xc4
	.set E_BIND, 0xc8
	.set E_THROW, 0xd4
	.set E_BOUNCE, 0xd8
# ricochet only
	.set S_STATE, 0x38
	.set S_SINCE, 0x3c          # when the state began
	.set S_COUNT, 0x40          # bounces so far
	.set S_LAST, 0x44           # handle of the last thing hit, 0 for the world
	.set S_TARGET, 0x48         # handle a LEG flies at, 0 for S_POINT
	.set S_POINT, 0x4c
	.set S_VIA, 0x5c
	.set S_CONTACT, 0x68        # WORLD or THING, for the next frame
	.set S_WHAT, 0x6c
	.set S_NORMAL, 0x70
	.set S_SOUND, 0x80
	.set S_BOUNCE_MS, 0x84
	.set S_RANGE, 0x88
	.set S_MISSED, 0x8c         # a thing was missed since the last bounce: only walls and the ground now
	.set S_HITS, 0x90           # handles of all it hit this throw
	.set HITS, 12
	.set OUT, 0
	.set LEG, 1                 # to another bounce
	.set VIA, 2                 # up to S_VIA first, for a bounce off the ground from the ground
	.set HOME, 3
	.set DROP, 4
	.set E_MIN, 0xdc
	.set E_MAX, 0xe0
	.set E_REACH, 0xe4
	.set E_AIR, 0xe8            # the air throw's reach, 0 without one
	.set E_LEG, 0xec            # longest way to a next bounce
	.set E_SPIN, 0xf0
	.set E_PICK, 0xf4           # pick-up distance on the ground
	.set E_DROP_MS, 0xf8
	.set E_LAYERS, 0xfc         # collision layers of the props it may bounce off
	.set E_ONCE, 0xfe           # 1 = each thing is hit once a throw
	.set LOOSE, 8               # the layer of a broken prop's pieces, which fighters and the baton pass through
	.set RICO, 2
	.set WORLD, 1
	.set THING, 2
	.set NO_SOUND, -2
	.set LOST, 1                # what became of the baton: gone, out of time, caught
	.set LATE, 2
	.set CAUGHT, 3
	.set KNOCKBACK, 0x800       # template damage flags: how a hit fighter reacts
	.set STUMBLE, 0x200
	.set KNOCKED, 0xd           # controller state: flying back from a hit
	.set THING_GAP, 250         # ms before the same prop, or the world, bounces it again
	.set WORLD_GAP, 80
	.set OUT_MS, 3000           # longest in a state
	.set LEG_MS, 1500
	.set VIA_MS, 700
	.set HOME_MS, 4000
	.set RANGED, 1              # fn_800CC0BC action: attack held
	.set FAR, 0x33              # SuperAttackFar
	.set EXIT, 0x5d             # DodgeExitSuperAttack
	.set AIR, 0x3b              # SuperJumpAttack
	.set MARKER_KIND, 0x15
	.set HIT, 0x800             # projectile +0x290 once it has hit
	.set BLOCKING, 0x100        # controller +0x18
	.set HIT_GAP, 250           # ms before the same fighter bounces it again

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

	.macro clock reg
	lis \reg, 0x8059
	lwz \reg, 0x3c2c(\reg)
	.endm

# f = the f32 with bits hi:lo, through 8(r1).
	.macro fimm f, hi, lo
	lis r0, \hi
	ori r0, r0, \lo
	stw r0, 8(r1)
	lfs \f, 8(r1)
	.endm

# fn_800F0C70, in place of its bl fn_800503B8 (spawn template r3 with matrix r4 for actor r5): marks the shield away and sends it along the matrix's forward row.
sh_spawn:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r26, 0x28(r1)
	mr r31, r3
	mr r30, r5
	mr r26, r4
	call fn_800503B8
	mr. r29, r3
	beq 9f
	mr r4, r30
	bl slot_of
	mr. r28, r9
	beq 9f
	mr r27, r11
	addi r3, r28, E_TPL
	li r4, 0
	call fn_800FD5FC
	cmpw r3, r31
	beq 1f
	addi r3, r28, E_TPL_ALT
	li r4, 0
	call fn_800FD5FC
	cmpw r3, r31
	bne 9f
1:	lwz r0, 0x24(r29)
	stw r0, S_ID(r27)
	li r0, F_AWAY
	stw r0, S_FLAGS(r27)
	clock r9
	stw r9, S_START(r27)
	lfs f0, 0xa8(r29)
	stfs f0, S_FROM(r27)
	lfs f0, 0xac(r29)
	stfs f0, S_FROM + 4(r27)
	lfs f0, 0xb0(r29)
	stfs f0, S_FROM + 8(r27)
	lfs f1, E_THROW(r28)
	lfs f0, 0x10(r26)
	stfs f0, S_DIR(r27)
	fmuls f0, f0, f1
	stfs f0, 0x10(r1)
	lfs f0, 0x14(r26)
	stfs f0, S_DIR + 4(r27)
	fmuls f0, f0, f1
	stfs f0, 0x14(r1)
	lfs f0, 0x18(r26)
	stfs f0, S_DIR + 8(r27)
	fmuls f0, f0, f1
	stfs f0, 0x18(r1)
	li r0, 0
	stw r0, 0x1c(r1)
	li r0, F_AWAY | F_DIR
	stw r0, S_FLAGS(r27)
	.ifdef RICOCHET
	lbz r0, E_MODE(r28)
	cmpwi r0, RICO
	bne 3f
	li r0, OUT
	stw r0, S_STATE(r27)
	stw r0, S_COUNT(r27)
	stw r0, S_LAST(r27)
	stw r0, S_TARGET(r27)
	stw r0, S_CONTACT(r27)
	stw r0, S_MISSED(r27)
	li r9, HITS
	mtctr r9
	addi r9, r27, S_HITS - 4
4:	stwu r0, 4(r9)
	bdnz 4b
	lwz r0, S_START(r27)
	stw r0, S_SINCE(r27)
	stw r0, S_BOUNCE_MS(r27)
	mr r3, r30
	call fn_8009B04C
	lwz r0, E_REACH(r28)
	cmpwi r3, AIR
	bne 2f
	lwz r0, E_AIR(r28)
2:	stw r0, S_RANGE(r27)
3:
	.endif
	mr r3, r29
	addi r4, r1, 0x10
	call fn_80065CB0
9:	mr r3, r29
	lmw r26, 0x28(r1)
	lwz r0, 0x44(r1)
	mtlr r0
	addi r1, r1, 0x40
	blr

# fn_801A479C, in place of its lwz r0, 0xec(r30) after posing (r30 = the model, 0x8(r31) the actor): follows the shield, and shrinks the prop bone's skin matrix while it is away.
sh_pose:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r24, 0x20(r1)
	mr r24, r30
	lwz r25, 0x8(r31)
	addi r25, r25, -0x78
	bl refresh
	mr r4, r25
	bl slot_of
	mr. r27, r9
	beq 9f
	mr r28, r11
	clock r29
	lwz r0, S_TICK(r28)
	cmpw r0, r29
	beq 5f
	stw r29, S_TICK(r28)
	mr r3, r25
	mr r4, r27
	mr r5, r28
	mr r6, r29
	bl tick
5:	lwz r0, S_FLAGS(r28)
	andi. r0, r0, F_AWAY
	beq 9f
	lwz r9, 0(r24)
	lbz r0, 9(r9)
	lbz r10, E_NODES(r27)
	cmplw r0, r10
	blt 9f
	lwz r9, 0x64(r24)
	lbz r0, E_BONE(r27)
	slwi r0, r0, 6
	add r9, r9, r0
	fimm f1, 0x38d1, 0xb717     # 1e-4
	fimm f7, 0x3f7f, 0xf972     # 1 - 1e-4
	lfs f2, E_BIND(r27)
	lfs f3, E_BIND + 4(r27)
	lfs f4, E_BIND + 8(r27)
	li r10, 0
7:	lfsx f5, r9, r10
	fmuls f5, f5, f2
	addi r11, r10, 0x10
	lfsx f6, r9, r11
	fmadds f5, f6, f3, f5
	addi r11, r10, 0x20
	lfsx f6, r9, r11
	fmadds f5, f6, f4, f5
	addi r11, r10, 0x30
	lfsx f6, r9, r11
	fmadds f6, f5, f7, f6
	stfsx f6, r9, r11
	addi r10, r10, 4
	cmpwi r10, 12
	blt 7b
	li r10, 3
	mtctr r10
6:	lfs f0, 0(r9)
	fmuls f0, f0, f1
	stfs f0, 0(r9)
	lfs f0, 4(r9)
	fmuls f0, f0, f1
	stfs f0, 4(r9)
	lfs f0, 8(r9)
	fmuls f0, f0, f1
	stfs f0, 8(r9)
	addi r9, r9, 0x10
	bdnz 6b
9:	lwz r12, 0x44(r1)
	mtlr r12
	lmw r24, 0x20(r1)
	addi r1, r1, 0x40
	lwz r0, 0xec(r30)
	blr

# Actor r3, entry r4, slot r5, clock r6: puts a gone, expired or caught shield back on the arm (with the sparkle unless caught), and steers it in mode 1.
tick:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r26, 0x20(r1)
	mr r31, r3
	mr r30, r4
	mr r29, r5
	mr r28, r6
	lwz r0, S_FLAGS(r29)
	andi. r0, r0, F_AWAY
	beq 9f
	li r26, 1                   # 0 once caught: no sparkle
	.ifdef RICOCHET
	lbz r0, E_MODE(r30)
	cmpwi r0, RICO
	bne 1f
	bl ricochet
	mr r27, r4
	cmpwi r3, LOST
	blt 9f
	beq 7f
	cmpwi r3, LATE
	beq 6f
	b 5f
1:
	.endif
	lwz r3, S_ID(r29)
	call fn_800ACFA8
	mr. r27, r3
	beq 7f
	lwz r0, 0x2c(r27)
	andis. r0, r0, 0x100
	bne 7f
	lwz r0, S_START(r29)
	subf r26, r0, r28
	lwz r0, E_LIFE_MS(r30)
	cmpw r26, r0
	bge 6f
	lwz r0, E_MIN_MS(r30)
	cmpw r26, r0
	blt 3f
	mr r3, r31
	mr r4, r30
	mr r5, r27
	bl reach
	lfs f0, E_RADIUS(r30)
	fmuls f0, f0, f0
	fcmpo cr0, f1, f0
	cror 2, 0, 2
	beq 5f
3:	lbz r0, E_MODE(r30)
	cmpwi r0, 0
	beq 9f
	mr r3, r31
	mr r4, r30
	mr r5, r29
	mr r6, r27
	mr r7, r26
	bl steer
	b 9f
5:	li r26, 0
6:	mr r3, r27
	li r4, 0
	li r5, 0
	call fn_800AE398
7:	li r0, 0
	stw r0, S_ID(r29)
	stw r0, S_FLAGS(r29)
	cmpwi r26, 0
	beq 9f
	mr r3, r31
	addi r4, r30, E_GLINT
	li r5, MARKER_KIND
	lbz r6, E_MARKER(r30)
	call fn_80393D0C
9:	lmw r26, 0x20(r1)
	lwz r0, 0x44(r1)
	mtlr r0
	addi r1, r1, 0x40
	blr

# f1 = squared distance from shield r5 to the chest of actor r3 (entry r4), and f2-f4 the way there. Uses f0.
reach:
	lfs f2, 0xa8(r3)
	lfs f0, 0xa8(r5)
	fsubs f2, f2, f0
	lfs f3, 0xac(r3)
	lfs f0, 0xac(r5)
	fsubs f3, f3, f0
	lfs f4, 0xb0(r3)
	lfs f0, E_CHEST(r4)
	fadds f4, f4, f0
	lfs f0, 0xb0(r5)
	fsubs f4, f4, f0
	fmuls f1, f2, f2
	fmadds f1, f3, f3, f1
	fmadds f1, f4, f4, f1
	blr

# Mode 1 for actor r3 (entry r4, slot r5), shield r6, r7 ms out: after a hit, bounce, distance or time out it flies at the chest, harmless.
steer:
	stwu r1, -0x50(r1)
	mflr r0
	stw r0, 0x54(r1)
	stmw r27, 0x3c(r1)
	mr r31, r3
	mr r30, r4
	mr r29, r5
	mr r28, r6
	mr r27, r7
	lwz r0, S_FLAGS(r29)
	andi. r9, r0, F_BACK
	bne 5f
	andi. r9, r0, F_DIR
	bne 2f
	mr r3, r28
	addi r4, r1, 0x10
	call fn_80067050
	cmpwi r3, 0
	beq 2f
	bl long_enough
	beq 2f
	addi r3, r1, 0x10
	call fn_8042EC54
	lfs f0, 0x10(r1)
	stfs f0, S_DIR(r29)
	lfs f0, 0x14(r1)
	stfs f0, S_DIR + 4(r29)
	lfs f0, 0x18(r1)
	stfs f0, S_DIR + 8(r29)
	lwz r0, S_FLAGS(r29)
	ori r0, r0, F_DIR
	stw r0, S_FLAGS(r29)
2:	lwz r0, 0x290(r28)
	andi. r0, r0, HIT
	bne 4f
	lwz r0, E_OUT_MS(r30)
	cmpw r27, r0
	bge 4f
	lfs f1, 0xa8(r28)
	lfs f0, S_FROM(r29)
	fsubs f1, f1, f0
	lfs f2, 0xac(r28)
	lfs f0, S_FROM + 4(r29)
	fsubs f2, f2, f0
	lfs f3, 0xb0(r28)
	lfs f0, S_FROM + 8(r29)
	fsubs f3, f3, f0
	fmuls f1, f1, f1
	fmadds f1, f2, f2, f1
	fmadds f1, f3, f3, f1
	lfs f0, E_OUT(r30)
	fmuls f0, f0, f0
	fcmpo cr0, f1, f0
	bge 4f
	lwz r0, S_FLAGS(r29)
	andi. r0, r0, F_DIR
	beq 9f
	mr r3, r28
	addi r4, r1, 0x10
	call fn_80067050
	cmpwi r3, 0
	beq 9f
	lfs f1, 0x10(r1)
	lfs f0, S_DIR(r29)
	fmuls f1, f1, f0
	lfs f2, 0x14(r1)
	lfs f0, S_DIR + 4(r29)
	fmadds f1, f2, f0, f1
	lfs f2, 0x18(r1)
	lfs f0, S_DIR + 8(r29)
	fmadds f1, f2, f0, f1
	fimm f0, 0, 0
	fcmpo cr0, f1, f0
	bge 9f
4:	lwz r0, S_FLAGS(r29)
	ori r0, r0, F_BACK
	stw r0, S_FLAGS(r29)
	li r0, 0
	stw r0, 0x298(r28)
5:	mr r3, r31
	mr r4, r30
	mr r5, r28
	bl reach
	stfs f2, 0x10(r1)
	stfs f3, 0x14(r1)
	stfs f4, 0x18(r1)
	li r0, 0
	stw r0, 0x1c(r1)
	bl long_enough
	beq 9f
	addi r3, r1, 0x10
	call fn_8042EC54
	lfs f1, E_SPEED(r30)
	lfs f0, 0x10(r1)
	fmuls f0, f0, f1
	stfs f0, 0x10(r1)
	lfs f0, 0x14(r1)
	fmuls f0, f0, f1
	stfs f0, 0x14(r1)
	lfs f0, 0x18(r1)
	fmuls f0, f0, f1
	stfs f0, 0x18(r1)
	mr r3, r28
	addi r4, r1, 0x10
	call fn_80065CB0
9:	lmw r27, 0x3c(r1)
	lwz r0, 0x54(r1)
	mtlr r0
	addi r1, r1, 0x50
	blr

# cr0 ne when the vector at 0x10(r1) of the caller's frame (r1) is longer than 1 mm. Uses r0, f0-f2, 8(r1).
long_enough:
	lfs f1, 0x10(r1)
	fmuls f1, f1, f1
	lfs f2, 0x14(r1)
	fmadds f1, f2, f2, f1
	lfs f2, 0x18(r1)
	fmadds f1, f2, f2, f1
	fimm f0, 0x3586, 0x37bd     # 1e-6
	fcmpo cr0, f1, f0
	li r0, 0
	ble 1f
	li r0, 1
1:	cmpwi r0, 0
	blr

# fn_800CC0BC (was action r30 pressed on controller r29), in place of its mr r0, r3 after the answer r3: the ranged attack isn't pressed while the shield is away.
sh_pressed:
	cmpwi r30, RANGED
	bne 8f
	cmpwi r3, 0
	beq 8f
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	stw r3, 0x10(r1)
	mr r3, r29
	call Entity_GetActor
	mr. r4, r3
	beq 7f
	bl slot_of
	cmpwi r9, 0
	beq 7f
	lwz r0, S_FLAGS(r11)
	andi. r0, r0, F_AWAY
	beq 7f
	.ifdef RICOCHET
	lbz r0, E_MODE(r9)
	cmpwi r0, RICO
	beq 7f
	.endif
	li r0, 0
	stw r0, 0x10(r1)
7:	lwz r3, 0x10(r1)
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
8:	mr r0, r3
	blr

# fn_8002FD50 (damage f1 to actor r28), in place of its bl fn_8007E698: scales the damage by the entry's share (blocking's while blocking) while the shield is on the arm.
sh_damage:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	call fn_8007E698
	stfs f1, 0x10(r1)
	mr r4, r28
	bl slot_of
	cmpwi r9, 0
	beq 9f
	lwz r0, S_FLAGS(r11)
	andi. r0, r0, F_AWAY
	bne 9f
	lwz r3, 0x3dc(r28)
	cmpwi r3, 0
	beq 9f
	lwz r0, 0x18(r3)
	andi. r0, r0, BLOCKING
	lfs f0, E_HIT(r9)
	beq 1f
	lfs f0, E_BLOCKING(r9)
1:	lfs f1, 0x10(r1)
	fmuls f1, f1, f0
	stfs f1, 0x10(r1)
9:	lfs f1, 0x10(r1)
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# fn_800DDCB4, in place of its bl fn_80097CE8 (play motion r4 on actor r3, r5, f1, r6, f2, f3): the far super attack returns -1 while the shield is away.
sh_play:
	cmpwi r4, FAR
	.ifdef RICOCHET
	beq 2f
	cmpwi r4, EXIT
	beq 2f
	cmpwi r4, AIR
	.endif
	bne 8f
2:	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stmw r28, 0x10(r1)
	mr r31, r3
	mr r30, r5
	mr r29, r6
	stfs f1, 0x20(r1)
	stfs f2, 0x24(r1)
	stfs f3, 0x28(r1)
	.ifdef RICOCHET
	stw r4, 0x2c(r1)
	.endif
	mr r4, r3
	bl slot_of
	li r3, -1
	cmpwi r9, 0
	beq 1f
	.ifdef RICOCHET
	lwz r10, 0x2c(r1)
	cmpwi r10, FAR
	beq 3f
	lbz r0, E_MODE(r9)
	cmpwi r0, RICO
	bne 1f
	cmpwi r10, EXIT
	beq 3f
	lwz r0, E_AIR(r9)
	cmpwi r0, 0
	beq 1f
3:
	.endif
	lwz r0, S_FLAGS(r11)
	andi. r0, r0, F_AWAY
	bne 9f
1:	mr r3, r31
	.ifdef RICOCHET
	lwz r4, 0x2c(r1)
	.else
	li r4, FAR
	.endif
	mr r5, r30
	mr r6, r29
	lfs f1, 0x20(r1)
	lfs f2, 0x24(r1)
	lfs f3, 0x28(r1)
	call fn_80097CE8
9:	lmw r28, 0x10(r1)
	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr
8:	lis r12, fn_80097CE8@ha
	addi r12, r12, fn_80097CE8@l
	mtctr r12
	bctr

# fn_8009FF54 (projectile r3 has hit r4), in place of its bl fn_8009FD04: in mode 0 the shield bounces off a fighter, whose body it passes through.
sh_hit:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r28, 0x30(r1)
	mr r31, r3
	mr r30, r4
	call fn_8009FD04
	mr r3, r30
	call fn_800B0C58
	cmpwi r3, 0
	beq 9f
	lwz r4, 0x24(r31)
	bl shot_of
	mr. r29, r9
	beq 9f
	mr r28, r11
	lbz r0, E_MODE(r29)
	.ifdef RICOCHET
	cmpwi r0, RICO
	bne 1f
	lwz r0, 0x24(r30)
	bl struck
	b 9f
1:
	.endif
	cmpwi r0, 0
	bne 9f
	clock r9
	lwz r0, S_HIT(r28)
	cmpw r0, r30
	bne 1f
	lwz r0, S_HIT_MS(r28)
	subf r0, r0, r9
	cmpwi r0, HIT_GAP
	blt 9f
1:	stw r30, S_HIT(r28)
	stw r9, S_HIT_MS(r28)
	mr r3, r31
	addi r4, r1, 0x20
	call fn_80067050
	cmpwi r3, 0
	beq 9f
	lfs f0, 0xa8(r31)
	lfs f1, 0xa8(r30)
	fsubs f0, f0, f1
	stfs f0, 0x10(r1)
	lfs f0, 0xac(r31)
	lfs f1, 0xac(r30)
	fsubs f0, f0, f1
	stfs f0, 0x14(r1)
	li r0, 0
	stw r0, 0x18(r1)
	stw r0, 0x1c(r1)
	bl long_enough
	beq 3f
	addi r3, r1, 0x10
	call fn_8042EC54
	bl along
	fimm f0, 0, 0
	fcmpo cr0, f1, f0
	blt 4f
# already past the fighter's middle: straight back
3:	lfs f0, 0x20(r1)
	fneg f0, f0
	stfs f0, 0x10(r1)
	lfs f0, 0x24(r1)
	fneg f0, f0
	stfs f0, 0x14(r1)
	li r0, 0
	stw r0, 0x18(r1)
	bl long_enough
	beq 9f
	addi r3, r1, 0x10
	call fn_8042EC54
	bl along
4:	fadds f1, f1, f1
	lfs f3, E_BOUNCE(r29)
	lfs f0, 0x20(r1)
	lfs f2, 0x10(r1)
	fnmsubs f0, f1, f2, f0
	fmuls f0, f0, f3
	stfs f0, 0x20(r1)
	lfs f0, 0x24(r1)
	lfs f2, 0x14(r1)
	fnmsubs f0, f1, f2, f0
	fmuls f0, f0, f3
	stfs f0, 0x24(r1)
	lfs f0, 0x28(r1)
	fmuls f0, f0, f3
	stfs f0, 0x28(r1)
	li r0, 0
	stw r0, 0x2c(r1)
	mr r3, r31
	addi r4, r1, 0x20
	call fn_80065CB0
9:	lmw r28, 0x30(r1)
	lwz r0, 0x44(r1)
	mtlr r0
	addi r1, r1, 0x40
	blr

# f1 = the caller's velocity at 0x20(r1) along its flat normal at 0x10(r1). Uses f0, f2.
along:
	lfs f1, 0x20(r1)
	lfs f0, 0x10(r1)
	fmuls f1, f1, f0
	lfs f2, 0x24(r1)
	lfs f0, 0x14(r1)
	fmadds f1, f2, f0, f1
	blr

	.ifdef RICOCHET
# Each frame for actor r31 (entry r30, slot r29, clock r28): r3 = the baton's fate, r4 = the baton (r27 down to sh_touch).
ricochet:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r25, 0x24(r1)
	lwz r26, S_STATE(r29)
	lwz r0, S_SINCE(r29)
	subf r25, r0, r28
	lwz r3, S_ID(r29)
	call fn_800ACFA8
	mr. r27, r3
	beq 1f
	lwz r0, 0x2c(r27)
	andis. r0, r0, 0x100
	beq 2f
# gone: one that fell off the edge still takes its time
1:	li r3, LOST
	cmpwi r26, DROP
	bne 9f
	lwz r0, E_DROP_MS(r30)
	cmpw r25, r0
	bge 9f
	b 8f
2:	li r3, LATE
	lwz r0, S_START(r29)
	subf r0, r0, r28
	lwz r9, E_LIFE_MS(r30)
	cmpw r0, r9
	bge 9f
	cmpwi r26, DROP
	bne 3f
	lwz r0, E_DROP_MS(r30)
	cmpw r25, r0
	bge 9f
	bl at_feet
	cmpwi r3, 0
	li r3, CAUGHT
	bne 9f
	bl settle
	b 8f
3:	bl owned
	lwz r0, S_CONTACT(r29)
	cmpwi r0, 0
	bne 6f
	cmpwi r26, OUT
	bne 4f
	addi r3, r29, S_FROM
	addi r4, r27, 0xa8
	addi r5, r1, 0x10
	bl toward
	lfs f0, S_RANGE(r29)
	fcmpo cr0, f1, f0
	bge 31f
	cmpwi r25, OUT_MS
	blt 7f
31:	li r3, 1
	bl ground
	cmpwi r3, 0
	bne 7f
	li r3, DROP
	bl enter
	b 8f
4:	cmpwi r26, HOME
	bne 41f
	mr r3, r31
	mr r4, r30
	mr r5, r27
	bl reach
	lfs f0, E_RADIUS(r30)
	fmuls f0, f0, f0
	fcmpo cr0, f1, f0
	li r3, CAUGHT
	ble 9f
	cmpwi r25, HOME_MS
	blt 7f
	bl drop
	b 8f
41:	addi r3, r1, 0x10
	bl goal
	cmpwi r3, 0
	beq 45f
	addi r3, r27, 0xa8
	addi r4, r1, 0x10
	mr r5, r4
	bl toward
	cmpwi r26, VIA
	bne 43f
	fimm f0, 0x3f80, 0          # 1
	fcmpo cr0, f1, f0
	ble 42f
	cmpwi r25, VIA_MS
	blt 7f
42:	li r3, LEG
	bl enter
	b 7f
43:	cmpwi r25, LEG_MS
	bge 45f
	fimm f0, 0x3f00, 0          # 0.5
	fcmpo cr0, f1, f0
	bgt 7f
	lwz r3, S_TARGET(r29)
	cmpwi r3, 0
	beq 44f
	call fn_800ACFA8
	lwz r9, 0x180(r3)
	cmpwi r9, 0
	beq 45f
	lwz r0, 0x30(r9)
	cmpwi r0, LOOSE
	bne 45f
# flew into a loose piece, which can't stop it
	lwz r0, S_TARGET(r29)
	mr r11, r29
	bl struck
	b 6f
# reached a surface that didn't stop it
44:	li r0, 0
	stw r0, S_LAST(r29)
	li r0, NO_SOUND
	stw r0, S_SOUND(r29)
	li r0, WORLD
	stw r0, S_CONTACT(r29)
	b 6f
# gone, out of reach or unhittable: another target
45:	lwz r0, S_TARGET(r29)
	cmpwi r0, 0
	beq 46f
	stw r0, S_MISSED(r29)
	bl choose
	b 7f
46:	li r3, HOME
	bl enter
	b 7f
6:	bl bounce
7:	bl fly
8:	li r3, 0
9:	mr r4, r27
	lmw r25, 0x24(r1)
	lwz r0, 0x44(r1)
	mtlr r0
	addi r1, r1, 0x40
	blr

# State r3 begins. Uses nothing else.
enter:
	stw r3, S_STATE(r29)
	stw r28, S_SINCE(r29)
	blr

# From point r3 to point r4: the unit way at r5, which may be either, and its length in f1.
toward:
	lfs f1, 0(r4)
	lfs f0, 0(r3)
	fsubs f1, f1, f0
	lfs f2, 4(r4)
	lfs f0, 4(r3)
	fsubs f2, f2, f0
	lfs f3, 8(r4)
	lfs f0, 8(r3)
	fsubs f3, f3, f0
	stfs f1, 0(r5)
	stfs f2, 4(r5)
	stfs f3, 8(r5)
	li r0, 0
	stw r0, 0xc(r5)
	mr r3, r5
unit:
	lis r12, fn_8042EC54@ha
	addi r12, r12, fn_8042EC54@l
	mtctr r12
	bctr

# The vector at r3 made level and unit, f1 = its level length before.
level:
	li r0, 0
	stw r0, 8(r3)
	stw r0, 0xc(r3)
	b unit

# The thrower's chest at r3. Uses f0, f1.
chest:
	lfs f0, 0xa8(r31)
	stfs f0, 0(r3)
	lfs f0, 0xac(r31)
	stfs f0, 4(r3)
	lfs f0, 0xb0(r31)
	lfs f1, E_CHEST(r30)
	fadds f0, f0, f1
	stfs f0, 8(r3)
	lis r0, 0x3f80
	stw r0, 0xc(r3)
	blr

# The middle of entity r3 at r4, from its bounds, which are in its own space. Uses r0, f0-f4, 8(r1).
middle:
	fimm f4, 0x3f00, 0          # 0.5
	lfs f0, 0x50(r3)
	lfs f2, 0x60(r3)
	fadds f2, f0, f2
	fmuls f2, f2, f4
	lfs f0, 0x54(r3)
	lfs f3, 0x64(r3)
	fadds f3, f0, f3
	fmuls f3, f3, f4
	lfs f0, 0x58(r3)
	lfs f1, 0x68(r3)
	fadds f1, f0, f1
	fmuls f4, f1, f4
	.irp i, 0, 4, 8
	lfs f0, 0xa8 + \i(r3)
	lfs f1, 0x78 + \i(r3)
	fmadds f0, f1, f2, f0
	lfs f1, 0x88 + \i(r3)
	fmadds f0, f1, f3, f0
	lfs f1, 0x98 + \i(r3)
	fmadds f0, f1, f4, f0
	stfs f0, \i(r4)
	.endr
	lis r0, 0x3f80
	stw r0, 0xc(r4)
	blr

# Ray from r3 along r4, f1 long, for the world and its platforms: r3 = hit, recorded at r6.
cast:
	li r5, 1
	li r7, 0
	li r8, 0
	li r9, 0
	li r10, 0
	lis r12, fn_8004A758@ha
	addi r12, r12, fn_8004A758@l
	mtctr r12
	bctr

# The surface f1 from r3 along r4 becomes the next target, aimed half a meter behind. Uses r0, f0-f2, 8(r1).
surface:
	fimm f0, 0x3f00, 0
	fadds f1, f1, f0
	lfs f0, 0(r4)
	lfs f2, 0(r3)
	fmadds f0, f0, f1, f2
	stfs f0, S_POINT(r29)
	lfs f0, 4(r4)
	lfs f2, 4(r3)
	fmadds f0, f0, f1, f2
	stfs f0, S_POINT + 4(r29)
	lfs f0, 8(r4)
	lfs f2, 8(r3)
	fmadds f0, f0, f1, f2
	stfs f0, S_POINT + 8(r29)
	li r0, 0
	stw r0, S_TARGET(r29)
	blr

# Where the state flies, at r3: r3 = 0 when that is a thing now gone.
goal:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	stw r26, 0x10(r1)
	mr r26, r3
	lwz r0, S_STATE(r29)
	addi r9, r29, S_VIA
	cmpwi r0, VIA
	beq 2f
	cmpwi r0, HOME
	bne 1f
	bl chest
	b 3f
1:	addi r9, r29, S_POINT
	lwz r3, S_TARGET(r29)
	cmpwi r3, 0
	beq 2f
	call fn_800ACFA8
	cmpwi r3, 0
	beq 4f
	lwz r0, 0x2c(r3)
	andis. r0, r0, 0x100
	bne 5f
	mr r4, r26
	bl middle
	b 3f
2:	lwz r0, 0(r9)
	stw r0, 0(r26)
	lwz r0, 4(r9)
	stw r0, 4(r26)
	lwz r0, 8(r9)
	stw r0, 8(r26)
	lis r0, 0x3f80
	stw r0, 0xc(r26)
3:	li r3, 1
	b 4f
5:	li r3, 0
4:	lwz r26, 0x10(r1)
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# Sends the baton the state's way, spinning.
fly:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	lwz r0, S_STATE(r29)
	cmpwi r0, DROP
	beq 9f
	cmpwi r0, OUT
	beq 2f
	addi r3, r1, 0x10
	bl goal
	cmpwi r3, 0
	bne 1f
	li r3, HOME
	bl enter
	addi r3, r1, 0x10
	bl goal
1:	addi r3, r27, 0xa8
	addi r4, r1, 0x10
	mr r5, r4
	bl toward
	lwz r0, 0x10(r1)
	stw r0, S_DIR(r29)
	lwz r0, 0x14(r1)
	stw r0, S_DIR + 4(r29)
	lwz r0, 0x18(r1)
	stw r0, S_DIR + 8(r29)
2:	lwz r0, S_STATE(r29)
	lfs f1, E_SPEED(r30)
	cmpwi r0, LEG
	beq 3f
	cmpwi r0, VIA
	beq 3f
	lfs f1, E_THROW(r30)
3:	bl send
	li r0, 0
	stw r0, 0x10(r1)
	stw r0, 0x14(r1)
	stw r0, 0x1c(r1)
	lwz r0, E_SPIN(r30)
	stw r0, 0x18(r1)
	mr r3, r27
	addi r4, r1, 0x10
	call fn_80065D60
9:	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr

# The baton's velocity becomes f1 along S_DIR.
send:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	lfs f0, S_DIR(r29)
	fmuls f0, f0, f1
	stfs f0, 0x10(r1)
	lfs f0, S_DIR + 4(r29)
	fmuls f0, f0, f1
	stfs f0, 0x14(r1)
	lfs f0, S_DIR + 8(r29)
	fmuls f0, f0, f1
	stfs f0, 0x18(r1)
	li r0, 0
	stw r0, 0x1c(r1)
	mr r3, r27
	addi r4, r1, 0x10
	call fn_80065CB0
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# Blocked with no bounces left: it falls back from what it hit.
drop:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	li r3, DROP
	bl enter
	fimm f1, 0xc040, 0          # -3
	bl send
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# r3 = the thrower stands over the baton. Uses f0-f2.
at_feet:
	li r3, 0
	lfs f1, 0xa8(r27)
	lfs f0, 0xa8(r31)
	fsubs f1, f1, f0
	lfs f2, 0xac(r27)
	lfs f0, 0xac(r31)
	fsubs f2, f2, f0
	fmuls f1, f1, f1
	fmadds f1, f2, f2, f1
	lfs f0, E_PICK(r30)
	fmuls f0, f0, f0
	fcmpo cr0, f1, f0
	bgtlr
	lfs f1, 0xb0(r27)
	lfs f0, 0xb0(r31)
	fsubs f1, f1, f0
	fabs f1, f1
	lfs f0, E_CHEST(r30)
	fadds f0, f0, f0
	fcmpo cr0, f1, f0
	bgtlr
	li r3, 1
	blr

# A dropped baton comes to rest: nothing else slows it on the ground.
settle:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	mr r3, r27
	addi r4, r1, 0x10
	call fn_80067050
	lfs f0, 0x18(r1)
	fabs f0, f0
	fimm f1, 0x3f00, 0          # 0.5
	fcmpo cr0, f0, f1
	bgt 9f
	fimm f1, 0x3f59, 0x999a     # 0.85
	lfs f0, 0x10(r1)
	fmuls f0, f0, f1
	stfs f0, 0x10(r1)
	lfs f0, 0x14(r1)
	fmuls f0, f0, f1
	stfs f0, 0x14(r1)
	mr r3, r27
	addi r4, r1, 0x10
	call fn_80065CB0
# and turns level, whichever side is up
	fimm f0, 0x40c0, 0          # 6
	lfs f1, 0xa0(r27)
	fneg f2, f0
	fsel f0, f1, f0, f2
	lfs f1, 0x9c(r27)
	fmuls f1, f1, f0
	stfs f1, 0x10(r1)
	lfs f1, 0x98(r27)
	fmuls f1, f1, f0
	fneg f1, f1
	stfs f1, 0x14(r1)
	li r0, 0
	stw r0, 0x18(r1)
	stw r0, 0x1c(r1)
	mr r3, r27
	addi r4, r1, 0x10
	call fn_80065D60
9:	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# A super block has given the baton to the blocker (fn_8009EA20): takes it back, as a bounce off them.
owned:
	lwz r0, 0x1b0(r27)
	lwz r9, 0x24(r31)
	cmpw r0, r9
	beqlr
	stw r9, 0x1b0(r27)
	lwz r9, 0x290(r27)
	rlwinm r9, r9, 0, 5, 2
	stw r9, 0x290(r27)
	mr r11, r29
# The entity with handle r0 was hit by the baton of slot r11, for the next frame to act on. Uses r0, r9, r12, ctr.
struck:
	stw r0, S_WHAT(r11)
	stw r0, S_LAST(r11)
	li r9, HITS
	mtctr r9
	addi r12, r11, S_HITS - 4
1:	lwzu r9, 4(r12)
	cmpwi r9, 0
	beq 2f
	cmpw r9, r0
	beq 2f
	bdnz 1b
2:	stw r0, 0(r12)
	li r0, THING
	stw r0, S_CONTACT(r11)
	clock r9
	stw r9, S_BOUNCE_MS(r11)
	blr

# eq = the baton of slot r11 (entry r9) may not hit handle r8 again. Uses r0, r12, ctr.
spent:
	lhz r0, E_ONCE(r9)
	cmpwi r0, 1
	bnelr
	li r0, HITS
	mtctr r0
	addi r12, r11, S_HITS - 4
1:	lwzu r0, 4(r12)
	cmpw r0, r8
	beqlr
	bdnz 1b
	blr

# Counts the contact, and picks where the baton goes next.
bounce:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	lwz r9, S_COUNT(r29)
	addi r9, r9, 1
	stw r9, S_COUNT(r29)
	lwz r0, S_CONTACT(r29)
	li r9, 0
	stw r9, S_CONTACT(r29)
	stw r9, S_MISSED(r29)
# the game is silent for a projectile that bounces off the world
	cmpwi r0, WORLD
	bne 1f
	lwz r6, S_SOUND(r29)
	cmpwi r6, NO_SOUND
	beq 1f
	mr r3, r27
	li r4, 9
	li r5, 0
	li r7, 200
	li r8, 0
	li r9, 0
	call fn_8010CDCC
	lwz r3, S_SOUND(r29)
	li r4, 0
	mr r5, r27
	addi r6, r27, 0xa8
	addi r7, r29, S_NORMAL
	call fn_8009FDF0
1:	lwz r9, S_COUNT(r29)
	lwz r0, E_MAX(r30)
	cmpw r9, r0
	blt 2f
	bgt 3f
	li r3, HOME
	bl enter
	b 9f
2:	bl choose
	b 9f
3:	bl drop
9:	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	blr

# Next bounce: a fighter, else a prop, else a wall; past the minimum it must be on the way home.
choose:
	stwu r1, -0x110(r1)
	mflr r0
	stw r0, 0x114(r1)
	stmw r21, 0xb0(r1)
	stfd f29, 0xe0(r1)
	stfd f30, 0xe8(r1)
	stfd f31, 0xf0(r1)
	li r26, 0                   # whether it must
	lwz r9, S_COUNT(r29)
	lwz r0, E_MIN(r30)
	cmpw r9, r0
	bge 1f
	li r26, 1
1:	addi r3, r1, 0x40
	bl chest
	addi r3, r27, 0xa8
	addi r4, r1, 0x40
	addi r5, r1, 0x20
	bl toward
	fmr f30, f1                 # the way home, and the longest detour
	fimm f0, 0x3fc0, 0          # 1.5
	fmuls f29, f30, f0
	fimm f0, 0x40c0, 0          # 6
	fadds f29, f29, f0
	fimm f31, 0x4974, 0x2400    # 1e6
	li r24, 0
	lwz r0, S_MISSED(r29)
	cmpwi r0, 0
	bne 5f
	li r22, 0x130               # live entities, then props at rest
2:	lwz r9, 4(r27)
	cmpwi r9, 0
	beq 5f
	lwzx r25, r9, r22
3:	cmpwi r25, 0
	beq 4f
	cmpw r25, r31
	beq 38f
	lwz r0, 0x24(r25)
	lwz r9, S_LAST(r29)
	cmpw r0, r9
	beq 38f
	mr r8, r0
	mr r9, r30
	mr r11, r29
	bl spent
	beq 38f
	lwz r0, 0x2c(r25)
	andis. r0, r0, 0x100
	bne 38f
	lbz r0, 0(r25)
	li r23, 0
	cmpwi r0, 0
	beq 31f
	cmpwi r0, 7
	beq 31f
	li r23, 1
	cmpwi r0, 2
	beq 32f
	cmpwi r0, 8
	beq 32f
	b 38f
# as fn_8009FF54 passes a fighter by
31:	lwz r0, 0x304(r25)
	andi. r9, r0, 0x100
	beq 33f
	andis. r9, r0, 1
	beq 38f
	b 33f
32:	lwz r9, 0x180(r25)
	cmpwi r9, 0
	beq 38f
	lwz r9, 0x30(r9)            # its body's layer
	lhz r0, E_LAYERS(r30)
	and. r0, r0, r9
	beq 38f
	lwz r0, 0x17c(r25)
	andi. r0, r0, 4             # no ray hits it
	bne 38f
	lfs f1, 0x60(r25)
	lfs f0, 0x50(r25)
	fsubs f1, f1, f0
	lfs f2, 0x64(r25)
	lfs f0, 0x54(r25)
	fsubs f2, f2, f0
	fsubs f0, f1, f2
	fsel f1, f0, f1, f2
	lfs f2, 0x68(r25)
	lfs f0, 0x58(r25)
	fsubs f2, f2, f0
	fsubs f0, f1, f2
	fsel f1, f0, f1, f2
	fimm f0, 0x3ecc, 0xcccd     # 0.4
	fcmpo cr0, f1, f0
	blt 38f
	fimm f0, 0x4140, 0          # 12
	fcmpo cr0, f1, f0
	bgt 38f
33:	mr r3, r25
	addi r4, r1, 0x10
	bl middle
	cmpwi r23, 0
	beq 34f
# not what the thrower carries or stands by
	lfs f1, 0x10(r1)
	lfs f0, 0x40(r1)
	fsubs f1, f1, f0
	lfs f2, 0x14(r1)
	lfs f0, 0x44(r1)
	fsubs f2, f2, f0
	fmuls f1, f1, f1
	fmadds f1, f2, f2, f1
	fimm f0, 0x4010, 0          # 1.5 squared
	fcmpo cr0, f1, f0
	blt 38f
34:	addi r3, r1, 0x10
	bl weigh
	fimm f0, 0, 0
	fcmpo cr0, f1, f0
	blt 38f
	cmpwi r23, 0
	beq 35f
	lwz r9, 0x180(r25)
	lwz r0, 0x30(r9)
	cmpwi r0, LOOSE
	bne 36f
	fimm f0, 0x4000, 0          # 2: nearer, it's a piece of what it just broke
	fcmpo cr0, f1, f0
	blt 38f
36:	fimm f0, 0x447a, 0          # 1000
	fadds f1, f1, f0
35:	fcmpo cr0, f1, f31
	bge 38f
	stfs f1, 0xa0(r1)
	addi r3, r1, 0x10
	lwz r4, 0x24(r25)
	bl sight
	bne 38f
	lfs f31, 0xa0(r1)
	lwz r24, 0x24(r25)
38:	lwz r25, 0xc(r25)
	b 3b
4:	addi r22, r22, 4
	cmpwi r22, 0x134
	ble 2b
	cmpwi r24, 0
	beq 5f
	stw r24, S_TARGET(r29)
	b 75f
# walls, twelve ways around from the way home
5:	li r23, 2
	lwz r0, 0x20(r1)
	stw r0, 0x90(r1)
	lwz r0, 0x24(r1)
	stw r0, 0x94(r1)
	addi r3, r1, 0x90
	bl level
	fimm f0, 0, 0
	fcmpo cr0, f1, f0
	bgt 51f
	lis r0, 0x3f80
	stw r0, 0x90(r1)
51:	li r21, 12
6:	addi r3, r27, 0xa8
	addi r4, r1, 0x90
	lfs f1, E_LEG(r30)
	addi r6, r1, 0x50
	bl cast
	cmpwi r3, 0
	beq 7f
	lfs f1, 0x78(r1)            # the normal's height
	fabs f1, f1
	fimm f0, 0x3f00, 0          # 0.5
	fcmpo cr0, f1, f0
	bge 7f
	lfs f3, 0x54(r1)
	fimm f0, 0x3fc0, 0          # 1.5
	fcmpo cr0, f3, f0
	blt 7f
	lfs f0, 0x90(r1)
	lfs f2, 0xa8(r27)
	fmadds f0, f0, f3, f2
	stfs f0, 0x10(r1)
	lfs f0, 0x94(r1)
	lfs f2, 0xac(r27)
	fmadds f0, f0, f3, f2
	stfs f0, 0x14(r1)
	lfs f0, 0xb0(r27)
	stfs f0, 0x18(r1)
	addi r3, r1, 0x10
	bl weigh
	fimm f0, 0, 0
	fcmpo cr0, f1, f0
	blt 7f
	fcmpo cr0, f1, f31
	bge 7f
	fmr f31, f1
	li r24, 1
	addi r3, r27, 0xa8
	addi r4, r1, 0x90
	lfs f1, 0x54(r1)
	bl surface
7:	fimm f3, 0x3f5d, 0xb3d7     # cos 30
	fimm f4, 0x3f00, 0          # sin 30
	lfs f1, 0x90(r1)
	lfs f2, 0x94(r1)
	fmuls f0, f2, f4
	fmsubs f0, f1, f3, f0
	stfs f0, 0x90(r1)
	fmuls f0, f2, f3
	fmadds f0, f1, f4, f0
	stfs f0, 0x94(r1)
	addi r21, r21, -1
	cmpwi r21, 0
	bne 6b
	cmpwi r24, 0
	beq 8f
75:	li r3, LEG
	bl enter
	b 9f
8:	cmpwi r26, 0
	beq 81f
	li r3, 0
	bl ground
	cmpwi r3, 0
	bne 9f
81:	li r3, HOME
	bl enter
9:	lfd f29, 0xe0(r1)
	lfd f30, 0xe8(r1)
	lfd f31, 0xf0(r1)
	lmw r21, 0xb0(r1)
	lwz r0, 0x114(r1)
	mtlr r0
	addi r1, r1, 0x110
	blr

# eq = nothing but loose pieces between the baton and the point at r3, where the entity with handle r4 is.
sight:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stw r4, 8(r1)
	mr r4, r3
	addi r3, r27, 0xa8
	addi r5, r1, 0x18
	bl toward
	li r0, 0
	stw r0, 0xc(r1)
	stw r0, 0x10(r1)
	bl 1f
1:	mflr r5
	addi r5, r5, seen - 1b
	addi r3, r27, 0xa8
	addi r4, r1, 0x18
	addi r6, r1, 0x10
	li r7, 0
	li r8, 5                    # the world, its platforms and props
	li r9, 0
	li r10, 0
	call fn_8004AB18
	lwz r0, 0x10(r1)
	cmpwi r0, 0
	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr

# fn_8004AB18's callback for the hit at r4: notes it at r5 and ends the ray with 1, unless it's a loose piece.
seen:
	lwz r9, 0x30(r4)
	lwz r0, 0x1c(r9)
	cmpwi r0, LOOSE
	li r3, 0
	beqlr
	li r3, 1
	stw r3, 0(r5)
	blr

# f1 = way home via point r3 (r23 = 1: way to it), < 0 if no good; r3 + 0x10: unit way home, scratch, home.
weigh:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	stw r25, 0x14(r1)
	mr r25, r3
	mr r4, r3
	addi r3, r27, 0xa8
	addi r5, r25, 0x20
	bl toward
	stfs f1, 0x10(r1)
	lfs f0, E_LEG(r30)
	fcmpo cr0, f1, f0
	bgt 8f
	fimm f0, 0x3f19, 0x999a     # 0.6
	fcmpo cr0, f1, f0
	blt 8f
	cmpwi r26, 0
	bne 1f
# beyond the thrower isn't on the way
	lfs f0, 0x20(r25)
	lfs f2, 0x10(r25)
	fmuls f0, f0, f2
	lfs f3, 0x24(r25)
	lfs f2, 0x14(r25)
	fmadds f0, f3, f2, f0
	lfs f3, 0x28(r25)
	lfs f2, 0x18(r25)
	fmadds f0, f3, f2, f0
	fmuls f0, f0, f1
	fcmpo cr0, f0, f30
	bgt 8f
1:	mr r3, r25
	addi r4, r25, 0x30
	addi r5, r25, 0x20
	bl toward
	lfs f0, 0x10(r1)
	cmpwi r26, 0
	bne 2f
	cmpwi r23, 0
	beq 2f
	fimm f2, 0x3f80, 0          # 1
	fadds f2, f30, f2
	fcmpo cr0, f1, f2
	bge 8f
	lfs f0, 0x10(r1)
2:	fadds f1, f1, f0
	cmpwi r26, 0
	bne 3f
	fcmpo cr0, f1, f29
	bgt 8f
3:	cmpwi r23, 1
	bne 9f
	fmr f1, f0
	b 9f
8:	fimm f1, 0xbf80, 0          # -1
9:	lwz r25, 0x14(r1)
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# Aims at the ground, ahead after a miss (r3 = 1) or else toward home: r3 = 0 if none is in reach.
ground:
	stwu r1, -0xc0(r1)
	mflr r0
	stw r0, 0xc4(r1)
	stfd f30, 0xa8(r1)
	stfd f31, 0xb0(r1)
	stw r26, 0xa0(r1)
	mr r26, r3
	lwz r0, S_DIR(r29)
	stw r0, 0x10(r1)
	lwz r0, S_DIR + 4(r29)
	stw r0, 0x14(r1)
	cmpwi r26, 0
	bne 1f
	addi r3, r1, 0x20
	bl chest
	addi r3, r27, 0xa8
	addi r4, r1, 0x20
	addi r5, r1, 0x10
	bl toward
	fmr f30, f1
1:	addi r3, r1, 0x10
	bl level
	lfs f0, 0xa8(r27)
	stfs f0, 0x20(r1)
	lfs f0, 0xac(r27)
	stfs f0, 0x24(r1)
	fimm f1, 0x3dcc, 0xcccd     # 0.1
	lfs f0, 0xb0(r27)
	fadds f0, f0, f1
	stfs f0, 0x28(r1)
	lis r0, 0x3f80
	stw r0, 0x2c(r1)
	li r0, 0
	stw r0, 0x30(r1)
	stw r0, 0x34(r1)
	stw r0, 0x3c(r1)
	lis r0, 0xbf80
	stw r0, 0x38(r1)
	fimm f31, 0xbf80, 0         # height over the ground, or -1
	addi r3, r1, 0x20
	addi r4, r1, 0x30
	fimm f1, 0x4140, 0          # 12
	addi r6, r1, 0x50
	bl cast
	cmpwi r3, 0
	beq 2f
	lfs f31, 0x54(r1)
2:	fimm f0, 0, 0
	cmpwi r26, 0
	bne 3f
	li r3, 0
	fcmpo cr0, f31, f0
	blt 9f
	fimm f0, 0x3fc0, 0          # 1.5
	fcmpo cr0, f31, f0
	ble 5f
3:	lwz r0, 0x10(r1)
	stw r0, 0x40(r1)
	lwz r0, 0x14(r1)
	stw r0, 0x44(r1)
	lis r0, 0xbf80
	stw r0, 0x48(r1)
	li r0, 0
	stw r0, 0x4c(r1)
	addi r3, r1, 0x40
	bl unit
	addi r3, r1, 0x20
	addi r4, r1, 0x40
	fimm f1, 0x4180, 0          # 16
	addi r6, r1, 0x50
	bl cast
	cmpwi r3, 0
	beq 4f
	lfs f1, 0x54(r1)
	addi r3, r1, 0x20
	addi r4, r1, 0x40
	bl surface
	li r3, LEG
	b 8f
4:	fimm f0, 0, 0
	li r3, 0
	fcmpo cr0, f31, f0
	blt 9f
	fmr f1, f31
	addi r3, r1, 0x20
	addi r4, r1, 0x30
	bl surface
	li r3, LEG
	b 8f
# from the ground: up and over, a quarter of the way home each
5:	fimm f0, 0x3e80, 0          # 0.25
	fmuls f30, f30, f0
	fimm f0, 0x3fc0, 0          # 1.5
	fsubs f1, f30, f0
	fsel f30, f1, f30, f0
	fimm f0, 0x40c0, 0          # 6
	fsubs f1, f30, f0
	fsel f30, f1, f0, f30
	fimm f2, 0x4020, 0          # 2.5
	lfs f0, 0x28(r1)
	fadds f0, f0, f2
	stfs f0, 0x28(r1)
	stfs f0, S_VIA + 8(r29)
	lfs f2, 0x10(r1)
	lfs f0, 0x20(r1)
	fmadds f0, f2, f30, f0
	stfs f0, S_VIA(r29)
	fmadds f0, f2, f30, f0
	stfs f0, 0x20(r1)
	lfs f2, 0x14(r1)
	lfs f0, 0x24(r1)
	fmadds f0, f2, f30, f0
	stfs f0, S_VIA + 4(r29)
	fmadds f0, f2, f30, f0
	stfs f0, 0x24(r1)
	addi r3, r1, 0x20
	addi r4, r1, 0x30
	fimm f1, 0x4140, 0          # 12
	addi r6, r1, 0x50
	bl cast
	lfs f1, 0x54(r1)
	cmpwi r3, 0
	addi r3, r1, 0x20
	bne 6f
	fmr f1, f31
	addi r3, r27, 0xa8
6:	addi r4, r1, 0x30
	bl surface
	li r3, VIA
8:	bl enter
	li r3, 1
9:	lwz r26, 0xa0(r1)
	lfd f30, 0xa8(r1)
	lfd f31, 0xb0(r1)
	lwz r0, 0xc4(r1)
	mtlr r0
	addi r1, r1, 0xc0
	blr

# fn_8009EA20 (projectile r3 touches entity r7), in place of its bl fn_8009FF54: 0 without damage for the thrower, the last thing hit and a dropped baton.
sh_touch:
	stwu r1, -0x90(r1)
	mflr r0
	stw r0, 0x94(r1)
	stmw r3, 8(r1)
	lwz r4, 0x24(r3)
	bl shot_of
	cmpwi r9, 0
	beq 8f
	lbz r0, E_MODE(r9)
	cmpwi r0, RICO
	bne 8f
	lwz r0, S_ACTOR(r11)
	cmpw r0, r7
	beq 7f
	lwz r0, S_STATE(r11)
	cmpwi r0, DROP
	beq 7f
	lwz r0, S_CONTACT(r11)      # one contact a frame
	cmpwi r0, 0
	bne 7f
	lwz r8, 0x24(r7)
	lbz r10, 0(r7)
	lwz r0, S_LAST(r11)
	cmpw r0, r8
	bne 1f
	cmpwi r10, 0
	beq 7f
	cmpwi r10, 7
	beq 7f
	clock r4
	lwz r0, S_BOUNCE_MS(r11)
	subf r0, r0, r4
	cmpwi r0, THING_GAP
	blt 7f
1:	bl spent
	mr r0, r8
	bne 11f
# hit before: it passes a fighter by, and a prop in the way only bounces it
	cmpwi r10, 2
	beq 12f
	cmpwi r10, 8
	bne 7f
12:	bl struck
	lwz r3, 8(r1)
	li r4, 9
	mr r5, r7
	lwz r6, 0xa4(r1)            # fn_8009FF54's surface sound
	li r7, 200
	li r8, 0
	li r9, 0
	call fn_8010CDCC
	b 7f
11:	cmpwi r10, 2
	beq 2f
	cmpwi r10, 8
	beq 2f
# a fighter on the floor only flinches, as with the base's baton, and one already flying back only loses health
	cmpwi r10, 7
	bne 8f
	lwz r0, 0x9c(r1)            # fn_8009FF54's damage flags
	andi. r0, r0, KNOCKBACK
	beq 8f
	stfs f1, 0x80(r1)
	stfs f2, 0x84(r1)
	mr r3, r7
	call Actor_GetController
	stw r3, 0x88(r1)
	cmpwi r3, 0
	beq 3f
	call Controller_IsDown
	cmpwi r3, 0
	li r9, STUMBLE
	bne 4f
	lwz r3, 0x88(r1)
	call Controller_GetState
	cmpwi r3, KNOCKED
	li r9, 0
	bne 3f
4:	lwz r0, 0x9c(r1)
	xori r0, r0, KNOCKBACK
	or r0, r0, r9
	stw r0, 0x9c(r1)
3:	lfs f1, 0x80(r1)
	lfs f2, 0x84(r1)
	b 8f
2:	bl struck
8:	lmw r3, 8(r1)
	lwz r0, 0x94(r1)
	mtlr r0
	addi r1, r1, 0x90
	lis r12, fn_8009FF54@ha
	addi r12, r12, fn_8009FF54@l
	mtctr r12
	bctr
7:	lmw r3, 8(r1)
	li r3, 0
	lwz r0, 0x94(r1)
	mtlr r0
	addi r1, r1, 0x90
	blr

# fn_8009EE60 (projectile r30 touches the world, with the normal at 8(r31) and the surface's sound at 0x10(r31)), in place of its bl fn_8009FD04.
sh_wall:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	call fn_8009FD04
	lwz r4, 0x24(r30)
	bl shot_of
	cmpwi r9, 0
	beq 9f
	lbz r0, E_MODE(r9)
	cmpwi r0, RICO
	bne 9f
	lwz r0, S_STATE(r11)
	cmpwi r0, DROP
	beq 9f
	clock r9
	lwz r0, S_BOUNCE_MS(r11)
	subf r0, r0, r9
	cmpwi r0, WORLD_GAP
	blt 9f
	stw r9, S_BOUNCE_MS(r11)
	li r0, 0
	stw r0, S_LAST(r11)
	li r0, WORLD
	stw r0, S_CONTACT(r11)
	lwz r0, 0x10(r31)
	stw r0, S_SOUND(r11)
	lwz r9, 8(r31)
	lwz r0, 0(r9)
	stw r0, S_NORMAL(r11)
	lwz r0, 4(r9)
	stw r0, S_NORMAL + 4(r11)
	lwz r0, 8(r9)
	stw r0, S_NORMAL + 8(r11)
	li r0, 0
	stw r0, S_NORMAL + 12(r11)
9:	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	blr

# fn_800A0488 (projectile 0x18(r31) hits a fighter), in place of its bl fn_8009B04C for the thrower r3's motion: the game's own air attack knockback leaves the baton out.
sh_air:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	stw r3, 8(r1)
	lwz r4, 0x18(r31)
	lwz r4, 0x24(r4)
	bl shot_of
	lwz r3, 8(r1)
	cmpwi r9, 0
	beq 1f
	lbz r0, E_MODE(r9)
	cmpwi r0, RICO
	bne 1f
	li r3, 0
	b 9f
1:	call fn_8009B04C
9:	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	blr
	.endif

# r9 = the entry whose away shield has id r4, or 0; r11 its slot. Uses r0, r10, ctr.
shot_of:
	mflr r10
	bl here
	mtlr r10
	addi r11, r11, 4
	li r0, PLAYERS
	mtctr r0
1:	lwz r9, S_ID(r11)
	cmpwi r9, 0
	beq 2f
	cmpw r9, r4
	bne 2f
	lwz r9, S_FLAGS(r11)
	andi. r9, r9, F_AWAY
	beq 2f
	lwz r9, S_ENTRY(r11)
	blr
2:	addi r11, r11, SLOT
	bdnz 1b
	li r9, 0
	blr

# r9 = actor r4's entry or 0, r11 its slot. Uses r0, r10, ctr.
slot_of:
	mflr r10
	bl here
	mtlr r10
	addi r11, r11, 4
	li r0, PLAYERS
	mtctr r0
1:	lwz r9, S_ACTOR(r11)
	cmpw r9, r4
	bne 2f
	lwz r9, S_ENTRY(r11)
	blr
2:	addi r11, r11, SLOT
	bdnz 1b
	li r9, 0
	blr

# Each player's actor and entry, once a frame. A slot whose actor changes forgets its shield.
refresh:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stmw r25, 0x14(r1)
	bl here
	mr r31, r11
	clock r9
	lwz r10, 0(r31)
	cmpw r9, r10
	beq 9f
	stw r9, 0(r31)
	.ifdef RICOCHET
	bgt 1f
# a new match restarts the clock, and its actors may be where the last one's were
	li r0, 0
	.irp i, 0, 1, 2, 3
	stw r0, 4 + SLOT * \i + S_ACTOR(r31)
	.endr
1:
	.endif
	li r30, 0
2:	cmpwi r30, PLAYERS
	bge 9f
	mulli r28, r30, SLOT
	add r28, r28, r31
	addi r28, r28, 4
	li r25, 0
	li r26, 0
	lis r3, 0x8055
	addi r3, r3, 0x2110
	call fn_80434900
	cmpw r30, r3
	bge 5f
	lis r3, 0x8055
	addi r3, r3, 0x2110
	mr r4, r30
	call fn_804317BC
	mr r29, r3
	call fn_8042FF2C
	mr r25, r3
	lwz r27, 4 + SLOT * PLAYERS(r31)
	addi r26, r31, 8 + SLOT * PLAYERS
3:	cmpwi r27, 0
	ble 4f
	addi r3, r29, 4
	addi r4, r26, E_NAME
	call strcmp
	cmpwi r3, 0
	beq 5f
	addi r3, r29, 4
	addi r4, r26, E_ALT
	call strcmp
	cmpwi r3, 0
	beq 5f
	addi r26, r26, ENTRY
	addi r27, r27, -1
	b 3b
4:	li r26, 0
5:	lwz r0, S_ACTOR(r28)
	cmpw r0, r25
	beq 6f
	li r0, 0
	stw r0, S_ID(r28)
	stw r0, S_FLAGS(r28)
	stw r0, S_TICK(r28)
6:	stw r25, S_ACTOR(r28)
	stw r26, S_ENTRY(r28)
	addi r30, r30, 1
	b 2b
9:	lmw r25, 0x14(r1)
	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr

# r11 = `data`. Uses r0.
here:
	mflr r0
	bcl 20, 31, 1f
1:	mflr r11
	mtlr r0
	addi r11, r11, data - 1b
	blr

	.balign 4
data: