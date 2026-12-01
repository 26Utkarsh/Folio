"""Server-side HTML sanitizer and HTML-to-Markdown exporter."""

from __future__ import annotations

import re
from bs4 import BeautifulSoup, NavigableString, Tag

ALLOWED_TAGS = {
    "p",
    "br",
    "div",
    "span",
    "h1",
    "h2",
    "h3",
    "h4",
    "strong",
    "b",
    "em",
    "i",
    "u",
    "s",
    "strike",
    "del",
    "ul",
    "ol",
    "li",
    "blockquote",
    "pre",
    "code",
    "hr",
    "a",
}

STRIP_WITH_CONTENT_TAGS = {"script", "style", "iframe", "object", "embed", "form", "input", "textarea", "svg"}

SAFE_URL_RE = re.compile(r"^(https?://|mailto:|/|#)", re.IGNORECASE)


def sanitize_html(raw_html: str) -> str:
    """Allow only safe rich-text formatting markup and strip scripts/handlers."""
    if not raw_html:
        return ""

    soup = BeautifulSoup(raw_html, "html.parser")

    for bad in soup.find_all(STRIP_WITH_CONTENT_TAGS):
        bad.decompose()

    for tag in list(soup.find_all(True)):
        if tag.name not in ALLOWED_TAGS:
            tag.unwrap()
            continue

        if tag.name == "a":
            href = (tag.get("href") or "").strip()
            if href and SAFE_URL_RE.match(href):
                tag.attrs = {"href": href, "target": "_blank", "rel": "noopener noreferrer"}
            else:
                tag.attrs = {}
        else:
            tag.attrs = {}

    return str(soup).strip()


def html_to_plain_text(html: str) -> str:
    """Extract readable plain text for search snippets and word counts."""
    if not html:
        return ""
    soup = BeautifulSoup(html, "html.parser")
    text = soup.get_text(" ", strip=True)
    return re.sub(r"\s+", " ", text).strip()


def html_to_markdown(title: str, html: str) -> str:
    """Convert stored rich HTML into clean, readable Markdown."""
    soup = BeautifulSoup(html or "", "html.parser")

    def render_inline(node: Tag | NavigableString) -> str:
        if isinstance(node, NavigableString):
            return str(node)
        name = node.name.lower()
        inner = "".join(render_inline(c) for c in node.children)
        if name in ("strong", "b"):
            return f"**{inner}**" if inner.strip() else ""
        if name in ("em", "i"):
            return f"*{inner}*" if inner.strip() else ""
        if name == "u":
            return f"<u>{inner}</u>" if inner.strip() else ""
        if name in ("s", "strike", "del"):
            return f"~~{inner}~~" if inner.strip() else ""
        if name == "code":
            return f"`{inner}`"
        if name == "a":
            href = node.get("href", "")
            return f"[{inner}]({href})" if href else inner
        if name == "br":
            return "\n"
        return inner

    blocks: list[str] = []

    def render_block(node: Tag | NavigableString) -> None:
        if isinstance(node, NavigableString):
            text = str(node).strip()
            if text:
                blocks.append(text)
            return

        name = node.name.lower()
        if name in ("h1", "h2", "h3", "h4"):
            level = int(name[1])
            text = "".join(render_inline(c) for c in node.children).strip()
            if text:
                blocks.append(f"{'#' * level} {text}")
        elif name in ("p", "div"):
            text = "".join(render_inline(c) for c in node.children).strip()
            if text:
                blocks.append(text)
        elif name == "blockquote":
            text = "".join(render_inline(c) for c in node.children).strip()
            if text:
                quoted = "\n".join(f"> {line}" for line in text.splitlines())
                blocks.append(quoted)
        elif name == "pre":
            code_text = node.get_text()
            blocks.append(f"```\n{code_text.strip()}\n```")
        elif name == "hr":
            blocks.append("---")
        elif name == "ul":
            items = []
            for li in node.find_all("li", recursive=False):
                text = "".join(render_inline(c) for c in li.children).strip()
                if text:
                    items.append(f"- {text}")
            if items:
                blocks.append("\n".join(items))
        elif name == "ol":
            items = []
            for idx, li in enumerate(node.find_all("li", recursive=False), start=1):
                text = "".join(render_inline(c) for c in li.children).strip()
                if text:
                    items.append(f"{idx}. {text}")
            if items:
                blocks.append("\n".join(items))
        else:
            text = "".join(render_inline(c) for c in node.children).strip()
            if text:
                blocks.append(text)

    for child in soup.children:
        render_block(child)

    body = "\n\n".join(blocks).strip()
    if title and not body.startswith("# "):
        return f"# {title}\n\n{body}\n" if body else f"# {title}\n"
    return f"{body}\n" if body else ""
