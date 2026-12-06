/**
 * Cardly — hero "deck" scene.
 *
 * A floating stack of Neo-Brutalist flashcards built from the app's own
 * FOLDER_COLORS palette (src/types/index.ts). Flat fills, chunky black
 * outline, hard offset shadow — the same anatomy as the in-app folder cards,
 * just in 3D. Core three.js only, no addons, no post-processing.
 */

import * as THREE from 'three';

/* Palette mirrors FOLDER_COLORS + THEMES[0].accent in the app */
const PALETTE = ['#FFE9A6', '#4ECDC4', '#C1FF9B', '#FF9EBB', '#B19BFF', '#FFD166'];
const GLYPHS = ['?', '?', '✓', '?', '★', '?', '✓', '?', '?'];

const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches;

function roundedRectShape(width, height, radius) {
  const w = width / 2;
  const h = height / 2;
  const r = Math.min(radius, Math.min(w, h) * 0.9);
  const s = new THREE.Shape();
  s.moveTo(-w + r, -h);
  s.lineTo(w - r, -h);
  s.quadraticCurveTo(w, -h, w, -h + r);
  s.lineTo(w, h - r);
  s.quadraticCurveTo(w, h, w - r, h);
  s.lineTo(-w + r, h);
  s.quadraticCurveTo(-w, h, -w, h - r);
  s.lineTo(-w, -h + r);
  s.quadraticCurveTo(-w, -h, -w + r, -h);
  return s;
}

/** Remap ExtrudeGeometry's world-space cap UVs into 0..1 so the texture fits exactly. */
function normalizeCapUVs(geometry, width, height) {
  const uv = geometry.attributes.uv;
  for (let i = 0; i < uv.count; i++) {
    uv.setXY(i, uv.getX(i) / width + 0.5, uv.getY(i) / height + 0.5);
  }
  uv.needsUpdate = true;
}

function makeFaceTexture(color, glyph) {
  const S = 1024;
  const canvas = document.createElement('canvas');
  canvas.width = S;
  canvas.height = S;
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = color;
  ctx.fillRect(0, 0, S, S);

  // Crisp Neo-Brutalist footer rules
  ctx.fillStyle = '#000';
  ctx.fillRect(128, S - 240, 420, 28);
  ctx.fillRect(128, S - 180, 240, 28);

  // Crisp bold glyph
  ctx.fillStyle = '#000';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.font = '900 540px "Archivo Black", Impact, system-ui, sans-serif';
  ctx.fillText(glyph, S / 2, S / 2 - 24);

  const tex = new THREE.CanvasTexture(canvas);
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function buildCard(color, glyph, { width, height, depth }) {
  const shape = roundedRectShape(width, height, 0.3);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: false,
    curveSegments: 10,
  });
  geometry.center();
  normalizeCapUVs(geometry, width, height);

  const faceMaterial = new THREE.MeshLambertMaterial({ map: makeFaceTexture(color, glyph) });
  // Basic (unlit) black so outlines and hard shadows stay pure #000, like the app's borders.
  const edgeMaterial = new THREE.MeshBasicMaterial({ color: 0x000000 });

  const card = new THREE.Mesh(geometry, [faceMaterial, edgeMaterial]);
  card.castShadow = false;

  const group = new THREE.Group();

  // Hard offset shadow: a black silhouette nudged down-right (screen space).
  const shadowGeometry = geometry.clone();
  const shadow = new THREE.Mesh(shadowGeometry, edgeMaterial);
  shadow.scale.set(1.0, 1.0, 1.0);
  shadow.position.set(0.1, -0.12, -depth - 0.06);
  shadow.scale.multiplyScalar(1.005);

  // Chunky outline: slightly larger black slab sitting behind the face.
  const outlineGeometry = geometry.clone();
  const outline = new THREE.Mesh(outlineGeometry, edgeMaterial);
  outline.scale.set(1.06, 1.06, 1.2);
  outline.position.z = -0.03;

  group.add(shadow, outline, card);
  group.userData.materials = [faceMaterial, edgeMaterial];
  group.userData.geometries = [geometry, shadowGeometry, outlineGeometry];

  return group;
}

export function initDeck(canvas) {
  let renderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
  } catch (err) {
    document.documentElement.classList.add('no-webgl');
    return { dispose() {} };
  }
  if (!renderer || !renderer.getContext()) {
    document.documentElement.classList.add('no-webgl');
    return { dispose() {} };
  }

  const reduced = prefersReducedMotion();
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setClearAlpha(0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
  camera.position.set(0, 0.35, 9);

  scene.add(new THREE.AmbientLight(0xffffff, 2.1));
  const key = new THREE.DirectionalLight(0xffffff, 1.5);
  key.position.set(-4, 6, 7);
  scene.add(key);
  const fill = new THREE.DirectionalLight(0xffffff, 0.7);
  fill.position.set(5, -3, 4);
  scene.add(fill);

  const deck = new THREE.Group();
  scene.add(deck);

  const layout = { x: 0, y: 0, scale: 1, rotationY: -0.46, rotationX: -0.1 };

  function cardCount() {
    const w = window.innerWidth;
    if (w < 620) return 5;
    if (w < 1024) return 7;
    return 9;
  }

  let cards = [];
  let geometryBuilt = false;

  function clearDeck() {
    for (const c of cards) {
      deck.remove(c);
      for (const g of c.userData.geometries) g.dispose();
      for (const m of c.userData.materials) {
        if (m.map) m.map.dispose();
        m.dispose();
      }
    }
    cards = [];
  }

  function buildDeck() {
    clearDeck();
    const n = cardCount();
    const mid = (n - 1) / 2;

    for (let i = 0; i < n; i++) {
      const color = PALETTE[i % PALETTE.length];
      const glyph = GLYPHS[i % GLYPHS.length];
      const card = buildCard(color, glyph, { width: 2.3, height: 3.1, depth: 0.07 });

      const offset = i - mid;
      card.userData.base = {
        x: offset * 0.14,
        y: offset * 0.05,
        z: -i * 0.11,
        rz: offset * 0.055,
        ry: offset * 0.09,
      };
      card.userData.phase = i * 0.7;
      card.userData.springY = 2.6 + i * 0.35;
      card.userData.velY = 0;
      card.userData.springScale = 0.25;
      card.userData.velScale = 0;
      card.userData.springSpin = (i % 2 === 0 ? 1 : -1) * 0.55;
      card.userData.velSpin = 0;
      card.userData.delay = i * 0.055;
      card.userData.hoverPop = 0;

      deck.add(card);
      cards.push(card);
    }
    geometryBuilt = true;
  }

  /* ── Layout that responds to viewport ───────────────────────────────── */
  function resize() {
    const rect = canvas.getBoundingClientRect();
    const width = Math.max(rect.width, 1);
    const height = Math.max(rect.height, 1);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.setSize(width, height, false);

    camera.aspect = width / height;

    const wide = width >= 1024;
    if (wide) {
      camera.position.set(0, 0.3, 9.4);
      layout.x = 1.85;
      layout.y = 0.1;
      layout.scale = 0.94;
      deck.rotation.set(layout.rotationX, layout.rotationY, 0.03);
    } else {
      // Sub-1024px: the canvas is a wide banner below the copy, so centre the deck in it.
      camera.position.set(0, 0.15, 9.2);
      layout.x = 0.22;
      layout.y = 0;
      layout.scale = 1.45;
      deck.rotation.set(layout.rotationX, layout.rotationY, 0);
    }
    deck.position.set(layout.x, layout.y, 0);
    deck.scale.setScalar(layout.scale);

    camera.updateProjectionMatrix();
    if (cardCount() !== cards.length) buildDeck();
    if (reduced) render(0);
  }

  /* ── Interaction state ─────────────────────────────────────────────── */
  const raycaster = new THREE.Raycaster();
  const pointerNDC = new THREE.Vector2(99, 99);
  let hoveredIndex = -1;

  const state = {
    pointerX: 0,
    pointerY: 0,
    targetX: 0,
    targetY: 0,
    scroll: 0,
    scrollTarget: 0,
    visible: true,
    t: 0,
    lastAutoBounce: 0,
  };

  function onPointerMove(e) {
    if (reduced) return;
    state.targetX = (e.clientX / window.innerWidth - 0.5) * 2;
    state.targetY = (e.clientY / window.innerHeight - 0.5) * 2;

    const rect = canvas.getBoundingClientRect();
    if (
      e.clientX >= rect.left &&
      e.clientX <= rect.right &&
      e.clientY >= rect.top &&
      e.clientY <= rect.bottom
    ) {
      pointerNDC.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      pointerNDC.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(pointerNDC, camera);
      const hits = raycaster.intersectObjects(cards, true);
      if (hits.length > 0) {
        let obj = hits[0].object;
        while (obj.parent && obj.parent !== deck) obj = obj.parent;
        hoveredIndex = cards.indexOf(obj);
      } else {
        hoveredIndex = -1;
      }
    } else {
      hoveredIndex = -1;
    }
  }

  function triggerBounceRipple() {
    if (reduced) return;
    for (let i = 0; i < cards.length; i++) {
      const c = cards[i];
      const dir = i % 2 === 0 ? 1 : -1;
      c.userData.velY += 4.6 + (cards.length - i) * 0.35;
      c.userData.velScale += 2.6;
      c.userData.velSpin += dir * 4.2;
    }
  }

  function onCanvasPointerDown() {
    triggerBounceRipple();
  }

  function onScroll() {
    const rect = canvas.getBoundingClientRect();
    const vh = window.innerHeight || 1;
    // 0 → deck centred in view, 1 → scrolled a full viewport past it
    const raw = 1 - (rect.top + rect.height / 2) / vh;
    state.scrollTarget = Math.min(Math.max(raw, -0.4), 1.2);
  }

  /* ── Render ─────────────────────────────────────────────────────────── */
  function render(dt) {
    state.t += dt;

    const parallax = reduced ? 0 : 1;
    state.pointerX += (state.targetX - state.pointerX) * 0.05;
    state.pointerY += (state.targetY - state.pointerY) * 0.05;
    state.scroll += (state.scrollTarget - state.scroll) * 0.045;

    const s = state.scroll;
    const spread = 1 + Math.max(s, 0) * 1.35;

    deck.rotation.y = layout.rotationY + s * 0.55 + state.pointerX * 0.2 * parallax;
    deck.rotation.x = layout.rotationX + s * 0.22 + state.pointerY * -0.13 * parallax;
    deck.rotation.z = s * 0.14;

    const idleAmp = reduced ? 0 : 1;
    const stiffness = 135;
    const damping = 10.5;

    if (!reduced && state.t - state.lastAutoBounce > 2.8) {
      state.lastAutoBounce = state.t;
      triggerBounceRipple();
    }

    for (let i = 0; i < cards.length; i++) {
      const card = cards[i];
      const b = card.userData.base;
      const ph = card.userData.phase;
      const float = Math.sin(state.t * 1.15 + ph) * 0.08 * idleAmp;

      // Damped spring physics for entrance, hover pop, and click ripple
      if (!reduced && state.t >= card.userData.delay) {
        const ay = -stiffness * card.userData.springY - damping * card.userData.velY;
        card.userData.velY += ay * dt;
        card.userData.springY += card.userData.velY * dt;

        const targetScale = hoveredIndex === i ? 1.09 : 1.0;
        const as = -stiffness * (card.userData.springScale - targetScale) - damping * card.userData.velScale;
        card.userData.velScale += as * dt;
        card.userData.springScale += card.userData.velScale * dt;

        const ar = -110 * card.userData.springSpin - 9.5 * card.userData.velSpin;
        card.userData.velSpin += ar * dt;
        card.userData.springSpin += card.userData.velSpin * dt;

        const hoverTarget = hoveredIndex === i ? 0.42 : 0;
        card.userData.hoverPop += (hoverTarget - card.userData.hoverPop) * 0.16;
      } else if (reduced) {
        card.userData.springY = 0;
        card.userData.springScale = 1;
        card.userData.springSpin = 0;
        card.userData.hoverPop = 0;
      }

      const sc = Math.max(0.05, card.userData.springScale);
      card.scale.setScalar(sc);
      card.position.x = b.x * spread;
      card.position.y = b.y * spread + float - s * 0.35 + card.userData.springY + card.userData.hoverPop * 0.35;
      card.position.z = b.z * spread - Math.abs(b.x) * s * 0.5 + card.userData.hoverPop * 0.7;
      card.rotation.z = b.rz + Math.sin(state.t * 0.7 + ph) * 0.035 * idleAmp + card.userData.springSpin * 0.35;
      card.rotation.y = b.ry + Math.sin(state.t * 0.55 + ph) * 0.045 * idleAmp + card.userData.springSpin;
    }

    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }

  /* ── Loop with visibility + reduced-motion handling ────────────────── */
  let raf = null;
  let last = performance.now();

  function tick(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    render(dt);
    raf = requestAnimationFrame(tick);
  }

  function start() {
    if (reduced || raf || !state.visible) return;
    last = performance.now();
    raf = requestAnimationFrame(tick);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf);
    raf = null;
  }

  /* ── Wiring ─────────────────────────────────────────────────────────── */
  window.addEventListener('resize', resize, { passive: true });
  window.addEventListener('scroll', onScroll, { passive: true });
  window.addEventListener('pointermove', onPointerMove, { passive: true });
  window.addEventListener('cardly:bounce-deck', triggerBounceRipple);
  canvas.addEventListener('pointerdown', onCanvasPointerDown, { passive: true });

  const io = new IntersectionObserver(
    (entries) => {
      state.visible = entries[0].isIntersecting;
      if (state.visible) start();
      else stop();
    },
    { threshold: 0 }
  );
  io.observe(canvas);

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) stop();
    else start();
  });

  const motionQuery = window.matchMedia('(prefers-reduced-motion: reduce)');
  const onMotionChange = () => {
    if (motionQuery.matches) {
      stop();
      render(0);
    } else {
      start();
    }
  };
  motionQuery.addEventListener('change', onMotionChange);

  // Wait for the brand font so the glyphs land in Archivo Black, not a fallback.
  const fontsReady = document.fonts ? document.fonts.ready : Promise.resolve();

  buildDeck();
  resize();
  onScroll();

  if (reduced) {
    render(0);
  } else {
    render(0.016); // paint something immediately
    start();
    fontsReady.then(() => {
      buildDeck(); // rebuild textures now that the font is available
      resize();
      render(0);
    });
  }

  return {
    dispose() {
      stop();
      io.disconnect();
      window.removeEventListener('resize', resize);
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('cardly:bounce-deck', triggerBounceRipple);
      canvas.removeEventListener('pointerdown', onCanvasPointerDown);
      motionQuery.removeEventListener('change', onMotionChange);
      clearDeck();
      renderer.dispose();
    },
    get ready() {
      return geometryBuilt;
    },
  };
}
