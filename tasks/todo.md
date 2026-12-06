# Tasks: Native Skia GPU Drawing & Highlighting

## Task 1: Install `@shopify/react-native-skia`
**Description:** Install `@shopify/react-native-skia` using Expo CLI to ensure native binaries for Android and iOS are in place.
**Acceptance criteria:**
- [x] `@shopify/react-native-skia` is listed in `package.json` dependencies
- [x] `package-lock.json` updated cleanly
**Verification:**
- [x] Run: `npm list @shopify/react-native-skia` in `Cardly` (verified v2.6.2)
**Estimated scope:** XS (1 file)

---

## Task 2: Build `SkiaCanvasOverlay.tsx` Component
**Description:** Implement the hardware-accelerated drawing and highlighting component using Skia.
**Acceptance criteria:**
- [x] Freehand drawing with live quadratic Bézier curve smoothing
- [x] Highlighter tool uses `BlendMode.Multiply` with semi-transparency so words show through
- [x] Eraser tool uses `BlendMode.Clear` to erase strokes without repainting
- [x] Gesture handling via `GestureDetector` on UI thread without dropping touch events
- [x] Zoom/scroll translation matrix applied so ink is anchored to document coordinates
**Verification:**
- [x] TypeScript compilation succeeds: `npx tsc --noEmit` (0 errors)
**Estimated scope:** S (1-2 files)

---

## Task 3: Integrate into `ReviewerScreen.tsx` & Remove Injected Script
**Description:** Replace the 16,500px WebView canvas script with `SkiaCanvasOverlay`.
**Acceptance criteria:**
- [x] Document scroll offset updates Skia canvas translation in real-time
- [x] Mode switching (`read`, `draw`, `highlight`, `comment`) toggles canvas interaction
- [x] Undo, redo, and clear buttons operate on Skia path state
- [x] Legacy `cardlyCanvasScript.ts` injection removed from WebView and deleted
**Verification:**
- [x] TypeScript check clean: `npx tsc --noEmit` (0 errors)
**Estimated scope:** M (2 files)

---

## Task 4: Sticky Note Pins Overlay
**Description:** Render sticky note comment pins on top of the document, anchored to scroll coordinates.
**Acceptance criteria:**
- [x] Tapping in comment mode places a pin at document (x, y)
- [x] Pins scroll 1:1 with the document
- [x] Tapping a pin opens the note detail modal
**Verification:**
- [x] TypeScript check clean: `npx tsc --noEmit` (0 errors)
**Estimated scope:** S (1 file)

---

## Task 5: End-to-End Build Verification
**Description:** Validate whole app compilation and preview build packaging.
**Acceptance criteria:**
- [x] `npx tsc --noEmit` passes with 0 errors
- [ ] Preview EAS package builds cleanly
**Verification:**
- [x] Run `npx tsc --noEmit` in `Cardly` (clean pass)
- [ ] `$env:EAS_NO_VCS=1; eas build --profile preview --platform android`
**Estimated scope:** S

