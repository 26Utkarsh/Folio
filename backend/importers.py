"""File importers converting .txt, .md, and .docx uploads into clean rich HTML."""

from __future__ import annotations

import html
import io
from pathlib import Path
from typing import Tuple

import markdown as md_lib
from docx import Document as DocxDocument

from .sanitizer import sanitize_html

SUPPORTED_IMPORT_EXTENSIONS = {".txt", ".md", ".docx"}
SUPPORTED_ATTACHMENT_EXTENSIONS = {".txt", ".md", ".docx", ".pdf", ".png", ".jpg", ".jpeg", ".csv", ".json"}
MAX_UPLOAD_BYTES = 5 * 1024 * 1024  # 5 MB


class FileImportError(ValueError):
    """Raised when an uploaded file is unsupported, empty, or malformed."""


def parse_uploaded_file(filename: str, data: bytes) -> Tuple[str, str]:
    """Parse .txt, .md, or .docx bytes into (suggested_title, sanitized_html)."""
    if not filename:
        raise FileImportError("Uploaded file must have a filename.")

    ext = Path(filename).suffix.lower()
    if ext not in SUPPORTED_IMPORT_EXTENSIONS:
        allowed = ", ".join(sorted(SUPPORTED_IMPORT_EXTENSIONS))
        raise FileImportError(f"Unsupported file type '{ext or 'unknown'}'. Supported import formats: {allowed}.")

    if len(data) == 0:
        raise FileImportError("Uploaded file is empty.")

    if len(data) > MAX_UPLOAD_BYTES:
        raise FileImportError("File exceeds the 5 MB upload limit.")

    title = Path(filename).stem.replace("_", " ").replace("-", " ").strip() or "Imported Document"

    if ext == ".txt":
        raw_html = _parse_txt(data)
    elif ext == ".md":
        raw_html = _parse_markdown(data)
    else:
        raw_html = _parse_docx(data)

    return title, sanitize_html(raw_html)


def _decode_text(data: bytes) -> str:
    for encoding in ("utf-8-sig", "utf-8", "latin-1"):
        try:
            return data.decode(encoding)
        except UnicodeDecodeError:
            continue
    raise FileImportError("Could not decode text file as UTF-8.")


def _parse_txt(data: bytes) -> str:
    text = _decode_text(data).replace("\r\n", "\n").replace("\r", "\n").strip()
    if not text:
        return "<p></p>"
    paragraphs = [p.strip() for p in text.split("\n\n") if p.strip()]
    html_blocks = []
    for para in paragraphs:
        escaped = html.escape(para).replace("\n", "<br>")
        html_blocks.append(f"<p>{escaped}</p>")
    return "".join(html_blocks)


def _parse_markdown(data: bytes) -> str:
    text = _decode_text(data)
    return md_lib.markdown(
        text,
        extensions=["fenced_code", "nl2br", "sane_lists"],
    )


def _parse_docx(data: bytes) -> str:
    try:
        doc = DocxDocument(io.BytesIO(data))
    except Exception as exc:
        raise FileImportError(f"Could not read .docx file: {exc}") from exc

    blocks: list[str] = []
    list_buffer: list[str] = []
    list_type: str | None = None

    def flush_list() -> None:
        nonlocal list_buffer, list_type
        if list_buffer and list_type:
            blocks.append(f"<{list_type}>{''.join(list_buffer)}</{list_type}>")
        list_buffer = []
        list_type = None

    for para in doc.paragraphs:
        style_name = (para.style.name if para.style and para.style.name else "").lower()
        rendered_runs = _render_docx_runs(para)
        if not rendered_runs.strip():
            flush_list()
            continue

        if "list bullet" in style_name:
            if list_type not in (None, "ul"):
                flush_list()
            list_type = "ul"
            list_buffer.append(f"<li>{rendered_runs}</li>")
            continue

        if "list number" in style_name:
            if list_type not in (None, "ol"):
                flush_list()
            list_type = "ol"
            list_buffer.append(f"<li>{rendered_runs}</li>")
            continue

        flush_list()

        if style_name.startswith("heading 1") or style_name == "title":
            blocks.append(f"<h1>{rendered_runs}</h1>")
        elif style_name.startswith("heading 2") or style_name == "subtitle":
            blocks.append(f"<h2>{rendered_runs}</h2>")
        elif style_name.startswith("heading 3"):
            blocks.append(f"<h3>{rendered_runs}</h3>")
        elif "quote" in style_name:
            blocks.append(f"<blockquote>{rendered_runs}</blockquote>")
        else:
            blocks.append(f"<p>{rendered_runs}</p>")

    flush_list()
    return "".join(blocks) if blocks else "<p></p>"


def _render_docx_runs(para) -> str:
    parts: list[str] = []
    for run in para.runs:
        text = html.escape(run.text)
        if not text:
            continue
        if run.bold:
            text = f"<strong>{text}</strong>"
        if run.italic:
            text = f"<em>{text}</em>"
        if run.underline:
            text = f"<u>{text}</u>"
        parts.append(text)
    if not parts and para.text:
        return html.escape(para.text)
    return "".join(parts)
