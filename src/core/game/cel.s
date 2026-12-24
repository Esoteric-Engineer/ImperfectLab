# Cel shading (`model.cel`), added by game/dol.ts (cel) like blood.s.
#   powerpc-eabi-as -mgekko -mregnames -o cel.o cel.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e cel_draw -o cel.elf cel.o
#   powerpc-eabi-objcopy -O binary -j .text cel.elf cel.bin
# A charlight material whose texture2 is named cel_* multiplies by the strip's top half and adds its bottom half.
	.text
	.globl cel_draw
	.set GXSetTexCoordGen2, 0x8018D104
	.set GXSetChanAmbColor, 0x8018D950
	.set GXLoadTexObj, 0x8018E51C
	.set GXSetTevOrder, 0x8018F794
	.set GXLoadTexMtxImm, 0x80190194
	.set alpha_mode, 0x8021B400
	.set color_mode, 0x8021B940
	.set draw, 0x802249E8
	.set tex_bind, 0x8042F42C
	.set num_texgens, 0x804481F4
	.set num_stages, 0x804482B0
	.set light_mode, 0x8046ED58
	.set GXDATA, 0x80670788            # its +0xA8 the ambient light
	.set CONTEXT, 0x80594E00     # +0 mode, +0xC light mode, +0xE light mask
	.set STAGE1, 0x80594F3C
	.set STAGE2, 0x80594F88
	.set CAMERA, 0x8066C560      # +0x40 its world to view matrix
	.set TEXMTX, 0x21            # stage 1's, the normal's turn to the world
	.set POST1, 0x43
	.set POST2, 0x46
	.set FLOOR, 0x7070          # light the arena can't take away, doubled by stage 1

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

# Replaces the bl fn_802249E8 at 0x8023BE50 (r3 the shader, whose texture2 is at +0x18).
cel_draw:
	lwz r12, 0x18(r3)
	cmpwi r12, 0
	beq 1f
	lwz r11, 0x38(r12)
	xoris r11, r11, 0x6365
	cmplwi r11, 0x6c5f           # "cel_"
	beq 2f
1:	lis r12, draw@ha
	addi r12, r12, draw@l
	mtctr r12
	bctr
2:	mflr r0
	stw r0, 4(r1)
	stwu r1, -0x70(r1)
	stmw r22, 0x48(r1)
	mr r24, r3
	mr r25, r4
	mr r26, r5
	mr r27, r6
	mr r28, r12
	lis r29, CONTEXT@ha
	addi r29, r29, CONTEXT@l
	lbz r30, 0xE(r29)

	li r0, 0
	stb r0, 0xE(r29)
	bl relight
	lis r9, GXDATA@ha
	lwz r9, GXDATA@l(r9)
	lwz r9, 0xA8(r9)
	stw r9, 0x40(r1)
	lis r10, 0x7F7F
	ori r10, r10, 0x7F7F
	srwi r9, r9, 1
	and r9, r9, r10
	lis r10, FLOOR
	addi r10, r10, FLOOR
	add r9, r9, r10
	stw r9, 0x44(r1)
	addi r4, r1, 0x44
	bl ambient

	bl here
	lis r10, CAMERA@ha
	lwz r10, CAMERA@l(r10)
	addi r10, r10, 0x40
	addi r9, r1, 0x10
	li r0, 3
	mtctr r0
3:	lfs f0, 0(r10)
	lfs f1, 4(r10)
	lfs f2, 8(r10)
	lfs f3, 0(r11)
	lfs f4, 4(r11)
	lfs f5, 8(r11)
	fmuls f0, f0, f3
	fmadds f0, f1, f4, f0
	fmadds f0, f2, f5, f0
	stfs f0, 0(r9)
	lfs f3, 0xC(r11)
	fmuls f0, f2, f3
	stfs f0, 0x10(r9)
	addi r10, r10, 0x10
	addi r9, r9, 4
	bdnz 3b
	li r0, 0
	stw r0, 0x2C(r1)
	stw r0, 0x30(r1)
	stw r0, 0x34(r1)
	stw r0, 0x38(r1)
	lis r0, 0x3F00
	stw r0, 0x1C(r1)
	lis r0, 0x3F80
	stw r0, 0x3C(r1)
	addi r3, r1, 0x10
	li r4, POST1
	li r5, 0
	call GXLoadTexMtxImm
	addi r9, r1, 0x20
	li r0, 3
	mtctr r0
4:	lfs f0, 0(r9)
	fneg f0, f0
	stfs f0, 0(r9)
	addi r9, r9, 4
	bdnz 4b
	lis r0, 0x3F80
	stw r0, 0x2C(r1)
	addi r3, r1, 0x10
	li r4, POST2
	li r5, 0
	call GXLoadTexMtxImm

	addi r3, r28, 8
	li r4, 1
	call GXLoadTexObj
	lis r31, STAGE1@ha
	addi r31, r31, STAGE1@l
	mr r3, r31
	li r4, 0x0D                  # previous x texture x 2
	call color_mode
	addi r31, r31, STAGE2 - STAGE1
	mr r3, r31
	mr r4, r28
	li r5, 0
	call tex_bind
	mr r3, r31
	li r4, 0x23                  # previous + texture
	call color_mode
	mr r3, r31
	li r4, 8
	call alpha_mode
	li r3, 2
	li r4, 0
	li r5, 1
	li r6, TEXMTX
	li r7, 1
	li r8, POST2
	call GXSetTexCoordGen2
	li r3, 2
	li r4, 2
	li r5, 2
	li r6, 4
	call GXSetTevOrder
	li r0, 0x80
	stb r0, 6(r31)
	li r4, 3
	bl stages

	mr r3, r24
	mr r4, r25
	mr r5, r26
	mr r6, r27
	call draw
	mr r24, r3

	li r4, 2
	bl stages
	stb r30, 0xE(r29)
	bl relight
	addi r4, r1, 0x40
	bl ambient
	li r0, 0
	stw r0, 0(r29)
	mr r3, r24
	lmw r22, 0x48(r1)
	addi r1, r1, 0x70
	lwz r0, 4(r1)
	mtlr r0
	blr

# r4 TEV stages and texture coordinates
stages:
	mflr r22
	mr r23, r4
	mr r3, r29
	li r5, 0
	call num_stages
	mr r3, r29
	mr r4, r23
	call num_texgens
	mtlr r22
	blr

# Sets the light channel again, for a new light mask.
relight:
	mflr r22
	lbz r23, 0xC(r29)
	mr r3, r29
	li r4, 0xFF
	call light_mode
	mr r3, r29
	mr r4, r23
	call light_mode
	mr r3, r29
	mr r4, r23
	call light_mode
	mtlr r22
	blr

# r4 the color
ambient:
	mflr r22
	li r3, 4
	call GXSetChanAmbColor
	mtlr r22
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
	.float -0.2736, 0.3041, -0.2882  # half the key light: left, up and toward the viewer (the camera looks along +z)
	.float -0.484
