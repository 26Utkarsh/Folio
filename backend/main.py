"""FastAPI application for Folio — lightweight collaborative document editor."""

from __future__ import annotations

import os
import re
import sqlite3
import uuid
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, Optional

from fastapi import Depends, FastAPI, File, Form, Header, HTTPException, Query, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, PlainTextResponse
from fastapi.staticfiles import StaticFiles

from .database import BASE_DIR, get_connection, init_db, utc_now
from .importers import (
    MAX_UPLOAD_BYTES,
    SUPPORTED_ATTACHMENT_EXTENSIONS,
    FileImportError,
    parse_uploaded_file,
)
from .sanitizer import html_to_markdown, html_to_plain_text, sanitize_html
from .schemas import DocumentCreate, DocumentUpdate, ShareUpsert, SnapshotCreate

FRONTEND_DIR = BASE_DIR / "frontend"


def get_uploads_dir() -> Path:
    env_dir = os.environ.get("FOLIO_UPLOADS_DIR")
    path = Path(env_dir) if env_dir else BASE_DIR / "data" / "uploads"
    path.mkdir(parents=True, exist_ok=True)
    return path


@asynccontextmanager
async def lifespan(_app: FastAPI):
    init_db(seed=True)
    get_uploads_dir()
    yield


app = FastAPI(
    title="Folio — Collaborative Document Workspace",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


# ---------------------------------------------------------------------------
# Auth & Access Helpers (Simulated Workspace Identity via X-User-Id header)
# ---------------------------------------------------------------------------


def get_current_user(x_user_id: Optional[str] = Header(default=None)) -> dict[str, Any]:
    """Resolve the active workspace user from X-User-Id (defaults to Utkarsh)."""
    user_id = (x_user_id or "u_utkarsh").strip()
    with get_connection() as conn:
        row = conn.execute("SELECT * FROM users WHERE id = ?", (user_id,)).fetchone()
        if not row:
            raise HTTPException(status_code=401, detail=f"Unknown workspace user '{user_id}'.")
        return dict(row)


def _resolve_doc_access(
    conn: sqlite3.Connection, doc_id: str, user_id: str
) -> tuple[sqlite3.Row, str]:
    """Return (document_row, access_level) where access_level is owner|editor|viewer."""
    doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
    if not doc:
        raise HTTPException(status_code=404, detail="Document not found.")

    if doc["owner_id"] == user_id:
        return doc, "owner"

    share = conn.execute(
        "SELECT permission FROM document_shares WHERE document_id = ? AND user_id = ?",
        (doc_id, user_id),
    ).fetchone()
    if not share:
        raise HTTPException(status_code=403, detail="You do not have access to this document.")

    return doc, share["permission"]


def _serialize_document_summary(
    conn: sqlite3.Connection, doc: sqlite3.Row, access_level: str
) -> dict[str, Any]:
    owner = conn.execute("SELECT * FROM users WHERE id = ?", (doc["owner_id"],)).fetchone()
    editor = conn.execute("SELECT * FROM users WHERE id = ?", (doc["last_edited_by"],)).fetchone()
    share_count = conn.execute(
        "SELECT COUNT(*) FROM document_shares WHERE document_id = ?", (doc["id"],)
    ).fetchone()[0]
    attachment_count = conn.execute(
        "SELECT COUNT(*) FROM document_attachments WHERE document_id = ?", (doc["id"],)
    ).fetchone()[0]

    plain = html_to_plain_text(doc["content_html"])
    words = len(plain.split()) if plain else 0
    excerpt = plain[:150] + ("..." if len(plain) > 150 else "")

    return {
        "id": doc["id"],
        "title": doc["title"],
        "owner_id": doc["owner_id"],
        "owner": dict(owner) if owner else None,
        "last_edited_by": dict(editor) if editor else None,
        "access_level": access_level,
        "is_owner": access_level == "owner",
        "can_edit": access_level in ("owner", "editor"),
        "can_manage_shares": access_level == "owner",
        "share_count": share_count,
        "attachment_count": attachment_count,
        "word_count": words,
        "excerpt": excerpt,
        "created_at": doc["created_at"],
        "updated_at": doc["updated_at"],
    }


def _serialize_document_detail(
    conn: sqlite3.Connection, doc: sqlite3.Row, access_level: str
) -> dict[str, Any]:
    summary = _serialize_document_summary(conn, doc, access_level)

    shares_rows = conn.execute(
        """
        SELECT ds.id, ds.user_id, ds.permission, ds.created_at,
               u.name, u.email, u.role_title, u.avatar_initials, u.avatar_tone
        FROM document_shares ds
        JOIN users u ON u.id = ds.user_id
        WHERE ds.document_id = ?
        ORDER BY ds.created_at ASC
        """,
        (doc["id"],),
    ).fetchall()

    attachments_rows = conn.execute(
        """
        SELECT a.id, a.filename, a.content_type, a.size_bytes, a.created_at,
               u.name AS uploaded_by_name
        FROM document_attachments a
        JOIN users u ON u.id = a.uploaded_by
        WHERE a.document_id = ?
        ORDER BY a.created_at DESC
        """,
        (doc["id"],),
    ).fetchall()

    versions_count = conn.execute(
        "SELECT COUNT(*) FROM document_versions WHERE document_id = ?", (doc["id"],)
    ).fetchone()[0]

    summary.update(
        {
            "content_html": doc["content_html"],
            "shares": [dict(r) for r in shares_rows],
            "attachments": [dict(r) for r in attachments_rows],
            "versions_count": versions_count,
        }
    )
    return summary


# ---------------------------------------------------------------------------
# Health & Users
# ---------------------------------------------------------------------------


@app.get("/api/health")
def health_check() -> dict[str, str]:
    return {"status": "ok", "service": "folio"}


@app.get("/api/users")
def list_users() -> list[dict[str, Any]]:
    with get_connection() as conn:
        rows = conn.execute(
            "SELECT * FROM users ORDER BY CASE WHEN id = 'u_utkarsh' THEN 0 ELSE 1 END, name ASC"
        ).fetchall()
        return [dict(r) for r in rows]


# ---------------------------------------------------------------------------
# Documents CRUD
# ---------------------------------------------------------------------------


@app.get("/api/documents")
def list_documents(
    scope: str = Query(default="all", pattern="^(all|owned|shared)$"),
    q: str = Query(default="", max_length=120),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    uid = current_user["id"]
    query_text = q.strip().lower()

    with get_connection() as conn:
        results: list[dict[str, Any]] = []

        if scope in ("all", "owned"):
            owned_rows = conn.execute(
                "SELECT * FROM documents WHERE owner_id = ? ORDER BY updated_at DESC",
                (uid,),
            ).fetchall()
            for row in owned_rows:
                results.append(_serialize_document_summary(conn, row, "owner"))

        if scope in ("all", "shared"):
            shared_rows = conn.execute(
                """
                SELECT d.*, ds.permission AS shared_permission
                FROM documents d
                JOIN document_shares ds ON ds.document_id = d.id
                WHERE ds.user_id = ?
                ORDER BY d.updated_at DESC
                """,
                (uid,),
            ).fetchall()
            for row in shared_rows:
                results.append(_serialize_document_summary(conn, row, row["shared_permission"]))

    results.sort(key=lambda item: item["updated_at"], reverse=True)

    if query_text:
        results = [
            item
            for item in results
            if query_text in item["title"].lower()
            or query_text in item["excerpt"].lower()
            or (item["owner"] and query_text in item["owner"]["name"].lower())
        ]

    return results


@app.post("/api/documents", status_code=201)
def create_document(
    payload: DocumentCreate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    doc_id = f"doc_{uuid.uuid4().hex[:10]}"
    now = utc_now()
    clean_html = sanitize_html(payload.content_html) or "<p></p>"

    with get_connection() as conn:
        conn.execute(
            """
            INSERT INTO documents (id, title, content_html, owner_id, created_at, updated_at, last_edited_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, payload.title, clean_html, current_user["id"], now, now, current_user["id"]),
        )
        conn.execute(
            """
            INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (f"ver_{uuid.uuid4().hex[:10]}", doc_id, payload.title, clean_html, current_user["id"], "Created document", now),
        )
        doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, doc, "owner")


@app.get("/api/documents/{doc_id}")
def get_document(
    doc_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        return _serialize_document_detail(conn, doc, access)


@app.put("/api/documents/{doc_id}")
def update_document(
    doc_id: str,
    payload: DocumentUpdate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access not in ("owner", "editor"):
            raise HTTPException(
                status_code=403,
                detail="View-only access: you do not have permission to edit this document.",
            )

        new_title = payload.title if payload.title is not None else doc["title"]
        new_html = (
            sanitize_html(payload.content_html)
            if payload.content_html is not None
            else doc["content_html"]
        )
        now = utc_now()

        conn.execute(
            """
            UPDATE documents
            SET title = ?, content_html = ?, updated_at = ?, last_edited_by = ?
            WHERE id = ?
            """,
            (new_title, new_html, now, current_user["id"], doc_id),
        )

        if payload.create_snapshot:
            conn.execute(
                """
                INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"ver_{uuid.uuid4().hex[:10]}",
                    doc_id,
                    new_title,
                    new_html,
                    current_user["id"],
                    payload.snapshot_note or "Saved snapshot",
                    now,
                ),
            )

        updated = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated, access)


@app.delete("/api/documents/{doc_id}")
def delete_document(
    doc_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, str]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access != "owner":
            raise HTTPException(status_code=403, detail="Only the document owner can delete this document.")

        attachments = conn.execute(
            "SELECT stored_path FROM document_attachments WHERE document_id = ?", (doc_id,)
        ).fetchall()
        for att in attachments:
            p = Path(att["stored_path"])
            if p.exists():
                p.unlink(missing_ok=True)

        conn.execute("DELETE FROM documents WHERE id = ?", (doc_id,))
        return {"status": "deleted", "id": doc["id"]}


# ---------------------------------------------------------------------------
# File Upload: Import (.txt, .md, .docx) into New or Existing Document
# ---------------------------------------------------------------------------


@app.post("/api/documents/import", status_code=201)
async def import_document_file(
    file: UploadFile = File(...),
    target_document_id: Optional[str] = Form(default=None),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    raw_bytes = await file.read()
    try:
        suggested_title, imported_html = parse_uploaded_file(file.filename or "", raw_bytes)
    except FileImportError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    now = utc_now()
    with get_connection() as conn:
        if target_document_id:
            doc, access = _resolve_doc_access(conn, target_document_id, current_user["id"])
            if access not in ("owner", "editor"):
                raise HTTPException(status_code=403, detail="You do not have permission to edit this document.")

            combined_html = f"{doc['content_html']}<hr>{imported_html}" if doc["content_html"] else imported_html
            conn.execute(
                "UPDATE documents SET content_html = ?, updated_at = ?, last_edited_by = ? WHERE id = ?",
                (combined_html, now, current_user["id"], target_document_id),
            )
            conn.execute(
                """
                INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
                VALUES (?, ?, ?, ?, ?, ?, ?)
                """,
                (
                    f"ver_{uuid.uuid4().hex[:10]}",
                    target_document_id,
                    doc["title"],
                    combined_html,
                    current_user["id"],
                    f"Imported {file.filename}",
                    now,
                ),
            )
            updated = conn.execute("SELECT * FROM documents WHERE id = ?", (target_document_id,)).fetchone()
            return _serialize_document_detail(conn, updated, access)

        doc_id = f"doc_{uuid.uuid4().hex[:10]}"
        conn.execute(
            """
            INSERT INTO documents (id, title, content_html, owner_id, created_at, updated_at, last_edited_by)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (doc_id, suggested_title, imported_html, current_user["id"], now, now, current_user["id"]),
        )
        conn.execute(
            """
            INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"ver_{uuid.uuid4().hex[:10]}",
                doc_id,
                suggested_title,
                imported_html,
                current_user["id"],
                f"Imported from {file.filename}",
                now,
            ),
        )
        doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, doc, "owner")


# ---------------------------------------------------------------------------
# Sharing & Permissions
# ---------------------------------------------------------------------------


@app.get("/api/documents/{doc_id}/shares")
def list_shares(
    doc_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    with get_connection() as conn:
        _resolve_doc_access(conn, doc_id, current_user["id"])
        rows = conn.execute(
            """
            SELECT ds.id, ds.user_id, ds.permission, ds.created_at,
                   u.name, u.email, u.role_title, u.avatar_initials, u.avatar_tone
            FROM document_shares ds
            JOIN users u ON u.id = ds.user_id
            WHERE ds.document_id = ?
            ORDER BY ds.created_at ASC
            """,
            (doc_id,),
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/documents/{doc_id}/shares")
def upsert_share(
    doc_id: str,
    payload: ShareUpsert,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access != "owner":
            raise HTTPException(status_code=403, detail="Only the document owner can manage sharing.")

        target = conn.execute(
            "SELECT * FROM users WHERE LOWER(email) = ?", (payload.email,)
        ).fetchone()
        if not target:
            raise HTTPException(
                status_code=404,
                detail=f"No workspace member found with email '{payload.email}'.",
            )

        if target["id"] == doc["owner_id"]:
            raise HTTPException(status_code=400, detail="The document owner already has full access.")

        existing = conn.execute(
            "SELECT id FROM document_shares WHERE document_id = ? AND user_id = ?",
            (doc_id, target["id"]),
        ).fetchone()

        now = utc_now()
        if existing:
            conn.execute(
                "UPDATE document_shares SET permission = ? WHERE id = ?",
                (payload.permission, existing["id"]),
            )
        else:
            conn.execute(
                """
                INSERT INTO document_shares (id, document_id, user_id, permission, shared_by, created_at)
                VALUES (?, ?, ?, ?, ?, ?)
                """,
                (f"shr_{uuid.uuid4().hex[:10]}", doc_id, target["id"], payload.permission, current_user["id"], now),
            )

        updated_doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated_doc, "owner")


@app.delete("/api/documents/{doc_id}/shares/{target_user_id}")
def revoke_share(
    doc_id: str,
    target_user_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        _doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access != "owner":
            raise HTTPException(status_code=403, detail="Only the document owner can revoke access.")

        deleted = conn.execute(
            "DELETE FROM document_shares WHERE document_id = ? AND user_id = ?",
            (doc_id, target_user_id),
        )
        if deleted.rowcount == 0:
            raise HTTPException(status_code=404, detail="Share record not found.")

        updated_doc = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated_doc, "owner")


# ---------------------------------------------------------------------------
# Version History (Stretch)
# ---------------------------------------------------------------------------


@app.get("/api/documents/{doc_id}/versions")
def list_versions(
    doc_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> list[dict[str, Any]]:
    with get_connection() as conn:
        _resolve_doc_access(conn, doc_id, current_user["id"])
        rows = conn.execute(
            """
            SELECT v.id, v.document_id, v.title, v.content_html, v.note, v.created_at,
                   u.name AS saved_by_name, u.avatar_initials AS saved_by_initials
            FROM document_versions v
            JOIN users u ON u.id = v.saved_by
            WHERE v.document_id = ?
            ORDER BY v.created_at DESC, v.rowid DESC
            """,
            (doc_id,),
        ).fetchall()
        return [dict(r) for r in rows]


@app.post("/api/documents/{doc_id}/versions", status_code=201)
def create_snapshot(
    doc_id: str,
    payload: SnapshotCreate,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only users cannot create version snapshots.")

        ver_id = f"ver_{uuid.uuid4().hex[:10]}"
        now = utc_now()
        conn.execute(
            """
            INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (ver_id, doc_id, doc["title"], doc["content_html"], current_user["id"], payload.note.strip() or "Snapshot", now),
        )
        row = conn.execute(
            """
            SELECT v.id, v.document_id, v.title, v.content_html, v.note, v.created_at,
                   u.name AS saved_by_name, u.avatar_initials AS saved_by_initials
            FROM document_versions v
            JOIN users u ON u.id = v.saved_by
            WHERE v.id = ?
            """,
            (ver_id,),
        ).fetchone()
        return dict(row)


@app.post("/api/documents/{doc_id}/versions/{version_id}/restore")
def restore_version(
    doc_id: str,
    version_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only users cannot restore versions.")

        target = conn.execute(
            "SELECT * FROM document_versions WHERE id = ? AND document_id = ?",
            (version_id, doc_id),
        ).fetchone()
        if not target:
            raise HTTPException(status_code=404, detail="Version not found.")

        now = utc_now()
        # Preserve current state before restoring
        conn.execute(
            """
            INSERT INTO document_versions (id, document_id, title, content_html, saved_by, note, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?)
            """,
            (
                f"ver_{uuid.uuid4().hex[:10]}",
                doc_id,
                doc["title"],
                doc["content_html"],
                current_user["id"],
                "Auto-backup before restore",
                now,
            ),
        )
        conn.execute(
            """
            UPDATE documents
            SET title = ?, content_html = ?, updated_at = ?, last_edited_by = ?
            WHERE id = ?
            """,
            (target["title"], target["content_html"], now, current_user["id"], doc_id),
        )
        updated = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated, access)


# ---------------------------------------------------------------------------
# Document Attachments
# ---------------------------------------------------------------------------


@app.post("/api/documents/{doc_id}/attachments", status_code=201)
async def upload_attachment(
    doc_id: str,
    file: UploadFile = File(...),
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    filename = Path(file.filename or "attachment").name
    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_ATTACHMENT_EXTENSIONS:
        allowed = ", ".join(sorted(SUPPORTED_ATTACHMENT_EXTENSIONS))
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported attachment type '{ext or 'unknown'}'. Allowed: {allowed}.",
        )

    data = await file.read()
    if len(data) == 0:
        raise HTTPException(status_code=400, detail="Attachment file is empty.")
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=400, detail="Attachment exceeds the 5 MB limit.")

    with get_connection() as conn:
        _doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only users cannot upload attachments.")

        att_id = f"att_{uuid.uuid4().hex[:10]}"
        safe_name = re.sub(r"[^A-Za-z0-9._-]", "_", filename)
        stored_path = get_uploads_dir() / f"{att_id}_{safe_name}"
        stored_path.write_bytes(data)

        now = utc_now()
        conn.execute(
            """
            INSERT INTO document_attachments
                (id, document_id, filename, content_type, size_bytes, stored_path, uploaded_by, created_at)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?)
            """,
            (
                att_id,
                doc_id,
                filename,
                file.content_type or "application/octet-stream",
                len(data),
                str(stored_path),
                current_user["id"],
                now,
            ),
        )
        updated = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated, access)


@app.get("/api/documents/{doc_id}/attachments/{attachment_id}/download")
def download_attachment(
    doc_id: str,
    attachment_id: str,
    user_id: Optional[str] = Query(default=None),
    x_user_id: Optional[str] = Header(default=None),
) -> FileResponse:
    active_uid = (x_user_id or user_id or "u_utkarsh").strip()
    with get_connection() as conn:
        user = conn.execute("SELECT id FROM users WHERE id = ?", (active_uid,)).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Unknown workspace user.")
        _resolve_doc_access(conn, doc_id, active_uid)
        att = conn.execute(
            "SELECT * FROM document_attachments WHERE id = ? AND document_id = ?",
            (attachment_id, doc_id),
        ).fetchone()
        if not att:
            raise HTTPException(status_code=404, detail="Attachment not found.")

        path = Path(att["stored_path"])
        if not path.exists():
            raise HTTPException(status_code=404, detail="Attachment file missing on disk.")

        return FileResponse(
            path=str(path),
            filename=att["filename"],
            media_type=att["content_type"],
        )


@app.delete("/api/documents/{doc_id}/attachments/{attachment_id}")
def delete_attachment(
    doc_id: str,
    attachment_id: str,
    current_user: dict[str, Any] = Depends(get_current_user),
) -> dict[str, Any]:
    with get_connection() as conn:
        _doc, access = _resolve_doc_access(conn, doc_id, current_user["id"])
        if access not in ("owner", "editor"):
            raise HTTPException(status_code=403, detail="View-only users cannot remove attachments.")

        att = conn.execute(
            "SELECT * FROM document_attachments WHERE id = ? AND document_id = ?",
            (attachment_id, doc_id),
        ).fetchone()
        if not att:
            raise HTTPException(status_code=404, detail="Attachment not found.")

        Path(att["stored_path"]).unlink(missing_ok=True)
        conn.execute("DELETE FROM document_attachments WHERE id = ?", (attachment_id,))

        updated = conn.execute("SELECT * FROM documents WHERE id = ?", (doc_id,)).fetchone()
        return _serialize_document_detail(conn, updated, access)


# ---------------------------------------------------------------------------
# Export to Markdown
# ---------------------------------------------------------------------------


@app.get("/api/documents/{doc_id}/export/markdown")
def export_markdown(
    doc_id: str,
    user_id: Optional[str] = Query(default=None),
    x_user_id: Optional[str] = Header(default=None),
) -> PlainTextResponse:
    active_uid = (x_user_id or user_id or "u_utkarsh").strip()
    with get_connection() as conn:
        user = conn.execute("SELECT id FROM users WHERE id = ?", (active_uid,)).fetchone()
        if not user:
            raise HTTPException(status_code=401, detail="Unknown workspace user.")
        doc, _access = _resolve_doc_access(conn, doc_id, active_uid)

    md_text = html_to_markdown(doc["title"], doc["content_html"])
    slug = re.sub(r"[^a-zA-Z0-9_-]+", "-", doc["title"].strip()).strip("-").lower() or "document"
    return PlainTextResponse(
        content=md_text,
        media_type="text/markdown; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{slug}.md"'},
    )


# ---------------------------------------------------------------------------
# Frontend Static Serving
# ---------------------------------------------------------------------------

if FRONTEND_DIR.exists():
    app.mount("/css", StaticFiles(directory=str(FRONTEND_DIR / "css")), name="css")
    app.mount("/js", StaticFiles(directory=str(FRONTEND_DIR / "js")), name="js")
    if (FRONTEND_DIR / "assets").exists():
        app.mount("/assets", StaticFiles(directory=str(FRONTEND_DIR / "assets")), name="assets")


@app.get("/", include_in_schema=False)
def serve_index() -> FileResponse:
    index_path = FRONTEND_DIR / "index.html"
    if not index_path.exists():
        raise HTTPException(status_code=404, detail="Frontend not built.")
    return FileResponse(str(index_path))
