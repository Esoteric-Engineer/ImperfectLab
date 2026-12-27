# The ranged pickup's stretch (`move_reach.WirePull`), added by game/dol.ts (pull).
# Position-independent like props.s.
#   powerpc-eabi-as -mgekko -mregnames -o pull.o pull.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e pull_pose \
#     --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC --defsym fn_8042FF2C=0x8042FF2C \
#     --defsym strcmp=0x80172654 --defsym fn_800CE0FC=0x800CE0FC --defsym fn_801A5104=0x801A5104 \
#     --defsym fn_800ACD20=0x800ACD20 --defsym fn_80393A60=0x80393A60 -o pull.elf pull.o
#   powerpc-eabi-objcopy -O binary -j .text pull.elf pull.bin
# `data`: {u32 clock ms of the last refresh, u32 the pose call this hook replaced (fn_8019D5E0), PLAYERS x {actor, entry or 0, u32 clock ms of the last offset, u32 1 once the object flies, f32 the hand's offset[3]}, u32 count, count x entry}, written by dol.ts.
# An entry: {char[32] entity name, char[32] alt entity name, u8 forearm bone, u8 hand attachment index, u8 motions (1 WirePull, 2 WirePullFly, and 4 and 8 those that leave the next bone where it is), u8 bone below the forearm that isn't in the hand}.
	.text
	.globl pull_pose
	.set PLAYERS, 4
	.set SLOT, 0x1c
	.set NEXT, 4
	.set SLOTS, 8
	.set S_MS, 8
	.set S_FLIES, 12
	.set S_OFF, 16
	.set COUNT, SLOTS + SLOT * PLAYERS
	.set ENTRIES, COUNT + 4
	.set ENTRY, 0x44
	.set E_BONE, 0x40
	.set E_INDEX, 0x41
	.set E_MOTIONS, 0x42
	.set E_STAY, 0x43
	.set PICKUP, 0x22           # controller state WirePickup
	.set PULL, 0x115            # motions WirePull and WirePullFly
	.set PULL_FLY, 0x116
	.set WIRE, 168              # the wire's tuning field
	.set POS, 0xa8              # an entity's position
	.set FRAME, 0x180
	.set V_HAND, 0x10
	.set MARKS, 0x20            # a byte per node: moves with the forearm
	.set C_ZERO, 0
	.set C_HALF, 4
	.set C_THREEHALF, 8
	.set C_ONE, 0xc
	.set C_EPS, 0x10
	.set C_GRACE, 0x14          # frames past the launch event before an object at rest is given up
	.set C_BACK, 0x18           # meters a ms
	.set C_MAGIC, 0x20

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

# d = 1 / sqrt(x), x > 0, with r31 = consts. Uses f11-f13.
	.macro rsq d, x
	frsqrte \d, \x
	lfs f12, C_HALF(r31)
	lfs f13, C_THREEHALF(r31)
	.rept 3
	fmuls f11, \d, \d
	fmuls f11, f11, \x
	fnmsubs f11, f11, f12, f13
	fmuls \d, \d, f11
	.endr
	.endm

# fn_801A479C, in place of its bl fn_8019D5E0 (r30 = the model, r31 its frame, 0x8(r31) the actor's world matrix at +0x78).
# The hand goes out from event 0x23, reaches the object at the first of 0x24 and 0x05, and stays on it as it flies back.
pull_pose:
	stwu r1, -FRAME(r1)
	mflr r0
	stw r0, FRAME + 4(r1)
	stmw r20, 0x120(r1)
	stfd f28, 0x150(r1)
	stfd f29, 0x158(r1)
	stfd f30, 0x160(r1)
	stfd f31, 0x168(r1)
	lwz r29, 0x8(r31)
	addi r29, r29, -0x78
	mr r28, r30
	bl here
	lwz r12, NEXT(r11)
	mtctr r12
	bctrl
	bl refresh
	bl here
	addi r31, r11, consts - data
	addi r26, r11, SLOTS
	li r0, PLAYERS
	mtctr r0
1:	lwz r0, 0(r26)
	cmpw r0, r29
	beq 2f
	addi r26, r26, SLOT
	bdnz 1b
	b 9f
2:	lwz r27, 4(r26)
	cmpwi r27, 0
	beq 9f
	lbz r0, E_MOTIONS(r27)
	andi. r21, r0, 0xc
	lwz r9, 0(r28)
	lbz r0, 9(r9)
	lbz r10, E_BONE(r27)
	cmplw r0, r10
	ble 9f
	lis r9, 0x8059
	lwz r22, 0x3c2c(r9)

	lwz r25, 0x3dc(r29)
	cmpwi r25, 0
	beq idle
	lbz r0, 8(r25)
	cmpwi r0, PICKUP
	bne idle
	lwz r9, 0x1bc(r29)
	cmpwi r9, 0
	beq idle
	lwz r24, 0xb0(r9)
	cmpwi r24, 0
	beq idle
	lwz r10, 0x48(r24)
	cmpwi r10, 0
	beq idle
	lwz r0, 0x44(r24)
	li r9, 1
	cmpwi r0, PULL
	beq 1f
	li r9, 2
	cmpwi r0, PULL_FLY
	bne idle
1:	lbz r0, E_MOTIONS(r27)
	slwi r11, r9, 2
	and r11, r0, r11
	and. r0, r0, r9
	beq idle
	mr r21, r11

	# f28 the wire's frame, f29 the touch's, f30 the launch's
	lwz r0, 0x3c(r10)
	lwz r9, 0x40(r10)
	cmpwi r0, 0
	beq idle
	mtctr r0
	li r11, 0
1:	lhz r0, 4(r9)
	lfs f0, 0(r9)
	cmpwi r11, 0
	bne 2f
	cmpwi r0, 0x23
	bne 4f
	fmr f28, f0
	li r11, 1
	b 4f
2:	cmpwi r0, 0x05
	beq 3f
	cmpwi r0, 0x24
	bne 4f
	cmpwi r11, 1
	bne 4f
	fmr f29, f0
	li r11, 2
	b 4f
3:	fmr f30, f0
	cmpwi r11, 1
	bne 5f
	fmr f29, f0
	b 5f
4:	addi r9, r9, 12
	bdnz 1b
	b idle
5:	lfs f31, 0x30(r24)
	fcmpo cr0, f31, f28
	blt idle
	mr r3, r25
	call fn_800CE0FC
	mr. r23, r3
	beq idle

	# a launched object is stamped with the clock's ms plus 500 (fn_800D73F0)
	fcmpo cr0, f31, f30
	li r0, 0
	blt 1f
	lwz r0, S_FLIES(r26)
	cmpwi r0, 0
	bne 2f
	lwz r0, 0x2e0(r23)
	subf. r0, r22, r0
	li r0, 1
	bgt 1f
	lfs f0, C_GRACE(r31)
	fadds f0, f0, f30
	fcmpo cr0, f31, f0
	bgt idle
	li r0, 0
1:	stw r0, S_FLIES(r26)
2:
	mr r3, r28
	li r4, 0x15
	lbz r5, E_INDEX(r27)
	addi r6, r1, V_HAND
	li r7, 0
	call fn_801A5104
	cmpwi r3, 0
	beq apply

	lfs f1, POS(r23)
	lfs f0, V_HAND(r1)
	fsubs f1, f1, f0
	lfs f2, POS + 4(r23)
	lfs f0, V_HAND + 4(r1)
	fsubs f2, f2, f0
	lfs f3, POS + 8(r23)
	lfs f0, V_HAND + 8(r1)
	fsubs f3, f3, f0
	fmuls f4, f1, f1
	fmadds f4, f2, f2, f4
	fmadds f4, f3, f3, f4
	lfs f5, C_ZERO(r31)
	lfs f0, C_EPS(r31)
	fcmpo cr0, f4, f0
	ble 4f
	rsq f6, f4
	# the hand stops at the object's side: half its box's shortest edge (+0x50 to +0x60), at most a meter
	lfs f7, C_ONE(r31)
	fadds f7, f7, f7
	li r9, 3
	mtctr r9
	addi r9, r23, 0x50
1:	lfs f8, 0x10(r9)
	lfs f0, 0(r9)
	fsubs f8, f8, f0
	fcmpo cr0, f8, f7
	bge 2f
	fmr f7, f8
2:	addi r9, r9, 4
	bdnz 1b
	fcmpo cr0, f7, f5
	bge 1f
	fmr f7, f5
1:	lfs f0, C_HALF(r31)
	fmuls f7, f7, f0
	lfs f8, C_ONE(r31)
	fnmsubs f5, f7, f6, f8
	lfs f0, C_ZERO(r31)
	fcmpo cr0, f5, f0
	bgt 3f
	fmr f5, f0
3:	fcmpo cr0, f31, f29
	bge 4f
	fsubs f9, f31, f28
	fsubs f10, f29, f28
	fdivs f9, f9, f10
	fmuls f5, f5, f9
4:	fmuls f1, f1, f5
	fmuls f2, f2, f5
	fmuls f3, f3, f5
	stfs f1, S_OFF(r26)
	stfs f2, S_OFF + 4(r26)
	stfs f3, S_OFF + 8(r26)
	stw r22, S_MS(r26)

	# the wire's end goes with the object, through the effect's slot 28 as in fn_800D73F0
	mr r3, r29
	li r4, WIRE
	call fn_800ACD20
	mr. r4, r3
	beq apply
	mr r3, r29
	li r5, 0
	call fn_80393A60
	cmpwi r3, 0
	beq apply
	lwz r11, 0xc8(r3)
	lha r0, 0xe8(r11)
	add r3, r3, r0
	addi r4, r23, POS
	li r5, 0
	lwz r12, 0xec(r11)
	mtctr r12
	bctrl
	b apply

idle:
	lwz r9, S_MS(r26)
	stw r22, S_MS(r26)
	subf r9, r9, r22
	li r0, 0
	stw r0, S_FLIES(r26)
	cmplwi r9, 1000
	ble 1f
	li r9, 1000
1:	lfs f1, S_OFF(r26)
	lfs f2, S_OFF + 4(r26)
	lfs f3, S_OFF + 8(r26)
	fmuls f4, f1, f1
	fmadds f4, f2, f2, f4
	fmadds f4, f3, f3, f4
	lfs f5, C_ZERO(r31)
	lfs f0, C_EPS(r31)
	fcmpo cr0, f4, f0
	ble 2f
	rsq f6, f4
	lis r0, 0x4330
	stw r0, V_HAND(r1)
	stw r9, V_HAND + 4(r1)
	lfd f7, V_HAND(r1)
	lfd f0, C_MAGIC(r31)
	fsub f7, f7, f0
	frsp f7, f7
	lfs f0, C_BACK(r31)
	fmuls f7, f7, f0
	lfs f8, C_ONE(r31)
	fnmsubs f7, f7, f6, f8
	fcmpo cr0, f7, f5
	ble 2f
	fmr f5, f7
2:	fmuls f1, f1, f5
	fmuls f2, f2, f5
	fmuls f3, f3, f5
	stfs f1, S_OFF(r26)
	stfs f2, S_OFF + 4(r26)
	stfs f3, S_OFF + 8(r26)

# Offsets the forearm's subtree: skin matrix translations (+0x64) and node positions (+0xa8).
apply:
	lfs f1, S_OFF(r26)
	lfs f2, S_OFF + 4(r26)
	lfs f3, S_OFF + 8(r26)
	lfs f0, C_ZERO(r31)
	fcmpu cr0, f1, f0
	bne 1f
	fcmpu cr0, f2, f0
	bne 1f
	fcmpu cr0, f3, f0
	beq 9f
1:	lwz r9, 0(r28)
	lbz r0, 9(r9)
	mtctr r0
	lwz r9, 0x80(r9)
	lwz r10, 0x64(r28)
	lwz r11, 0xa8(r28)
	lbz r6, E_BONE(r27)
	li r12, -1
	cmpwi r21, 0
	beq 1f
	lbz r12, E_STAY(r27)
1:	addi r7, r1, MARKS
	li r8, 0
2:	li r5, 1
	cmpw r8, r6
	beq 3f
	li r5, 0
	cmpw r8, r12
	beq 3f
	lbz r4, 0x20(r9)
	extsb. r4, r4
	blt 3f
	lbzx r5, r7, r4
3:	stbx r5, r7, r8
	cmpwi r5, 0
	beq 4f
	lfs f0, 0x30(r10)
	fadds f0, f0, f1
	stfs f0, 0x30(r10)
	lfs f0, 0x34(r10)
	fadds f0, f0, f2
	stfs f0, 0x34(r10)
	lfs f0, 0x38(r10)
	fadds f0, f0, f3
	stfs f0, 0x38(r10)
	lfs f0, 0(r11)
	fadds f0, f0, f1
	stfs f0, 0(r11)
	lfs f0, 4(r11)
	fadds f0, f0, f2
	stfs f0, 4(r11)
	lfs f0, 8(r11)
	fadds f0, f0, f3
	stfs f0, 8(r11)
4:	addi r9, r9, 0x30
	addi r10, r10, 0x40
	addi r11, r11, 0x10
	addi r8, r8, 1
	bdnz 2b

9:	lfd f28, 0x150(r1)
	lfd f29, 0x158(r1)
	lfd f30, 0x160(r1)
	lfd f31, 0x168(r1)
	lmw r20, 0x120(r1)
	lwz r0, FRAME + 4(r1)
	mtlr r0
	addi r1, r1, FRAME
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

	.balign 8
consts:
	.float 0, 0.5, 1.5, 1, 0.0001, 2, 0.036, 0
	.long 0x43300000, 0
data: