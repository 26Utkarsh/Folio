<img src="frontend/assets/logo.svg" alt="Folio logo" width="40" height="40" />

# Folio — Lightweight Collaborative Document Workspace

Folio is a focused, full-stack collaborative document editor inspired by Google Docs and modern editorial writing tools. It prioritizes a calm, tactile writing experience, predictable persistence, clean file import/attachment workflows, and clear ownership and permission boundaries.

---

## Core Capabilities

1. **Document Creation & Rich-Text Editing**
   - Create, rename inline, edit, autosave (debounced + `⌘S`/`Ctrl+S`), and reopen documents.
   - Rich-text formatting: **Bold**, *Italic*, <u>Underline</u>, ~~Strikethrough~~, Headings (`H1`, `H2`, `H3`), Quotes, Code blocks, Bulleted & Numbered lists, Links, Dividers, and Clear Formatting.
   - Floating selection bubble menu for fast inline formatting, Serif/Sans typography toggle, Standard/Wide page width toggle, Light/Dark theme, and live word/character/reading-time counters.

2. **File Upload & Import**
   - **Import into Editor:** Upload `.txt`, `.md`, or `.docx` files (up to **5 MB**) via modal or drag-and-drop onto the editor canvas. Users can create a **new editable document** or **insert the formatted content into the current document**.
   - **Document Attachments:** Attach reference files (`.txt`, `.md`, `.docx`, `.pdf`, `.png`, `.jpg`, `.jpeg`, `.csv`, `.json`, up to **5 MB**) to any document, download them, or remove them.
   - Unsupported file types and oversized files are rejected with clear error messages in both the API and UI.

3. **Sharing & Access Control**
   - **Simulated Team Accounts:** Instant 1-click account switcher in the sidebar (`Maya Lin`, `Daniel Okafor`, `Priya Nair`, `Alex Rivera`) so reviewers can immediately test multi-user sharing without password friction.
   - **Role-Based Permissions:** Document owners can share documents with teammates as **Editor** (read/write, rename, attach files, snapshot/restore) or **Viewer** (read-only banner, disabled editing controls, server-enforced `403 Forbidden` on write attempts), update roles inline, or revoke access.
   - **Visible Ownership Distinction:** Dedicated `All`, `My Docs`, and `Shared` sidebar tabs with live counts and explicit `Owner`, `Shared · Editor`, and `Shared · View only` badges.

4. **Persistence & Stretch Capabilities**
   - **SQLite (`data/folio.db`):** WAL mode + foreign keys enabled; persists documents, sanitized HTML, shares, version snapshots, and attachment metadata across refreshes and restarts.
   - **Version History:** Automatic initial snapshot, manual labeled snapshots, and 1-click restore (with automatic pre-restore backup).
   - **Export:** Download clean Markdown (`.md`) or Print / Save as PDF via dedicated print stylesheet.

---

## Quickstart (Local Setup)

### Prerequisites
- Python 3.10+

### 1. Install Dependencies
```bash
python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\Scripts\activate
pip install -r requirements.txt
```

### 2. Run the Application
```bash
uvicorn backend.main:app --reload --port 8000
```
Open **http://localhost:8000** in your browser. On first launch, Folio initializes `data/folio.db` with your main workspace account (`Utkarsh`) plus team accounts (`Maya Lin`, `Daniel Okafor`, `Priya Nair`, `Alex Rivera`) and a clean workspace so you can immediately create, import, and share documents.

### 3. Run Automated Tests
```bash
python3 -m unittest discover -s tests -v
```

---

## Deployment

Folio is packaged as a single self-contained web service (FastAPI serves both `/api/*` and the static frontend) with zero paid dependencies:

- **Render (1-click Blueprint):** Push this repo to GitHub and connect it to [Render](https://render.com) — `render.yaml` is preconfigured.
- **Docker (Railway / Fly.io / Cloud Run):**
  ```bash
  docker build -t folio-docs .
  docker run -p 8000:8000 folio-docs
  ```
- **Environment Variables (optional):**
  - `FOLIO_DB_PATH`: Custom path for SQLite database (default: `data/folio.db`).
  - `FOLIO_UPLOADS_DIR`: Custom directory for uploaded attachments (default: `data/uploads`).

---

## Architecture & Tradeoffs Note

### What Was Prioritized
- **End-to-end reliability over surface breadth:** Every core user journey—editing, debounced autosave, `.txt`/`.md`/`.docx` parsing, role-based sharing, and refresh persistence—is backed by server-side validation, HTML sanitization (`BeautifulSoup4`), and automated integration tests.
- **Editorial UX & low cognitive load:** A neutral, monochrome design system (light/dark mode, responsive across desktop/tablet/mobile) keeps focus on writing rather than decorative chrome.
- **Zero-build-step frontend (`HTML` + `CSS` + native ES modules):** Eliminates bundler configuration drift and lets FastAPI serve the entire stack from one process, making local setup and deployment instantaneous for reviewers.
- **Server-enforced authorization:** Even though accounts are simulated via an `X-User-Id` header for fast reviewer switching, every endpoint resolves `owner | editor | viewer` from SQLite and returns `403 Forbidden` on unauthorized writes, share changes, or deletions.

### Deliberate Scope Cuts
- **No real-time CRDT / WebSocket multi-cursor sync:** Implementing conflict-free collaborative editing cleanly requires substantial state-sync infrastructure (e.g., Yjs + WebSocket persistence) that would compromise core polish within the timebox. Instead, Folio uses debounced autosave + explicit version snapshots so edits are durable and recoverable.
- **Simulated workspace identity instead of OAuth/JWT:** Keeps reviewer testing frictionless while preserving clean relational user/permission modeling that can be swapped behind real session middleware later.
- **Focused rich-text formatting:** Uses native browser editing paired with strict server-side HTML allowlist sanitization rather than embedding a heavy editor framework, keeping bundle weight minimal while preserving headings, inline styles, lists, quotes, code blocks, and links.

---

## AI-Native Workflow Note

- **AI Tools Used:** Used an AI coding assistant for rapid architectural scaffolding, FastAPI route boilerplate, CSS token layout, and generating edge-case test scenarios.
- **Where AI Materially Sped Up Work:** Drafting the `.docx` paragraph/run parser (`python-docx` heading & list grouping), the HTML-to-Markdown converter, and the responsive CSS layout tokens saved significant iteration time.
- **What AI Output Was Changed or Rejected:**
  - *Rejected generic purple/glassmorphic UI defaults:* Replaced with a restrained neutral/monochrome editorial palette and crisp surface hierarchy that works cleanly in both light and dark modes.
  - *Tightened security & validation:* Added strict server-side HTML allowlist sanitization (`backend/sanitizer.py`) to strip `<script>`, event handlers, and unsafe `javascript:` URLs rather than trusting client `contenteditable` HTML directly.
  - *Fixed SQLite & Pydantic compatibility issues:* Caught and fixed an ambiguous `rowid` column in a joined version-history query and added Pydantic v1/v2 validator compatibility so the app runs cleanly across Python environments.
- **How Correctness, UX Quality, and Reliability Were Verified:**
  - Ran automated integration tests (`tests/test_api.py`) covering document CRUD, XSS sanitization (`<script>`, `onclick`, `javascript:` URLs), `.txt`/`.md`/`.docx` imports, empty/invalid file rejection, viewer `403` enforcement (writes, append-imports, version restores), editor permissions, access revocation, attachments, version restoration, and Markdown export.
  - Verified live Chromium rendering and end-to-end interactions across desktop (`1440px`), tablet (`768px`), and mobile (`390px`) viewports in both Light and Dark themes, refining mobile topbar compaction, viewport-clamped selection bubble positioning, 34px+ mobile touch targets, global `Ctrl/Cmd+S` & `Ctrl/Cmd+K` shortcuts, and keyboard focus outlines.
