/**
 * Cardly — landing page interactions.
 * No framework, no build step: this file runs as-is on Vercel's static hosting.
 * Deliberately a classic (non-module) script so the page stays fully interactive
 * even when opened straight off disk over file://, where ES modules are blocked.
 * Only the WebGL scene is an ES module, and it's imported on demand below.
 */

/* ── 3D hero deck (three.js, lazily loaded so the page paints first) ───── */
const canvas = document.getElementById('deckCanvas');
if (canvas && 'WebGLRenderingContext' in window) {
  import('./js/three-scene.js')
    .then(({ initDeck }) => {
      initDeck(canvas);
      // Only swap in the WebGL canvas if the scene actually initialised;
      // otherwise the static CSS deck in the hero stays put.
      if (!document.documentElement.classList.contains('no-webgl')) {
        document.documentElement.classList.add('webgl');
      }
    })
    .catch((err) => {
      console.warn('3D deck unavailable, keeping the static hero deck.', err);
      document.documentElement.classList.add('no-webgl');
    });
} else {
  document.documentElement.classList.add('no-webgl');
}

/* ── Mobile nav ───────────────────────────────────────────────────────── */
const burger = document.getElementById('navBurger');
const navLinks = document.getElementById('navLinks');

if (burger && navLinks) {
  const setOpen = (open) => {
    burger.setAttribute('aria-expanded', String(open));
    navLinks.classList.toggle('is-open', open);
  };

  burger.addEventListener('click', () => {
    setOpen(burger.getAttribute('aria-expanded') !== 'true');
  });

  navLinks.addEventListener('click', (e) => {
    if (e.target.closest('a')) setOpen(false);
  });

  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setOpen(false);
  });

  window.addEventListener('resize', () => {
    if (window.innerWidth > 999) setOpen(false);
  });
}

/* ── Scroll progress bar ──────────────────────────────────────────────── */
const progress = document.getElementById('scrollProgress');
if (progress) {
  const update = () => {
    const max = document.documentElement.scrollHeight - window.innerHeight;
    const ratio = max > 0 ? window.scrollY / max : 0;
    progress.style.transform = `scaleX(${Math.min(Math.max(ratio, 0), 1)})`;
  };
  window.addEventListener('scroll', update, { passive: true });
  window.addEventListener('resize', update, { passive: true });
  update();
}

/* ── Reveal on scroll ─────────────────────────────────────────────────── */
const revealables = Array.from(document.querySelectorAll('.reveal'));
if (revealables.length) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    revealables.forEach((el) => el.classList.add('is-visible'));
  } else {
    // IntersectionObserver does the work; a throttled scroll pass guarantees the
    // reveal even in environments where observer callbacks are delayed or batched.
    const pending = new Set(revealables);

    const pass = () => {
      const vh = window.innerHeight || 0;
      for (const el of pending) {
        const rect = el.getBoundingClientRect();
        if (rect.top < vh * 0.92 && rect.bottom > 0) {
          el.classList.add('is-visible');
          pending.delete(el);
          revealObserver.unobserve(el);
        }
      }
      if (!pending.size) window.removeEventListener('scroll', onScrollPass);
    };

    let queued = false;
    const onScrollPass = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        pass();
      });
    };

    const revealObserver = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (!entry.isIntersecting) return;
          entry.target.classList.add('is-visible');
          pending.delete(entry.target);
          revealObserver.unobserve(entry.target);
        });
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.12 }
    );

    revealables.forEach((el) => revealObserver.observe(el));
    window.addEventListener('scroll', onScrollPass, { passive: true });
    window.addEventListener('resize', onScrollPass, { passive: true });
    pass();

    // Tells the inline failsafe in <head> that the reveal system is running, so
    // it leaves the hidden state alone. If this line never runs, everything is
    // shown plainly instead of staying invisible.
    window.__cardlyRevealArmed = true;
  }
}

/* ── Theme switcher (mirrors THEMES in SettingsContext.tsx) ───────────── */
const themeButtons = document.querySelectorAll('.theme');
if (themeButtons.length) {
  const applyTheme = (id, persist = true) => {
    document.documentElement.setAttribute('data-theme', id);
    themeButtons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(btn.dataset.theme === id));
    });
    const themeMeta = document.querySelector('meta[name="theme-color"]');
    if (themeMeta) {
      const paper = getComputedStyle(document.body).backgroundColor;
      if (paper) themeMeta.setAttribute('content', paper);
    }
    if (persist) {
      try {
        localStorage.setItem('cardly-landing-theme', id);
      } catch (_) {
        /* storage blocked — not worth surfacing */
      }
    }
  };

  themeButtons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
  });

  try {
    const saved = localStorage.getItem('cardly-landing-theme');
    const known = ['default', 'bubblegum', 'ocean', 'lavender', 'tangerine', 'sunset'];
    if (saved && known.includes(saved)) applyTheme(saved, false);
  } catch (_) {
    /* ignore */
  }
}

/* ── Flashcard demo ───────────────────────────────────────────────────── */
const flipCard = document.getElementById('flipCard');

if (flipCard) {
  // Sample cards in the shape Cardly's generator returns: question / answer.
  const CARDS = [
    {
      question: "Which organelle produces most of a cell's ATP?",
      answer: 'The mitochondrion — via oxidative phosphorylation.',
    },
    {
      question: 'What does a p-value of 0.03 actually tell you?',
      answer:
        'That results this extreme would show up 3% of the time if the null hypothesis were true.',
    },
    {
      question: 'Why did the Tang dynasty collapse in 907 CE?',
      answer:
        'Regional military governors (jiedushi) grew strong enough to end central authority — plus famine and rebellion.',
    },
  ];

  const els = {
    tag: document.getElementById('flipTag'),
    question: document.getElementById('flipQuestion'),
    answer: document.getElementById('flipAnswer'),
    index: document.getElementById('flipIndex'),
    total: document.getElementById('flipTotal'),
    prev: document.getElementById('flipPrev'),
    next: document.getElementById('flipNext'),
  };

  let current = 0;
  let flipped = false;

  if (els.total) els.total.textContent = String(CARDS.length);

  const paint = () => {
    const card = CARDS[current];
    if (els.tag) els.tag.textContent = `Question ${current + 1}`;
    if (els.question) els.question.textContent = card.question;
    if (els.answer) els.answer.textContent = card.answer;
    if (els.index) els.index.textContent = String(current + 1);
    applyFlip();
  };

  const applyFlip = () => {
    flipCard.setAttribute('aria-pressed', String(flipped));
    flipCard.setAttribute(
      'aria-label',
      flipped
        ? `Answer shown: ${CARDS[current].answer}. Activate to flip back.`
        : `Flashcard question: ${CARDS[current].question}. Activate to reveal the answer.`
    );
  };

  const go = (step) => {
    current = (current + step + CARDS.length) % CARDS.length;
    flipped = false;
    paint();
  };

  flipCard.addEventListener('click', () => {
    flipped = !flipped;
    applyFlip();
  });

  if (els.prev) els.prev.addEventListener('click', () => go(-1));
  if (els.next) els.next.addEventListener('click', () => go(1));

  flipCard.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') go(-1);
    if (e.key === 'ArrowRight') go(1);
  });

  paint();
}

/* ── Copy clone command ───────────────────────────────────────────────── */
const copyBtn = document.getElementById('copyCmd');
if (copyBtn) {
  const label = document.getElementById('copyCmdLabel');
  const original = label ? label.textContent : '';

  copyBtn.addEventListener('click', async () => {
    const cmd = copyBtn.dataset.cmd || '';
    try {
      await navigator.clipboard.writeText(cmd);
    } catch (_) {
      // Fallback for browsers without the async clipboard API.
      const ta = document.createElement('textarea');
      ta.value = cmd;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try {
        document.execCommand('copy');
      } catch (_) {
        /* give up quietly */
      }
      document.body.removeChild(ta);
    }
    if (label) {
      label.textContent = 'Copied!';
      window.setTimeout(() => {
        label.textContent = original;
      }, 1600);
    }
  });
}

/* ── Footer year ──────────────────────────────────────────────────────── */
const year = document.getElementById('year');
if (year) year.textContent = String(new Date().getFullYear());

/* ── Interactive Fallback Deck ────────────────────────────────────────── */
const fallbackCards = Array.from(document.querySelectorAll('.fb-card'));

const triggerFallbackBounce = () => {
  fallbackCards.forEach((card, idx) => {
    card.classList.remove('is-bouncing');
    void card.offsetWidth; // reflow to restart CSS keyframe
    window.setTimeout(() => {
      card.classList.add('is-bouncing');
    }, idx * 55);
  });
};

fallbackCards.forEach((card) => {
  card.style.pointerEvents = 'auto';
  card.style.cursor = 'pointer';
  card.addEventListener('click', triggerFallbackBounce);
});

if (!window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
  window.setInterval(() => {
    if (document.hidden) return;
    triggerFallbackBounce();
  }, 3200);
}
