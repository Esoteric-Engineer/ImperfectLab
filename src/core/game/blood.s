# Blood colors (`blood`), added by game/dol.ts (blood) like shot.s.
#   powerpc-eabi-as -mgekko -mregnames -o blood.o blood.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e bl_hit \
#     --defsym fn_8039F8E4=0x8039F8E4 --defsym fn_80434900=0x80434900 --defsym fn_804317BC=0x804317BC --defsym fn_8042FF2C=0x8042FF2C \
#     --defsym strcmp=0x80172654 --defsym stricmp=0x801724AC --defsym find_on=0x80393A64 --defsym create=0x803A20DC -o blood.elf blood.o
#   powerpc-eabi-objcopy -O binary -j .text blood.elf blood.bin
# `data`, written by dol.ts: {u32 victim, u32 link, u32 names, u32 count, u16 name offset[names] (padded to 4), row[count], the names}.
# A row is {char[32] entity name, char[32] alt entity name, u16 copy[names], u16 alt copy[names]}; offsets are from data, and a copy of 0 keeps the game's.
	.text
	.globl bl_hit, bl_find, bl_make
	.set VICTIM, 0
	.set LINK, 4
	.set NAMES, 8
	.set COUNT, 12
	.set LIST, 16
	.set COPIES, 0x40
	.set FINISHER, 0x0010       # andis. mask of a scene's 0x100000 (+4)

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

# Replaces the bl fn_8039F8E4 at 0x80033174 (a hit's effects; r5 the victim). No frame: it has arguments on the stack.
bl_hit:
	mflr r0
	bl here
	stw r5, VICTIM(r11)
	stw r0, LINK(r11)
	call fn_8039F8E4
	bl here
	li r0, 0
	stw r0, VICTIM(r11)
	lwz r0, LINK(r11)
	mtlr r0
	blr

# Replaces the first instruction of fn_80393A60 (find an effect on r3 by name, r4).
bl_find:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	bl swap
	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	stwu r1, -0x20(r1)
	lis r12, find_on@ha
	addi r12, r12, find_on@l
	mtctr r12
	bctr

# Replaces the first instruction of fn_803A20D8 (start an effect by name, r4).
bl_make:
	stwu r1, -0x10(r1)
	mflr r0
	stw r0, 0x14(r1)
	bl swap
	lwz r0, 0x14(r1)
	mtlr r0
	addi r1, r1, 0x10
	stwu r1, -0x30(r1)
	lis r12, create@ha
	addi r12, r12, create@l
	mtctr r12
	bctr

# While a table character is hit or finished, r4 becomes its copy of a blood effect. Keeps every other argument.
swap:
	cmpwi r4, 0
	beqlr
	mflr r0
	bl here
	mtlr r0
	lwz r12, VICTIM(r11)
	cmpwi r12, 0
	bne 1f
	lis r12, 0x8054
	lwz r12, 0x3358(r12)
	cmpwi r12, 0
	beqlr
	lwz r12, 4(r12)
	andis. r12, r12, FINISHER
	beqlr
	lis r12, 0x8054
	lwz r12, 0x4790(r12)
	cmpwi r12, 0
	beqlr
1:	stwu r1, -0x50(r1)
	stw r0, 0x54(r1)
	stmw r26, 0x38(r1)
	stw r3, 0x8(r1)
	stw r4, 0xc(r1)
	stw r5, 0x10(r1)
	stw r6, 0x14(r1)
	stw r7, 0x18(r1)
	stw r8, 0x1c(r1)
	stw r9, 0x20(r1)
	stw r10, 0x24(r1)
	stfd f1, 0x28(r1)
	mr r31, r11
	mr r30, r12
	li r29, 0
2:	lwz r0, NAMES(r31)
	cmpw r29, r0
	bge 9f
	add r28, r29, r29
	addi r3, r31, LIST
	lhzx r3, r3, r28
	add r3, r3, r31
	lwz r4, 0xc(r1)
	call stricmp
	cmpwi r3, 0
	beq 3f
	addi r29, r29, 1
	b 2b
3:	lis r3, 0x8055
	addi r3, r3, 0x2110
	call fn_80434900
	mr r29, r3
	li r26, 0
4:	cmpw r26, r29
	bge 9f
	lis r3, 0x8055
	addi r3, r3, 0x2110
	mr r4, r26
	call fn_804317BC
	mr r27, r3
	call fn_8042FF2C
	cmpw r3, r30
	beq 5f
	addi r26, r26, 1
	b 4b
5:	lwz r29, NAMES(r31)
	add r29, r29, r29
	addi r26, r29, LIST + 3
	rlwinm r26, r26, 0, 0, 29
	add r26, r26, r31
	lwz r30, COUNT(r31)
6:	cmpwi r30, 0
	ble 9f
	addi r3, r27, 4
	mr r4, r26
	call strcmp
	cmpwi r3, 0
	beq 7f
	addi r3, r27, 4
	addi r4, r26, 0x20
	call strcmp
	cmpwi r3, 0
	beq 8f
	addi r26, r26, COPIES
	add r26, r26, r29
	add r26, r26, r29
	addi r30, r30, -1
	b 6b
8:	add r28, r28, r29
7:	addi r3, r26, COPIES
	lhzx r0, r3, r28
	cmpwi r0, 0
	beq 9f
	add r0, r0, r31
	stw r0, 0xc(r1)
9:	lwz r3, 0x8(r1)
	lwz r4, 0xc(r1)
	lwz r5, 0x10(r1)
	lwz r6, 0x14(r1)
	lwz r7, 0x18(r1)
	lwz r8, 0x1c(r1)
	lwz r9, 0x20(r1)
	lwz r10, 0x24(r1)
	lfd f1, 0x28(r1)
	lmw r26, 0x38(r1)
	lwz r0, 0x54(r1)
	mtlr r0
	addi r1, r1, 0x50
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