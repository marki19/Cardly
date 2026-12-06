<div align="center">

  <!-- A stunning SVG Banner for Neo-Brutalist Vibe -->
  <a href="https://github.com/marki19/Cardly">
    <img src="https://capsule-render.vercel.app/api?type=waving&color=4ECDC4&height=250&section=header&text=Cardly&fontSize=90&fontColor=000&animation=fadeIn&fontAlignY=38&desc=AI-Powered%20Flashcards%20with%20a%20Punch&descAlignY=55&descAlign=62&stroke=000&strokeWidth=4" width="100%" alt="Cardly Banner" />
  </a>

  <br />

  <p>
    <strong>Cardly</strong> is a blazingly fast, beautifully chunky, <strong>Neo-Brutalist</strong> study companion designed to make learning actually fun. Generate interactive flashcards with AI, maintain your daily study streak, and master any topic effortlessly.
  </p>

  <p>
    <a href="#why-cardly">Why Cardly</a> •
    <a href="#features">Features</a> •
    <a href="#landing-page">Landing Page</a> •
    <a href="#tech-stack">Tech Stack</a> •
    <a href="#getting-started">Getting Started</a>
  </p>

  <!-- Badges -->
  <p>
    <img src="https://img.shields.io/badge/React_Native-20232A?style=for-the-badge&logo=react&logoColor=61DAFB" alt="React Native" />
    <img src="https://img.shields.io/badge/Expo-000020?style=for-the-badge&logo=expo&logoColor=white" alt="Expo" />
    <img src="https://img.shields.io/badge/Supabase-181818?style=for-the-badge&logo=supabase&logoColor=3ECF8E" alt="Supabase" />
    <img src="https://img.shields.io/badge/TypeScript-007ACC?style=for-the-badge&logo=typescript&logoColor=white" alt="TypeScript" />
  </p>

</div>

---

## ⚡ Features That Pack a Punch

<table width="100%">
  <tr>
    <td width="50%">
      <h3 align="center">🎨 Neo-Brutalist UI</h3>
      <p align="center">Bold colors, hard shadows, and chunky borders. An interface that refuses to be boring.</p>
    </td>
    <td width="50%">
      <h3 align="center">🧠 AI Flashcard Generation</h3>
      <p align="center">Turn any text, URL, or document into a deck of high-quality flashcards in seconds using AI.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3 align="center">🔥 Gamified Streaks</h3>
      <p align="center">Keep your learning momentum going with daily streaks, progress tracking, and interactive charts.</p>
    </td>
    <td width="50%">
      <h3 align="center">☁️ Real-time Cloud Sync</h3>
      <p align="center">Powered by Supabase. Your flashcards are instantly saved and synced across all your devices.</p>
    </td>
  </tr>
  <tr>
    <td width="50%">
      <h3 align="center">🔑 Bring Your Own Key (BYOK)</h3>
      <p align="center">Use our standard AI credits, or plug in your own OpenAI/Anthropic API keys for unlimited local generation.</p>
    </td>
    <td width="50%">
      <h3 align="center">💬 P2P File Sharing (WIP)</h3>
      <p align="center">Connect with friends, chat, and instantly share your custom flashcard decks with other users.</p>
    </td>
  </tr>
</table>

<br/>

## Why Cardly

> **Cardly turns the stack of PDFs you've been avoiding into flashcards you actually flip through — and a streak you don't want to break.**

- **From handout to memory in four taps.** Create a collection, import the document, hit Generate, review. No prompt engineering, no pasting paragraphs into a chatbot.
- **It reads the messy pages first.** A vision OCR pass handles scanned slides and bad scans before the flashcard engine ever sees them.
- **It doesn't care if the AI goes down.** The generator walks a provider list — Gemini, Groq, Mistral, NVIDIA, OpenRouter — until one answers, and reports which one did.
- **It keeps working offline.** Generated decks are hashed per file and cached on device, so a flight with no signal is still a study session.
- **It's loud on purpose.** Chunky borders, hard shadows, six themes. A study tool does not have to look like a spreadsheet.
- **Nothing is locked in.** Plug in your own OpenAI / Anthropic / Gemini key and generate on your own bill instead.

<p>
  <strong>Share copy:</strong>
  <em>“Cardly — AI flashcards with a punch. Drop in a PDF, get a deck, keep the streak.”</em>
</p>

<br/>

## 🛠️ Tech Stack

Cardly is built with a modern, scalable, and highly responsive technology stack.

- **Frontend:** React Native (Expo) & TypeScript
- **Backend as a Service:** Supabase (PostgreSQL, Auth, Storage, Edge Functions)
- **Styling:** Custom Neo-Brutalist CSS Engine
- **State Management:** React Hooks & Context API
- **AI Processing:** Deno-based Supabase Edge Functions
- **Landing Page:** Plain HTML / CSS / JS + [Three.js](https://threejs.org/), hosted on [Vercel](https://vercel.com/)

---

## Landing Page

The repo ships with a standalone marketing site in [`website/`](./website). Same Neo-Brutalist identity, built as plain HTML/CSS/JS so it has **no build step** and deploys to Vercel as static files.

<div align="center">
  <img src="./assets/splash.jpg" width="120" alt="Cardly icon" />
  <p><em>…plus a floating <strong>3D deck of flashcards</strong> rendered with three.js.</em></p>
</div>

| Section | What it does |
| :--- | :--- |
| **Hero** | Interactive three.js deck — extruded rounded cards with chunky black outlines and hard offset shadows, drawn from the app's own `FOLDER_COLORS` |
| **Inside the app** | A CSS mock of the real Home screen: collection grid, folder tabs, search bar |
| **Features** | The app's feature set, expanded with the reviewer toolbar, offline decks and Pomodoro |
| **Reviewer** | A working flip card (click or press <kbd>Enter</kbd>, arrow keys to change cards) plus the read-mode toolbar |
| **Themes** | Click any of the six palettes and the whole page recolors — it writes the same CSS custom properties the app's themes use |
| **Stack** | What it's built with, including Three.js and Vercel |

**Responsive & accessible by default:** fluid `clamp()` type, a nav that collapses into a menu on phones, `prefers-reduced-motion` support, a skip link, visible focus rings, a real `<button>` flip card, and a WebGL fallback that degrades to a plain hero.

### Deploy it

1. Push this repo to GitHub.
2. In Vercel, **Add New → Project** and import the repo.
3. Set **Root Directory** to `website`.
4. Framework Preset: **Other** — no build command, no output override.
5. **Deploy.**

Or from the CLI:

```bash
cd website
npx vercel deploy --prod
```

Full notes — including how to run it locally — live in [`website/README.md`](./website/README.md).

---

## 🚀 Getting Started

Follow these steps to get a local copy up and running.

<details>
<summary><strong>1. Prerequisites</strong></summary>
<br>

Make sure you have the following installed:
- [Node.js](https://nodejs.org/) (v18 or higher)
- [npm](https://www.npmjs.com/) or [yarn](https://yarnpkg.com/)
- [Supabase CLI](https://supabase.com/docs/guides/cli) (for local backend development)

</details>

<details>
<summary><strong>2. Clone & Install</strong></summary>
<br>

```bash
# Clone the repository
git clone https://github.com/marki19/Cardly.git

# Navigate to the project directory
cd Cardly

# Install dependencies
npm install
```

</details>

<details>
<summary><strong>3. Environment Setup</strong></summary>
<br>

1. Create a `.env` file in the root directory.
2. Add your Supabase credentials:
```env
EXPO_PUBLIC_SUPABASE_URL=your_supabase_project_url
EXPO_PUBLIC_SUPABASE_ANON_KEY=your_supabase_anon_key
```

</details>

<details>
<summary><strong>4. Run the App</strong></summary>
<br>

```bash
# Start the Expo development server
npx expo start
```
Use the Expo Go app on your phone, or run it on an iOS/Android simulator.

</details>

<details>
<summary><strong>5. Optional: run the landing page</strong></summary>
<br>

```bash
# Zero build step — just serve the folder
npx serve website
```

See [`website/README.md`](./website/README.md) for the Vercel deployment steps.

</details>

---

<div align="center">
  <img src="https://capsule-render.vercel.app/api?type=waving&color=FF6B8B&height=150&section=footer&text=Start%20Learning&fontSize=50&fontColor=FFF" width="100%" alt="Footer Banner" />
  <br/>
  <p>Built with ❤️ by <a href="https://github.com/marki19">marki19</a></p>
  <p><a href="./website">Landing page source</a> • <a href="#why-cardly">Why Cardly</a> • <a href="#top">Back to top</a></p>
</div>
