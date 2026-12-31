# Shiro — Technical Deep Dive & Architecture Reference

> **Engineered by Harimohan Mishra** · IIIT Naya Raipur  
> Repository: [github.com/Harimohan-byte/Shiro](https://github.com/Harimohan-byte/Shiro) · Release: `v3.5.0` · Installer: `~11.31 MiB` NSIS (Windows 11)

This document answers the core engineering questions behind **Shiro** — *why* each technology was chosen, *how* the subsystems work under the hood, and what concrete trade-offs were made to ship a fast, private, local-first AI desktop workspace.

---

## Table of Contents

1. [System Architecture Overview](#1-system-architecture-overview)
2. [Why Did We Use Rust?](#2-why-did-we-use-rust)
3. [What Is Tauri 2 (and Why Not Electron)?](#3-what-is-tauri-2-and-why-not-electron)
4. [What Does "Zero-Python RAG" Mean?](#4-what-does-zero-python-rag-mean)
5. [What Is Argon2id (and How Journal Encryption Works)?](#5-what-is-argon2id-and-how-journal-encryption-works)
6. [SQLite, WAL Mode & Schema Migrations (v1–v7)](#6-sqlite-wal-mode--schema-migrations-v1v7)
7. [AI Assistant, Structured Outputs & Local Privacy Filtering](#7-ai-assistant-structured-outputs--local-privacy-filtering)
8. [Multi-Agent Orchestration & Native Windows Handoff](#8-multi-agent-orchestration--native-windows-handoff)
9. [ElevenLabs Voice Caching Pipeline](#9-elevenlabs-voice-caching-pipeline)
10. [Frontend Architecture (React 19, TypeScript, Zod, CSS)](#10-frontend-architecture-react-19-typescript-zod-css)
11. [Developer Stats, Timetable & Optional MinerU Integration](#11-developer-stats-timetable--optional-mineru-integration)
12. [Security Model & Secret Isolation](#12-security-model--secret-isolation)
13. [Key Engineering Trade-Offs & Honest Limitations](#13-key-engineering-trade-offs--honest-limitations)

---

## 1. System Architecture Overview

Shiro uses a **two-process desktop architecture** where the React/TypeScript UI never touches the filesystem, SQLite database, OS registry, or API keys directly. All privileged operations live in the compiled **Rust backend** and are exposed through typed **Tauri IPC commands**.

```mermaid
flowchart TB
    subgraph UI["Frontend (WebView2 — Untrusted Boundary)"]
        R["React 19 + TypeScript + Vite"]
        Z["Zod Runtime Schema Validation"]
        C["CSS Variables (Light / Dark)"]
        V["BackdropLayer (.mp4) + CompanionLayer (.webp)"]
    end

    subgraph IPC["Tauri 2 IPC Bridge (JSON + serde)"]
        CMD["Typed #[tauri::command] Handlers"]
    end

    subgraph RUST["Backend (Native Rust Process — Trusted Boundary)"]
        CFG["config.rs<br/>.env Key Loader"]
        DB["db.rs<br/>SQLite WAL + Migrations v1–v7"]
        RAG["study.rs<br/>Markdown Chunker + FTS5 BM25"]
        CRYPTO["journal.rs<br/>Argon2id + XChaCha20-Poly1305"]
        AI["hari.rs<br/>Privacy Filter + Gemini JSON Schema"]
        VOICE["voice.rs<br/>ElevenLabs MP3 Cache"]
        EXT["lib.rs<br/>AppID Launcher + Native Clipboard"]
        STATS["github.rs / dsa.rs / codeforces.rs"]
    end

    R --> Z --> CMD
    CMD --> CFG & DB & RAG & CRYPTO & AI & VOICE & EXT & STATS
    RAG --> DB
    CRYPTO --> DB
```

**Core boundary rule:** API keys exist *only* inside `%APPDATA%\com.harimohan.shiro\.env`, are read *only* by Rust (`config.rs`), and are *never* passed across IPC to the web view. The UI only receives boolean flags (`has_gemini_key`, `has_elevenlabs_key`).

---

## 2. Why Did We Use Rust?

Rust serves as Shiro's native backend (`src-tauri/src/`) for five concrete reasons:

| Reason | How it directly benefits Shiro |
|---|---|
| **Memory safety without a garbage collector** | Zero GC pauses while sitting persistently in the Windows desktop layer (`alwaysOnBottom`, `skipTaskbar`), and cryptographic key buffers can be explicitly zeroed (`key.fill(0)`) on lock. |
| **Tiny, fast native binaries** | With LTO and stripping enabled in `Cargo.toml`, the entire backend + React UI + video/companion assets compile down to an **`~11.31 MiB` NSIS installer** instead of 150–500 MB. |
| **Built-in SQLite + FTS5 via `rusqlite`** | Using `rusqlite = { version = "0.32", features = ["bundled"] }` compiles SQLite (including the **FTS5** full-text search engine) straight into the binary. Users don't need to install SQLite, Python, or Node.js. |
| **First-class OS & crypto ecosystem** | Clean, audited crates (`argon2`, `chacha20poly1305`, `tokio`, `reqwest` with `rustls-tls`) plus direct Windows API/process interop (`CREATE_NO_WINDOW`, `reg query`, `Get-StartApps`, `Set-Clipboard`). |
| **Compile-time concurrency & error safety** | `Mutex<Connection>` for SQLite and `Mutex<Option<[u8; 32]>>` for the journal session key prevent data races at compile time across async `tokio` tasks and UI calls. |

### Release Profile Optimization (`src-tauri/Cargo.toml`)
```toml
[profile.release]
codegen-units = 1   # Maximum cross-module optimization
lto = true          # Link-Time Optimization strips unused code
opt-level = 3       # Maximum runtime speed
panic = "abort"     # Drops unwinding tables to shrink binary size
strip = true        # Removes debug symbols from final exe
```

---

## 3. What Is Tauri 2 (and Why Not Electron)?

**Tauri 2** is a cross-platform desktop application framework that pairs a **native Rust backend** with the **operating system's built-in web engine** — on Windows 11, that's **Microsoft Edge WebView2**.

| Dimension | Electron | Tauri 2 (Shiro) |
|---|---|---|
| Browser runtime | Bundles a full Chromium binary per app | Reuses Windows 11's built-in WebView2 |
| Backend language | Node.js | Compiled Rust |
| Installer size | Typically 120–250 MB+ | **~11.31 MiB** (including video backdrops & companions) |
| Idle RAM footprint | High (full Chromium + V8 + Node) | Low (single system WebView2 + native Rust) |
| Security model | Broad Node access unless tightly isolated | Capability-based permissions + strict IPC boundary |

**Tauri 2 features Shiro uses:**
- **Plugins:** `tauri-plugin-opener` (URLs & browser fallback), `tauri-plugin-autostart` (Start with Windows), `tauri-plugin-single-instance` (prevents duplicate windows), `tauri-plugin-notification` (due reminders).
- **Frameless desktop-layer window:** Configured in `tauri.conf.json` with `decorations: false`, `alwaysOnBottom: true`, `skipTaskbar: true`, `shadow: false`, plus a system tray icon to show/hide anytime.
- **Strict CSP:** Limits network connections strictly to local IPC (`connect-src 'self' ipc: http://ipc.localhost`).

---

## 4. What Does "Zero-Python RAG" Mean?

Most student/prototype RAG (Retrieval-Augmented Generation) apps ship a **heavy Python backend** (`FastAPI` + `PyTorch` + `sentence-transformers` + `ChromaDB`/`FAISS`), easily adding **500 MB–2 GB** of dependencies just to search personal lecture notes.

**Zero-Python RAG** means the *entire* ingestion, chunking, indexing, ranking, and context-assembly pipeline runs **natively inside Shiro's Rust binary and embedded SQLite database** — with **zero Python runtime, zero external vector database, zero GPU requirement, and zero internet needed**.

### Step-by-step pipeline in `src-tauri/src/study.rs`

1. **Subject Bookshelf Storage:**  
   Notes belong to subject books (`study_books` table: `id`, `subject`, `color`, `created_at`).
2. **Heading-Aware Markdown Chunking (`chunk_markdown`):**
   - Splits documents cleanly on `#`, `##`, and `###` Markdown headings so concepts stay semantically grouped.
   - Caps each chunk at **450 words**.
   - If a section exceeds 450 words, it uses a **sliding window with 50-word overlap** (`start += 400`) so definitions straddling chunk boundaries aren't cut in half.
3. **Dual Write into SQLite + FTS5:**
   - Raw chunks go into `study_chunks` (for displaying full book contents).
   - Searchable tokens go into the virtual table `study_chunks_fts`:
     ```sql
     CREATE VIRTUAL TABLE IF NOT EXISTS study_chunks_fts USING fts5(
         chunk_id UNINDEXED,
         book_id UNINDEXED,
         book_subject,
         heading,
         content
     );
     ```
4. **Query Sanitization (`build_fts_query`):**
   - Strips punctuation, ignores 1-character tokens, lowercases words, quotes each term to prevent FTS5 syntax injection, and joins them with `OR`.
5. **BM25 Ranking (`search_top_chunks`):**
   ```sql
   SELECT chunk_id, book_id, book_subject, heading, content
   FROM study_chunks_fts
   WHERE study_chunks_fts MATCH ?1
   ORDER BY bm25(study_chunks_fts)
   LIMIT 3;
   ```
   - **Why BM25?** For technical study notes (e.g., *"Constructors"*, *"Deadlock"*, *"B+ Tree"*), exact-term + inverse-document-frequency ranking (BM25) is blazingly fast (sub-millisecond), deterministic, and completely offline.
6. **Selective Context Injection:**  
   Only the **Top 3 chunks** are formatted into the prompt and sent to ChatGPT, Claude, or Antigravity — keeping prompts small, focused, and accurate.

*(Note: For PDFs, Shiro checks whether the optional external CLI tool **MinerU** is installed via `mineru-kit --version` / `mineru --version`. If missing, it shows installation instructions instead of bloating the installer with multi-GB PDF/OCR models.)*

---

## 5. What Is Argon2id (and How Journal Encryption Works)?

**Argon2id** is the winner of the **Password Hashing Competition (PHC)** and the modern **OWASP-recommended Key Derivation Function (KDF)**. It combines:
- **Argon2d** (data-dependent memory access → resists **GPU/ASIC brute-force cracking**)
- **Argon2i** (data-independent memory access → resists **side-channel timing attacks**)

### How Shiro encrypts your Journal (`src-tauri/src/journal.rs`)

1. **First-run setup (`setup_password`):**
   - Generates a fresh **16-byte cryptographically random salt** via `rand::thread_rng()`.
   - Derives a **256-bit (32-byte) encryption key** using **Argon2id v0x13** with OWASP baseline parameters:
     - Memory cost (`m`): **`19,456 KiB` (19 MiB)**
     - Time cost / iterations (`t`): **`2`**
     - Parallelism (`p`): **`1`**
   - Encrypts a known verifier string (`b"planner-2027-journal-verified-v1"`) with that key and saves `{salt, kdf_params, verifier}` in `journal_meta`. **The plaintext password is never stored anywhere.**
2. **Authenticated Encryption (`XChaCha20-Poly1305`):**
   - Every journal entry is encrypted with **XChaCha20-Poly1305** (AEAD — provides both confidentiality and tamper detection).
   - Uses a unique **24-byte (192-bit) random nonce** per entry, eliminating nonce-collision risk even across thousands of saves.
   - Only Base64-encoded `(nonce, ciphertext)` are written to SQLite (`journal_entries`).
3. **Unlock & Session Lifecycle:**
   - On unlock, Rust re-derives the 32-byte key from the entered password + stored salt and verifies it by decrypting the verifier string.
   - The key lives strictly in RAM inside `JournalSession(Mutex<Option<[u8; 32]>>)`.
   - On lock (`lock()`), Shiro explicitly wipes the key from memory using `key.fill(0)`.

**Why not SHA-256 or AES-CBC?**  
Fast hashes like SHA-256 let attackers test billions of guesses per second on a GPU; Argon2id intentionally forces 19 MiB of RAM per guess. Unauthenticated modes like AES-CBC can be silently tampered with; XChaCha20-Poly1305 rejects any modified ciphertext immediately.

---

## 6. SQLite, WAL Mode & Schema Migrations (v1–v7)

Shiro stores all user state in a single portable file: `%APPDATA%\com.harimohan.shiro\shiro.db`.

- **WAL Mode (`PRAGMA journal_mode = WAL;`):** Write-Ahead Logging lets reads proceed concurrently without blocking writes and significantly reduces disk corruption risk during unexpected shutdowns.
- **Foreign Keys (`PRAGMA foreign_keys = ON;`):** Enforces referential integrity (e.g., deleting a book cascades to its chunks).
- **Forward-only Migrations (`schema_migrations` table):**
  - `v1`: `tasks`, `sleep_logs`, `journal_meta`, `journal_entries`, `books`, `reading_log`, `weekly_reviews`, `settings`.
  - `v2`: Rebuilds `tasks` safely to widen the `CHECK` constraint for the `everyday` section.
  - `v3`: `timetable_meta`, `timetable_slots`, `semester_grades` (with semesters 1–3 pre-marked completed).
  - `v4`: `period_logs` + GitHub settings/cache keys.
  - `v5`: LeetCode settings/cache keys.
  - `v6`: `exercise_logs` for daily exercise streak tracking.
  - `v7`: `study_books`, `study_chunks`, `study_chunks_fts` (FTS5 virtual table), and Codeforces cache keys.

---

## 7. AI Assistant, Structured Outputs & Local Privacy Filtering

Shiro's assistant (`src-tauri/src/hari.rs`) uses **Google Gemini** (`gemini-3.1-flash-lite` by default, configurable via `.env`) with strict reliability and privacy guardrails:

1. **Instant Local Fast-Path (works with zero API key):**  
   `detect_open_external_command()` intercepts explicit launcher phrases (`"open chatgpt"`, `"ask claude about..."`, `"launch antigravity"`) locally before any network call. Casual mentions like *"Do you think ChatGPT is better than you?"* are intentionally ignored so Shiro doesn't hijack normal conversations.
2. **Pre-flight Local Privacy Filter (`check_privacy_filter`):**  
   Blocks English and Hinglish sleep/journal keywords (`"slept"`, `"neend"`, `"diary"`, `"dil ki baat"`, `"confession"`, etc.) **on the device** before any prompt reaches Gemini.
3. **Structured JSON Outputs (`responseSchema`):**  
   Instead of brittle regex parsing on free-form LLM text, Shiro enforces Gemini's JSON schema with 5 explicit intents:
   - `chat` — casual conversation (warm 1–3 sentence reply in English/Hinglish, no unwanted tasks)
   - `add_task` — concrete assignments, tests, deadlines, errands, or self-study items
   - `open_external` — explicit handoff to ChatGPT, Claude, or Antigravity
   - `needs_clarification` — asks one short question if a required detail like date is missing
   - `unsupported` — safe fallback
4. **Human-in-the-Loop Confirmation:**  
   Nothing the LLM produces is ever written to SQLite automatically. Tasks always appear in an editable preview card requiring an explicit click on **Confirm & Save**.

---

## 8. Multi-Agent Orchestration & Native Windows Handoff

In `src-tauri/src/lib.rs`, `open_external_ai()` solves two real-world Windows 11 desktop edge cases:

1. **Empty Registry Protocol Stubs (`chatgpt://`):**  
   Windows 11 can retain an empty `HKCR\chatgpt` registry key with no `shell\open\command`, causing `ShellExecuteW` to report `Ok(())` without launching anything or triggering a fallback.  
   - **Fix:** `find_windows_app_id()` queries `Get-StartApps` to resolve the real installed app (`OpenAI.Codex_*!App`, `OpenAI.ChatGPT-Desktop_*!App`, `Claude_*!Claude`, `Google.Antigravity`) and launches it via `explorer.exe shell:AppsFolder\<AppID>`.  
   - `has_runnable_uri_handler()` checks `HKCR\<scheme>\shell\open\command` before ever trusting a custom URI scheme.  
   - If no desktop app is found, it always falls back cleanly to the browser URL (`https://chatgpt.com/`, `https://claude.ai/new`, `https://antigravity.google/`).
2. **Reliable UTF-8 Clipboard Context Transfer:**  
   WebView2's `navigator.clipboard.writeText()` can silently fail if focus changes.  
   - **Fix:** `copy_to_windows_clipboard()` pipes the raw UTF-8 prompt directly into PowerShell `Set-Clipboard -Value ([Console]::In.ReadToEnd())` via `Stdio::piped()` with `CREATE_NO_WINDOW`. Multiline Markdown notes, code snippets, and emojis transfer reliably with zero shell-escaping bugs.
   - For short ChatGPT prompts (`≤ 1800` chars), it also passes `?q=` in the browser URL; longer RAG contexts rely on the full clipboard copy so nothing gets truncated.

---

## 9. ElevenLabs Voice Caching Pipeline

Rather than burning ElevenLabs API credits on every event, `src-tauri/src/voice.rs` synthesizes fixed phrases **once** and caches them locally as `.mp3` files under `%APPDATA%\com.harimohan.shiro\audio-cache\`.

- Uses `eleven_multilingual_v2` so English and Hinglish names sound natural.
- Personalizes `{name}` templates dynamically from the user's saved `user_name` setting in SQLite.
- Includes **12 phrases**:
  - Time-of-day greetings: `welcome_morning`, `welcome_afternoon`, `welcome_evening`, `welcome_night` (played on first open of the day and on period transitions)
  - AI launcher confirmations: `open_chatgpt`, `open_claude`, `open_antigravity`
  - Planner cues: `added`, `time_to_read`, `coffee_chapter`, `due_tomorrow`, `birthday`
- Returns base64-encoded MP3 bytes to the UI only when unmuted; works completely offline once cached.

---

## 10. Frontend Architecture (React 19, TypeScript, Zod, CSS)

- **State & Views (`src/App.tsx`):** 4 focused views (`Dashboard`, `My Zone`, `My Stats`, `Study Companion`) controlled via an auto-hiding left glass drawer (slides out to a `12px` edge strip when not hovered to maximize the live backdrop) plus keyboard shortcuts (`Ctrl+1..4`, `Ctrl+K`).
- **Runtime Validation (`src/types/schemas.ts`):** Even though Rust is strongly typed, every critical IPC response (`ApiKeyStatus`, `HariResponse`, `TaskRecord`) is validated at runtime with **Zod** so malformed payloads fail safely.
- **Offline Bundled Fonts:** `Fraunces` (headings), `Manrope` (body), and `Doto` (clock/numbers) are bundled via `@fontsource` so typography renders identically offline.
- **Live Backdrops & Companions:**
  - `BackdropLayer.tsx`: Plays watermark-free looping H.264 `<video>` backgrounds (`light.mp4`, `dark.mp4`) with static posters; auto-pauses when hidden or when `prefers-reduced-motion` is enabled.
  - `CompanionLayer.tsx`: Renders transparent animated WebP scenes (`scenes.json`) above the command bar with Blob-URL replay for non-looping intros so animations restart cleanly without jitter.

---

## 11. Developer Stats, Timetable & Optional MinerU Integration

- **Developer Stats (`github.rs`, `dsa.rs`, `codeforces.rs`):** Fetches contribution streaks, LeetCode solved counts, and Codeforces ratings on demand and caches the JSON response inside SQLite `settings` so cards still render offline.
- **Timetable (`timetable.rs`):** Ingests structured semester JSON (9 AM–6 PM with a locked 1–2 PM lunch break), tracks B.Tech semester completion + CGPA, and automatically flips the dashboard highlight to **next day's schedule after 6:00 PM IST**.
- **Optional MinerU CLI (`study.rs`):** Detects `mineru-kit` / `mineru` locally for converting PDFs/docs into Markdown without bundling multi-gigabyte model weights.

---

## 12. Security Model & Secret Isolation

| Layer | Protection |
|---|---|
| **API keys** | Stored only in `%APPDATA%\com.harimohan.shiro\.env`, read only by Rust, never exposed to JS, logs, or git. |
| **Journal entries** | Encrypted at rest with **Argon2id** (`19 MiB`, `t=2`, `p=1`) + **XChaCha20-Poly1305**; key zeroed from memory on lock. |
| **AI privacy boundary** | Local filter blocks journal/sleep phrases before network calls; `review.rs` never queries `sleep_logs` or `journal_entries`. |
| **FTS5 search input** | User queries are stripped to alphanumeric tokens and double-quoted before `MATCH` to prevent FTS5 syntax errors/injection. |
| **Web view CSP** | Restricts `connect-src` to local Tauri IPC only. |

---

## 13. Key Engineering Trade-Offs & Honest Limitations

1. **Lexical BM25 vs. Dense Vector Embeddings:**  
   FTS5 BM25 excels at exact terminology (*"deadlock"*, *"polymorphism"*, *"ACID"*) with zero footprint and instant indexing. It does *not* match synonyms purely by meaning (e.g., searching *"memory leak"* won't match notes that only say *"unfreed heap allocation"*). A future hybrid mode could layer small optional local embeddings on top.
2. **Windows-first Desktop Integration:**  
   The native AppID launcher (`Get-StartApps`) and clipboard pipe (`Set-Clipboard`) target Windows 11. macOS/Linux builds fall back gracefully to URI schemes and browser URLs.
3. **Optional API Keys:**  
   Shiro works 100% offline for manual tasks, timetable, encrypted journal, sleep/exercise tracking, and local RAG — Gemini and ElevenLabs are purely additive enhancements.
4. **No Cloud Sync by Design:**  
   Keeping the database on a single laptop maximizes privacy and simplicity, at the cost of manual JSON backup/restore between machines.

---

<p align="center"><b>Shiro v3.5.0</b> · Built with curiosity, Rust, and late-night coffee by <b>Harimohan Mishra</b></p>
