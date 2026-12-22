# Grenades (`grenade`), in a text section of its own after the game's, as game/dol.ts (grenade) adds it.
# Position-independent like props.s: game functions are called through ctr and `data` is found from the pc.
#   powerpc-eabi-as -mgekko -mregnames -o grenade.o grenade.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e grenade_pose \
#     --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC --defsym fn_8042FF2C=0x8042FF2C \
#     --defsym strcmp=0x80172654 --defsym fn_8009F51C=0x8009F51C --defsym fn_8009F010=0x8009F010 \
#     --defsym fn_800AE398=0x800AE398 --defsym fn_800AD0DC=0x800AD0DC -o grenade.elf grenade.o
#   powerpc-eabi-objcopy -O binary -j .text grenade.elf grenade.bin
# `data`: {u32 clock ms of the last refresh, u32 the pose call this hook replaced, u32 the pick this hook replaced or 0,
#   PLAYERS x {actor, entry or 0, motion playing, clock ms it started, f32 its time last frame}, FUSES x {projectile, its id, clock ms first seen},
#   u32 count, count x entry}, written by dol.ts.
# An entry: {char[32] entity name, char[32] alt entity name, char[32] explosion template, u8 bone, u8 nodes a model needs,
#   u8 throws, pad, u32 fuse ms, THROWS x {u16 motion, u16 ms into it the grenade leaves the hand}}.
	.text
	.globl grenade_pose, grenade_tick, grenade_pick, grenade_hit, grenade_spawn
	.set PLAYERS, 4
	.set SLOT, 20
	.set S_MOTION, 8
	.set S_START, 12
	.set S_TIME, 16
	.set NEXT_POSE, 4
	.set NEXT_PICK, 8
	.set SLOTS, 12
	.set FUSES, SLOTS + SLOT * PLAYERS
	.set FUSE, 12
	.set FUSE_SLOTS, 8
	.set COUNT, FUSES + FUSE * FUSE_SLOTS
	.set ENTRIES, COUNT + 4
	.set ENTRY, 0x88
	.set E_EXPLOSION, 0x40
	.set E_BONE, 0x60
	.set E_NODES, 0x61
	.set E_THROWS, 0x62
	.set E_FUSE, 0x64
	.set THROWS, 0x68
	.set STALE, 15000
	.set MAGIC, 87              # event 0x4E value 88: tuning field 177
	.set CLOCK_HI, 0x8059
	.set CLOCK_LO, 0x3c2c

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
# The replaced pose runs first; outside a throw, or past its launch, the grenade bone's skin matrix shrinks to its position.
grenade_pose:
	stwu r1, -0x40(r1)
	mflr r0
	stw r0, 0x44(r1)
	stmw r24, 0x10(r1)
	lwz r29, 0x8(r31)
	mr r28, r30
	bl here
	lwz r12, NEXT_POSE(r11)
	mtctr r12
	bctrl
	bl refresh
	addi r4, r29, -0x78
	bl slot_of
	mr. r27, r9
	beq 9f
	lwz r26, 4(r27)
	cmpwi r26, 0
	beq 9f
	lwz r9, 0(r28)
	lbz r0, 9(r9)
	lbz r10, E_NODES(r26)
	cmplw r0, r10
	blt 9f
	addi r3, r29, -0x78
	bl motion_raw
	mr r24, r3
	li r0, 0
	stw r0, 8(r1)
	lfs f0, 8(r1)
	cmpwi r24, 0
	beq 0f
	lwz r9, 0x1bc - 0x78(r29)
	lwz r9, 0xb0(r9)
	lfs f0, 0x30(r9)
0:	lis r9, CLOCK_HI
	lwz r25, CLOCK_LO(r9)
	lfs f1, S_TIME(r27)
	stfs f0, S_TIME(r27)
	lwz r0, S_MOTION(r27)
	cmpw r0, r24
	bne 5f
	fcmpo cr0, f0, f1
	bge 1f
5:	stw r24, S_MOTION(r27)
	stw r25, S_START(r27)
1:	lwz r0, S_START(r27)
	subf r25, r0, r25
	addi r9, r26, THROWS
	lbz r10, E_THROWS(r26)
2:	cmpwi r10, 0
	ble 3f
	lhz r0, 0(r9)
	cmpw r0, r24
	bne 4f
	lhz r0, 2(r9)
	cmplw r25, r0
	blt 9f
	b 3f
4:	addi r9, r9, 4
	addi r10, r10, -1
	b 2b
3:	lbz r0, E_BONE(r26)
	lwz r3, 0x64(r28)
	slwi r9, r0, 6
	add r3, r3, r9
	lwz r4, 0xa8(r28)
	slwi r9, r0, 4
	add r4, r4, r9
	li r0, 0
	stw r0, 0(r3)
	stw r0, 4(r3)
	stw r0, 8(r3)
	stw r0, 0x10(r3)
	stw r0, 0x14(r3)
	stw r0, 0x18(r3)
	stw r0, 0x20(r3)
	stw r0, 0x24(r3)
	stw r0, 0x28(r3)
	lwz r0, 0(r4)
	stw r0, 0x30(r3)
	lwz r0, 4(r4)
	stw r0, 0x34(r3)
	lwz r0, 8(r4)
	stw r0, 0x38(r3)
9:	lmw r24, 0x10(r1)
	lwz r0, 0x44(r1)
	mtlr r0
	addi r1, r1, 0x40
	blr

# fn_80074954, in place of its bl fn_8009F51C (r3 = a projectile, once a frame): counts a grenade's fuse, as the game's timer never fires for a body.
grenade_tick:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stmw r25, 0x10(r1)
	mr r31, r3
	bl here
	mr r30, r11
	lwz r0, 0x2c(r31)
	andis. r0, r0, 0x0100
	bne 8f
	lwz r0, 0x290(r31)
	andis. r0, r0, 0x0040
	bne 8f
	lwz r29, COUNT(r30)
	addi r28, r30, ENTRIES
1:	cmpwi r29, 0
	ble 8f
	addi r3, r31, 0x2b0
	addi r4, r28, E_EXPLOSION
	call strcmp
	cmpwi r3, 0
	beq 2f
	addi r28, r28, ENTRY
	addi r29, r29, -1
	b 1b
2:	lwz r27, 0x24(r31)
	lis r9, CLOCK_HI
	lwz r26, CLOCK_LO(r9)
	addi r9, r30, FUSES
	li r25, 0
	li r0, FUSE_SLOTS
	mtctr r0
3:	lwz r0, 0(r9)
	cmpw r0, r31
	bne 4f
	lwz r0, 4(r9)
	cmpw r0, r27
	beq 6f
4:	cmpwi r25, 0
	bne 5f
	lwz r0, 0(r9)
	cmpwi r0, 0
	beq 7f
	lwz r0, 8(r9)
	subf r0, r0, r26
	cmplwi r0, STALE
	blt 5f
7:	mr r25, r9
5:	addi r9, r9, FUSE
	bdnz 3b
	cmpwi r25, 0
	beq 8f
	stw r31, 0(r25)
	stw r27, 4(r25)
	stw r26, 8(r25)
	b 8f
6:	lwz r0, 8(r9)
	subf r0, r0, r26
	lwz r10, E_FUSE(r28)
	cmplw r0, r10
	blt 8f
	li r0, 0
	stw r0, 0(r9)
	mr r3, r31
	li r4, 0
	call fn_8009F010
	mr r3, r31
	li r4, 0
	li r5, 0
	call fn_800AE398
	b 9f
8:	mr r3, r31
	call fn_8009F51C
9:	lmw r25, 0x10(r1)
	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	blr

# fn_800E1788's event 0x4E (r3 = controller, r4 = value), as r3 = the projectile pick (+0x409): MAGIC picks the grenade.
grenade_pick:
	addi r0, r4, -1
	cmpwi r0, MAGIC
	beq 2f
	mflr r10
	bl here
	mtlr r10
	lwz r12, NEXT_PICK(r11)
	cmpwi r12, 0
	beq 1f
	mtctr r12
	bctr
1:	addi r0, r4, -1
	li r3, 0
	cmpwi r0, 0
	bltlr
	li r3, 3
	cmpwi r0, 3
	bgtlr
	mr r3, r0
	blr
2:	li r3, MAGIC
	blr

# r3 = a projectile; returns r3 = the entry whose explosion it has, or 0.
grenade_match:
	stwu r1, -0x20(r1)
	mflr r0
	stw r0, 0x24(r1)
	stmw r28, 0x10(r1)
	mr r31, r3
	bl here
	mr r30, r11
	lwz r29, COUNT(r30)
	addi r28, r30, ENTRIES
1:	cmpwi r29, 0
	ble 8f
	addi r3, r31, 0x2b0
	addi r4, r28, E_EXPLOSION
	call strcmp
	cmpwi r3, 0
	beq 9f
	addi r28, r28, ENTRY
	addi r29, r29, -1
	b 1b
8:	li r28, 0
9:	mr r3, r28
	lmw r28, 0x10(r1)
	lwz r0, 0x24(r1)
	mtlr r0
	addi r1, r1, 0x20
	blr

# fn_8009FF54's two bl fn_800A0E04 (r3 = the projectile that hit): a grenade explodes on whatever it hits, as flag 4 would.
# Flag 4 would also set it off on the floor (fn_8009EE60).
grenade_hit:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	stw r31, 0xc(r1)
	lwz r31, 0x290(r3)
	rlwinm r31, r31, 0, 29, 29
	bl grenade_match
	or r3, r3, r31
	lwz r31, 0xc(r1)
	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	blr

# fn_8009F010's bl fn_800AD0DC (r30 = the projectile, r6 = its matrix): a grenade's blast stands upright.
grenade_spawn:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stw r3, 0x10(r1)
	stw r4, 0x14(r1)
	stw r5, 0x18(r1)
	stw r6, 0x1c(r1)
	stw r7, 0x20(r1)
	mr r3, r30
	bl grenade_match
	cmpwi r3, 0
	lwz r3, 0x10(r1)
	lwz r4, 0x14(r1)
	lwz r5, 0x18(r1)
	lwz r6, 0x1c(r1)
	lwz r7, 0x20(r1)
	beq 1f
	li r0, 0
	stw r0, 0x4(r6)
	stw r0, 0x8(r6)
	stw r0, 0xc(r6)
	stw r0, 0x10(r6)
	stw r0, 0x18(r6)
	stw r0, 0x1c(r6)
	stw r0, 0x20(r6)
	stw r0, 0x24(r6)
	stw r0, 0x2c(r6)
	lis r0, 0x3f80
	stw r0, 0x0(r6)
	stw r0, 0x14(r6)
	stw r0, 0x28(r6)
1:	lwz r0, 0x34(r1)
	mtlr r0
	addi r1, r1, 0x30
	jump fn_800AD0DC

# fn_8009B04C (actor r3's playing motion, 0 for none) past its first instruction, which gun.s may have taken.
motion_raw:
	stwu r1, -0x10(r1)
	jump 0x8009B050

# r9 = the slot of actor r4, or 0. Uses r0, r10, r11, ctr.
slot_of:
	mflr r10
	bl here
	mtlr r10
	addi r11, r11, SLOTS
	li r0, PLAYERS
	mtctr r0
1:	lwz r9, 0(r11)
	cmpw r9, r4
	bne 2f
	mr r9, r11
	blr
2:	addi r11, r11, SLOT
	bdnz 1b
	li r9, 0
	blr

# Each player's actor and entry, once a frame. A slot whose actor changes forgets its motion.
refresh:
	stwu r1, -0x30(r1)
	mflr r0
	stw r0, 0x34(r1)
	stmw r25, 0x14(r1)
	bl here
	mr r31, r11
	lis r9, CLOCK_HI
	lwz r0, CLOCK_LO(r9)
	lwz r9, 0(r31)
	cmpw r0, r9
	beq 9f
	stw r0, 0(r31)
	li r30, 0
2:	cmpwi r30, PLAYERS
	bge 9f
	mulli r28, r30, SLOT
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
5:	lwz r0, SLOTS(r28)
	cmpw r0, r25
	beq 6f
	li r0, -1
	stw r0, SLOTS + S_MOTION(r28)
6:	stw r25, SLOTS(r28)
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