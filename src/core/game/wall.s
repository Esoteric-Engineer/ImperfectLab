# Wall rules (`gameplay.wall_run_up`, `gameplay.wall_dive_range`), added by game/dol.ts (walls) like shot.s.
#   powerpc-eabi-as -mgekko -mregnames -o wall.o wall.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e wr_pick \
#     --defsym Controller_FindRunWall=0x800D14F0 --defsym Entity_GetActor=0x800CC5E0 --defsym strcmp=0x80172654 \
#     --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC --defsym fn_8042FF2C=0x8042FF2C \
#     --defsym fn_800B16D8=0x800B16D8 --defsym fn_800B1724=0x800B1724 --defsym fn_800B1750=0x800B1750 \
#     --defsym fn_8005A828=0x8005A828 --defsym Vector_Copy=0x8042DC84 --defsym Vector_AddScaledTo=0x8042FE08 -o wall.elf wall.o
#   powerpc-eabi-objcopy -O binary -j .text wall.elf wall.bin
# `data`: {f32 40, f32 -0.5, f32 0.25, u32 count, count x {char[32] entity name, char[32] alt entity name, f32 range}}, written by dol.ts.
	.text
	.globl wr_pick, wd_aim
	.set NO_UP, 0x0004          # andis. mask of ability 0x40000 (+0x308)
	.set ABILITY, 0x308
	.set POWER_DIVE, 0x45       # SuperWallAttackStart
	.set AIM, 0x430             # the wall attack's aim (controller)
	.set FAR, 0
	.set BELOW, 4
	.set NEAR2, 8
	.set COUNT, 12
	.set ENTRIES, 16
	.set RANGE, 0x40
	.set ENTRY, 0x44

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

# Replaces the bl Controller_FindRunWall of a wall run start: 2 (up) becomes 0 for an actor with NO_UP.
wr_pick:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	stw r31, 0xc(r1)
	mr r31, r3
	call Controller_FindRunWall
	cmpwi r3, 2
	bne 9f
	mr r3, r31
	call Entity_GetActor
	cmpwi r3, 0
	li r0, 0
	beq 1f
	lwz r0, ABILITY(r3)
1:	andis. r0, r0, NO_UP
	li r3, 2
	beq 9f
	li r3, 0
9:	lwz r31, 0xc(r1)
	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	blr

# At fn_800E339C 0x800E3660 (lwz r9,0x3ac(r26)): a table character's power dive homes only on a target in range and more than BELOW under it.
wd_aim:
	stwu r1, -0x60(r1)
	mflr r0
	stw r0, 0x64(r1)
	stmw r27, 0x4c(r1)
	lwz r0, 56(r31)
	cmpwi r0, POWER_DIVE
	bne 9f
	mr r3, r26
	call Entity_GetActor
	mr. r30, r3
	beq 9f
	lis r3, 0x8055
	addi r3, r3, 0x2110
	call fn_80434900
	mr r29, r3
	li r28, 0
1:	cmpw r28, r29
	bge 9f
	lis r3, 0x8055
	addi r3, r3, 0x2110
	mr r4, r28
	call fn_804317BC
	mr r27, r3
	call fn_8042FF2C
	cmpw r3, r30
	beq 2f
	addi r28, r28, 1
	b 1b
2:	bl here
	lwz r28, COUNT(r11)
	addi r29, r11, ENTRIES
3:	cmpwi r28, 0
	ble 9f
	addi r3, r27, 4
	mr r4, r29
	call strcmp
	cmpwi r3, 0
	beq 4f
	addi r3, r27, 4
	addi r4, r29, 0x20
	call strcmp
	cmpwi r3, 0
	beq 4f
	addi r29, r29, ENTRY
	addi r28, r28, -1
	b 3b
4:	lfs f0, RANGE(r29)
	fmuls f0, f0, f0
	stfs f0, 0x8(r1)
	lwz r3, 8(r31)
	cmpwi r3, 0
	beq 6f
	addi r4, r1, 0x10
	call fn_800B16D8
	mr r3, r30
	call fn_800B1724
	lfs f1, 0x10(r1)
	lfs f0, 0(r3)
	fsubs f1, f1, f0
	lfs f2, 0x14(r1)
	lfs f0, 4(r3)
	fsubs f2, f2, f0
	lfs f3, 0x18(r1)
	lfs f0, 8(r3)
	fsubs f3, f3, f0
	bl here
	lfs f0, BELOW(r11)
	fcmpu cr0, f3, f0
	bge 6f
	fmuls f1, f1, f1
	fmadds f1, f2, f2, f1
	lfs f0, NEAR2(r11)
	fcmpu cr0, f1, f0
	ble 6f
	lfs f0, 0x8(r1)
	fcmpu cr0, f1, f0
	bgt 6f
	mr r3, r30
	addi r4, r1, 0x10
	call fn_8005A828
	addi r3, r26, AIM
	addi r4, r1, 0x10
	call Vector_Copy
	b 9f
6:	mr r3, r30
	call fn_800B1724
	mr r4, r3
	addi r3, r26, AIM
	call Vector_Copy
	bl here
	lfs f1, FAR(r11)
	lfs f0, AIM + 8(r26)
	fsubs f0, f0, f1
	stfs f0, AIM + 8(r26)
	mr r3, r30
	call fn_800B1750
	mr r4, r3
	addi r3, r26, AIM
	bl here
	lfs f1, FAR(r11)
	call Vector_AddScaledTo
9:	lmw r27, 0x4c(r1)
	lwz r0, 0x64(r1)
	mtlr r0
	addi r1, r1, 0x60
	lwz r9, 0x3ac(r26)
	blr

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