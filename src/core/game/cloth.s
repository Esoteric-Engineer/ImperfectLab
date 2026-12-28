# Enhanced cloth's depth and picture (`cloth.enhanced`), added by game/dol.ts (cloth) like cel.s.
#   powerpc-eabi-as -mgekko -mregnames -o cloth.o cloth.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e cloth_depth -o cloth.elf cloth.o
#   powerpc-eabi-objcopy -O binary -j .text cloth.elf cloth.bin
# An alpha material whose texture is named clothz* writes depth where it is solid and repeats it, as the strip's last row reads past its edge.
	.text
	.globl cloth_depth
	.set GXSetAlphaCompare, 0x8018F6C4
	.set z_comp_loc, 0x8044895C
	.set depth_write, 0x804603FC
	.set clamp, 0x8046E878
	.set repeat, 0x8046E1CC
	.set render_state, 0x80594E00  # +4 its depth mode
	.set CUTOFF, 0x40

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

# Replaces the bl fn_8046E878 at 0x8022AC70 (r3 the texture's stage; r30 the material: +0x14 its texture, named at +0x38).
cloth_depth:
	lwz r12, 0x14(r30)
	cmpwi r12, 0
	beq 1f
	lwz r11, 0x38(r12)
	xoris r11, r11, 0x636C
	cmplwi r11, 0x6F74           # "clot"
	bne 1f
	lhz r11, 0x3C(r12)
	cmplwi r11, 0x687A           # "hz"
	beq 2f
1:	lis r12, clamp@ha
	addi r12, r12, clamp@l
	mtctr r12
	bctr
2:	mflr r0
	stw r0, 4(r1)
	stwu r1, -0x10(r1)
	stw r31, 8(r1)
	call repeat
	lis r31, render_state@ha
	addi r31, r31, render_state@l
	mr r3, r31
	call depth_write
	mr r3, r31
	li r4, 0                     # test depth after the texture
	call z_comp_loc
	li r0, 0xFF
	stb r0, 4(r31)               # no mode has this value, so the next material sets its own
	li r3, 4                     # greater
	li r4, CUTOFF
	li r5, 0
	li r6, 7
	li r7, 0
	call GXSetAlphaCompare
	lwz r31, 8(r1)
	addi r1, r1, 0x10
	lwz r0, 4(r1)
	mtlr r0
	blr