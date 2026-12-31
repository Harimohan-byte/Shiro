<p align="center"><img src="Shiro-Banner.png" alt="Shiro, engineered by Harimohan Mishra" width="100%"></p>

<h1 align="center">Shiro · Local-First AI Desktop Workspace</h1>

<p align="center">
  <b>Your desktop wallpaper, turned into a private productivity OS with local SQLite FTS5 RAG, agentic AI handoff, and live developer stats.</b><br>
  Tauri 2 + Rust · Zero Python sidecars · Offline-first · English &amp; Hinglish voice commands · Argon2id + XChaCha20-Poly1305 journal
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Tauri-2.x-24C8DB?logo=tauri&logoColor=white" alt="Tauri 2">
  <img src="https://img.shields.io/badge/Backend-Rust-000000?logo=rust&logoColor=white" alt="Rust">
  <img src="https://img.shields.io/badge/UI-React%20%2B%20TypeScript-3178C6?logo=typescript&logoColor=white" alt="React and TypeScript">
  <img src="https://img.shields.io/badge/RAG-SQLite%20FTS5%20(BM25)-003B57?logo=sqlite&logoColor=white" alt="SQLite FTS5">
  <img src="https://img.shields.io/badge/Crypto-Argon2id%20%2B%20XChaCha20-16A34A" alt="Argon2id and XChaCha20">
  <img src="https://img.shields.io/badge/Installer-~10.1%20MB%20NSIS-F59E0B" alt="Installer size">
  <img src="https://img.shields.io/badge/Release-v3.4.0-38BDF8" alt="Release v3.4.0">
</p>

> **Harimohan Mishra** · IIIT Naya Raipur · Built to explore **LLM engineering, local-first RAG, agentic tool handoff, and Rust desktop systems** — starting from a simple 2027 planner idea and growing into a full daily workspace.

<p align="center">
  <a href="#1-the-problem"><kbd> Problem </kbd></a>
  <a href="#2-the-idea"><kbd> Architecture </kbd></a>
  <a href="#3-engineering-highlights"><kbd> Engineering </kbd></a>
  <a href="#4-study-companion--local-rag"><kbd> Local RAG </kbd></a>
  <a href="#5-run--install"><kbd> Run it </kbd></a>
  <a href="#8-limitations-stated-honestly"><kbd> Limitations </kbd></a>
</p>

---

## 1. The problem

Most student and developer productivity setups break down across too many disconnected tools:

| Everyday friction | What usually happens |
|---|---|
| Heavy browser/Electron apps | 1+ GB RAM just to check today's tasks and timetable |
| Cloud-first AI notes | Uploading private journals, sleep logs, and lecture PDFs to third-party servers |
| Fragmented study workflow | Notes in one folder, tasks in another, GitHub/LeetCode/Codeforces across three tabs |
| Heavy RAG demos | Shipping a 500 MB Python + vector DB stack just to search a few Markdown files |

**Shiro** solves all four by living directly on the Windows 11 desktop layer (`alwaysOnBottom`, `skipTaskbar`, system tray) inside a **~6.7 MB compiled Rust + WebView2 installer** with zero mandatory cloud dependencies.

---

## 2. The idea

> [!IMPORTANT]
> **The desktop is the workspace. Rust owns the data and secrets. The AI layer assists — it never silently commits or exfiltrates private data.**

```mermaid
flowchart LR
    U["User<br/>Typed · Voice (EN/Hinglish) · Click"] --> UI["React + TypeScript UI<br/>4-Page Nav · Light & Dark"]
    UI <-->|"Typed Tauri IPC"| R["Rust Core (shiro_lib)"]

    subgraph Local["100% Local on Laptop"]
        R --> DB["SQLite + WAL<br/>shiro.db"]
        R --> FTS["SQLite FTS5<br/>BM25 Local RAG"]
        R --> CRY["Argon2id + XChaCha20<br/>Journal Vault"]
        R --> FLT["Local Privacy Filter<br/>blocks sleep & journal"]
    end

    subgraph Optional["Optional External Integrations"]
        FLT -->|"sanitized task text/audio"| GEM["Google Gemini<br/>Structured JSON"]
        R --> EL["ElevenLabs TTS<br/>one-time MP3 cache"]
        R --> DEV["Public APIs<br/>GitHub · LeetCode · Codeforces"]
        R --> EXT["Agent Handoff<br/>ChatGPT · Claude · Antigravity"]
    end

    classDef local fill:#0f766e,stroke:#5eead4,color:#fff
    classDef opt fill:#b45309,stroke:#fcd34d,color:#fff
    class DB,FTS,CRY,FLT local
    class GEM,EL,DEV,EXT opt
```

### Layer breakdown

| Layer | Responsibility | Key files |
|---|---|---|
| **Desktop Shell** | Frameless work-area window, tray icon, autostart, single instance, notifications | `src-tauri/src/lib.rs`, `tauri.conf.json` |
| **Data & Vault** | Versioned SQLite migrations (`v1`–`v7`), Argon2id + XChaCha20-Poly1305 journal encryption | `src-tauri/src/db.rs`, `journal.rs`, `backup.rs` |
| **Planner Core** | College / Self-Study / Everyday tasks, due-date badges, sleep dial, exercise streak, timetable | `tasks.rs`, `sleep.rs`, `exercise.rs`, `timetable.rs` |
| **Local RAG Engine** | Markdown heading chunking (~450 words, 50-word overlap) + SQLite FTS5 BM25 retrieval | `src-tauri/src/study.rs`, `StudyCompanionView.tsx` |
| **AI & Voice Layer** | Local privacy filter, structured JSON validation (`serde` + `Zod`), external agent launcher, MP3 caching | `hari.rs`, `voice.rs`, `HariBar.tsx` |
| **Dev Stats Hub** | Public profile fetchers + offline SQLite cache for GitHub, LeetCode, and Codeforces | `github.rs`, `dsa.rs`, `codeforces.rs`, `MyStatsView.tsx` |

---

## 3. Engineering highlights

### 3.1 Structured LLM commands & confirmation-gated actions
- Every typed or voice command (English or Hinglish) passes through a **local privacy filter** *before* any API call — sleep and journal text never leave the machine.
- Responses are constrained with a **Gemini JSON response schema** and validated **twice** (`serde` in Rust + `Zod` in TypeScript).
- **Nothing saves silently:** every AI-extracted task pauses at an editable preview card for explicit confirmation.
- **No-key fallback:** the app works completely without any API key; when quota/offline errors happen, the manual form opens prefilled.

### 3.2 Agentic external handoff (`open_external`)
Say or type:
- `"Open Claude"` → launches Claude with confirmation.
- `"Ask ChatGPT about binary trees"` → opens ChatGPT with the query prefilled (`?q=`).
- `"Ask Antigravity to explain RAG"` → copies prompt to clipboard and opens Antigravity.

A **local fast-path parser** handles these commands instantly in Rust — even with **no Gemini API key configured**.

### 3.3 Secret isolation by architecture
- API keys live exclusively in `%APPDATA%\com.harimohan.shiro\.env` and are read **only by the Rust backend**.
- Zero keys reach the web view, `VITE_*` variables, logs, installer, or git history.
- Journal text is encrypted at rest with **Argon2id** (`19 MiB` cost) + **XChaCha20-Poly1305** and auto-locks after 5 minutes idle or on window blur.

### 3.4 Developer stats (offline-cached)
| Platform | Metrics tracked | Source |
|---|---|---|
| **GitHub** | Last-year contributions, today's count, current & best streak, 12-week heatmap | Public contribution calendar (no token needed) |
| **LeetCode** | Total solved, Easy / Medium / Hard progress bars, streak, active days, global rank | Public GraphQL endpoint |
| **Codeforces** | Rating, max rating & rank, distinct accepted problems solved | Official public Codeforces REST API |

### 3.5 Performance & UX craft
- **2 dedicated high-contrast palettes** (**Light** & **Dark**) designed for clear readability across glassmorphic cards (`~16:1–17:1` primary contrast).
- **Live `<video>` backdrop ready** (`light.mp4` / `dark.mp4`) with automatic pause on window hide and `prefers-reduced-motion`.
- **Animated companion stage** above the command bar with fresh-Blob WebP restart logic and zero click interception (`pointer-events: none`).
- **One-time voice caching:** ElevenLabs fixed reminder phrases are generated once and replayed offline forever afterward.

---

## 4. Study Companion & Local RAG

Rather than bundling a heavy Python runtime or a 500 MB vector database for personal lecture notes, **Shiro** implements a crisp, zero-dependency local RAG pipeline in Rust + SQLite:

```mermaid
flowchart LR
    MD["Markdown Notes<br/>(.md upload or paste)"] --> CHK["Heading + 450-Word Chunker<br/>(50-word overlap)"]
    CHK --> FTS["SQLite FTS5 Index<br/>study_chunks_fts"]
    Q["User Question"] --> BM25["BM25 Ranked Search<br/>&lt; 5 ms offline"]
    FTS --> BM25
    BM25 --> TOP3["Top 3 Grounded Chunks<br/>[Subject · Heading]"]
    TOP3 --> AG["One-Click Context Handoff<br/>ChatGPT · Claude · Antigravity"]
```

- **Wall-mounted wooden bookshelf:** Each book spine represents a subject; clicking pulls open its indexed chunks.
- **Optional PDF conversion via [MinerU](https://github.com/opendatalab/MinerU):** To keep the Shiro installer tiny (~6.7 MB), PDF parsing is delegated to the optional `mineru-kit` CLI (`mineru-kit parse notes.pdf -o notes.md --tier standard`). Shiro auto-detects MinerU if installed and otherwise displays exact setup steps in-app.

---

## 5. Run & install

### Pre-built Windows 11 Installer
The final NSIS installer (`Shiro_3.4.0_x64-setup.exe`) will be attached under **GitHub Releases**.
- Creates a **Desktop shortcut**, **Start Menu shortcut**, and standard **Windows Apps** uninstall entry.
- Reinstalling preserves all user data in `%APPDATA%\com.harimohan.shiro\`.
- Toggle **Start with Windows** anytime inside **Settings**.

### Build from source
```powershell
git clone https://github.com/Harimohan-byte/Shiro.git
cd Shiro
npm install
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

**Optional API keys:** Right-click the tray icon → **Open key file** and add `GEMINI_API_KEY=` (and optionally `ELEVENLABS_API_KEY=` + `ELEVENLABS_VOICE_ID=`).

---

## 6. Keyboard shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + 1` | Dashboard (Shiro, Tasks, Sleep Dial, Exercise) |
| `Ctrl + 2` | My Zone (Journal, Reading Corner, Weekly Timetable) |
| `Ctrl + 3` | My Stats (GitHub, LeetCode, Codeforces) |
| `Ctrl + 4` | Study Companion (Wall Shelf & Local RAG) |
| `Ctrl + K` | Focus the **Ask Shiro** command bar |

---

## 7. Repository structure

```text
Shiro/
├── public/
│   ├── shiro-logo.png            # App logo (256px web copy)
│   ├── backdrops/                # Optional light.mp4 / dark.mp4 live wallpapers
│   └── companions/               # Transparent animated WebP clips + scenes.json
├── src/
│   ├── App.tsx                   # Left nav rail, shortcuts, 2-mode theme shell
│   ├── styles/                   # Dedicated high-contrast Light & Dark tokens
│   ├── lib/                      # Typed Tauri IPC wrapper & IST date utilities
│   ├── types/                    # Zod schemas matching Rust serde contracts
│   └── components/               # Dashboard, My Zone, My Stats, Study Shelf, Shiro Bar
└── src-tauri/
    ├── icons/                    # Generated Windows/macOS/mobile icons from Shiro-Logo.png
    └── src/
        ├── lib.rs                # Tauri commands, tray, autostart, schedulers
        ├── db.rs                 # SQLite WAL + migrations v1–v7 + FTS5 table
        ├── study.rs              # Markdown chunker + BM25 RAG + MinerU CLI check
        ├── hari.rs               # Privacy filter + Gemini structured output + open_external
        ├── journal.rs            # Argon2id + XChaCha20-Poly1305 encrypted vault
        ├── github.rs · dsa.rs · codeforces.rs
        ├── tasks.rs · sleep.rs · exercise.rs · timetable.rs · books.rs · review.rs
        └── voice.rs · config.rs · backup.rs
```

---

## 8. Limitations (stated honestly)

- **Lexical RAG, not dense embeddings.** SQLite FTS5 BM25 is blazingly fast and exact for technical notes, formulas, and definitions, but it does not perform semantic synonym matching like a vector embedding model.
- **PDF parsing is optional.** MinerU (`2–3 GB` model weights) is intentionally not bundled to preserve a lightweight installer footprint.
- **Windows-first target.** Desktop-layer windowing (`alwaysOnBottom`, `skipTaskbar`) and NSIS packaging are built and tested on Windows 11.
- **Public stats scraping.** GitHub contributions rely on the public contribution calendar HTML; if GitHub changes its markup, private-token GraphQL fallback would be needed.

---

## 9. Roadmap

- Semantic hybrid search (optional local embeddings alongside FTS5 BM25).
- Live `.mp4` Light (daylight) & Dark (starry bonfire) backdrop showcase assets.
- One-click GitHub Release auto-update flow.
- Cross-platform Linux/macOS packaging tweaks.

---

## 10. Privacy by design

- **Journal, sleep logs, and exercise streaks never leave the device.**
- **Local privacy filter** blocks personal diary/sleep phrases before any Gemini call.
- **Voice commands** are labeled *Tasks only* and audio buffers are dropped immediately after the request.
- **Weekly review** computes aggregate task & reading stats only — zero sleep or journal queries exist inside `review.rs`.

---

## 11. Credits

- **Built with:** [Tauri 2](https://v2.tauri.app/), [Rust](https://www.rust-lang.org/), [React](https://react.dev/), [TypeScript](https://www.typescriptlang.org/), [SQLite FTS5](https://www.sqlite.org/fts5.html), [Argon2](https://github.com/RustCrypto/password-hashes), [XChaCha20-Poly1305](https://github.com/RustCrypto/AEADs), [Zod](https://zod.dev/), [Google Gemini](https://ai.google.dev/), [ElevenLabs](https://elevenlabs.io/), [MinerU](https://github.com/opendatalab/MinerU).
- **Engineered by:** Harimohan Mishra ([@Harimohan-byte](https://github.com/Harimohan-byte)) · IIIT Naya Raipur.

<p align="center"><img src="signature.svg" alt="Engineered by Harimohan Mishra" width="100%"></p>
