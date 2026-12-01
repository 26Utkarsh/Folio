"""Automated integration tests for Folio backend API, file import, sharing, attachments, and frontend serving."""

from __future__ import annotations

import io
import os
import tempfile
import unittest
from pathlib import Path

from docx import Document as DocxDocument
from fastapi.testclient import TestClient

from backend.database import init_db
from backend.main import app


class FolioAPITestCase(unittest.TestCase):
    def setUp(self) -> None:
        self.tmpdir = tempfile.TemporaryDirectory()
        os.environ["FOLIO_DB_PATH"] = str(Path(self.tmpdir.name) / "test_folio.db")
        os.environ["FOLIO_UPLOADS_DIR"] = str(Path(self.tmpdir.name) / "uploads")
        init_db(seed=True)
        self.client = TestClient(app)

    def tearDown(self) -> None:
        self.tmpdir.cleanup()
        os.environ.pop("FOLIO_DB_PATH", None)
        os.environ.pop("FOLIO_UPLOADS_DIR", None)

    def _headers(self, user_id: str) -> dict[str, str]:
        return {"X-User-Id": user_id}

    def test_frontend_and_health_endpoints(self) -> None:
        health = self.client.get("/api/health")
        self.assertEqual(health.status_code, 200)
        self.assertEqual(health.json()["status"], "ok")

        index = self.client.get("/")
        self.assertEqual(index.status_code, 200)
        self.assertIn("Folio", index.text)

        css = self.client.get("/css/styles.css")
        self.assertEqual(css.status_code, 200)

        js = self.client.get("/js/app.js")
        self.assertEqual(js.status_code, 200)

        logo = self.client.get("/assets/logo.svg")
        self.assertEqual(logo.status_code, 200)
        self.assertIn("<svg", logo.text)

        users = self.client.get("/api/users").json()
        self.assertEqual(users[0]["id"], "u_utkarsh")
        self.assertEqual(users[0]["name"], "Utkarsh")

    def test_document_lifecycle_and_sanitization(self) -> None:
        res = self.client.post(
            "/api/documents",
            headers=self._headers("u_maya"),
            json={
                "title": "Launch Spec",
                "content_html": '<h1>Plan</h1><p><strong>Bold</strong><script>alert("xss")</script></p>',
            },
        )
        self.assertEqual(res.status_code, 201)
        doc = res.json()
        self.assertEqual(doc["title"], "Launch Spec")
        self.assertIn("<strong>Bold</strong>", doc["content_html"])
        self.assertNotIn("<script>", doc["content_html"])

        doc_id = doc["id"]

        upd = self.client.put(
            f"/api/documents/{doc_id}",
            headers=self._headers("u_maya"),
            json={
                "title": "Launch Spec v2",
                "content_html": "<h2>Updated</h2><ul><li>Item 1</li></ul>",
                "create_snapshot": True,
                "snapshot_note": "Added milestone list",
            },
        )
        self.assertEqual(upd.status_code, 200)
        self.assertEqual(upd.json()["title"], "Launch Spec v2")

        fetched = self.client.get(f"/api/documents/{doc_id}", headers=self._headers("u_maya"))
        self.assertEqual(fetched.status_code, 200)
        self.assertEqual(fetched.json()["title"], "Launch Spec v2")
        self.assertIn("<li>Item 1</li>", fetched.json()["content_html"])

    def test_sharing_permissions_owned_vs_shared_and_revoke(self) -> None:
        created = self.client.post(
            "/api/documents",
            headers=self._headers("u_maya"),
            json={"title": "Private Notes", "content_html": "<p>Initial</p>"},
        ).json()
        doc_id = created["id"]

        denied = self.client.get(f"/api/documents/{doc_id}", headers=self._headers("u_alex"))
        self.assertEqual(denied.status_code, 403)

        shared = self.client.post(
            f"/api/documents/{doc_id}/shares",
            headers=self._headers("u_maya"),
            json={"email": "alex@folio.team", "permission": "viewer"},
        )
        self.assertEqual(shared.status_code, 200)

        alex_shared = self.client.get("/api/documents?scope=shared", headers=self._headers("u_alex")).json()
        alex_owned = self.client.get("/api/documents?scope=owned", headers=self._headers("u_alex")).json()
        self.assertTrue(any(d["id"] == doc_id and d["access_level"] == "viewer" for d in alex_shared))
        self.assertFalse(any(d["id"] == doc_id for d in alex_owned))

        edit_attempt = self.client.put(
            f"/api/documents/{doc_id}",
            headers=self._headers("u_alex"),
            json={"content_html": "<p>Blocked edit</p>"},
        )
        self.assertEqual(edit_attempt.status_code, 403)

        upgrade = self.client.post(
            f"/api/documents/{doc_id}/shares",
            headers=self._headers("u_maya"),
            json={"email": "alex@folio.team", "permission": "editor"},
        )
        self.assertEqual(upgrade.status_code, 200)

        edit_ok = self.client.put(
            f"/api/documents/{doc_id}",
            headers=self._headers("u_alex"),
            json={"content_html": "<p>Collaborative edit</p>"},
        )
        self.assertEqual(edit_ok.status_code, 200)
        self.assertIn("Collaborative edit", edit_ok.json()["content_html"])

        delete_attempt = self.client.delete(f"/api/documents/{doc_id}", headers=self._headers("u_alex"))
        self.assertEqual(delete_attempt.status_code, 403)

        revoked = self.client.delete(f"/api/documents/{doc_id}/shares/u_alex", headers=self._headers("u_maya"))
        self.assertEqual(revoked.status_code, 200)
        after_revoke = self.client.get(f"/api/documents/{doc_id}", headers=self._headers("u_alex"))
        self.assertEqual(after_revoke.status_code, 403)

    def test_file_import_txt_markdown_docx_and_validation(self) -> None:
        md_content = b"# Sprint Goals\n\nShip **fast** and *clean*.\n\n- Task A\n- Task B\n"
        res_md = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_maya"),
            files={"file": ("sprint-goals.md", md_content, "text/markdown")},
        )
        self.assertEqual(res_md.status_code, 201)
        body_md = res_md.json()
        self.assertIn("<h1>Sprint Goals</h1>", body_md["content_html"])
        self.assertIn("<strong>fast</strong>", body_md["content_html"])

        # Append a .txt file into that document
        res_append = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_maya"),
            data={"target_document_id": body_md["id"]},
            files={"file": ("notes.txt", b"Follow-up paragraph.\n\nSecond paragraph.", "text/plain")},
        )
        self.assertEqual(res_append.status_code, 201)
        self.assertIn("Follow-up paragraph.", res_append.json()["content_html"])

        # DOCX import
        docx_buf = io.BytesIO()
        d = DocxDocument()
        d.add_heading("Quarterly Review", level=1)
        p = d.add_paragraph()
        r = p.add_run("Key Highlight")
        r.bold = True
        d.save(docx_buf)
        docx_buf.seek(0)

        res_docx = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_maya"),
            files={
                "file": (
                    "quarterly_review.docx",
                    docx_buf.getvalue(),
                    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                )
            },
        )
        self.assertEqual(res_docx.status_code, 201)
        body_docx = res_docx.json()
        self.assertIn("<h1>Quarterly Review</h1>", body_docx["content_html"])
        self.assertIn("<strong>Key Highlight</strong>", body_docx["content_html"])

        # Unsupported extension rejected
        res_bad = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_maya"),
            files={"file": ("malware.exe", b"MZ...", "application/octet-stream")},
        )
        self.assertEqual(res_bad.status_code, 400)

    def test_attachments_upload_download_delete_and_permissions(self) -> None:
        doc = self.client.post(
            "/api/documents",
            headers=self._headers("u_daniel"),
            json={"title": "Attachment Test Doc", "content_html": "<p>Spec body</p>"},
        ).json()
        doc_id = doc["id"]
        self.client.post(
            f"/api/documents/{doc_id}/shares",
            headers=self._headers("u_daniel"),
            json={"email": "maya@folio.team", "permission": "viewer"},
        )

        # Maya is viewer and cannot upload attachments
        viewer_upload = self.client.post(
            f"/api/documents/{doc_id}/attachments",
            headers=self._headers("u_maya"),
            files={"file": ("spec.txt", b"hello", "text/plain")},
        )
        self.assertEqual(viewer_upload.status_code, 403)

        owner_upload = self.client.post(
            f"/api/documents/{doc_id}/attachments",
            headers=self._headers("u_daniel"),
            files={"file": ("spec.txt", b"hello attachment", "text/plain")},
        )
        self.assertEqual(owner_upload.status_code, 201)
        att_id = owner_upload.json()["attachments"][0]["id"]

        # Viewer can download
        dl = self.client.get(
            f"/api/documents/{doc_id}/attachments/{att_id}/download",
            headers=self._headers("u_maya"),
        )
        self.assertEqual(dl.status_code, 200)
        self.assertEqual(dl.content, b"hello attachment")

        # Owner deletes attachment
        rem = self.client.delete(
            f"/api/documents/{doc_id}/attachments/{att_id}",
            headers=self._headers("u_daniel"),
        )
        self.assertEqual(rem.status_code, 200)
        self.assertEqual(len(rem.json()["attachments"]), 0)

    def test_version_history_restore_and_markdown_export(self) -> None:
        doc = self.client.post(
            "/api/documents",
            headers=self._headers("u_maya"),
            json={"title": "Release Notes", "content_html": "<h1>v1</h1><p>Original copy</p>"},
        ).json()
        doc_id = doc["id"]

        versions = self.client.get(f"/api/documents/{doc_id}/versions", headers=self._headers("u_maya")).json()
        self.assertEqual(len(versions), 1)
        v1_id = versions[0]["id"]

        self.client.put(
            f"/api/documents/{doc_id}",
            headers=self._headers("u_maya"),
            json={"content_html": "<h1>v2</h1><p>Changed copy</p>"},
        )

        restored = self.client.post(
            f"/api/documents/{doc_id}/versions/{v1_id}/restore",
            headers=self._headers("u_maya"),
        )
        self.assertEqual(restored.status_code, 200)
        self.assertIn("Original copy", restored.json()["content_html"])

        exported = self.client.get(
            f"/api/documents/{doc_id}/export/markdown",
            headers=self._headers("u_maya"),
        )
        self.assertEqual(exported.status_code, 200)
        self.assertIn("# v1", exported.text)
        self.assertIn("Original copy", exported.text)

    def test_security_sanitization_and_viewer_guardrails(self) -> None:
        # Sanitize unsafe link schemes and inline event handlers
        res = self.client.post(
            "/api/documents",
            headers=self._headers("u_maya"),
            json={
                "title": "Security Check",
                "content_html": '<p onclick="alert(1)"><a href="javascript:alert(2)">BadLink</a> <a href="https://folio.team">GoodLink</a></p>',
            },
        )
        self.assertEqual(res.status_code, 201)
        html_out = res.json()["content_html"]
        self.assertNotIn("onclick", html_out)
        self.assertNotIn("javascript:", html_out)
        self.assertIn('href="https://folio.team"', html_out)
        doc_id = res.json()["id"]

        # Share as viewer with Alex
        self.client.post(
            f"/api/documents/{doc_id}/shares",
            headers=self._headers("u_maya"),
            json={"email": "alex@folio.team", "permission": "viewer"},
        )

        # Viewer cannot append-import into the document
        append_denied = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_alex"),
            data={"target_document_id": doc_id},
            files={"file": ("extra.txt", b"Unauthorized append", "text/plain")},
        )
        self.assertEqual(append_denied.status_code, 403)

        # Viewer cannot restore versions
        versions = self.client.get(f"/api/documents/{doc_id}/versions", headers=self._headers("u_alex")).json()
        restore_denied = self.client.post(
            f"/api/documents/{doc_id}/versions/{versions[0]['id']}/restore",
            headers=self._headers("u_alex"),
        )
        self.assertEqual(restore_denied.status_code, 403)

        # Empty file import rejected with 400
        empty_import = self.client.post(
            "/api/documents/import",
            headers=self._headers("u_maya"),
            files={"file": ("empty.txt", b"", "text/plain")},
        )
        self.assertEqual(empty_import.status_code, 400)


if __name__ == "__main__":
    unittest.main()
