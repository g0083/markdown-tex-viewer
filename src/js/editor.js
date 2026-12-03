import { validateTexSyntax } from './tex-validator.js';

const BASE64_IMAGE_REGEX = /data:image\/([a-zA-Z0-9\+\-]+);base64,([A-Za-z0-9+/=\s]{60,})/g;
const FOLDED_IMAGE_TOKEN_REGEX = /\[\[IMG:(\d+)\]\]/g;

/**
 * Editor component handling textarea input, line numbers, cursor insertion, undo/redo history,
 * auto-closing pairs, auto-list continuation, error line highlighting, and lightweight sync scroll.
 * Suppresses syntax errors while typing, validates only after 1.5s idle time or blur.
 */
export class Editor {
  constructor(textareaEl, lineNumbersEl, previewEl, onContentChange, foldToggleBtnEl = null) {
    this.textarea = textareaEl;
    this.lineNumbers = lineNumbersEl;
    this.preview = previewEl;
    this.onContentChange = onContentChange;
    this.foldToggleBtn = foldToggleBtnEl;

    this.fullText = '';
    this.isFolded = true; // Fold long Base64 images by default
    this.isUpdatingTextarea = false;
    this.isComposing = false;
    this.rAFScheduled = false;

    // Base64 image folding registry (unique ID token -> original data URL)
    this.foldedImages = new Map();
    this.base64ToId = new Map();
    this.foldedImageCounter = 0;

    // Undo / Redo history stack
    this.historyStack = [];
    this.historyIndex = -1;
    this.maxHistory = 100;
    this.isUndoRedoAction = false;
    this.historyDebounceTimer = null;

    // Syntax Errors for Line Highlighting
    this.errors = [];
    this.texValidationTimer = null;
    this.isErrorBannerMinimized = false;

    this.initListeners();
    this.updateLineNumbers();
  }

  initListeners() {
    // Track IME composition state accurately
    this.textarea.addEventListener('compositionstart', () => {
      this.isComposing = true;
    });

    this.textarea.addEventListener('compositionend', () => {
      this.isComposing = false;
    });

    // Live input event for live preview rendering & universal auto-closing pair completion
    this.textarea.addEventListener('input', (e) => {
      if (this.isUpdatingTextarea) return;

      const inputType = e ? e.inputType : '';
      const composing = Boolean((e && e.isComposing) || this.isComposing || inputType === 'insertCompositionText');
      const val = this.textarea.value;
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;

      // Clear syntax error banner immediately while typing so it never bothers the user
      this.clearEditorErrorsWhileTyping();

      // Skip auto-closing pairs and auto-list continuation completely during IME composition
      if (!composing && !this.isUndoRedoAction) {
        // --- Universal Post-Input Auto-Closing Pairs & Overtyping ---
        if (start === end && start > 0) {
          const charBefore = val.charAt(start - 1);
          const charAfter = val.charAt(start);

          const pairs = {
            '(': ')',
            '[': ']',
            '{': '}',
            '$': '$',
            '`': '`',
            '"': '"',
            "'": "'"
          };

          // Overtyping: user typed closing char when cursor was already before matching closing char
          if (pairs[charBefore] && charBefore === charAfter && (inputType === 'insertText' || !inputType)) {
            if (start >= 2 && val.charAt(start - 2) === charBefore) {
              this.isUpdatingTextarea = true;
              try {
                const newVal = val.substring(0, start - 1) + val.substring(start);
                this.textarea.value = newVal;
                this.fullText = this.isFolded ? this.reconstructFullText(newVal) : newVal;
                this.textarea.setSelectionRange(start, start);
              } finally {
                this.isUpdatingTextarea = false;
              }
            }
          }
          // Auto-closing pair insertion
          else if (pairs[charBefore] && charAfter !== pairs[charBefore] && (inputType === 'insertText' || !inputType)) {
            const closeChar = pairs[charBefore];
            this.isUpdatingTextarea = true;
            try {
              const newVal = val.substring(0, start) + closeChar + val.substring(start);
              this.textarea.value = newVal;
              this.fullText = this.isFolded ? this.reconstructFullText(newVal) : newVal;
              this.textarea.setSelectionRange(start, start);
            } finally {
              this.isUpdatingTextarea = false;
            }
          }
        }

        // --- Universal Post-Input Auto-List Continuation ---
        if (inputType === 'insertLineBreak' || inputType === 'insertParagraph' || (val && val.charAt(start - 1) === '\n')) {
          this.handlePostInputListContinuation();
        }
      }

      this.isUpdatingTextarea = true;
      try {
        if (this.isFolded) {
          this.fullText = this.reconstructFullText(this.textarea.value);
        } else {
          this.fullText = this.textarea.value;
        }
        this.updateLineNumbers();
        this.triggerInstantContentChange();

        if (!this.isUndoRedoAction && !composing) {
          this.debouncedSaveHistoryState();
        }
      } finally {
        this.isUpdatingTextarea = false;
      }

      // Schedule TeX syntax validation only after 1.5s of idle time after user stops typing
      this.scheduleIdleTexValidation();
    });

    // Validate TeX syntax immediately when editor loses focus (blur)
    this.textarea.addEventListener('blur', () => {
      this.validateTexSyntaxNow();
    });

    // High-performance rAF throttled scroll sync event
    this.textarea.addEventListener('scroll', () => {
      if (!this.rAFScheduled) {
        this.rAFScheduled = true;
        requestAnimationFrame(() => {
          this.syncScroll();
          this.rAFScheduled = false;
        });
      }
    }, { passive: true });

    // --- Keydown Handler (Enter key & Shortcuts) ---
    this.textarea.addEventListener('keydown', (e) => {
      if (this.isUpdatingTextarea || this.isUndoRedoAction) return;
      if (e.isComposing || this.isComposing || e.keyCode === 229) return;

      // 1. Keyboard Undo (Ctrl+Z / Cmd+Z) and Redo (Ctrl+Y / Cmd+Shift+Z)
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          this.redo();
        } else {
          this.undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        this.redo();
        return;
      }

      // 2. Tab / Shift+Tab indentation
      if (e.key === 'Tab') {
        e.preventDefault();
        this.handleTabIndent(e.shiftKey);
        return;
      }

      // 3. Enter key Auto-List Continuation
      if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey) {
        if (this.handleAutoListContinuation()) {
          e.preventDefault();
          return;
        }
      }

      // 4. Selection wrapping for pair characters
      const pairs = {
        '(': ')',
        '[': ']',
        '{': '}',
        '$': '$',
        '`': '`',
        '"': '"',
        "'": "'"
      };
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;
      if (start !== end && pairs[e.key]) {
        e.preventDefault();
        const val = this.textarea.value;
        const selectedText = val.substring(start, end);
        const replacement = e.key + selectedText + pairs[e.key];
        this.applyTextMutation(
          val.substring(0, start) + replacement + val.substring(end),
          start + 1,
          start + 1 + selectedText.length
        );
        return;
      }

      // 5. Backspace pair deletion
      if (e.key === 'Backspace') {
        if (this.handlePairBackspace()) {
          e.preventDefault();
          return;
        }
      }
    });

    // --- beforeinput Handler for Mobile IMEs ---
    this.textarea.addEventListener('beforeinput', (e) => {
      if (this.isUpdatingTextarea || this.isUndoRedoAction) return;
      if (e.isComposing || this.isComposing) return;

      if (e.inputType === 'insertLineBreak' || e.inputType === 'insertParagraph') {
        if (this.handleAutoListContinuation()) {
          e.preventDefault();
          return;
        }
      }

      if (e.inputType === 'deleteContentBackward') {
        if (this.handlePairBackspace()) {
          e.preventDefault();
          return;
        }
      }
    });

    if (this.foldToggleBtn) {
      this.foldToggleBtn.addEventListener('click', () => {
        this.toggleFold();
      });
    }
  }

  /**
   * Handles Tab and Shift+Tab indentation for single cursor or multi-line selections
   */
  handleTabIndent(isOutdent) {
    const val = this.textarea.value;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;

    if (!isOutdent && start === end) {
      const newVal = val.substring(0, start) + '  ' + val.substring(end);
      this.applyTextMutation(newVal, start + 2, start + 2);
      return;
    }

    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const endSearchIdx = (end > start && val.charAt(end - 1) === '\n') ? end - 1 : end;
    let lineEnd = val.indexOf('\n', endSearchIdx);
    if (lineEnd === -1) lineEnd = val.length;

    const block = val.substring(lineStart, lineEnd);
    const lines = block.split('\n');
    let firstLineDelta = 0;
    let totalDelta = 0;

    const updatedLines = lines.map((line, idx) => {
      if (isOutdent) {
        let removed = 0;
        if (line.startsWith('  ')) {
          removed = 2;
        } else if (line.startsWith('\t') || line.startsWith(' ')) {
          removed = 1;
        }
        if (idx === 0) firstLineDelta = -removed;
        totalDelta -= removed;
        return line.slice(removed);
      } else {
        if (idx === 0) firstLineDelta = 2;
        totalDelta += 2;
        return '  ' + line;
      }
    });

    const newVal = val.substring(0, lineStart) + updatedLines.join('\n') + val.substring(lineEnd);
    const newStart = Math.max(lineStart, start + firstLineDelta);
    const newEnd = Math.max(newStart, end + totalDelta);
    this.applyTextMutation(newVal, newStart, newEnd);
  }

  /**
   * Clears syntax error banner immediately while user is typing
   */
  clearEditorErrorsWhileTyping() {
    if (this.errors && this.errors.length > 0) {
      this.errors = [];
      this.updateLineNumbers();
      const banner = document.getElementById('editor-error-banner');
      if (banner) {
        banner.style.display = 'none';
        banner.innerHTML = '';
      }
    }
  }

  /**
   * Schedules TeX syntax error validation after 1.5 seconds of idle time
   */
  scheduleIdleTexValidation() {
    if (this.texValidationTimer) clearTimeout(this.texValidationTimer);
    this.texValidationTimer = setTimeout(() => {
      this.validateTexSyntaxNow();
    }, 1500);
  }

  validateTexSyntaxNow() {
    if (!this.fullText) {
      this.setEditorErrors([]);
      return;
    }
    const errors = validateTexSyntax(this.fullText);
    this.setEditorErrors(errors);
  }

  /**
   * Pre-input Auto-List Continuation for Enter key (keydown & beforeinput)
   */
  handleAutoListContinuation() {
    if (this.isComposing) return false;
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    if (start !== end) return false;

    const val = this.textarea.value;
    const lineStart = val.lastIndexOf('\n', start - 1) + 1;
    const currentLine = val.substring(lineStart, start);

    // 1. Task List: `- [ ] ` or `- [x] ` or `* [ ] `
    const taskMatch = /^(\s*)([-*+])\s+\[[ xX]\]\s*(.*)$/.exec(currentLine);
    if (taskMatch) {
      const indent = taskMatch[1];
      const bullet = taskMatch[2];
      const content = taskMatch[3];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        const prefix = `\n${indent}${bullet} [ ] `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 2. Unordered List: requires at least one space after bullet (`- `, `* `, `+ `)
    const unorderedMatch = /^(\s*)([-*+])\s+(.*)$/.exec(currentLine);
    if (unorderedMatch) {
      const indent = unorderedMatch[1];
      const bullet = unorderedMatch[2];
      const content = unorderedMatch[3];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        const prefix = `\n${indent}${bullet} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 3. Ordered List: requires at least one space after delimiter (`1. `, `2) `)
    const orderedMatch = /^(\s*)(\d+)([\.\)])\s+(.*)$/.exec(currentLine);
    if (orderedMatch) {
      const indent = orderedMatch[1];
      const num = parseInt(orderedMatch[2], 10);
      const delimiter = orderedMatch[3];
      const content = orderedMatch[4];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        const prefix = `\n${indent}${num + 1}${delimiter} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    return false;
  }

  /**
   * Post-Input Auto-list Continuation fallback (for mobile keyboards)
   */
  handlePostInputListContinuation() {
    if (this.isUpdatingTextarea || this.isUndoRedoAction || this.isComposing) return false;

    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    if (start !== end || start === 0) return false;

    const val = this.textarea.value;
    if (val.charAt(start - 1) !== '\n') return false;

    const prevLineEnd = start - 1;
    const prevLineStart = val.lastIndexOf('\n', prevLineEnd - 1) + 1;
    const prevLine = val.substring(prevLineStart, prevLineEnd);

    // 1. Task List: `- [ ] ` or `- [x] `
    const taskMatch = /^(\s*)([-*+])\s+\[[ xX]\]\s*(.*)$/.exec(prevLine);
    if (taskMatch) {
      const indent = taskMatch[1];
      const bullet = taskMatch[2];
      const content = taskMatch[3];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        const prefix = `${indent}${bullet} [ ] `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 2. Unordered List: requires at least one space after bullet (`- `, `* `, `+ `)
    const unorderedMatch = /^(\s*)([-*+])\s+(.*)$/.exec(prevLine);
    if (unorderedMatch) {
      const indent = unorderedMatch[1];
      const bullet = unorderedMatch[2];
      const content = unorderedMatch[3];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        const prefix = `${indent}${bullet} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 3. Ordered List: requires at least one space after delimiter (`1. `, `2) `)
    const orderedMatch = /^(\s*)(\d+)([\.\)])\s+(.*)$/.exec(prevLine);
    if (orderedMatch) {
      const indent = orderedMatch[1];
      const num = parseInt(orderedMatch[2], 10);
      const delimiter = orderedMatch[3];
      const content = orderedMatch[4];
      if (content.trim().length === 0) {
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        const prefix = `${indent}${num + 1}${delimiter} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    return false;
  }

  /**
   * Safely modifies textarea text without triggering recursive input loops
   */
  applyTextMutation(newVal, newSelStart, newSelEnd) {
    if (this.isUpdatingTextarea) return;
    this.isUpdatingTextarea = true;
    try {
      this.textarea.value = newVal;
      if (this.isFolded) {
        this.fullText = this.reconstructFullText(newVal);
      } else {
        this.fullText = newVal;
      }
      this.textarea.setSelectionRange(newSelStart, newSelEnd);
      this.updateLineNumbers();
      this.triggerInstantContentChange();
      this.saveHistoryState();
    } finally {
      this.isUpdatingTextarea = false;
    }
  }

  /**
   * Backspace handling when cursor is inside matching pair (e.g. (|) or $|$)
   */
  handlePairBackspace() {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;
    if (start !== end || start === 0) return false;

    const val = this.textarea.value;
    const charBefore = val.charAt(start - 1);
    const charAfter = val.charAt(start);

    const matchingPairs = {
      '(': ')',
      '[': ']',
      '{': '}',
      '$': '$',
      '`': '`',
      '"': '"',
      "'": "'"
    };

    if (matchingPairs[charBefore] && matchingPairs[charBefore] === charAfter) {
      const newVal = val.substring(0, start - 1) + val.substring(start + 1);
      this.applyTextMutation(newVal, start - 1, start - 1);
      return true;
    }

    return false;
  }

  // --- Syntax Errors & Line Highlighting ---
  setEditorErrors(errors = []) {
    this.errors = errors;
    this.updateLineNumbers();
    this.renderEditorErrorBanner(errors);
  }

  renderEditorErrorBanner(errors) {
    let banner = document.getElementById('editor-error-banner');
    if (!banner) {
      banner = document.createElement('div');
      banner.id = 'editor-error-banner';
      banner.className = 'editor-error-banner';
      const editorPane = document.getElementById('editor-pane');
      if (editorPane) {
        const paneHeader = editorPane.querySelector('.pane-header');
        if (paneHeader && paneHeader.nextSibling) {
          editorPane.insertBefore(banner, paneHeader.nextSibling);
        } else {
          editorPane.appendChild(banner);
        }
      }
    }

    if (!errors || errors.length === 0) {
      banner.style.display = 'none';
      banner.innerHTML = '';
      return;
    }

    banner.style.display = 'block';
    if (this.isErrorBannerMinimized) {
      banner.classList.add('is-minimized');
    } else {
      banner.classList.remove('is-minimized');
    }

    banner.innerHTML = `
      <div class="editor-error-header">
        <div class="error-header-title" title="クリックでバナーを切り替え">
          <span class="error-badge-icon" aria-hidden="true">!</span>
          <span class="error-badge-title">TeX 構文エラー (${errors.length}件)</span>
        </div>
        <button type="button" class="banner-minimize-btn" title="${this.isErrorBannerMinimized ? '一覧を展開' : 'バナーを畳む'}">
          ${this.isErrorBannerMinimized ? '展開 +' : '畳む -'}
        </button>
      </div>
      <div class="editor-error-items" style="${this.isErrorBannerMinimized ? 'display: none;' : ''}">
        ${errors.map((err, idx) => `
          <div class="editor-error-item" data-line="${err.line}" data-index="${idx}">
            <div class="editor-error-item-main">
              <span class="error-item-line" title="該当行へ移動">行 ${err.line}:</span>
              <span class="error-item-msg">${this.escapeHtml(err.message)}</span>
              <button type="button" class="error-toggle-btn" title="詳細を表示/折りたたむ">
                <span class="toggle-text">詳細</span>
                <span class="toggle-icon">v</span>
              </button>
            </div>
            <div class="error-item-detail" style="display: none;">
              ${err.fullExpr ? `
                <div class="error-detail-row">
                  <span class="error-detail-label">対象の数式:</span>
                  <pre class="error-detail-code"><code>${this.escapeHtml(err.fullExpr)}</code></pre>
                </div>
              ` : ''}
              ${err.rawMessage ? `
                <div class="error-detail-row">
                  <span class="error-detail-label">エラー詳細:</span>
                  <div class="error-detail-text">${this.escapeHtml(err.rawMessage)}</div>
                </div>
              ` : ''}
            </div>
          </div>
        `).join('')}
      </div>
    `;

    banner.onclick = (e) => {
      // 1. Minimize / expand banner toggle
      const minimizeBtn = e.target.closest('.banner-minimize-btn') || e.target.closest('.error-header-title');
      if (minimizeBtn) {
        e.stopPropagation();
        this.isErrorBannerMinimized = !this.isErrorBannerMinimized;
        if (this.isErrorBannerMinimized) {
          banner.classList.add('is-minimized');
        } else {
          banner.classList.remove('is-minimized');
        }
        const items = banner.querySelector('.editor-error-items');
        const minBtn = banner.querySelector('.banner-minimize-btn');
        if (items) {
          items.style.display = this.isErrorBannerMinimized ? 'none' : 'flex';
        }
        if (minBtn) {
          minBtn.textContent = this.isErrorBannerMinimized ? '展開 +' : '畳む -';
          minBtn.title = this.isErrorBannerMinimized ? '一覧を展開' : 'バナーを畳む';
        }
        return;
      }

      // 2. Jump & highlight target line + toggle item formula detail
      const item = e.target.closest('.editor-error-item');
      if (!item) return;

      const lineNo = parseInt(item.getAttribute('data-line'), 10);
      if (!isNaN(lineNo)) {
        this.jumpToLine(lineNo);
      }

      const detail = item.querySelector('.error-item-detail');
      const toggleIcon = item.querySelector('.toggle-icon');
      const toggleText = item.querySelector('.toggle-text');
      if (detail) {
        const isHidden = detail.style.display === 'none';
        if (isHidden) {
          detail.style.display = 'block';
          item.classList.add('is-expanded');
          if (toggleIcon) toggleIcon.textContent = '^';
          if (toggleText) toggleText.textContent = '閉じる';
        } else {
          detail.style.display = 'none';
          item.classList.remove('is-expanded');
          if (toggleIcon) toggleIcon.textContent = 'v';
          if (toggleText) toggleText.textContent = '詳細';
        }
      }
    };
  }

  /**
   * Jumps to 1-based lineIndex using the currently displayed textarea text
   * (safe even when Base64 images are folded)
   */
  jumpToLine(lineIndex) {
    const displayText = this.textarea ? (this.textarea.value || '') : '';
    const lines = displayText.split('\n');
    const clampedIndex = Math.max(1, Math.min(lineIndex, lines.length));
    let charOffset = 0;
    for (let i = 0; i < clampedIndex - 1 && i < lines.length; i++) {
      charOffset += lines[i].length + 1;
    }
    const targetLineLength = (lines[clampedIndex - 1] || '').length;
    this.textarea.setSelectionRange(charOffset, charOffset + targetLineLength);
    this.textarea.focus();

    const totalLines = lines.length;
    if (totalLines > 0) {
      const ratio = Math.max(0, clampedIndex - 1) / totalLines;
      this.textarea.scrollTop = ratio * this.textarea.scrollHeight;
    }
  }

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  // --- Undo / Redo History Stack Management ---
  saveHistoryState() {
    if (this.isUndoRedoAction) return;

    const state = {
      fullText: this.fullText,
      selectionStart: this.textarea.selectionStart,
      selectionEnd: this.textarea.selectionEnd
    };

    if (this.historyIndex >= 0) {
      const currentHist = this.historyStack[this.historyIndex];
      if (currentHist && currentHist.fullText === state.fullText) return;
    }

    if (this.historyIndex < this.historyStack.length - 1) {
      this.historyStack = this.historyStack.slice(0, this.historyIndex + 1);
    }

    this.historyStack.push(state);
    if (this.historyStack.length > this.maxHistory) {
      this.historyStack.shift();
    } else {
      this.historyIndex++;
    }
  }

  debouncedSaveHistoryState() {
    if (this.historyDebounceTimer) clearTimeout(this.historyDebounceTimer);
    this.historyDebounceTimer = setTimeout(() => {
      this.historyDebounceTimer = null;
      this.saveHistoryState();
    }, 400);
  }

  flushHistoryDebounce() {
    if (this.historyDebounceTimer) {
      clearTimeout(this.historyDebounceTimer);
      this.historyDebounceTimer = null;
      this.saveHistoryState();
    }
  }

  cancelHistoryDebounce() {
    if (this.historyDebounceTimer) {
      clearTimeout(this.historyDebounceTimer);
      this.historyDebounceTimer = null;
    }
  }

  resetHistory() {
    this.cancelHistoryDebounce();
    this.historyStack = [];
    this.historyIndex = -1;
    this.saveHistoryState();
  }

  undo() {
    this.flushHistoryDebounce();
    if (this.historyIndex > 0) {
      this.historyIndex--;
      const state = this.historyStack[this.historyIndex];
      this.applyHistoryState(state);
    }
  }

  redo() {
    this.cancelHistoryDebounce();
    if (this.historyIndex < this.historyStack.length - 1) {
      this.historyIndex++;
      const state = this.historyStack[this.historyIndex];
      this.applyHistoryState(state);
    }
  }

  applyHistoryState(state) {
    if (!state) return;
    this.isUndoRedoAction = true;
    try {
      this.setValue(state.fullText);
      const maxLen = this.textarea.value.length;
      const selStart = Math.min(state.selectionStart, maxLen);
      const selEnd = Math.min(state.selectionEnd, maxLen);
      this.textarea.setSelectionRange(selStart, selEnd);
      this.textarea.focus();
    } finally {
      this.isUndoRedoAction = false;
    }
  }

  /**
   * Returns live editor document statistics
   */
  getEditorStats() {
    const text = this.fullText || '';
    const charCount = text.length;
    const lineCount = text ? text.split('\n').length : 0;

    const mathMatches = text.match(/(\$\$[\s\S]+?\$\$|\$([^\$\n]+?)\$)/g);
    const mathCount = mathMatches ? mathMatches.length : 0;

    const readingTimeMin = Math.max(1, Math.ceil(charCount / 400));

    return {
      charCount,
      lineCount,
      mathCount,
      readingTimeMin
    };
  }

  toggleFold(forceState) {
    this.isFolded = forceState !== undefined ? forceState : !this.isFolded;
    this.renderTextareaDisplay();
    this.updateFoldButtonUI();
  }

  updateFoldButtonUI() {
    if (!this.foldToggleBtn) return;
    if (this.isFolded) {
      this.foldToggleBtn.classList.add('active');
      this.foldToggleBtn.innerHTML = '<span>画像折りたたみ [ON]</span>';
      this.foldToggleBtn.title = 'クリックするとBase64を全展開します';
    } else {
      this.foldToggleBtn.classList.remove('active');
      this.foldToggleBtn.innerHTML = '<span>画像展開 [OFF]</span>';
      this.foldToggleBtn.title = 'クリックするとBase64を折りたたみ表示します';
    }
  }

  triggerInstantContentChange() {
    if (this.onContentChange) {
      this.onContentChange(this.fullText);
    }
  }

  getValue() {
    return this.fullText;
  }

  setValue(text) {
    this.fullText = text || '';
    this.renderTextareaDisplay();
    this.updateLineNumbers();
    this.triggerInstantContentChange();
    this.saveHistoryState();
  }

  renderTextareaDisplay() {
    this.isUpdatingTextarea = true;
    try {
      if (this.isFolded) {
        this.textarea.value = this.getFoldedText(this.fullText);
      } else {
        this.textarea.value = this.fullText;
      }
    } finally {
      this.isUpdatingTextarea = false;
    }
  }

  registerFoldedImage(dataUrlMatch) {
    if (this.base64ToId.has(dataUrlMatch)) {
      return this.base64ToId.get(dataUrlMatch);
    }
    const id = ++this.foldedImageCounter;
    this.foldedImages.set(id, dataUrlMatch);
    this.base64ToId.set(dataUrlMatch, id);
    return id;
  }

  getFoldedText(text) {
    if (!text) return '';
    return text.replace(BASE64_IMAGE_REGEX, (match) => {
      const id = this.registerFoldedImage(match);
      return `[[IMG:${id}]]`;
    });
  }

  reconstructFullText(currentTextareaVal) {
    if (!currentTextareaVal) return '';
    return currentTextareaVal.replace(FOLDED_IMAGE_TOKEN_REGEX, (match, idStr) => {
      const id = Number(idStr);
      return this.foldedImages.has(id) ? this.foldedImages.get(id) : match;
    });
  }

  updateLineNumbers() {
    if (!this.lineNumbers) return;
    const lines = (this.textarea.value || '').split('\n').length;
    const errMap = new Map();
    (this.errors || []).forEach(e => {
      if (e.line) errMap.set(e.line, e.message);
    });

    let numbersHtml = '';
    for (let i = 1; i <= lines; i++) {
      if (errMap.has(i)) {
        numbersHtml += `<div class="line-number-error" title="${this.escapeHtml(errMap.get(i))}">${i} !</div>`;
      } else {
        numbersHtml += `<div>${i}</div>`;
      }
    }
    this.lineNumbers.innerHTML = numbersHtml;
    this.lineNumbers.scrollTop = this.textarea.scrollTop;
  }

  syncScroll() {
    if (this.lineNumbers) {
      this.lineNumbers.scrollTop = this.textarea.scrollTop;
    }

    if (!this.preview || this.preview.offsetWidth === 0 || this.preview.offsetHeight === 0) return;

    const scrollTop = this.textarea.scrollTop;
    const scrollHeight = this.textarea.scrollHeight - this.textarea.clientHeight;
    if (scrollHeight > 0) {
      const percentage = scrollTop / scrollHeight;
      const targetScroll = percentage * (this.preview.scrollHeight - this.preview.clientHeight);
      this.preview.scrollTop = targetScroll;
    }
  }

  /**
   * Inserts syntax around selected text or at current cursor location.
   * Operates on displayed (folded) textarea coordinates and restores selection range.
   */
  insertAtCursor(prefix, suffix = '', defaultText = '') {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;

    const currentDisplayVal = this.textarea.value;
    const selectedText = currentDisplayVal.substring(start, end) || defaultText;
    const rawReplacement = prefix + selectedText + suffix;

    // If folded mode is enabled and the inserted snippet contains raw Base64 image data,
    // fold the inserted snippet immediately so cursor coordinates remain exact.
    const displayReplacement = this.isFolded ? this.getFoldedText(rawReplacement) : rawReplacement;
    const newDisplayVal =
      currentDisplayVal.substring(0, start) + displayReplacement + currentDisplayVal.substring(end);

    let newSelStart;
    let newSelEnd;
    if (displayReplacement !== rawReplacement) {
      newSelStart = start + displayReplacement.length;
      newSelEnd = newSelStart;
    } else if (start !== end || defaultText) {
      newSelStart = start + prefix.length;
      newSelEnd = newSelStart + selectedText.length;
    } else {
      newSelStart = start + prefix.length;
      newSelEnd = newSelStart;
    }

    this.applyTextMutation(newDisplayVal, newSelStart, newSelEnd);
    this.textarea.focus();
  }
}
