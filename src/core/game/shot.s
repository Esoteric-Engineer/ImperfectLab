# Shots from a prop (`added_projectiles.shot`), added by game/dol.ts (shot) like grenade.s.
#   powerpc-eabi-as -mgekko -mregnames -o shot.o shot.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e shot_pick \
#     --defsym strcmp=0x80172654 --defsym fn_80433D20=0x80433D20 --defsym fn_8002FD54=0x8002FD54 -o shot.elf shot.o
#   powerpc-eabi-objcopy -O binary -j .text shot.elf shot.bin
# `data`: {u32 the pick this hook replaced or 0, SLOTS x {controller, u8 pick, launch effect, marker, marker kind, f32 energy},
#   f32 1, u32 count, count x char[32] template whose hits pierce}, written by dol.ts.
	.text
	.globl shot_pick, shot_pierce
	.set MAGIC, 88              # event 0x4E value 89: tuning field 178
	.set RESTORE, 89            # event 0x4E value 90: the move's own pick, marker and energy back
	.set NEXT_PICK, 0
	.set SLOTS, 4
	.set SLOT, 12
	.set NSLOTS, 8
	.set ONE, SLOTS + SLOT * NSLOTS
	.set COUNT, ONE + 4
	.set ENTRIES, COUNT + 4
	.set NAME, 0x20
	.set HEALTH, 0x31c
	.set SHIELD, 0x32c
	.set TEMPLATE_NAME, 0xbc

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

# fn_800E1788's event 0x4E (r4 = value), returning the pick in r3. MAGIC saves the controller's pick, launch effect, marker and energy (+0x409-0x40C, +0x414); RESTORE puts them back.
shot_pick:
	addi r0, r4, -1
	cmpwi r0, MAGIC
	beq 2f
	cmpwi r0, RESTORE
	beq 5f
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
2:	mflr r10
	bl here
	bl slot_of
	cmpwi r9, 0
	bne 3f
	bl free_slot
3:	mtlr r10
	stw r3, 0(r9)
	lbz r0, 0x409(r3)
	stb r0, 4(r9)
	lbz r0, 0x40a(r3)
	stb r0, 5(r9)
	lbz r0, 0x40b(r3)
	stb r0, 6(r9)
	lbz r0, 0x40c(r3)
	stb r0, 7(r9)
	lwz r0, 0x414(r3)
	stw r0, 8(r9)
	li r0, 0
	stw r0, 0x414(r3)
	li r3, MAGIC
	blr
5:	mflr r10
	bl here
	bl slot_of
	mtlr r10
	cmpwi r9, 0
	bne 6f
	lbz r3, 0x409(r3)
	blr
6:	lbz r0, 5(r9)
	stb r0, 0x40a(r3)
	lbz r0, 6(r9)
	stb r0, 0x40b(r3)
	lbz r0, 7(r9)
	stb r0, 0x40c(r3)
	lwz r0, 8(r9)
	stw r0, 0x414(r3)
	li r0, 0
	stw r0, 0(r9)
	lbz r3, 4(r9)
	blr

# r9 = controller r3's slot (r11 = data), or 0.
slot_of:
	addi r9, r11, SLOTS
	li r12, NSLOTS
1:	lwz r0, 0(r9)
	cmpw r0, r3
	beqlr
	addi r9, r9, SLOT
	addic. r12, r12, -1
	bne 1b
	li r9, 0
	blr

# r9 = an empty slot, else the first.
free_slot:
	addi r9, r11, SLOTS
	li r12, NSLOTS
1:	lwz r0, 0(r9)
	cmpwi r0, 0
	beqlr
	addi r9, r9, SLOT
	addic. r12, r12, -1
	bne 1b
	addi r9, r11, SLOTS
	blr

# Replaces fn_8002FD50's first instruction (r3 victim, r4 attacker, f1 damage): a table projectile's hit takes its damage from health, then the shield goes back, no higher than the health left.
shot_pierce:
	stwu r1, -0x80(r1)
	mflr r0
	stw r0, 0x84(r1)
	stmw r28, 0x70(r1)
	lwz r0, 0x88(r1)
	stw r0, 0x8(r1)
	lwz r0, 0x8c(r1)
	stw r0, 0xc(r1)
	lwz r0, 0x90(r1)
	stw r0, 0x10(r1)
	lwz r0, 0x94(r1)
	stw r0, 0x14(r1)
	stw r3, 0x20(r1)
	stw r4, 0x24(r1)
	stw r5, 0x28(r1)
	stw r6, 0x2c(r1)
	stw r7, 0x30(r1)
	stw r8, 0x34(r1)
	stw r9, 0x38(r1)
	stw r10, 0x3c(r1)
	stfs f1, 0x40(r1)
	stfs f2, 0x44(r1)
	li r29, 0
	mr r30, r3
	cmpwi r3, 0
	beq 4f
	lbz r0, 0(r3)
	cmpwi r0, 7
	bne 4f
	cmpwi r4, 0
	beq 4f
	lbz r0, 0(r4)
	cmpwi r0, 4
	bne 4f
	bl here
	mr r31, r11
	lwz r28, COUNT(r31)
	addi r31, r31, ENTRIES
1:	cmpwi r28, 0
	ble 4f
	lwz r3, 0x24(r1)
	addi r3, r3, TEMPLATE_NAME
	mr r4, r31
	call strcmp
	cmpwi r3, 0
	beq 2f
	addi r31, r31, NAME
	addi r28, r28, -1
	b 1b
2:	li r29, 1
	lfs f0, SHIELD(r30)
	stfs f0, 0x48(r1)
	li r0, 0
	stw r0, SHIELD(r30)
	lwz r3, -28184(r13)
	li r4, 3
	li r5, 0
	call fn_80433D20
	bl here
	lfs f0, ONE(r11)
	fadds f1, f1, f0
	lfs f0, 0x40(r1)
	fdivs f0, f0, f1
	stfs f0, 0x40(r1)
4:	lwz r3, 0x20(r1)
	lwz r4, 0x24(r1)
	lwz r5, 0x28(r1)
	lwz r6, 0x2c(r1)
	lwz r7, 0x30(r1)
	lwz r8, 0x34(r1)
	lwz r9, 0x38(r1)
	lwz r10, 0x3c(r1)
	lfs f1, 0x40(r1)
	lfs f2, 0x44(r1)
	bl original
	cmpwi r29, 0
	beq 9f
	lfs f0, HEALTH(r30)
	fsubs f12, f0, f0
	fcmpu cr0, f0, f12
	bge 5f
	fmr f0, f12
5:	lfs f13, 0x48(r1)
	fcmpu cr0, f13, f0
	ble 6f
	fmr f13, f0
6:	stfs f13, SHIELD(r30)
9:	lmw r28, 0x70(r1)
	lwz r0, 0x84(r1)
	mtlr r0
	addi r1, r1, 0x80
	blr

original:
	stwu r1, -0xb0(r1)
	jump fn_8002FD54

# r11 = data
here:
	mflr r12
	bcl 20, 31, 1f
1:	mflr r11
	mtlr r12
	addi r11, r11, data - 1b
	blr

	.balign 4
data: