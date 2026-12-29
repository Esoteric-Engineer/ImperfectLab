# Enhanced cloth hangs as one sheet, outside the body (`cloth.enhanced`), added by game/dol.ts (cloth) like cloth.s.
#   powerpc-eabi-as -mgekko -mregnames -o clothbody.o clothbody.s
#   powerpc-eabi-ld -Ttext=0x80700000 -e cloth_body -o clothbody.elf clothbody.o
#   powerpc-eabi-objcopy -O binary -j .text clothbody.elf clothbody.bin
# build/cloth.ts sets an enhanced strip's clothflags: 0x40000000, its piece's first marker << 16, 0x1000 when closed, its points << 8.
# Once every strip of a piece is laid out, their shared edges are averaged and its points are pushed out of the body's shapes.
# A shape is a marker of kind 77: half its axis, its radius (as a vector), the spine (zero on a limb), its middle.
	.text
	.globl cloth_body, cloth_start
	.set layout, 0x803C21CC
	.set game_delta, 0x80426A84
	.set clock, 0x80593BE8
	.set gameThing_HasModel, 0x800B0F0C
	.set gameThing_AsModel, 0x800B1568
	.set model_rig, 0x8009AD80
	.set world_matrix, 0x800B1668
	.set rig_marker, 0x801A4F78
	.set FRAME_COUNT, -27912      # r13
	.set SHAPE_KIND, 77
	.set MAX_SHAPES, 12
	.set MAX_STRIPS, 24
	.set PASSES, 2
	# the effect
	.set OWNER, 0x80
	.set FIRST_MARKER, 0x49
	.set LAST_MARKER, 0x26A
	.set LENGTH, 0x164
	.set POINTS, 0x174
	.set WIDTH, 0x23C
	.set ROWS, 0x260
	.set FLAGS, 0x2BC
	.set COLUMNS, 0x2C0
	# a point: velocity, position
	.set POINT, 0x30
	.set POS, 0x10
	# a slot
	.set SLOTS, 8
	.set SLOT_FRAME, 8
	.set SLOT_MASK, 12
	.set SLOT_STRIPS, 16
	.set SLOT, 16 + 4 * MAX_STRIPS
	# a shape
	.set S_MID, 0
	.set S_R2, 0x0C
	.set S_HALF, 0x10
	.set S_INV, 0x1C
	.set S_REACH, 0x20
	.set SHAPE, 0x24
	# a column of the sheet: its points, the same points in the next strip, its push direction, its gap at the top
	.set C_POINTS, 0
	.set C_TWIN, 4
	.set C_DIR, 8
	.set C_GAP, 20
	.set COLUMN, 24
	# the stack
	.set MATRIX, 0x10
	.set SHAPES, 0x50
	.set SPINE, SHAPES + SHAPE * MAX_SHAPES
	.set SHEET, SPINE + 16
	.set SAVED_F, (SHEET + COLUMN * 170 + 7) & ~7
	.set SAVED_R, SAVED_F + 8 * 18
	.set STACK, (SAVED_R + 4 * 18 + 15) & ~15

	.macro call fn
	lis r12, \fn@ha
	addi r12, r12, \fn@l
	mtctr r12
	bctrl
	.endm

	.macro load3 a, b, c, at, from
	lfs \a, \at(\from)
	lfs \b, \at+4(\from)
	lfs \c, \at+8(\from)
	.endm

	.macro store3 a, b, c, at, to
	stfs \a, \at(\to)
	stfs \b, \at+4(\to)
	stfs \c, \at+8(\to)
	.endm

	.macro dot to, a, b, c, x, y, z
	fmuls \to, \a, \x
	fmadds \to, \b, \y, \to
	fmadds \to, \c, \z, \to
	.endm

	# to = 1 / sqrt(from); clobbers f0, f1, from
	.macro inverse_root to, from
	fadds \from, \from, f31
	frsqrte \to, \from
	fmuls f0, \from, f29
	fmuls f1, \to, \to
	fnmsubs f1, f0, f1, f28
	fmuls \to, \to, f1
	.endm

	.macro whole to, from
	stw \from, 12(r1)
	lfd \to, 8(r1)
	fsub \to, \to, f27
	frsp \to, \to
	.endm

# Replaces the bl fn_803C21CC at 0x803C2E6C (r3 the strip, just moved).
cloth_body:
	mflr r0
	stw r0, 4(r1)
	stwu r1, -0x10(r1)
	stw r31, 8(r1)
	mr r31, r3
	call layout
	lwz r0, FLAGS(r31)
	andis. r0, r0, 0x4000
	beq 1f
	lis r3, clock@ha
	addi r3, r3, clock@l
	call game_delta
	fsubs f0, f1, f1
	fcmpu cr0, f1, f0
	beq 1f
	mr r3, r31
	bl gather
1:	lwz r31, 8(r1)
	addi r1, r1, 0x10
	lwz r0, 4(r1)
	mtlr r0
	blr

# Replaces the bl fn_803C21CC at 0x803C1D78 (r3 the strip, all its points at its marker): it starts out hanging straight down.
cloth_start:
	mflr r0
	stw r0, 4(r1)
	stwu r1, -0x20(r1)
	stw r31, 8(r1)
	mr r31, r3
	call layout
	lwz r0, FLAGS(r31)
	andis. r0, r0, 0x4000
	beq 9f
	lwz r9, POINTS(r31)
	cmpwi r9, 0
	beq 9f
	lwz r10, ROWS(r31)
	lwz r11, COLUMNS(r31)
	lfs f5, LENGTH(r31)
	lis r0, 0x4330
	stw r0, 0x10(r1)
	stw r10, 0x14(r1)
	lfd f1, 0x10(r1)
	li r0, 0
	stw r0, 0x14(r1)
	lfd f0, 0x10(r1)
	fsub f1, f1, f0
	fdiv f5, f5, f1
	frsp f5, f5
	fsubs f6, f5, f5
1:	mtctr r10
	load3 f1, f2, f3, POS, r9
2:	store3 f6, f6, f6, 0, r9
	store3 f1, f2, f3, POS, r9
	fsubs f3, f3, f5
	addi r9, r9, POINT
	bdnz 2b
	addic. r11, r11, -1
	bne 1b
9:	lwz r31, 8(r1)
	addi r1, r1, 0x20
	lwz r0, 4(r1)
	mtlr r0
	blr

# r3 a strip: notes it, and hangs the sheet once all of its piece's strips are laid out this frame.
gather:
	mflr r12
	bl 1f
1:	mflr r11
	mtlr r12
	addi r11, r11, slots - 1b
	lwz r4, OWNER(r3)
	lwz r5, FLAGS(r3)
	lwz r6, FRAME_COUNT(r13)
	rlwinm r7, r5, 24, 28, 31    # points
	rlwinm r8, r5, 20, 31, 31    # closed
	add r8, r8, r7
	addi r8, r8, -1              # panels
	rlwinm r9, r5, 16, 24, 31    # first marker
	lbz r10, FIRST_MARKER(r3)
	subf r10, r9, r10
	subf r10, r7, r10            # this strip's panel
	cmplw r10, r8
	bgelr
	lbz r0, LAST_MARKER(r3)
	subf r9, r9, r0
	cmpw r9, r10
	slwi r10, r10, 1
	beq 2f
	addi r10, r10, 1             # its number in the piece
2:	li r0, SLOTS
	mtctr r0
	li r9, 0                     # an unused slot
3:	lwz r0, 0(r11)
	cmpw r0, r4
	bne 4f
	lwz r0, 4(r11)
	cmpw r0, r5
	beq 6f
4:	lwz r0, SLOT_MASK(r11)
	cmpwi r0, 0
	beq 5f
	lwz r0, SLOT_FRAME(r11)
	cmpw r0, r6
	beq 41f
5:	mr r9, r11
41:	addi r11, r11, SLOT
	bdnz 3b
	mr. r11, r9
	beqlr
	stw r4, 0(r11)
	stw r5, 4(r11)
	b 7f
6:	lwz r0, SLOT_FRAME(r11)
	cmpw r0, r6
	bne 7f
	lwz r7, SLOT_MASK(r11)
	b 8f
7:	li r7, 0
8:	stw r6, SLOT_FRAME(r11)
	li r9, 1
	slw r9, r9, r10
	and. r0, r7, r9
	beq 81f
	li r7, 0                     # updated twice in a frame
81:	or r7, r7, r9
	slwi r10, r10, 2
	add r10, r10, r11
	stw r3, SLOT_STRIPS(r10)
	slwi r8, r8, 1               # strips
	li r9, 1
	slw r9, r9, r8
	addi r9, r9, -1
	cmpw r7, r9
	beq 82f
	stw r7, SLOT_MASK(r11)
	blr
82:	li r0, 0
	stw r0, SLOT_MASK(r11)
	mr r3, r11
	mr r4, r8

# r3 the slot, r4 its strips.
# r14 the gap to the next column, r15 passes, r16 a row's offset, r17 a column, r18 a counter, r19 constants, r20 columns that have a next one
# r21 a strip's columns - 1, r22 shapes, r23 a row, r24 a column's bytes, r25 closed, r26 strips, r27 the sheet, r28 its columns, r29 columns, r30 rows, r31 the slot
hang:
	mflr r0
	stw r0, 4(r1)
	stwu r1, -STACK(r1)
	stmw r14, SAVED_R(r1)
	addi r12, r1, SAVED_F
	.irp n, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
	stfd f\n, 8*(\n-14)(r12)
	.endr
	mr r31, r3
	mr r26, r4
	bl 1f
1:	mflr r19
	addi r19, r19, constants - 1b
	lfs f31, 0(r19)              # nearly nothing
	lfs f30, 4(r19)              # 1
	lfs f29, 8(r19)              # 0.5
	lfs f28, 12(r19)             # 1.5
	lfd f27, 16(r19)
	lis r0, 0x4330
	stw r0, 8(r1)
	mtctr r26
	addi r9, r31, SLOT_STRIPS
2:	lwz r3, 0(r9)
	lwz r0, POINTS(r3)
	cmpwi r0, 0
	beq done
	addi r9, r9, 4
	bdnz 2b
	lwz r30, ROWS(r3)
	lwz r29, COLUMNS(r3)
	addi r21, r29, -1
	mulli r24, r30, POINT
	lwz r25, FLAGS(r3)
	rlwinm r25, r25, 20, 31, 31

# Averages each shared edge.
	li r18, 0
3:	addi r5, r18, 1              # the next strip
	li r6, 0
	andi. r0, r18, 1
	beq 4f                       # a panel's halves share column 0
	mr r6, r21
	cmpw r5, r26
	blt 4f
	cmpwi r25, 0
	beq 5f
	li r5, 0
4:	addi r9, r31, SLOT_STRIPS
	slwi r3, r18, 2
	lwzx r3, r9, r3
	lwz r3, POINTS(r3)
	slwi r4, r5, 2
	lwzx r4, r9, r4
	lwz r4, POINTS(r4)
	bl join
5:	addi r18, r18, 1
	cmpw r18, r26
	blt 3b

# Lists the sheet's columns in order.
	mullw r28, r26, r21
	addi r27, r1, SHEET
	addi r0, r28, 2
	mtctr r0
	mr r9, r27
	li r0, 0
1:	stw r0, C_POINTS(r9)
	stw r0, C_TWIN(r9)
	addi r9, r9, COLUMN
	bdnz 1b
	li r18, 0
2:	slwi r3, r18, 2
	add r3, r3, r31
	lwz r3, SLOT_STRIPS(r3)
	lwz r3, POINTS(r3)
	mullw r4, r18, r21           # an odd strip runs on from here, an even one back to here
	li r5, COLUMN
	andi. r0, r18, 1
	bne 3f
	add r4, r4, r21
	li r5, -COLUMN
3:	mulli r4, r4, COLUMN
	add r4, r4, r27
	mtctr r29
4:	lwz r0, C_POINTS(r4)
	stw r0, C_TWIN(r4)
	stw r3, C_POINTS(r4)
	add r3, r3, r24
	add r4, r4, r5
	bdnz 4b
	addi r18, r18, 1
	cmpw r18, r26
	blt 2b
	mr r20, r28                  # columns with a next one
	cmpwi r25, 0
	bne 5f
	addi r28, r28, 1
	b 6f
5:	mulli r9, r28, COLUMN        # a closed sheet's last column is its first
	add r9, r9, r27
	lwz r3, C_POINTS(r27)
	lwz r0, C_POINTS(r9)
	stw r0, C_TWIN(r27)
	stw r3, C_POINTS(r9)
6:
# Reads the body's shapes.
	li r22, 0
	lwz r3, 0(r31)
	cmpwi r3, 0
	beq shaped
	call gameThing_HasModel
	cmpwi r3, 0
	beq shaped
	lwz r3, 0(r31)
	call gameThing_AsModel
	call model_rig
	mr. r17, r3
	beq shaped
	lwz r3, 0(r31)
	call world_matrix
	mr r18, r3
	addi r23, r1, SHAPES
1:	mr r3, r17
	li r4, SHAPE_KIND
	mr r5, r22
	addi r6, r1, MATRIX
	mr r7, r18
	call rig_marker
	cmpwi r3, 0
	beq shaped
	load3 f2, f3, f4, MATRIX+0x30, r1
	store3 f2, f3, f4, S_MID, r23
	load3 f2, f3, f4, MATRIX, r1
	store3 f2, f3, f4, S_HALF, r23
	dot f5, f2, f3, f4, f2, f3, f4
	fadds f5, f5, f31
	fdivs f5, f30, f5
	stfs f5, S_INV(r23)
	load3 f2, f3, f4, MATRIX+0x10, r1
	dot f5, f2, f3, f4, f2, f3, f4
	stfs f5, S_R2(r23)
	fmr f7, f5
	inverse_root f6, f7
	fmuls f5, f5, f6             # the radius
	load3 f2, f3, f4, MATRIX+0x20, r1
	dot f6, f2, f3, f4, f2, f3, f4
	fcmpu cr0, f6, f31
	ble 2f
	lfs f6, 24(r19)              # the torso also pulls cloth back out of its far side
	fmuls f5, f5, f6
2:	fneg f5, f5
	stfs f5, S_REACH(r23)
	cmpwi r22, 0
	bne 3f
	bl unit
	store3 f2, f3, f4, SPINE, r1
3:	addi r23, r23, SHAPE
	addi r22, r22, 1
	cmpwi r22, MAX_SHAPES
	blt 1b
shaped:

# Each column's push direction: from the first shape's middle to the column's top, across the spine, turned toward the piece's own side.
	cmpwi r22, 0
	beq directed
	load3 f11, f12, f13, SPINE, r1
	load3 f8, f9, f10, SHAPES+S_MID, r1
	load3 f14, f15, f16, SHAPES+S_HALF, r1
	lfs f17, SHAPES+S_INV(r1)
	fsubs f18, f30, f30
	fmr f19, f18
	fmr f20, f18
	mtctr r28
	mr r9, r27
1:	lwz r3, C_POINTS(r9)
	load3 f2, f3, f4, POS, r3
	fsubs f2, f2, f8
	fsubs f3, f3, f9
	fsubs f4, f4, f10
	bl off_axis
	dot f5, f2, f3, f4, f11, f12, f13
	fnmsubs f2, f5, f11, f2
	fnmsubs f3, f5, f12, f3
	fnmsubs f4, f5, f13, f4
	bl unit
	store3 f2, f3, f4, C_DIR, r9
	fadds f18, f18, f2
	fadds f19, f19, f3
	fadds f20, f20, f4
	addi r9, r9, COLUMN
	bdnz 1b
	whole f5, r28
	lfs f6, 28(r19)
	fdivs f5, f6, f5
	fmuls f18, f18, f5
	fmuls f19, f19, f5
	fmuls f20, f20, f5
	mtctr r28
	mr r9, r27
2:	load3 f2, f3, f4, C_DIR, r9
	fadds f2, f2, f18
	fadds f3, f3, f19
	fadds f4, f4, f20
	bl unit
	store3 f2, f3, f4, C_DIR, r9
	addi r9, r9, COLUMN
	bdnz 2b
directed:

# Each column's gap to the next at the top.
	mtctr r20
	mr r9, r27
1:	lwz r3, C_POINTS(r9)
	lwz r4, C_POINTS+COLUMN(r9)
	bl apart
	fmr f7, f5
	inverse_root f6, f7
	fmuls f5, f5, f6
	stfs f5, C_GAP(r9)
	addi r9, r9, COLUMN
	bdnz 1b
	lwz r3, SLOT_STRIPS(r31)
	whole f26, r29
	lfs f5, WIDTH(r3)
	fdivs f26, f5, f26           # the gap at the bottom
	addi r0, r30, -1
	whole f25, r0
	fdivs f25, f30, f25          # one row's part of the length
	whole f24, r30
	lfs f5, LENGTH(r3)
	fdivs f24, f5, f24           # the distance between rows

# From the top down: no column strays from the next, no point stays in a shape, and rows keep their distance.
	li r23, 1
row:	mulli r16, r23, POINT
	li r15, PASSES
pass:	mr r9, r27
	li r14, COLUMN
	bl limit
	mulli r9, r20, COLUMN
	add r9, r9, r27
	addi r9, r9, -COLUMN
	li r14, -COLUMN
	bl limit
	mr r17, r27
	mr r18, r28
column:	lwz r3, C_POINTS(r17)
	add r3, r3, r16
	load3 f2, f3, f4, POS, r3
	mr. r0, r22
	beq clear
	mtctr r0
	load3 f11, f12, f13, C_DIR, r17
	addi r4, r1, SHAPES
1:	load3 f8, f9, f10, S_MID, r4
	load3 f14, f15, f16, S_HALF, r4
	lfs f17, S_INV(r4)
	fmr f21, f2
	fmr f22, f3
	fmr f23, f4
	fsubs f2, f2, f8
	fsubs f3, f3, f9
	fsubs f4, f4, f10
	bl off_axis
	dot f5, f2, f3, f4, f11, f12, f13       # how far out it is
	dot f6, f2, f3, f4, f2, f3, f4
	fnmsubs f6, f5, f5, f6
	lfs f7, S_R2(r4)
	fsubs f7, f7, f6
	fmr f2, f21
	fmr f3, f22
	fmr f4, f23
	fcmpu cr0, f7, f31
	ble 3f
	fmr f6, f7
	inverse_root f8, f7
	fmuls f6, f6, f8             # how far out the surface is
	fcmpu cr0, f5, f6
	bge 3f
	lfs f7, S_REACH(r4)
	fcmpu cr0, f5, f7
	ble 3f
	fsubs f6, f6, f5
	fmadds f2, f6, f11, f2
	fmadds f3, f6, f12, f3
	fmadds f4, f6, f13, f4
	load3 f8, f9, f10, 0, r3
	dot f5, f8, f9, f10, f11, f12, f13
	fsubs f0, f30, f30
	fcmpu cr0, f5, f0
	bge 3f
	fnmsubs f8, f5, f11, f8
	fnmsubs f9, f5, f12, f9
	fnmsubs f10, f5, f13, f10
	store3 f8, f9, f10, 0, r3
3:	addi r4, r4, SHAPE
	bdnz 1b
clear:	load3 f8, f9, f10, POS-POINT, r3
	fsubs f2, f2, f8
	fsubs f3, f3, f9
	fsubs f4, f4, f10
	cmpwi r23, 1
	beq 4f
	load3 f11, f12, f13, POS-2*POINT, r3     # no row doubles back on the one above
	fsubs f11, f8, f11
	fsubs f12, f9, f12
	fsubs f13, f10, f13
	dot f14, f11, f12, f13, f11, f12, f13
	dot f15, f2, f3, f4, f2, f3, f4
	dot f16, f2, f3, f4, f11, f12, f13
	fmuls f15, f15, f14
	fmr f7, f15
	inverse_root f6, f7
	fmuls f15, f15, f6
	lfs f6, 32(r19)
	fmsubs f15, f15, f6, f16
	fsubs f0, f30, f30
	fcmpu cr0, f15, f0
	ble 4f
	fadds f14, f14, f31
	fdivs f15, f15, f14
	fmadds f2, f15, f11, f2
	fmadds f3, f15, f12, f3
	fmadds f4, f15, f13, f4
4:	bl unit
	fmadds f2, f2, f24, f8
	fmadds f3, f3, f24, f9
	fmadds f4, f4, f24, f10
	store3 f2, f3, f4, POS, r3
	addi r17, r17, COLUMN
	addic. r18, r18, -1
	bne column
	addic. r15, r15, -1
	bne pass
	addi r23, r23, 1
	cmpw r23, r30
	blt row

# The shared columns' points are in two strips.
	mtctr r28
	mr r9, r27
1:	lwz r4, C_TWIN(r9)
	cmpwi r4, 0
	beq 3f
	lwz r3, C_POINTS(r9)
	mr r5, r30
2:	load3 f2, f3, f4, 0, r3
	store3 f2, f3, f4, 0, r4
	load3 f2, f3, f4, POS, r3
	store3 f2, f3, f4, POS, r4
	addi r3, r3, POINT
	addi r4, r4, POINT
	addic. r5, r5, -1
	bne 2b
3:	addi r9, r9, COLUMN
	bdnz 1b
done:	addi r12, r1, SAVED_F
	.irp n, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30, 31
	lfd f\n, 8*(\n-14)(r12)
	.endr
	lmw r14, SAVED_R(r1)
	addi r1, r1, STACK
	lwz r0, 4(r1)
	mtlr r0
	blr

# r3 and r4 two strips' points, r6 the column they share: moves both edges to their average, and the rest of each strip less the farther it is.
join:
	mr r7, r30
1:	li r8, 6
2:	mullw r0, r6, r24
	lfsx f2, r3, r0
	lfsx f3, r4, r0
	fsubs f2, f3, f2
	fmuls f2, f2, f29
	whole f3, r21
	fdivs f3, f2, f3             # a column's part
	cmpwi r6, 0
	beq 3f
	fsubs f2, f2, f2
	b 4f
3:	fneg f3, f3
4:	mr r9, r3
	mr r10, r4
	mtctr r29
5:	lfs f4, 0(r9)
	fadds f4, f4, f2
	stfs f4, 0(r9)
	lfs f4, 0(r10)
	fsubs f4, f4, f2
	stfs f4, 0(r10)
	fadds f2, f2, f3
	add r9, r9, r24
	add r10, r10, r24
	bdnz 5b
	addi r3, r3, 4
	addi r4, r4, 4
	addi r8, r8, -1
	cmpwi r8, 3
	bne 6f
	addi r3, r3, POS-12
	addi r4, r4, POS-12
6:	cmpwi r8, 0
	bne 2b
	addi r3, r3, POINT-POS-12
	addi r4, r4, POINT-POS-12
	addic. r7, r7, -1
	bne 1b
	blr

# r9 the first column, r14 the way to go: pulls each pair of columns together where row r23 is too wide.
limit:
	mflr r12
	mr r5, r20
	whole f14, r23
	fmuls f14, f14, f25
	lfs f15, 36(r19)
1:	lwz r3, C_POINTS(r9)
	lwz r4, C_POINTS+COLUMN(r9)
	add r3, r3, r16
	add r4, r4, r16
	bl apart
	lfs f6, C_GAP(r9)
	fsubs f7, f26, f6
	fmadds f6, f7, f14, f6
	fmuls f6, f6, f15
	fmuls f7, f6, f6
	fcmpu cr0, f5, f7
	ble 2f
	inverse_root f7, f5
	fnmsubs f6, f6, f7, f30
	fmuls f6, f6, f29
	load3 f8, f9, f10, POS, r3
	fmadds f8, f2, f6, f8
	fmadds f9, f3, f6, f9
	fmadds f10, f4, f6, f10
	store3 f8, f9, f10, POS, r3
	load3 f8, f9, f10, POS, r4
	fnmsubs f8, f2, f6, f8
	fnmsubs f9, f3, f6, f9
	fnmsubs f10, f4, f6, f10
	store3 f8, f9, f10, POS, r4
2:	add r9, r9, r14
	addic. r5, r5, -1
	bne 1b
	mtlr r12
	blr

# f2-f4 the way from point r3 to point r4, f5 its square.
apart:
	load3 f2, f3, f4, POS, r4
	load3 f8, f9, f10, POS, r3
	fsubs f2, f2, f8
	fsubs f3, f3, f9
	fsubs f4, f4, f10
	dot f5, f2, f3, f4, f2, f3, f4
	blr

# f2-f4 from a shape's middle, f14-f16 half its axis, f17 one over its square: f2-f4 from the axis' nearest point.
off_axis:
	dot f5, f2, f3, f4, f14, f15, f16
	fmuls f5, f5, f17
	fsubs f6, f30, f5
	fsel f5, f6, f5, f30
	fadds f6, f5, f30
	fneg f7, f30
	fsel f5, f6, f5, f7
	fnmsubs f2, f5, f14, f2
	fnmsubs f3, f5, f15, f3
	fnmsubs f4, f5, f16, f4
	blr

# f2-f4 at length 1.
unit:
	dot f5, f2, f3, f4, f2, f3, f4
	inverse_root f6, f5
	fmuls f2, f2, f6
	fmuls f3, f3, f6
	fmuls f4, f4, f6
	blr

	.balign 8
constants:
	.float 1e-12, 1, 0.5, 1.5
	.long 0x43300000, 0
	.float 3, 2, 0.2, 1.25       # the torso's reach in radii, the pull to the piece's side, the least cosine between rows, the widest gap
slots:	.space SLOTS * SLOT