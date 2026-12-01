"""Pydantic request and response schemas for Folio (compatible with Pydantic v1 & v2)."""

from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field

try:
    from pydantic import field_validator as _validator

    def _compat_validator(field_name: str):
        return _validator(field_name)

except ImportError:
    from pydantic import validator as _validator  # type: ignore

    def _compat_validator(field_name: str):
        return _validator(field_name)


class DocumentCreate(BaseModel):
    title: str = Field(default="Untitled Document", max_length=200)
    content_html: str = Field(default="<p></p>")

    @_compat_validator("title")
    @classmethod
    def clean_title(cls, value: str) -> str:
        cleaned = value.strip()
        return cleaned or "Untitled Document"


class DocumentUpdate(BaseModel):
    title: Optional[str] = Field(default=None, max_length=200)
    content_html: Optional[str] = Field(default=None)
    create_snapshot: bool = Field(default=False)
    snapshot_note: str = Field(default="", max_length=120)

    @_compat_validator("title")
    @classmethod
    def clean_optional_title(cls, value: Optional[str]) -> Optional[str]:
        if value is None:
            return None
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Document title cannot be empty.")
        return cleaned


class ShareUpsert(BaseModel):
    email: str = Field(..., min_length=3, max_length=200)
    permission: Literal["editor", "viewer"] = "editor"

    @_compat_validator("email")
    @classmethod
    def normalize_email(cls, value: str) -> str:
        return value.strip().lower()


class SnapshotCreate(BaseModel):
    note: str = Field(default="Manual snapshot", max_length=120)
