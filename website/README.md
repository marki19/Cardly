# Cardly — landing page

A static, zero-build landing page for the Cardly app. Neo-Brutalist, responsive, and
hosted on Vercel. Kept completely separate from the Expo app so nothing here touches
Metro, EAS or the native projects.

```
website/
├── index.html        # markup + SEO/OG tags
├── styles.css        # design tokens taken from the app's themes
├── main.js           # nav, theme switcher, flashcard demo, reveal-on-scroll
├── js/
│   └── three-scene.js  # the floating 3D card deck in the hero
├── assets/
│   └── cardly-logo.jpg # app icon (copied from ../assets/splash.jpg)
├── vercel.json       # static hosting config (clean URLs, security headers)
└── robots.txt
```

## Run it locally

There is no build step, and `main.js` is a plain script (not an ES module) on purpose:
the nav, theme switcher and flashcard demo stay interactive even when you just
double-click `index.html`. Only the 3D deck needs a real origin — browsers refuse to
load ES modules over `file://` — so over `file://` the hero falls back to a static CSS
card deck and the scroll animations don't run.

For the full experience, serve the folder over HTTP:

```bash
# from the repository root
npx serve website
# or
bunx serve website
# or use any static server, e.g.
python -m http.server 3000 --directory website
```

Then open <http://localhost:3000>.

## Deploy to Vercel

The page is plain HTML/CSS/JS, so Vercel deploys it with no build command.

**Option A — dashboard (recommended)**

1. Push the repo to GitHub.
2. On [vercel.com](https://vercel.com) → **Add New… → Project** → import the repo.
3. Set **Root Directory** to `website`.
4. Framework Preset: **Other**. Build Command: *empty*. Output Directory: *`.`
   (the root directory)*.
5. Deploy.

**Option B — CLI**

```bash
cd website
npx vercel deploy --prod
```

**Option C — `vercel.json` at the repo root** (only if you cannot change the Root
Directory in the dashboard):

```json
{
  "buildCommand": null,
  "outputDirectory": "website"
}
```

Vercel's CDN serves the static files, `cleanUrls` strips `.html`, and `assets/`
is cached immutably.

## Design notes

- **Palette** is copied verbatim from the app — `THEMES` in
  `src/context/SettingsContext.tsx` and `FOLDER_COLORS` in `src/types/index.ts`.
- **Type** is Archivo Black (headings) + Archivo (body); the app loads
  `@expo-google-fonts/archivo-black`.
- **Layout law**: 4px black borders, hard offset shadows, no blur. Same as in-app.
- **The hero deck** is three.js core only (no addons, no post-processing). Cards are
  extruded rounded rectangles with a black slab behind them for the chunky outline and
  a nudged black silhouette for the hard shadow.
- **The theme switcher** on the page rewrites the same CSS custom properties the app's
  palettes use, so what you pick is what the app ships.

## Accessibility & performance

- Skip link, visible focus rings, semantic landmarks, labelled controls.
- The flashcard is a real `<button>` with `aria-pressed`; arrow keys change cards.
- `prefers-reduced-motion` disables the marquee, reveals and the 3D animation loop
  (a single static frame is rendered instead).
- The 3D canvas pauses via `IntersectionObserver` when scrolled away and on tab blur.
- Device pixel ratio is capped at 2, card count scales with viewport width, and the
  scene degrades to a plain hero if WebGL is unavailable.

## Fail-safe behaviour

Nothing on this page depends on JavaScript to be readable:

| Situation | What happens |
| :--- | :--- |
| **JS disabled** | Every section renders. The hero shows the static CSS deck. |
| **Opened over `file://`** | Everything renders *and* every interaction works (the module fails, so the hero uses the static CSS deck). Content is still un-hidden by the inline failsafe in `<head>` if `main.js` hasn't armed the reveal within 1.5s. |
| **No WebGL / three.js CDN blocked** | The hero keeps the static CSS card deck; the canvas is dropped. |
| **Slow device** | Reveals, marquee and the 3D loop all respect `prefers-reduced-motion`. |
