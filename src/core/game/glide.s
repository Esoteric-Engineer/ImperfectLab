# Gliding (`gameplay.glide`): flight that can't climb, for actors with ability bit 0x80000 (+0x308). game/dol.ts, moveHooks, places the hooks.
#   powerpc-eabi-as -mgekko -mregnames -o glide.o glide.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e gl_ground --defsym Entity_GetActor=0x800CC5E0 --defsym fn_80067050=0x80067050 --defsym lbl_8048D194=0x8048D194 --defsym fn_8009B04C=0x8009B04C --defsym fn_800BE638=0x800BE638 --defsym fn_800CC1D4=0x800CC1D4 --defsym fn_800B1884=0x800B1884 --defsym fn_800B1750=0x800B1750 --defsym fn_80065CB0=0x80065CB0 --defsym lbl_8048D178=0x8048D178 -o glide.elf glide.o
#   powerpc-eabi-objcopy -O binary -j .text glide.elf glide.bin
# Each hook is a bl in place of one instruction, which it runs itself.
	.text
	.globl gl_ground, gl_climb, gl_level, gl_speed, gl_land, gl_gate, gl_super
	.set GLIDE_MB, 12

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

	.macro enter
	stwu r1, -0x10(r1)
	mflr r12
	stw r12, 0x14(r1)
	.endm

	.macro leave
	lwz r12, 0x14(r1)
	mtlr r12
	addi r1, r1, 0x10
	.endm

# fn_800C0F48 0x800C16F8, li r0,1: the ground's Fly flag. A glider takes off only from the air.
gl_ground:
	enter
	lwz r3, 0xc8(r31)
	bl glider
	li r0, 1
	beq 1f
	li r0, 0
1:	leave
	blr

# fn_800D3398 0x800D3508, lwz r0,0x4c(r31): Fly Up held. Never for a glider, so no climb and no field 158 cost.
gl_climb:
	enter
	mr r3, r23
	bl glider
	li r0, 0
	bne 1f
	lwz r0, 0x4c(r31)
1:	leave
	blr

# fn_800D3398 0x800D3608, mr r3,r23: where the up/down level is chosen. A glider's is 0 (sink at field 40), never the ground band's.
gl_level:
	enter
	mr r3, r23
	bl glider
	beq 1f
	li r0, 0
	stw r0, 0x18(r31)
	stw r0, 0x44(r31)
1:	leave
	mr r3, r23
	blr

# fn_800D3398 0x800D3810, lfs f1,0xdc(r23): the up/down speed (r20 actor). A glider's carries no climb in. Keeps f0.
gl_speed:
	lfs f1, 0xdc(r23)
	lwz r12, 0x308(r20)
	rlwinm. r12, r12, 0, GLIDE_MB, GLIDE_MB
	beqlr
	fsubs f2, f1, f1
	fcmpu cr0, f1, f2
	blelr
	fmr f1, f2
	blr

# fn_800D3DC0 0x800D4798, lwz r0,0xc(r31): Fly held, which skips the ground check. A glider checks, so it lands.
gl_land:
	enter
	mr r3, r16
	bl glider
	li r0, 0
	bne 1f
	lwz r0, 0xc(r31)
1:	leave
	blr

# fn_800CBF20 0x800CBFD0, lwz r11,0(r1): its common exit, r3 = may take off, r30 controller.
# Not for a glider on the ground or rising: Fly shares L with the super run and wall run, which would glide at once.
# A jump's lift is its clip's (fn_800BE740), so its first frames can be grounded and not yet rising.
gl_gate:
	stwu r1, -0x30(r1)
	mflr r12
	stw r12, 0x34(r1)
	stw r3, 0x8(r1)
	cmpwi r3, 0
	beq 1f
	mr r3, r30
	bl glider
	beq 1f
	mr r3, r30
	call Entity_GetActor
	stw r3, 0xc(r1)
	addi r4, r1, 0x10
	call fn_80067050
	cmpwi r3, 0
	beq 3f
	lfs f1, 0x18(r1)
	fsubs f2, f1, f1
	fcmpu cr0, f1, f2
	bgt 2f
# the actor's ground check, as Flying's landing calls it (fn_800D3DC0 0x800D47A4); also when it has no velocity to read
3:	lwz r3, 0xc(r1)
	lwz r11, 0x198(r3)
	addi r11, r11, 0x1d0
	lha r9, 0(r11)
	add r3, r3, r9
	lwz r12, 4(r11)
	mtctr r12
	lis r9, lbl_8048D194@ha
	lfs f1, lbl_8048D194@l(r9)
	bctrl
	cmpwi r3, 0
	beq 1f
2:	li r0, 0
	stw r0, 0x8(r1)
1:	lwz r3, 0x8(r1)
	lwz r12, 0x34(r1)
	mtlr r12
	addi r1, r1, 0x30
	lwz r11, 0(r1)
	blr

# fn_800D3DC0 0x800D402C, bl fn_800BE638 (r3 controller): Flying's velocity from the clip while a motion holds the state.
# A glider's super shot (motion 0x63) moves as fn_800D39D0 flies: facing x field 201 x the stick (clamped to 1), up/down kept.
gl_super:
	stwu r1, -0x40(r1)
	mflr r12
	stw r12, 0x44(r1)
	stw r3, 0x8(r1)
	stfd f31, 0x38(r1)
	bl glider
	beq 9f
	lwz r3, 0x8(r1)
	call Entity_GetActor
	stw r3, 0xc(r1)
	call fn_8009B04C
	cmpwi r3, 0x63
	bne 9f
	lwz r3, 0x8(r1)
	li r4, 0
	addi r5, r1, 0x10
	call fn_800CC1D4
	lis r9, lbl_8048D178@ha
	lfs f2, lbl_8048D178@l(r9)
	fsubs f0, f2, f2
	fcmpu cr0, f1, f2
	ble 2f
	fmr f1, f2
2:	fcmpu cr0, f1, f0
	bge 3f
	fmr f1, f0
3:	fmr f31, f1
	lwz r3, 0xc(r1)
	li r4, 0xc9
	call fn_800B1884
	fmuls f31, f31, f1
	lwz r3, 0xc(r1)
	addi r4, r1, 0x20
	call fn_80067050
	cmpwi r3, 0
	beq 8f
	lwz r3, 0xc(r1)
	call fn_800B1750
	lfs f0, 0(r3)
	fmuls f0, f0, f31
	stfs f0, 0x20(r1)
	lfs f0, 4(r3)
	fmuls f0, f0, f31
	stfs f0, 0x24(r1)
	lwz r3, 0xc(r1)
	addi r4, r1, 0x20
	call fn_80065CB0
8:	lfd f31, 0x38(r1)
	lwz r12, 0x44(r1)
	mtlr r12
	addi r1, r1, 0x40
	blr
9:	lfd f31, 0x38(r1)
	lwz r3, 0x8(r1)
	lwz r12, 0x44(r1)
	mtlr r12
	addi r1, r1, 0x40
	lis r12, fn_800BE638@ha
	addi r12, r12, fn_800BE638@l
	mtctr r12
	bctr

# cr0 ne if controller r3's actor glides. Uses r0, r3-r12.
glider:
	enter
	call Entity_GetActor
	cmpwi r3, 0
	beq 1f
	lwz r3, 0x308(r3)
	rlwinm r3, r3, 0, GLIDE_MB, GLIDE_MB
1:	leave
	cmpwi r3, 0
	blr