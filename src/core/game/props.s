# Held props (`props`), in a text section of its own after the game's, as game/dol.ts (props) adds it.
# Position-independent like gun.s: game functions are called through ctr and `data` is found from the pc.
#   powerpc-eabi-as -mgekko -mregnames -o props.o props.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e props_pose \
#     --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC --defsym fn_8042FF2C=0x8042FF2C \
#     --defsym strcmp=0x80172654 -o props.elf props.o
#   powerpc-eabi-objcopy -O binary -j .text props.elf props.bin
# `data`: {u32 clock ms of the last refresh, u32 the pose call this hook replaced (fn_8019D5E0, pull.s's pull_pose or gun.s's gun_pose),
#   PLAYERS x {actor, entry or 0}, u32 count, count x entry}, written by dol.ts.
# An entry: {char[32] entity name, char[32] alt entity name, u8 nodes a model needs, u8 props, u8 lines, pad,
#   PROPS x {u8 bone, hand, holster anchor, pad, f32 bind position[3], f32 holster K[4][3]},
#   LINES x {u16 motion, u8 prop, u8 grip or 0xff}, GRIPS x f32 K[4][3], GRIPS x u8 hand or 0xff (the prop's)}.
# A prop's skin matrix is its holster K times the anchor's, or a grip K times the hand's.
	.text
	.globl props_pose
	.set PLAYERS, 4
	.set SLOT, 8
	.set NEXT, 4
	.set SLOTS, 8
	.set COUNT, SLOTS + SLOT * PLAYERS
	.set ENTRIES, COUNT + 4
	.set ENTRY, 0x350
	.set E_NODES, 0x40
	.set E_PROPS, 0x41
	.set E_LINES, 0x42
	.set PROPS, 0x44
	.set PROP, 0x40
	.set P_BIND, 4
	.set P_K, 0x10
	.set LINES, 0x144
	.set GRIPS, 0x1c4
	.set GRIP, 0x30
	.set GRIP_HANDS, 0x344

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

	.macro jump to
	lis r12, \to@ha
	addi r12, r12, \to@l
	mtctr r12
	bctr
	.endm

# fn_801A479C, in place of its bl fn_8019D5E0 (r30 = the model, r31 its frame, 0x8(r31) the actor's world matrix at +0x78).
# The replaced pose runs first, then each prop takes the hand's skin matrix during a move that holds it, or its holster's.
props_pose:
	stwu r1, -0x50(r1)
	mflr r0
	stw r0, 0x54(r1)
	stmw r20, 0x10(r1)
	lwz r29, 0x8(r31)
	mr r28, r30
	bl here
	lwz r12, NEXT(r11)
	mtctr r12
	bctrl
	bl refresh
	addi r4, r29, -0x78
	bl props_of
	mr. r27, r9
	beq 9f
	lwz r9, 0(r28)
	lbz r0, 9(r9)
	lbz r10, E_NODES(r27)
	cmplw r0, r10
	blt 9f
	lwz r26, 0x64(r28)
	addi r3, r29, -0x78
	bl motion_raw
	mr r24, r3
	li r23, 0
1:	lbz r0, E_PROPS(r27)
	cmpw r23, r0
	bge 9f
	slwi r22, r23, 6
	addi r22, r22, PROPS
	add r22, r22, r27
	li r20, 0
	li r21, 0xff
	addi r9, r27, LINES
	lbz r10, E_LINES(r27)
2:	cmpwi r10, 0
	ble 3f
	lhz r0, 0(r9)
	cmpw r0, r24
	bne 4f
	lbz r0, 2(r9)
	cmpw r0, r23
	bne 4f
	li r20, 1
	lbz r21, 3(r9)
	b 3f
4:	addi r9, r9, 4
	addi r10, r10, -1
	b 2b
3:	lbz r3, 0(r22)
	slwi r3, r3, 6
	add r3, r26, r3
	cmpwi r20, 0
	beq 5f
	lbz r5, 1(r22)
	cmplwi r21, 0xff
	beq 10f
	addi r9, r21, GRIP_HANDS
	lbzx r0, r27, r9
	cmplwi r0, 0xff
	beq 10f
	mr r5, r0
10:	slwi r5, r5, 6
	add r5, r26, r5
	cmplwi r21, 0xff
	beq 6f
	mulli r4, r21, GRIP
	addi r4, r4, GRIPS
	add r4, r4, r27
	bl holstered
	b 7f
6:	li r0, 16
	mtctr r0
	addi r9, r5, -4
	addi r10, r3, -4
8:	lwzu r0, 4(r9)
	stwu r0, 4(r10)
	bdnz 8b
	b 7f
5:	addi r4, r22, P_K
	lbz r5, 2(r22)
	slwi r5, r5, 6
	add r5, r26, r5
	bl holstered
7:	lbz r0, 0(r22)
	lwz r3, 0xa8(r28)
	slwi r9, r0, 4
	add r3, r3, r9
	slwi r5, r0, 6
	add r5, r26, r5
	addi r4, r22, P_BIND
	bl placed
	addi r23, r23, 1
	b 1b
9:	lmw r20, 0x10(r1)
	lwz r0, 0x54(r1)
	mtlr r0
	addi r1, r1, 0x50
	blr

# Skin matrix r3 = K r4 (4x3) times skin matrix r5. Uses r0, r9-r11, ctr, f0-f6.
holstered:
	mr r9, r5
	mr r10, r4
	mr r11, r3
	li r0, 4
	mtctr r0
5:	lfs f1, 0(r10)
	lfs f2, 4(r10)
	lfs f3, 8(r10)
	lfs f0, 0(r9)
	fmuls f4, f1, f0
	lfs f0, 0x10(r9)
	fmadds f4, f2, f0, f4
	lfs f0, 0x20(r9)
	fmadds f4, f3, f0, f4
	lfs f0, 4(r9)
	fmuls f5, f1, f0
	lfs f0, 0x14(r9)
	fmadds f5, f2, f0, f5
	lfs f0, 0x24(r9)
	fmadds f5, f3, f0, f5
	lfs f0, 8(r9)
	fmuls f6, f1, f0
	lfs f0, 0x18(r9)
	fmadds f6, f2, f0, f6
	lfs f0, 0x28(r9)
	fmadds f6, f3, f0, f6
	bdz 6f
	stfs f4, 0(r11)
	stfs f5, 4(r11)
	stfs f6, 8(r11)
	addi r10, r10, 12
	addi r11, r11, 0x10
	b 5b
6:	lfs f0, 0x30(r9)
	fadds f4, f4, f0
	lfs f0, 0x34(r9)
	fadds f5, f5, f0
	lfs f0, 0x38(r9)
	fadds f6, f6, f0
	stfs f4, 0(r11)
	stfs f5, 4(r11)
	stfs f6, 8(r11)
	blr

# Bone position r3 = bind position r4 times skin matrix r5, with its translation. Uses r0, r10, r11, f0-f4.
placed:
	lfs f1, 0(r4)
	lfs f2, 4(r4)
	lfs f3, 8(r4)
	li r10, 0
1:	lfsx f0, r5, r10
	fmuls f4, f1, f0
	addi r11, r10, 0x10
	lfsx f0, r5, r11
	fmadds f4, f2, f0, f4
	addi r11, r10, 0x20
	lfsx f0, r5, r11
	fmadds f4, f3, f0, f4
	addi r11, r10, 0x30
	lfsx f0, r5, r11
	fadds f4, f4, f0
	stfsx f4, r3, r10
	addi r10, r10, 4
	cmpwi r10, 12
	blt 1b
	blr

# fn_8009B04C (actor r3's playing motion, 0 for none) past its first instruction, which gun.s may have taken.
motion_raw:
	stwu r1, -0x10(r1)
	jump 0x8009B050

# r9 = the entry of actor r4, or 0. Uses r0, r10, r11, ctr.
props_of:
	mflr r10
	bl here
	mtlr r10
	addi r11, r11, SLOTS
	li r0, PLAYERS
	mtctr r0
1:	lwz r9, 0(r11)
	cmpw r9, r4
	bne 2f
	lwz r9, 4(r11)
	blr
2:	addi r11, r11, SLOT
	bdnz 1b
	li r9, 0
	blr

# Each player's actor and entry, once a frame.
refresh:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stmw r25, 0x14(r1)
	bl here
	mr r31, r11
	lis r9, 0x8059
	lwz r0, 0x3c2c(r9)
	lwz r9, 0(r31)
	cmpw r0, r9
	beq 9f
	stw r0, 0(r31)
	li r30, 0
2:	cmpwi r30, PLAYERS
	bge 9f
	slwi r28, r30, 3
	add r28, r28, r31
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
	lwz r27, COUNT(r31)
	addi r26, r31, ENTRIES
3:	cmpwi r27, 0
	ble 4f
	addi r3, r29, 4
	mr r4, r26
	call strcmp
	cmpwi r3, 0
	beq 5f
	addi r3, r29, 4
	addi r4, r26, 0x20
	call strcmp
	cmpwi r3, 0
	beq 5f
	addi r26, r26, ENTRY
	addi r27, r27, -1
	b 3b
4:	li r26, 0
5:	stw r25, SLOTS(r28)
	stw r26, SLOTS + 4(r28)
	addi r30, r30, 1
	b 2b
9:	lmw r25, 0x14(r1)
	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr

here:
	mflr r0
	bcl 20, 31, 1f
1:	mflr r11
	mtlr r0
	addi r11, r11, data - 1b
	blr

	.balign 4
data: