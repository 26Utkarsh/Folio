<p align="center">
  <img src="docs/images/hero-banner.svg" alt="Folio — Collaborative Document Workspace Banner" width="100%" />
</p>

<p align="center">
  <a href="https://folio-docs-79w7.onrender.com"><img src="https://img.shields.io/badge/Live%20Demo-folio--docs--79w7.onrender.com-10B981?style=for-the-badge&logo=render&logoColor=white" alt="Live Demo" /></a>
  <img src="https://img.shields.io/badge/Python-3.11%2B-3776AB?style=for-the-badge&logo=python&logoColor=white" alt="Python 3.11+" />
  <img src="https://img.shields.io/badge/FastAPI-009688?style=for-the-badge&logo=fastapi&logoColor=white" alt="FastAPI" />
  <img src="https://img.shields.io/badge/SQLite-WAL%20Mode-003B57?style=for-the-badge&logo=sqlite&logoColor=white" alt="SQLite" />
  <img src="https://img.shields.io/badge/Frontend-Vanilla%20ES%20Modules-F7DF1E?style=for-the-badge&logo=javascript&logoColor=black" alt="Vanilla ES Modules" />
  <img src="https://img.shields.io/badge/Docker-Ready-2496ED?style=for-the-badge&logo=docker&logoColor=white" alt="Docker Ready" />
</p>

<h1 align="center">Folio — Lightweight Collaborative Document Workspace</h1>

<p align="center">
  <strong>🌐 Live App:</strong> <a href="https://folio-docs-79w7.onrender.com">https://folio-docs-79w7.onrender.com</a>
</p>

<p align="center">
  A calm, Google Docs-inspired collaborative document editor built with <strong>FastAPI</strong>, <strong>SQLite</strong>, and a zero-build-step <strong>Vanilla ES Modules</strong> frontend. Designed for crisp readability, predictable persistence, clean file import/export workflows, and server-enforced sharing permissions.
</p>

---

## ✨ Screenshots

<table>
  <tr>
    <td width="50%" align="center">
      <strong>☀️ Editorial Light Workspace</strong><br/><br/>
      <img src="docs/screenshots/desktop-editor.png" alt="Folio Desktop Light Editor" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>🌙 Deep Obsidian Dark Mode</strong><br/><br/>
      <img src="docs/screenshots/dark-mode.png" alt="Folio Dark Mode" width="100%" />
    </td>
  </tr>
  <tr>
    <td width="50%" align="center">
      <strong>👥 Role-Based Sharing &amp; Access Control</strong><br/><br/>
      <img src="docs/screenshots/sharing-rbac.png" alt="Folio Sharing Modal" width="100%" />
    </td>
    <td width="50%" align="center">
      <strong>📱 Mobile &amp; Touch Responsive</strong><br/><br/>
      <img src="docs/screenshots/mobile-view.png" alt="Folio Mobile View" width="240" />
    </td>
  </tr>
</table>

---

## 🚀 Core Capabilities

| Area | What Folio Includes |
| :--- | :--- |
| **✍️ Rich-Text Studio** | Create, rename inline, edit, and save via debounced autosave, visible **Save** button, or `⌘S`/`Ctrl+S`. Includes `H1`–`H3`, **Bold**, *Italic*, <u>Underline</u>, ~~Strikethrough~~, Quotes, Code blocks, Bulleted & Numbered lists, Indent/Outdent, Links, Dividers, Clear Formatting, floating selection bubble, and Backspace-deletable metadata header. |
| **📥 File Import & Attachments** | Import `.txt`, `.md`, or `.docx` files (up to **5 MB**) via modal or drag-and-drop into a **new document** or **inserted into the current document**. Attach, download, and remove reference files (`.pdf`, `.png`, `.jpg`, `.csv`, `.json`, etc.). |
| **🔐 Sharing & Permissions** | 1-click workspace account switcher (`Utkarsh`, `Maya Lin`, `Daniel Okafor`, `Priya Nair`, `Alex Rivera`). Owners can share documents as **Editor** or **Viewer** (locked UI + server-enforced `403 Forbidden` on write attempts), update roles inline, or revoke access. |
| **🕒 History & Export** | Automatic initial snapshots, manual labeled snapshots, 1-click version restore (with automatic pre-restore backup), plus visible **Download** menu for clean **Markdown (`.md`)** export and **Print / Save as PDF**. |
| **🎨 Calm Ergonomics** | Cool neutral Light & Dark themes, Sans/Serif typography toggle, Standard/Wide layout toggle, keyboard shortcuts (`⌘K`/`Ctrl+K`, `⌘S`/`Ctrl+S`), and cross-platform polish for Desktop, macOS, iOS, and Android. |

---

## 🏗️ Architecture & Data Flow

<p align="center">
  <img src="docs/images/architecture-diagram.svg" alt="Folio Architecture Diagram" width="100%" />
</p>

### Key Design Decisions
- **End-to-end reliability over surface breadth:** Every core user journey—editing, autosave, `.txt`/`.md`/`.docx` parsing, role-based sharing, and refresh persistence—is backed by server-side validation, HTML allowlist sanitization (`BeautifulSoup4`), and automated integration tests.
- **Zero-build-step frontend (`HTML` + `CSS` + native ES modules):** Eliminates bundler drift and lets FastAPI serve both `/api/*` and static assets from one origin.
- **Server-enforced authorization:** Every endpoint resolves `owner | editor | viewer` from SQLite and returns `403 Forbidden` on unauthorized edits, append-imports, snapshots, restores, share updates, or deletions.

### Deliberate Scope Cuts
- **No real-time CRDT / WebSocket multi-cursor sync:** Deferred to avoid complex distributed conflict resolution within the timebox; replaced by debounced autosave + explicit version snapshots.
- **Simulated workspace identity instead of OAuth/JWT:** Keeps multi-user permission testing frictionless via `X-User-Id` while preserving clean relational modeling.
- **Focused rich-text formatting:** Uses native browser editing paired with strict server-side sanitization instead of heavy third-party editor frameworks.

---

## ⚡ Quickstart (Local Setup)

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

## ☁️ Deployment

Folio is packaged as a single self-contained web service with zero paid dependencies:

- **Render (1-Click Blueprint):** Connect this GitHub repository to [Render](https://render.com) — `render.yaml` is preconfigured for Python `3.11.9` and `/api/health` checks.
- **Docker (Railway / Fly.io / Cloud Run):**
  ```bash
  docker build -t folio-docs .
  docker run -p 8000:8000 folio-docs
  ```
- **Environment Variables (optional):**
  - `FOLIO_DB_PATH`: Custom path for SQLite database (default: `data/folio.db`).
  - `FOLIO_UPLOADS_DIR`: Custom directory for uploaded attachments (default: `data/uploads`).

---

## 🤖 AI-Native Workflow Note

- **AI Tools Used:** Gemini + Google Antigravity for rapid scaffolding, `.docx`/Markdown parsing, CSS layout tokens, and automated test generation.
- **What Was Changed or Rejected:**
  - *Rejected generic purple/glassmorphism & yellowish surfaces:* Replaced with a crisp, cool-neutral editorial palette (`#f6f7f9` canvas, `#ffffff` sheet, deep obsidian dark mode) and subtle cobalt focus accents.
  - *Tightened security & validation:* Enforced strict server-side HTML allowlist sanitization (`backend/sanitizer.py`) to strip `<script>`, inline event handlers (`onclick`), and unsafe `javascript:` URLs.
  - *Fixed compatibility & UX edge cases:* Resolved SQLite `rowid` ambiguity, added Pydantic v1/v2 compatibility, replaced blocking browser prompts with inline modals, added visible **Save** / **Download** controls, and fixed mobile topbar and selection-bubble clipping.
- **Verification:**
  - `tests/test_api.py`: Automated integration tests covering CRUD, XSS sanitization, `.txt`/`.md`/`.docx` imports, invalid file rejection, viewer `403` guardrails, editor sync, access revocation, attachments, version restore, and Markdown export.
  - Live browser audits across `1440px` desktop, `768px` tablet, and `390px` mobile in both Light and Dark modes.
