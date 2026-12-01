/**
 * Folio main application controller.
 * Manages workspace state, document list, autosave, file import, sharing,
 * attachments, version history, and theme/typography preferences.
 */

import { api, getActiveUserId, setActiveUserId } from "./api.js";
import { RichEditorController } from "./editor.js";

const state = {
  users: [],
  documents: [],
  activeDoc: null,
  scope: "all",
  searchQuery: "",
  saveTimer: null,
  isDirty: false,
  metaCustomized: false,
  serifMode: localStorage.getItem("folio_serif") === "true",
  wideMode: localStorage.getItem("folio_wide") === "true",
};

const els = {
  appShell: document.getElementById("appShell"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  toggleSidebarBtn: document.getElementById("toggleSidebarBtn"),
  closeSidebarBtn: document.getElementById("closeSidebarBtn"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),

  accountSwitcherBtn: document.getElementById("accountSwitcherBtn"),
  accountMenu: document.getElementById("accountMenu"),
  accountMenuList: document.getElementById("accountMenuList"),
  activeUserAvatar: document.getElementById("activeUserAvatar"),
  activeUserName: document.getElementById("activeUserName"),
  activeUserRole: document.getElementById("activeUserRole"),

  newDocBtn: document.getElementById("newDocBtn"),
  openImportModalBtn: document.getElementById("openImportModalBtn"),
  emptyNewDocBtn: document.getElementById("emptyNewDocBtn"),
  emptyImportBtn: document.getElementById("emptyImportBtn"),

  searchInput: document.getElementById("searchInput"),
  scopeTabs: document.querySelectorAll(".scope-tab"),
  countAll: document.getElementById("countAll"),
  countOwned: document.getElementById("countOwned"),
  countShared: document.getElementById("countShared"),
  docList: document.getElementById("docList"),

  docTitleInput: document.getElementById("docTitleInput"),
  accessBadge: document.getElementById("accessBadge"),
  saveIndicator: document.getElementById("saveIndicator"),
  saveDocBtn: document.getElementById("saveDocBtn"),
  saveDocBtnLabel: document.getElementById("saveDocBtnLabel"),
  shareBtn: document.getElementById("shareBtn"),
  shareCountBadge: document.getElementById("shareCountBadge"),
  exportMenuBtn: document.getElementById("exportMenuBtn"),
  exportMenu: document.getElementById("exportMenu"),
  exportMdBtn: document.getElementById("exportMdBtn"),
  exportPdfBtn: document.getElementById("exportPdfBtn"),
  attachmentsBtn: document.getElementById("attachmentsBtn"),
  attachmentCountBadge: document.getElementById("attachmentCountBadge"),
  historyBtn: document.getElementById("historyBtn"),
  moreMenuBtn: document.getElementById("moreMenuBtn"),
  moreMenu: document.getElementById("moreMenu"),
  toolbarFontBtn: document.getElementById("toolbarFontBtn"),
  toolbarWidthBtn: document.getElementById("toolbarWidthBtn"),

  readonlyBanner: document.getElementById("readonlyBanner"),
  readonlyBannerText: document.getElementById("readonlyBannerText"),
  editorViewport: document.getElementById("editorViewport"),
  emptyState: document.getElementById("emptyState"),
  documentSheet: document.getElementById("documentSheet"),
  docMetaStrip: document.getElementById("docMetaStrip"),
  editorSurface: document.getElementById("editorSurface"),
  editorToolbar: document.getElementById("editorToolbar"),
  blockStyleSelect: document.getElementById("blockStyleSelect"),
  selectionBubble: document.getElementById("selectionBubble"),
  dropOverlay: document.getElementById("dropOverlay"),

  statusBar: document.getElementById("statusBar"),
  wordCountText: document.getElementById("wordCountText"),
  charCountText: document.getElementById("charCountText"),
  readTimeText: document.getElementById("readTimeText"),

  // Menu items
  menuSaveSnapshot: document.getElementById("menuSaveSnapshot"),
  menuImportIntoDoc: document.getElementById("menuImportIntoDoc"),
  menuToggleFont: document.getElementById("menuToggleFont"),
  menuToggleWidth: document.getElementById("menuToggleWidth"),
  menuExportMd: document.getElementById("menuExportMd"),
  menuPrintPdf: document.getElementById("menuPrintPdf"),
  menuDeleteDoc: document.getElementById("menuDeleteDoc"),
  deleteDivider: document.getElementById("deleteDivider"),

  // Share modal
  shareModal: document.getElementById("shareModal"),
  shareDocName: document.getElementById("shareDocName"),
  shareForm: document.getElementById("shareForm"),
  shareUserSelect: document.getElementById("shareUserSelect"),
  sharePermissionSelect: document.getElementById("sharePermissionSelect"),
  sharePeopleList: document.getElementById("sharePeopleList"),

  // Import modal
  importModal: document.getElementById("importModal"),
  importAppendOption: document.getElementById("importAppendOption"),
  importDropzone: document.getElementById("importDropzone"),
  importFileInput: document.getElementById("importFileInput"),

  // Drawers
  attachmentsDrawer: document.getElementById("attachmentsDrawer"),
  attachmentUploadBox: document.getElementById("attachmentUploadBox"),
  attachmentFileInput: document.getElementById("attachmentFileInput"),
  triggerAttachmentUploadBtn: document.getElementById("triggerAttachmentUploadBtn"),
  attachmentsList: document.getElementById("attachmentsList"),

  historyDrawer: document.getElementById("historyDrawer"),
  snapshotForm: document.getElementById("snapshotForm"),
  snapshotNoteInput: document.getElementById("snapshotNoteInput"),
  createSnapshotBtn: document.getElementById("createSnapshotBtn"),
  versionsList: document.getElementById("versionsList"),

  linkModal: document.getElementById("linkModal"),
  linkForm: document.getElementById("linkForm"),
  linkUrlInput: document.getElementById("linkUrlInput"),
  linkTextField: document.getElementById("linkTextField"),
  linkTextInput: document.getElementById("linkTextInput"),

  confirmModal: document.getElementById("confirmModal"),
  confirmModalMessage: document.getElementById("confirmModalMessage"),
  confirmCancelBtn: document.getElementById("confirmCancelBtn"),
  confirmProceedBtn: document.getElementById("confirmProceedBtn"),

  toastStack: document.getElementById("toastStack"),
};

let pendingLinkContext = null;
let pendingConfirmResolve = null;

function openLinkModal(context) {
  pendingLinkContext = context;
  const hasSelection = Boolean(context?.selectedText?.trim());
  els.linkUrlInput.value = "";
  els.linkTextInput.value = "";
  els.linkTextField.classList.toggle("hidden", hasSelection);
  els.linkModal.classList.remove("hidden");
  els.linkUrlInput.focus();
}

function openConfirmModal(message) {
  editor.hideBubble();
  els.confirmModalMessage.textContent = message;
  els.confirmModal.classList.remove("hidden");
  els.confirmProceedBtn.focus();
  return new Promise((resolve) => {
    pendingConfirmResolve = resolve;
  });
}

function closeConfirmModal(result) {
  els.confirmModal.classList.add("hidden");
  if (pendingConfirmResolve) {
    const resolve = pendingConfirmResolve;
    pendingConfirmResolve = null;
    resolve(result);
  }
}

const editor = new RichEditorController({
  surface: els.editorSurface,
  toolbar: els.editorToolbar,
  blockSelect: els.blockStyleSelect,
  bubble: els.selectionBubble,
  onChange: () => {
    updateDocumentMetrics();
    scheduleAutosave();
  },
  onManualSave: () => saveCurrentDocument(true, "Manual save"),
  onRequestLink: openLinkModal,
});

/* --------------------------------------------------------------------------
   Utilities
   -------------------------------------------------------------------------- */

function showToast(message, type = "info") {
  const toast = document.createElement("div");
  toast.className = `toast ${type}`;
  toast.textContent = message;
  els.toastStack.appendChild(toast);
  setTimeout(() => toast.remove(), 3400);
}

function formatRelativeTime(iso) {
  if (!iso) return "";
  const date = new Date(iso);
  const diffSec = Math.floor((Date.now() - date.getTime()) / 1000);
  if (diffSec < 45) return "Just now";
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  return date.toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function setSaveStatus(status, label) {
  els.saveIndicator.className = `save-indicator ${status}`;
  els.saveIndicator.title = label;
  els.saveIndicator.querySelector(".status-text").textContent = label;
  if (els.saveDocBtnLabel) {
    els.saveDocBtnLabel.textContent = status === "unsaved" ? "Save*" : status === "saving" ? "Saving" : "Save";
  }
}

function applySavedPreferences() {
  const savedTheme = localStorage.getItem("folio_theme") || "light";
  document.documentElement.setAttribute("data-theme", savedTheme);

  const platform = navigator.userAgentData?.platform || navigator.platform || navigator.userAgent || "";
  const isMac = /Mac|iPhone|iPad|iPod/i.test(platform);
  const modKey = isMac ? "⌘" : "Ctrl+";
  document.querySelectorAll(".kbd-hint").forEach((el) => {
    el.textContent = `${modKey}K`;
  });
  document.querySelectorAll(".shortcut-note").forEach((el) => {
    el.textContent = `Autosaves automatically · ${modKey}S to save`;
  });

  els.documentSheet.classList.toggle("serif-mode", state.serifMode);
  els.documentSheet.classList.toggle("wide", state.wideMode);
  els.menuToggleFont.textContent = state.serifMode
    ? "Switch to Sans typography"
    : "Switch to Serif typography";
  els.menuToggleWidth.textContent = state.wideMode
    ? "Switch to Standard width"
    : "Switch to Wide layout";
  if (els.toolbarFontBtn) {
    els.toolbarFontBtn.textContent = state.serifMode ? "Serif" : "Sans";
    els.toolbarFontBtn.classList.toggle("active", state.serifMode);
  }
  if (els.toolbarWidthBtn) {
    els.toolbarWidthBtn.textContent = state.wideMode ? "Wide" : "Standard";
    els.toolbarWidthBtn.classList.toggle("active", state.wideMode);
  }
}

function updateDocumentMetrics() {
  const text = editor.getPlainText();
  const words = text ? text.split(/\s+/).filter(Boolean).length : 0;
  const chars = text.length;
  const readMins = Math.max(1, Math.ceil(words / 220));
  els.wordCountText.textContent = `${words} ${words === 1 ? "word" : "words"}`;
  els.charCountText.textContent = `${chars} ${chars === 1 ? "character" : "characters"}`;
  els.readTimeText.textContent = `${readMins} min read`;
}

function escapeHtml(str) {
  return String(str ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/* --------------------------------------------------------------------------
   Workspace Loading & Rendering
   -------------------------------------------------------------------------- */

async function bootstrap() {
  applySavedPreferences();
  try {
    state.users = await api.listUsers();
    renderAccountSwitcher();
    await refreshDocuments(true);
  } catch (err) {
    showToast(`Failed to load workspace: ${err.message}`, "error");
  }
}

function renderAccountSwitcher() {
  const activeId = getActiveUserId();
  const active = state.users.find((u) => u.id === activeId) || state.users[0];
  if (!active) return;

  els.activeUserAvatar.textContent = active.avatar_initials;
  els.activeUserName.textContent = active.name;
  els.activeUserRole.textContent = active.role_title;

  els.accountMenuList.innerHTML = state.users
    .map(
      (u) => `
      <button class="account-option ${u.id === active.id ? "active" : ""}" data-user-id="${u.id}">
        <span class="avatar avatar-sm">${escapeHtml(u.avatar_initials)}</span>
        <span class="account-option-info">
          <strong>${escapeHtml(u.name)}</strong>
          <span>${escapeHtml(u.email)} · ${escapeHtml(u.role_title)}</span>
        </span>
      </button>
    `
    )
    .join("");
}

async function refreshDocuments(autoSelect = false) {
  const allDocs = await api.listDocuments("all", state.searchQuery);
  const ownedCount = allDocs.filter((d) => d.access_level === "owner").length;
  const sharedCount = allDocs.filter((d) => d.access_level !== "owner").length;

  els.countAll.textContent = String(allDocs.length);
  els.countOwned.textContent = String(ownedCount);
  els.countShared.textContent = String(sharedCount);

  if (state.scope === "owned") {
    state.documents = allDocs.filter((d) => d.access_level === "owner");
  } else if (state.scope === "shared") {
    state.documents = allDocs.filter((d) => d.access_level !== "owner");
  } else {
    state.documents = allDocs;
  }

  renderDocumentList();

  if (autoSelect) {
    const keepCurrent =
      state.activeDoc && allDocs.some((d) => d.id === state.activeDoc.id);
    if (keepCurrent) {
      await openDocument(state.activeDoc.id);
    } else if (state.documents.length > 0) {
      await openDocument(state.documents[0].id);
    } else if (allDocs.length > 0) {
      await openDocument(allDocs[0].id);
    } else {
      renderEmptyWorkspace();
    }
  }
}

function renderDocumentList() {
  if (state.documents.length === 0) {
    els.docList.innerHTML = `<div class="doc-list-empty">No documents in this view.</div>`;
    return;
  }

  els.docList.innerHTML = state.documents
    .map((doc) => {
      const isActive = state.activeDoc && state.activeDoc.id === doc.id;
      const badgeClass =
        doc.access_level === "owner"
          ? "badge-owner"
          : doc.access_level === "editor"
          ? "badge-editor"
          : "badge-viewer";
      const badgeText =
        doc.access_level === "owner"
          ? "Owned"
          : doc.access_level === "editor"
          ? `Shared · Editor`
          : `Shared · View only`;

      const ownerLine =
        doc.access_level === "owner"
          ? doc.share_count > 0
            ? `Shared with ${doc.share_count}`
            : "Private"
          : `By ${doc.owner?.name || "Teammate"}`;

      return `
        <button class="doc-item ${isActive ? "active" : ""}" data-doc-id="${doc.id}" role="listitem">
          <div class="doc-item-title">${escapeHtml(doc.title)}</div>
          <div class="doc-item-excerpt">${escapeHtml(doc.excerpt || "Empty document")}</div>
          <div class="doc-item-meta">
            <span class="mini-badge ${badgeClass}">${badgeText}</span>
            <span class="doc-item-time">${escapeHtml(ownerLine)} · ${formatRelativeTime(doc.updated_at)}</span>
          </div>
        </button>
      `;
    })
    .join("");
}

function renderEmptyWorkspace() {
  state.activeDoc = null;
  els.emptyState.classList.remove("hidden");
  els.documentSheet.classList.add("hidden");
  els.editorToolbar.classList.add("hidden");
  els.readonlyBanner.classList.add("hidden");
  els.saveIndicator.classList.add("hidden");
  els.statusBar.classList.add("hidden");
  els.docTitleInput.value = "";
  els.docTitleInput.placeholder = "No document selected";
  els.docTitleInput.disabled = true;
  els.saveDocBtn.disabled = true;
  els.saveDocBtn.classList.add("hidden");
  els.shareBtn.disabled = true;
  els.exportMenuBtn.disabled = true;
  els.attachmentsBtn.disabled = true;
  els.historyBtn.disabled = true;
  els.moreMenuBtn.disabled = true;
  els.accessBadge.textContent = "";
  els.accessBadge.className = "access-pill hidden";
}

async function openDocument(docId) {
  if (state.isDirty && state.activeDoc && state.activeDoc.id !== docId) {
    await saveCurrentDocument(false);
  }

  try {
    const doc = await api.getDocument(docId);
    state.activeDoc = doc;
    state.isDirty = false;
    closeAllDrawers();
    renderActiveDocument(doc);
    renderDocumentList();
    closeMobileSidebar();
  } catch (err) {
    showToast(err.message, "error");
  }
}

function renderActiveDocument(doc) {
  els.emptyState.classList.add("hidden");
  els.documentSheet.classList.remove("hidden");
  els.saveIndicator.classList.remove("hidden");
  els.statusBar.classList.remove("hidden");

  els.docTitleInput.placeholder = "Untitled Document";
  els.docTitleInput.value = doc.title;
  els.docTitleInput.disabled = !doc.can_edit;

  els.saveDocBtn.disabled = !doc.can_edit;
  els.saveDocBtn.classList.toggle("hidden", !doc.can_edit);
  els.shareBtn.disabled = false;
  els.exportMenuBtn.disabled = false;
  els.attachmentsBtn.disabled = false;
  els.historyBtn.disabled = false;
  els.moreMenuBtn.disabled = false;

  // Access badge
  els.accessBadge.className = "access-pill";
  if (doc.access_level === "owner") {
    els.accessBadge.classList.add("badge-owner");
    els.accessBadge.textContent = "Owner";
  } else if (doc.access_level === "editor") {
    els.accessBadge.classList.add("badge-editor");
    els.accessBadge.textContent = "Shared · Editor";
  } else {
    els.accessBadge.classList.add("badge-viewer");
    els.accessBadge.textContent = "View only";
  }

  // Read-only banner & editor state
  editor.setReadOnly(!doc.can_edit);
  if (!doc.can_edit) {
    els.readonlyBanner.classList.remove("hidden");
    els.readonlyBannerText.textContent = `View-only access. Shared by ${doc.owner?.name || "owner"} — switch accounts or ask for Editor access to edit.`;
  } else {
    els.readonlyBanner.classList.add("hidden");
  }

  // Counts
  const shareCount = doc.shares?.length || 0;
  els.shareCountBadge.textContent = String(shareCount);
  els.shareCountBadge.classList.toggle("hidden", shareCount === 0);

  const attCount = doc.attachments?.length || 0;
  els.attachmentCountBadge.textContent = String(attCount);
  els.attachmentCountBadge.classList.toggle("hidden", attCount === 0);

  // Menu capability visibility
  els.menuDeleteDoc.classList.toggle("hidden", !doc.is_owner);
  els.deleteDivider.classList.toggle("hidden", !doc.is_owner);
  els.menuSaveSnapshot.classList.toggle("hidden", !doc.can_edit);
  els.menuImportIntoDoc.classList.toggle("hidden", !doc.can_edit);

  // Meta strip (editable & Backspace-deletable)
  state.metaCustomized = false;
  const hideMeta = localStorage.getItem(`folio_hide_meta_${doc.id}`) === "true";
  els.docMetaStrip.classList.toggle("hidden", hideMeta);
  els.docMetaStrip.contentEditable = doc.can_edit ? "true" : "false";
  if (!hideMeta) {
    els.docMetaStrip.textContent = `Owner: ${doc.owner?.name || "Unknown"} · Last edited ${formatRelativeTime(doc.updated_at)} by ${doc.last_edited_by?.name || "Unknown"}`;
  }

  editor.setHtml(doc.content_html);
  updateDocumentMetrics();
  setSaveStatus("saved", "Saved");
}

/* --------------------------------------------------------------------------
   Autosave, Create, Rename, Delete
   -------------------------------------------------------------------------- */

function scheduleAutosave() {
  if (!state.activeDoc || !state.activeDoc.can_edit) return;
  state.isDirty = true;
  setSaveStatus("unsaved", "Unsaved changes");
  clearTimeout(state.saveTimer);
  state.saveTimer = setTimeout(() => {
    saveCurrentDocument(false);
  }, 750);
}

async function saveCurrentDocument(createSnapshot = false, snapshotNote = "") {
  if (!state.activeDoc || !state.activeDoc.can_edit) return;
  clearTimeout(state.saveTimer);

  const title = els.docTitleInput.value.trim() || "Untitled Document";
  const content_html = editor.getHtml();

  setSaveStatus("saving", "Saving...");
  try {
    const updated = await api.updateDocument(state.activeDoc.id, {
      title,
      content_html,
      create_snapshot: createSnapshot,
      snapshot_note: snapshotNote,
    });
    state.activeDoc = updated;
    state.isDirty = false;
    if (!els.docTitleInput.value.trim() && document.activeElement !== els.docTitleInput) {
      els.docTitleInput.value = updated.title;
    }
    if (!state.metaCustomized && !els.docMetaStrip.classList.contains("hidden")) {
      els.docMetaStrip.textContent = `Owner: ${updated.owner?.name || "Unknown"} · Last edited ${formatRelativeTime(updated.updated_at)} by ${updated.last_edited_by?.name || "Unknown"}`;
    }
    setSaveStatus("saved", "Saved");
    await refreshDocuments(false);
    if (createSnapshot) {
      showToast("Saved version snapshot");
    }
  } catch (err) {
    setSaveStatus("error", "Save failed");
    showToast(err.message, "error");
  }
}

async function createNewDocument() {
  try {
    const doc = await api.createDocument("Untitled Document", "<p></p>");
    state.scope = "all";
    updateScopeTabUI();
    closeAllDrawers();
    closeMobileSidebar();
    await refreshDocuments(false);
    state.activeDoc = doc;
    renderActiveDocument(doc);
    renderDocumentList();
    els.docTitleInput.focus();
    els.docTitleInput.select();
    showToast("Created new document");
  } catch (err) {
    showToast(err.message, "error");
  }
}

async function deleteActiveDocument() {
  if (!state.activeDoc || !state.activeDoc.is_owner) return;
  const confirmed = await openConfirmModal(
    `Delete "${state.activeDoc.title}" permanently? This cannot be undone.`
  );
  if (!confirmed) return;

  try {
    await api.deleteDocument(state.activeDoc.id);
    state.activeDoc = null;
    state.isDirty = false;
    showToast("Document deleted");
    await refreshDocuments(true);
  } catch (err) {
    showToast(err.message, "error");
  }
}

/* --------------------------------------------------------------------------
   Sharing Modal
   -------------------------------------------------------------------------- */

function openShareModal() {
  if (!state.activeDoc) return;
  editor.hideBubble();
  const doc = state.activeDoc;
  els.shareDocName.textContent = doc.title;

  const canManage = doc.can_manage_shares;
  els.shareForm.classList.toggle("hidden", !canManage);

  // Populate teammate select excluding owner & already shared users
  const excludedIds = new Set([doc.owner_id, ...(doc.shares || []).map((s) => s.user_id)]);
  const candidates = state.users.filter((u) => !excludedIds.has(u.id));
  els.shareUserSelect.innerHTML =
    `<option value="">Select a teammate...</option>` +
    candidates
      .map(
        (u) =>
          `<option value="${escapeHtml(u.email)}">${escapeHtml(u.name)} (${escapeHtml(u.email)})</option>`
      )
      .join("");

  // Render owner + collaborators
  const rows = [];
  if (doc.owner) {
    rows.push(`
      <div class="person-row">
        <span class="avatar avatar-sm">${escapeHtml(doc.owner.avatar_initials)}</span>
        <div class="person-info">
          <strong>${escapeHtml(doc.owner.name)}</strong>
          <span>${escapeHtml(doc.owner.email)}</span>
        </div>
        <span class="mini-badge badge-owner">Owner</span>
      </div>
    `);
  }

  for (const s of doc.shares || []) {
    const controls = canManage
      ? `
        <div class="person-actions">
          <select class="input inline-role-select" data-share-role-email="${escapeHtml(s.email)}" aria-label="Role for ${escapeHtml(s.name)}">
            <option value="editor" ${s.permission === "editor" ? "selected" : ""}>Editor</option>
            <option value="viewer" ${s.permission === "viewer" ? "selected" : ""}>Viewer</option>
          </select>
          <button class="icon-btn" data-revoke-uid="${escapeHtml(s.user_id)}" title="Remove access" aria-label="Remove access">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
          </button>
        </div>
      `
      : `<span class="mini-badge ${s.permission === "editor" ? "badge-editor" : "badge-viewer"}">${s.permission === "editor" ? "Editor" : "Viewer"}</span>`;

    rows.push(`
      <div class="person-row">
        <span class="avatar avatar-sm">${escapeHtml(s.avatar_initials)}</span>
        <div class="person-info">
          <strong>${escapeHtml(s.name)}</strong>
          <span>${escapeHtml(s.email)}</span>
        </div>
        ${controls}
      </div>
    `);
  }

  els.sharePeopleList.innerHTML = rows.join("");
  const wasClosed = els.shareModal.classList.contains("hidden");
  els.shareModal.classList.remove("hidden");
  if (wasClosed) {
    if (canManage) {
      els.shareUserSelect.focus();
    } else {
      els.shareModal.querySelector("[data-close-modal]")?.focus();
    }
  }
}

/* --------------------------------------------------------------------------
   File Import Modal & Drag-and-Drop
   -------------------------------------------------------------------------- */

function openImportModal(defaultMode = "new") {
  editor.hideBubble();
  closeMobileSidebar();
  const canAppend = Boolean(state.activeDoc && state.activeDoc.can_edit);
  els.importAppendOption.classList.toggle("hidden", !canAppend);
  const modeToSelect = defaultMode === "append" && canAppend ? "append" : "new";
  const radio = document.querySelector(`input[name="importMode"][value="${modeToSelect}"]`);
  if (radio) radio.checked = true;
  els.importFileInput.value = "";
  els.importModal.classList.remove("hidden");
  els.importModal.querySelector("[data-close-modal]")?.focus();
}

async function handleImportFile(file, mode = "new") {
  if (!file) return;
  const targetDocId = mode === "append" && state.activeDoc?.can_edit ? state.activeDoc.id : null;

  try {
    const doc = await api.importFile(file, targetDocId);
    els.importModal.classList.add("hidden");
    if (!targetDocId) {
      state.scope = "all";
      updateScopeTabUI();
    }
    state.activeDoc = doc;
    renderActiveDocument(doc);
    await refreshDocuments(false);
    showToast(
      targetDocId
        ? `Inserted "${file.name}" into document`
        : `Imported "${file.name}" as a new document`
    );
  } catch (err) {
    showToast(err.message, "error");
  }
}

/* --------------------------------------------------------------------------
   Attachments Drawer
   -------------------------------------------------------------------------- */

function openAttachmentsDrawer() {
  if (!state.activeDoc) return;
  editor.hideBubble();
  closeAllDrawers();
  renderAttachmentsList(state.activeDoc);
  els.attachmentsDrawer.classList.remove("hidden");
  els.attachmentsDrawer.querySelector("[data-close-drawer]")?.focus();
}

function renderAttachmentsList(doc) {
  els.attachmentUploadBox.classList.toggle("hidden", !doc.can_edit);
  const items = doc.attachments || [];
  if (items.length === 0) {
    els.attachmentsList.innerHTML = `<div class="doc-list-empty">No files attached to this document yet.</div>`;
    return;
  }

  els.attachmentsList.innerHTML = items
    .map(
      (att) => `
      <div class="drawer-card">
        <div class="drawer-card-top">
          <span class="drawer-card-title" title="${escapeHtml(att.filename)}">${escapeHtml(att.filename)}</span>
          <span class="drawer-card-meta">${formatBytes(att.size_bytes)}</span>
        </div>
        <div class="drawer-card-meta">Added by ${escapeHtml(att.uploaded_by_name)} · ${formatRelativeTime(att.created_at)}</div>
        <div class="drawer-card-actions">
          <a class="btn btn-secondary btn-sm" href="${api.attachmentDownloadUrl(doc.id, att.id)}" download>Download</a>
          ${
            doc.can_edit
              ? `<button class="btn btn-secondary btn-sm" data-delete-att="${escapeHtml(att.id)}">Remove</button>`
              : ""
          }
        </div>
      </div>
    `
    )
    .join("");
}

/* --------------------------------------------------------------------------
   Version History Drawer
   -------------------------------------------------------------------------- */

async function openHistoryDrawer() {
  if (!state.activeDoc) return;
  editor.hideBubble();
  closeAllDrawers();
  els.snapshotForm.classList.toggle("hidden", !state.activeDoc.can_edit);
  els.historyDrawer.classList.remove("hidden");
  if (state.activeDoc.can_edit) {
    els.snapshotNoteInput.focus();
  } else {
    els.historyDrawer.querySelector("[data-close-drawer]")?.focus();
  }
  await refreshVersionHistory();
}

async function refreshVersionHistory() {
  if (!state.activeDoc) return;
  try {
    const versions = await api.listVersions(state.activeDoc.id);
    if (versions.length === 0) {
      els.versionsList.innerHTML = `<div class="doc-list-empty">No saved versions yet.</div>`;
      return;
    }

    els.versionsList.innerHTML = versions
      .map(
        (v, idx) => `
        <div class="drawer-card">
          <div class="drawer-card-top">
            <span class="drawer-card-title">${escapeHtml(v.note || "Snapshot")}</span>
            <span class="drawer-card-meta">${formatRelativeTime(v.created_at)}</span>
          </div>
          <div class="drawer-card-meta">${escapeHtml(v.title)} · by ${escapeHtml(v.saved_by_name)}</div>
          ${
            state.activeDoc.can_edit && idx > 0
              ? `<div class="drawer-card-actions">
                  <button class="btn btn-secondary btn-sm" data-restore-version="${escapeHtml(v.id)}">Restore this version</button>
                </div>`
              : ""
          }
        </div>
      `
      )
      .join("");
  } catch (err) {
    showToast(err.message, "error");
  }
}

/* --------------------------------------------------------------------------
   UI Helpers & Event Wiring
   -------------------------------------------------------------------------- */

function closeAllDrawers() {
  els.attachmentsDrawer.classList.add("hidden");
  els.historyDrawer.classList.add("hidden");
}

function closeMobileSidebar() {
  els.appShell.classList.remove("mobile-sidebar-open");
}

function updateScopeTabUI() {
  els.scopeTabs.forEach((tab) => {
    const active = tab.dataset.scope === state.scope;
    tab.classList.toggle("active", active);
    tab.setAttribute("aria-selected", String(active));
  });
}

// Sidebar toggles
els.toggleSidebarBtn.addEventListener("click", () => {
  if (window.innerWidth <= 900) {
    els.appShell.classList.toggle("mobile-sidebar-open");
  } else {
    els.appShell.classList.toggle("sidebar-collapsed");
  }
});

els.closeSidebarBtn.addEventListener("click", closeMobileSidebar);
els.sidebarBackdrop.addEventListener("click", closeMobileSidebar);

// Theme toggle
els.themeToggleBtn.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme") || "light";
  const next = current === "light" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  localStorage.setItem("folio_theme", next);
});

function setAccountMenuOpen(open) {
  els.accountMenu.classList.toggle("hidden", !open);
  els.accountSwitcherBtn.setAttribute("aria-expanded", String(open));
}

function setMoreMenuOpen(open) {
  els.moreMenu.classList.toggle("hidden", !open);
  els.moreMenuBtn.setAttribute("aria-expanded", String(open));
}

function setExportMenuOpen(open) {
  els.exportMenu.classList.toggle("hidden", !open);
  els.exportMenuBtn.setAttribute("aria-expanded", String(open));
}

function downloadMarkdown() {
  if (!state.activeDoc) return;
  const link = document.createElement("a");
  link.href = api.exportMarkdownUrl(state.activeDoc.id);
  link.download = "";
  document.body.appendChild(link);
  link.click();
  link.remove();
}

function toggleSerifMode() {
  state.serifMode = !state.serifMode;
  localStorage.setItem("folio_serif", String(state.serifMode));
  applySavedPreferences();
}

function toggleWidthMode() {
  state.wideMode = !state.wideMode;
  localStorage.setItem("folio_wide", String(state.wideMode));
  applySavedPreferences();
}

// Account switcher
els.accountSwitcherBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = els.accountMenu.classList.contains("hidden");
  setMoreMenuOpen(false);
  setExportMenuOpen(false);
  setAccountMenuOpen(willOpen);
});

els.accountMenuList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-user-id]");
  if (!btn) return;
  const nextUid = btn.dataset.userId;
  setAccountMenuOpen(false);
  if (nextUid === getActiveUserId()) return;

  if (state.isDirty) {
    await saveCurrentDocument(false);
  }
  setActiveUserId(nextUid);
  state.activeDoc = null;
  renderAccountSwitcher();
  closeAllDrawers();
  await refreshDocuments(true);
  const user = state.users.find((u) => u.id === nextUid);
  showToast(`Switched to ${user?.name || "account"}`);
});

// Document list & filters
els.docList.addEventListener("click", (e) => {
  const item = e.target.closest("[data-doc-id]");
  if (item) {
    openDocument(item.dataset.docId);
  }
});

els.scopeTabs.forEach((tab) => {
  tab.addEventListener("click", () => {
    state.scope = tab.dataset.scope;
    updateScopeTabUI();
    refreshDocuments(false);
  });
});

let searchDebounce = null;
els.searchInput.addEventListener("input", () => {
  state.searchQuery = els.searchInput.value;
  clearTimeout(searchDebounce);
  searchDebounce = setTimeout(() => refreshDocuments(false), 180);
});

// Global shortcuts (⌘K search, ⌘S snapshot, Esc close overlays)
document.addEventListener("keydown", (e) => {
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
    e.preventDefault();
    if (window.innerWidth <= 900) {
      els.appShell.classList.add("mobile-sidebar-open");
    }
    els.searchInput.focus();
    els.searchInput.select();
  }
  if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
    if (state.activeDoc && state.activeDoc.can_edit) {
      e.preventDefault();
      saveCurrentDocument(true, "Manual save");
    }
  }
  if (e.key === "Escape") {
    setAccountMenuOpen(false);
    setMoreMenuOpen(false);
    setExportMenuOpen(false);
    els.shareModal.classList.add("hidden");
    els.importModal.classList.add("hidden");
    els.linkModal.classList.add("hidden");
    closeConfirmModal(false);
    closeAllDrawers();
    closeMobileSidebar();
  }
});

// Click outside menus
document.addEventListener("click", (e) => {
  if (!e.target.closest(".account-switcher")) {
    setAccountMenuOpen(false);
  }
  if (!e.target.closest("#moreMenuBtn") && !e.target.closest("#moreMenu")) {
    setMoreMenuOpen(false);
  }
  if (!e.target.closest("#exportMenuBtn") && !e.target.closest("#exportMenu")) {
    setExportMenuOpen(false);
  }
});

// Create & Import buttons
els.newDocBtn.addEventListener("click", createNewDocument);
els.emptyNewDocBtn.addEventListener("click", createNewDocument);
els.openImportModalBtn.addEventListener("click", () => openImportModal("new"));
els.emptyImportBtn.addEventListener("click", () => openImportModal("new"));

// Inline Title Editing
els.docTitleInput.addEventListener("input", scheduleAutosave);
els.docTitleInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    els.docTitleInput.blur();
    els.editorSurface.focus();
  }
});
els.docTitleInput.addEventListener("blur", () => {
  if (state.isDirty) saveCurrentDocument(false);
});

// Editable & Backspace-deletable metadata header strip
els.docMetaStrip.addEventListener("input", () => {
  if (!state.activeDoc || !state.activeDoc.can_edit) return;
  state.metaCustomized = true;
  if (els.docMetaStrip.innerText.trim() === "") {
    els.docMetaStrip.classList.add("hidden");
    localStorage.setItem(`folio_hide_meta_${state.activeDoc.id}`, "true");
    els.editorSurface.focus();
  }
});

els.docMetaStrip.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    els.editorSurface.focus();
  }
});

els.editorSurface.addEventListener("keydown", (e) => {
  if (
    e.key === "Backspace" &&
    state.activeDoc?.can_edit &&
    !els.docMetaStrip.classList.contains("hidden")
  ) {
    const sel = window.getSelection();
    if (!sel || !sel.isCollapsed || sel.rangeCount === 0) return;
    const range = sel.getRangeAt(0);
    const probe = document.createRange();
    probe.selectNodeContents(els.editorSurface);
    probe.setEnd(range.startContainer, range.startOffset);
    if (probe.toString().length === 0) {
      e.preventDefault();
      els.docMetaStrip.focus();
      const endRange = document.createRange();
      endRange.selectNodeContents(els.docMetaStrip);
      endRange.collapse(false);
      sel.removeAllRanges();
      sel.addRange(endRange);
    }
  }
});

// Topbar & toolbar quick actions
els.saveDocBtn.addEventListener("click", () => saveCurrentDocument(true, "Manual save"));
els.shareBtn.addEventListener("click", openShareModal);
els.attachmentsBtn.addEventListener("click", openAttachmentsDrawer);
els.historyBtn.addEventListener("click", openHistoryDrawer);

els.exportMenuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = els.exportMenu.classList.contains("hidden");
  setAccountMenuOpen(false);
  setMoreMenuOpen(false);
  setExportMenuOpen(willOpen);
});

els.exportMdBtn.addEventListener("click", () => {
  setExportMenuOpen(false);
  downloadMarkdown();
});

els.exportPdfBtn.addEventListener("click", () => {
  setExportMenuOpen(false);
  window.print();
});

els.moreMenuBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  const willOpen = els.moreMenu.classList.contains("hidden");
  setAccountMenuOpen(false);
  setExportMenuOpen(false);
  setMoreMenuOpen(willOpen);
});

els.menuSaveSnapshot.addEventListener("click", () => {
  setMoreMenuOpen(false);
  saveCurrentDocument(true, "Saved snapshot");
});

els.menuImportIntoDoc.addEventListener("click", () => {
  setMoreMenuOpen(false);
  openImportModal("append");
});

els.menuToggleFont.addEventListener("click", () => {
  setMoreMenuOpen(false);
  toggleSerifMode();
});

els.menuToggleWidth.addEventListener("click", () => {
  setMoreMenuOpen(false);
  toggleWidthMode();
});

els.toolbarFontBtn?.addEventListener("click", toggleSerifMode);
els.toolbarWidthBtn?.addEventListener("click", toggleWidthMode);

els.menuExportMd.addEventListener("click", () => {
  setMoreMenuOpen(false);
  downloadMarkdown();
});

els.menuPrintPdf.addEventListener("click", () => {
  setMoreMenuOpen(false);
  window.print();
});

els.menuDeleteDoc.addEventListener("click", () => {
  setMoreMenuOpen(false);
  deleteActiveDocument();
});

// Share modal interactions
els.shareForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!state.activeDoc) return;
  const email = els.shareUserSelect.value;
  const permission = els.sharePermissionSelect.value;
  if (!email) {
    showToast("Select a teammate to share with", "error");
    return;
  }

  try {
    const updated = await api.upsertShare(state.activeDoc.id, email, permission);
    state.activeDoc = updated;
    renderActiveDocument(updated);
    openShareModal();
    await refreshDocuments(false);
    showToast("Sharing updated");
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.sharePeopleList.addEventListener("change", async (e) => {
  const select = e.target.closest("[data-share-role-email]");
  if (!select || !state.activeDoc) return;
  try {
    const updated = await api.upsertShare(
      state.activeDoc.id,
      select.dataset.shareRoleEmail,
      select.value
    );
    state.activeDoc = updated;
    renderActiveDocument(updated);
    openShareModal();
    showToast("Permission updated");
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.sharePeopleList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-revoke-uid]");
  if (!btn || !state.activeDoc) return;
  try {
    const updated = await api.revokeShare(state.activeDoc.id, btn.dataset.revokeUid);
    state.activeDoc = updated;
    renderActiveDocument(updated);
    openShareModal();
    await refreshDocuments(false);
    showToast("Access revoked");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Import modal interactions
els.importFileInput.addEventListener("change", () => {
  const file = els.importFileInput.files?.[0];
  const mode = document.querySelector('input[name="importMode"]:checked')?.value || "new";
  handleImportFile(file, mode);
});

els.importDropzone.addEventListener("dragover", (e) => {
  e.preventDefault();
  els.importDropzone.classList.add("dragover");
});

els.importDropzone.addEventListener("dragleave", () => {
  els.importDropzone.classList.remove("dragover");
});

els.importDropzone.addEventListener("drop", (e) => {
  e.preventDefault();
  els.importDropzone.classList.remove("dragover");
  const file = e.dataTransfer?.files?.[0];
  const mode = document.querySelector('input[name="importMode"]:checked')?.value || "new";
  handleImportFile(file, mode);
});

// Direct drag-and-drop onto editor viewport
let dragDepth = 0;
els.editorViewport.addEventListener("dragenter", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) {
    dragDepth += 1;
    els.dropOverlay.classList.remove("hidden");
  }
});

els.editorViewport.addEventListener("dragover", (e) => {
  if (e.dataTransfer?.types?.includes("Files")) {
    e.preventDefault();
  }
});

els.editorViewport.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) {
    els.dropOverlay.classList.add("hidden");
  }
});

els.editorViewport.addEventListener("drop", (e) => {
  if (e.dataTransfer?.files?.length) {
    e.preventDefault();
    dragDepth = 0;
    els.dropOverlay.classList.add("hidden");
    handleImportFile(e.dataTransfer.files[0], "new");
  }
});

// Attachments interactions
els.triggerAttachmentUploadBtn.addEventListener("click", () => {
  els.attachmentFileInput.click();
});

els.attachmentFileInput.addEventListener("change", async () => {
  const file = els.attachmentFileInput.files?.[0];
  if (!file || !state.activeDoc) return;
  try {
    const updated = await api.uploadAttachment(state.activeDoc.id, file);
    state.activeDoc = updated;
    renderActiveDocument(updated);
    renderAttachmentsList(updated);
    els.attachmentFileInput.value = "";
    showToast(`Attached "${file.name}"`);
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.attachmentsList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-delete-att]");
  if (!btn || !state.activeDoc) return;
  try {
    const updated = await api.deleteAttachment(state.activeDoc.id, btn.dataset.deleteAtt);
    state.activeDoc = updated;
    renderActiveDocument(updated);
    renderAttachmentsList(updated);
    showToast("Attachment removed");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Version history interactions
els.createSnapshotBtn.addEventListener("click", async () => {
  if (!state.activeDoc) return;
  if (state.isDirty) {
    await saveCurrentDocument(false);
  }
  try {
    const note = els.snapshotNoteInput.value.trim() || "Manual snapshot";
    await api.createSnapshot(state.activeDoc.id, note);
    els.snapshotNoteInput.value = "";
    await refreshVersionHistory();
    showToast("Version snapshot saved");
  } catch (err) {
    showToast(err.message, "error");
  }
});

els.snapshotNoteInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    els.createSnapshotBtn.click();
  }
});

els.versionsList.addEventListener("click", async (e) => {
  const btn = e.target.closest("[data-restore-version]");
  if (!btn || !state.activeDoc) return;
  try {
    const updated = await api.restoreVersion(state.activeDoc.id, btn.dataset.restoreVersion);
    state.activeDoc = updated;
    renderActiveDocument(updated);
    await refreshVersionHistory();
    await refreshDocuments(false);
    showToast("Restored previous version");
  } catch (err) {
    showToast(err.message, "error");
  }
});

// Link & Confirm modal interactions
els.linkForm.addEventListener("submit", (e) => {
  e.preventDefault();
  const url = els.linkUrlInput.value.trim();
  if (!url) return;
  const text = els.linkTextInput.value.trim();
  const ctx = pendingLinkContext;
  pendingLinkContext = null;
  els.linkModal.classList.add("hidden");
  editor.applyLink(url, text, ctx?.savedRange || null);
});

els.confirmCancelBtn.addEventListener("click", () => closeConfirmModal(false));
els.confirmProceedBtn.addEventListener("click", () => closeConfirmModal(true));

// Close buttons for modals & drawers
document.querySelectorAll("[data-close-modal]").forEach((btn) => {
  btn.addEventListener("click", () => {
    const id = btn.dataset.closeModal;
    if (id === "confirmModal") {
      closeConfirmModal(false);
    } else {
      document.getElementById(id)?.classList.add("hidden");
    }
  });
});

document.querySelectorAll("[data-close-drawer]").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.getElementById(btn.dataset.closeDrawer)?.classList.add("hidden");
  });
});

[els.shareModal, els.importModal, els.linkModal, els.confirmModal].forEach((modal) => {
  modal.addEventListener("click", (e) => {
    if (e.target === modal) {
      if (modal === els.confirmModal) {
        closeConfirmModal(false);
      } else {
        modal.classList.add("hidden");
      }
    }
  });
});

bootstrap();
