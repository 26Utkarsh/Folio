/**
 * Rich-text editor controller: toolbar actions, block style sync,
 * floating selection bubble, and keyboard shortcuts.
 */

export class RichEditorController {
  constructor({ surface, toolbar, blockSelect, bubble, onChange, onManualSave, onRequestLink }) {
    this.surface = surface;
    this.toolbar = toolbar;
    this.blockSelect = blockSelect;
    this.bubble = bubble;
    this.onChange = onChange;
    this.onManualSave = onManualSave;
    this.onRequestLink = onRequestLink;
    this.readOnly = false;
    this._bubbleRaf = null;

    this._bindEvents();
  }

  setReadOnly(isReadOnly) {
    this.readOnly = isReadOnly;
    this.surface.contentEditable = isReadOnly ? "false" : "true";
    this.toolbar.classList.toggle("hidden", isReadOnly);
    if (isReadOnly) {
      this.hideBubble();
    }
  }

  setHtml(html) {
    this.surface.innerHTML = html || "<p></p>";
    this.syncToolbarState();
  }

  getHtml() {
    return this.surface.innerHTML;
  }

  getPlainText() {
    return (this.surface.innerText || "").trim();
  }

  exec(command, value = null) {
    if (this.readOnly) return;
    this.surface.focus();
    document.execCommand(command, false, value);
    this.syncToolbarState();
    this.onChange?.();
  }

  applyBlock(tag) {
    if (this.readOnly) return;
    this.surface.focus();
    document.execCommand("formatBlock", false, `<${tag}>`);
    this.syncToolbarState();
    this.onChange?.();
  }

  insertLink() {
    if (this.readOnly) return;
    const sel = window.getSelection();
    const savedRange =
      sel && sel.rangeCount > 0 && this.surface.contains(sel.anchorNode)
        ? sel.getRangeAt(0).cloneRange()
        : null;
    const selectedText = savedRange ? savedRange.toString() : "";

    if (this.onRequestLink) {
      this.hideBubble();
      this.onRequestLink({ savedRange, selectedText });
      return;
    }

    const url = window.prompt("Enter URL (https://...)");
    if (!url || !url.trim()) return;
    this.applyLink(url, selectedText, savedRange);
  }

  applyLink(url, displayText = "", savedRange = null) {
    if (this.readOnly || !url || !url.trim()) return;
    const trimmed = url.trim();
    const normalized = /^(https?:\/\/|mailto:|\/|#)/i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;

    this.surface.focus();
    const sel = window.getSelection();
    if (savedRange) {
      sel.removeAllRanges();
      sel.addRange(savedRange);
    }

    const activeRange = sel && sel.rangeCount > 0 ? sel.getRangeAt(0) : null;
    if (!activeRange || activeRange.collapsed) {
      const anchor = document.createElement("a");
      anchor.href = normalized;
      anchor.target = "_blank";
      anchor.rel = "noopener noreferrer";
      anchor.textContent = (displayText || "").trim() || normalized;
      if (activeRange && this.surface.contains(activeRange.startContainer)) {
        activeRange.insertNode(anchor);
        activeRange.setStartAfter(anchor);
        activeRange.collapse(true);
        sel.removeAllRanges();
        sel.addRange(activeRange);
      } else {
        this.surface.appendChild(anchor);
      }
      this.syncToolbarState();
      this.onChange?.();
      return;
    }

    this.exec("createLink", normalized);
  }

  syncToolbarState() {
    if (this.readOnly) return;
    const buttons = this.toolbar.querySelectorAll("[data-cmd]");
    buttons.forEach((btn) => {
      const cmd = btn.dataset.cmd;
      if (["bold", "italic", "underline", "strikeThrough", "insertUnorderedList", "insertOrderedList"].includes(cmd)) {
        try {
          btn.classList.toggle("active", document.queryCommandState(cmd));
        } catch {
          btn.classList.remove("active");
        }
      }
    });

    const rawBlock = document.queryCommandValue("formatBlock") || "p";
    const currentBlock = rawBlock.replace(/[<>]/g, "").toUpperCase();
    const validOptions = ["P", "H1", "H2", "H3", "BLOCKQUOTE", "PRE"];
    this.blockSelect.value = validOptions.includes(currentBlock) ? currentBlock : "P";

    this.toolbar.querySelectorAll("[data-block]").forEach((btn) => {
      btn.classList.toggle("active", btn.dataset.block === currentBlock);
    });
  }

  updateSelectionBubble() {
    if (this.readOnly) {
      this.hideBubble();
      return;
    }
    const sel = window.getSelection();
    if (!sel || sel.isCollapsed || !sel.toString().trim()) {
      this.hideBubble();
      return;
    }

    const anchorNode = sel.anchorNode;
    if (!anchorNode || !this.surface.contains(anchorNode)) {
      this.hideBubble();
      return;
    }

    const range = sel.getRangeAt(0);
    const rect = range.getBoundingClientRect();
    if (!rect || (rect.width === 0 && rect.height === 0)) {
      this.hideBubble();
      return;
    }

    // Measure bubble dimensions off-paint, then clamp cleanly inside the viewport
    const wasHidden = this.bubble.classList.contains("hidden");
    if (wasHidden) {
      this.bubble.style.visibility = "hidden";
      this.bubble.classList.remove("hidden");
    }
    const bubbleW = this.bubble.offsetWidth || 184;
    const bubbleH = this.bubble.offsetHeight || 34;

    const padding = 8;
    const rawLeft = rect.left + rect.width / 2 - bubbleW / 2;
    const clampedLeft = Math.max(
      padding,
      Math.min(rawLeft, window.innerWidth - bubbleW - padding)
    );

    const toolbarEl = !this.toolbar.classList.contains("hidden")
      ? this.toolbar
      : document.querySelector(".topbar");
    const minTop = (toolbarEl ? toolbarEl.getBoundingClientRect().bottom : 54) + 6;
    const maxBottom = window.innerHeight - bubbleH - padding;
    const aboveTop = rect.top - bubbleH - 10;
    const belowTop = rect.bottom + 12;

    // On coarse touch devices (iOS/Android), prefer placing below selection
    // so the bubble avoids the native OS Copy/Paste callout above the text.
    const isCoarsePointer = window.matchMedia?.("(pointer: coarse)")?.matches;
    let rawTop;
    if (isCoarsePointer) {
      rawTop = belowTop <= maxBottom ? belowTop : aboveTop;
    } else {
      rawTop = aboveTop >= minTop ? aboveTop : belowTop;
    }
    const clampedTop = Math.max(minTop, Math.min(rawTop, maxBottom));

    this.bubble.style.left = `${Math.round(clampedLeft)}px`;
    this.bubble.style.top = `${Math.round(clampedTop)}px`;
    this.bubble.style.visibility = "visible";
  }

  _scheduleBubbleUpdate() {
    if (this._bubbleRaf) cancelAnimationFrame(this._bubbleRaf);
    this._bubbleRaf = requestAnimationFrame(() => {
      this._bubbleRaf = null;
      this.updateSelectionBubble();
    });
  }

  hideBubble() {
    this.bubble.classList.add("hidden");
    this.bubble.style.visibility = "";
  }

  _bindEvents() {
    // Prevent toolbar buttons from stealing selection focus
    this.toolbar.addEventListener("mousedown", (e) => {
      if (e.target.closest("button")) {
        e.preventDefault();
      }
    });

    this.toolbar.addEventListener("click", (e) => {
      const btn = e.target.closest("[data-cmd]");
      if (btn) {
        this.exec(btn.dataset.cmd);
        return;
      }
      const blockBtn = e.target.closest("[data-block]");
      if (blockBtn) {
        const currentBlock = (document.queryCommandValue("formatBlock") || "p")
          .replace(/[<>]/g, "")
          .toUpperCase();
        const target = blockBtn.dataset.block;
        this.applyBlock(currentBlock === target ? "P" : target);
      }
    });

    this.blockSelect.addEventListener("change", () => {
      this.applyBlock(this.blockSelect.value);
    });

    document.getElementById("insertLinkBtn")?.addEventListener("click", () => this.insertLink());

    // Floating bubble menu actions
    this.bubble.addEventListener("mousedown", (e) => {
      e.preventDefault();
    });

    this.bubble.addEventListener("click", (e) => {
      const cmdBtn = e.target.closest("[data-cmd]");
      if (cmdBtn) {
        this.exec(cmdBtn.dataset.cmd);
        return;
      }
      const blockBtn = e.target.closest("[data-block]");
      if (blockBtn) {
        this.applyBlock(blockBtn.dataset.block);
        return;
      }
      if (e.target.closest("#bubbleLinkBtn")) {
        this.insertLink();
      }
    });

    this.surface.addEventListener("input", () => {
      this.syncToolbarState();
      this.onChange?.();
    });

    this.surface.addEventListener("keyup", () => {
      this.syncToolbarState();
    });

    this.surface.addEventListener("keydown", (e) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        this.onManualSave?.();
        return;
      }
      if (e.key === "Tab") {
        const sel = window.getSelection();
        const anchor = sel?.anchorNode;
        const el = anchor?.nodeType === Node.ELEMENT_NODE ? anchor : anchor?.parentElement;
        if (el?.closest("pre")) {
          e.preventDefault();
          document.execCommand("insertText", false, "  ");
          this.onChange?.();
        } else if (el?.closest("li")) {
          e.preventDefault();
          this.exec(e.shiftKey ? "outdent" : "indent");
        }
      }
    });

    document.addEventListener("selectionchange", () => {
      this.syncToolbarState();
      this._scheduleBubbleUpdate();
    });

    window.addEventListener("scroll", () => this.hideBubble(), true);
    window.addEventListener("resize", () => this.hideBubble());
  }
}
