<div align="center">

# ✦ Shiro

**A living-wallpaper Windows 11 desktop planner that actually sits *behind* your windows, remembers your study notes locally with SQLite FTS5 RAG, and knows when to just hand your question to ChatGPT, Claude, or Antigravity.**

*Built with Tauri 2 · Rust · React · TypeScript · SQLite (FTS5) · Zero Python sidecars · Zero bloat.*

</div>

---

## Why I Built This (Instead of Just Using Notion Like a Normal Person)

Most productivity apps ask you to open a browser tab, fight 14 extensions, wait for Electron to eat 1.2 GB of RAM, and then politely remind you that you forgot to pay for AI search.

**Shiro** flips that around:
- It lives **directly on your desktop layer** (`alwaysOnBottom`, `skipTaskbar`, frameless, tray icon).
- Its entire backend is a **tiny compiled Rust binary** (~7 MB installer, zero runtime dependencies).
- It works **100% offline** — API keys are completely optional.
- Your journal and sleep data **never leave your laptop** (not even for "smart" summaries).

---

## Architecture at a Glance

```text
React + TypeScript (Vite)                    Rust Backend (Tauri 2)
─────────────────────────                    ──────────────────────
Left Nav Rail (Ctrl+1..4)    ◄── IPC ──►     SQLite + WAL (shiro.db)
  ├─ Dashboard (Shiro + Tasks)                 ├─ tasks.rs (College / Self-Study / Everyday)
  ├─ My Zone (Journal, Books, Timetable)       ├─ journal.rs (Argon2id + XChaCha20-Poly1305)
  ├─ My Stats (GH / LeetCode / CF)             ├─ study.rs (Markdown chunker + FTS5 BM25 RAG)
  └─ Study Companion (Bookshelf)               ├─ github.rs · dsa.rs · codeforces.rs
                                               ├─ hari.rs (local privacy filter + Gemini JSON)
2-Mode Live <video> Backdrop                   └─ voice.rs (ElevenLabs one-time MP3 cache)
  └─ light.mp4 / dark.mp4 (auto-paused)
```

---

## The Cool Technical Bits

### 1. Local RAG Without a 500 MB Vector DB
Inside **Study Companion**, add a subject book to the wall-mounted bookshelf, drop in `.md` lecture notes (or paste Markdown), and Shiro:
1. Splits notes cleanly by Markdown headings (`#`, `##`, `###`) with ~450-word overlapping chunks.
2. Indexes them inside **SQLite FTS5** (`study_chunks_fts`).
3. Runs **BM25-ranked retrieval** inside Rust in `< 5 ms` offline — zero embeddings API cost, zero Python/ChromaDB sidecar.
4. Returns the **top 3 matching chunks** with exact `[Subject · Heading]` citations, plus one-click buttons to hand that exact context straight to **ChatGPT**, **Claude**, or **Antigravity**.

### 2. "Shiro" Command Bar (`Ctrl+K`)
- Speaks **English & Hinglish** via structured JSON outputs (`serde` + `Zod` double validation).
- **Local privacy filter:** Sleep and journal text is blocked *before* any network request leaves your machine.
- **Instant external AI launcher (`open_external`):** Works **even without a Gemini key** — type `"Open Claude"`, `"Ask ChatGPT about binary trees"`, or `"Ask Antigravity to explain RAG"`.
- **Nothing saves silently:** Every AI-parsed task pauses at an editable confirmation preview.

### 3. Developer Stats (All Cached Offline)
- **GitHub:** Total contributions, current streak, today's count, 12-week heatmap.
- **LeetCode:** Total solved, Easy / Medium / Hard progress bars, streak, active days, global rank.
- **Codeforces:** Rating, max rating & rank, distinct accepted problems solved.

### 4. Encryption That Actually Means It
- Journal password is never stored directly — derived with **Argon2id** (`19 MiB` cost) and encrypted with **XChaCha20-Poly1305** entirely in Rust.
- Auto-locks after 5 minutes idle and whenever the window loses focus.

---

## Keyboard Shortcuts

| Shortcut | Action |
|---|---|
| `Ctrl + 1` | Dashboard |
| `Ctrl + 2` | My Zone (Journal, Reading Corner, Weekly Timetable) |
| `Ctrl + 3` | My Stats (GitHub, LeetCode, Codeforces) |
| `Ctrl + 4` | Study Companion (Wall Shelf & Local RAG) |
| `Ctrl + K` | Focus the **Ask Shiro** command bar |

---

## Optional Assets (Bring Your Own Vibe)
Shiro works right away with built-in Light & Dark ambient gradients. Want live wallpapers and an animated companion above the chat bar?
- **Live backdrops:** Drop looping muted H.264 `.mp4` videos at `public/backdrops/light.mp4` and `public/backdrops/dark.mp4` (plus optional `light-poster.jpg` / `dark-poster.jpg`). Auto-pauses when hidden or when `prefers-reduced-motion` is enabled.
- **Companion stage:** Drop transparent animated `.webp` clips + `scenes.json` into `public/companions/`.

---

## Build & Run

```powershell
npm install
npm run build
cargo test --manifest-path src-tauri/Cargo.toml
npm run tauri build
```

All user data lives cleanly at `%APPDATA%\com.harimohan.shiro\`. Add optional keys via **Tray → Open key file** (`GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `ELEVENLABS_VOICE_ID`).

---

## Privacy Note
- Journal entries, sleep logs, and exercise streaks stay **strictly local**.
- Only task commands, voice commands (*Tasks only*, discarded after request), and weekly task/reading stats are sent to Google Gemini when you configure a key.

---

<p align="center">
  <sub>Crafted with too much coffee, Rust compiler pep talks, and questionable sleep schedules.</sub>
  <br /><br />
  <img src="./signature.svg" alt="Built by Harimohan Mishra" width="100%" />
</p>
