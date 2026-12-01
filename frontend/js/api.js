/**
 * Thin API client for Folio REST endpoints.
 * Sends X-User-Id header for simulated workspace identity.
 */

let activeUserId = localStorage.getItem("folio_user_id") || "u_utkarsh";

export function getActiveUserId() {
  return activeUserId;
}

export function setActiveUserId(userId) {
  activeUserId = userId;
  localStorage.setItem("folio_user_id", userId);
}

async function request(path, options = {}) {
  const headers = {
    "X-User-Id": activeUserId,
    ...(options.headers || {}),
  };

  if (options.body && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
  }

  const res = await fetch(path, { ...options, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      if (data?.detail) {
        message = typeof data.detail === "string" ? data.detail : JSON.stringify(data.detail);
      }
    } catch {
      // ignore non-JSON error body
    }
    const err = new Error(message);
    err.status = res.status;
    throw err;
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return res.json();
  }
  return res.text();
}

export const api = {
  listUsers: () => request("/api/users"),

  listDocuments: (scope = "all", q = "") => {
    const params = new URLSearchParams({ scope });
    if (q.trim()) params.set("q", q.trim());
    return request(`/api/documents?${params.toString()}`);
  },

  createDocument: (title = "Untitled Document", content_html = "<p></p>") =>
    request("/api/documents", {
      method: "POST",
      body: JSON.stringify({ title, content_html }),
    }),

  getDocument: (docId) => request(`/api/documents/${docId}`),

  updateDocument: (docId, payload) =>
    request(`/api/documents/${docId}`, {
      method: "PUT",
      body: JSON.stringify(payload),
    }),

  deleteDocument: (docId) =>
    request(`/api/documents/${docId}`, { method: "DELETE" }),

  importFile: (file, targetDocumentId = null) => {
    const form = new FormData();
    form.append("file", file);
    if (targetDocumentId) {
      form.append("target_document_id", targetDocumentId);
    }
    return request("/api/documents/import", {
      method: "POST",
      body: form,
    });
  },

  upsertShare: (docId, email, permission) =>
    request(`/api/documents/${docId}/shares`, {
      method: "POST",
      body: JSON.stringify({ email, permission }),
    }),

  revokeShare: (docId, targetUserId) =>
    request(`/api/documents/${docId}/shares/${targetUserId}`, {
      method: "DELETE",
    }),

  listVersions: (docId) => request(`/api/documents/${docId}/versions`),

  createSnapshot: (docId, note) =>
    request(`/api/documents/${docId}/versions`, {
      method: "POST",
      body: JSON.stringify({ note }),
    }),

  restoreVersion: (docId, versionId) =>
    request(`/api/documents/${docId}/versions/${versionId}/restore`, {
      method: "POST",
    }),

  uploadAttachment: (docId, file) => {
    const form = new FormData();
    form.append("file", file);
    return request(`/api/documents/${docId}/attachments`, {
      method: "POST",
      body: form,
    });
  },

  deleteAttachment: (docId, attachmentId) =>
    request(`/api/documents/${docId}/attachments/${attachmentId}`, {
      method: "DELETE",
    }),

  attachmentDownloadUrl: (docId, attachmentId) =>
    `/api/documents/${docId}/attachments/${attachmentId}/download?user_id=${encodeURIComponent(activeUserId)}`,

  exportMarkdownUrl: (docId) =>
    `/api/documents/${docId}/export/markdown?user_id=${encodeURIComponent(activeUserId)}`,
};
