import { validateTexSyntax } from './tex-validator.js';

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
    this.rAFScheduled = false;

    // Undo / Redo history stack
    this.historyStack = [];
    this.historyIndex = -1;
    this.maxHistory = 100;
    this.isUndoRedoAction = false;

    // Syntax Errors for Line Highlighting
    this.errors = [];
    this.texValidationTimer = null;
    this.isErrorBannerMinimized = false;

    this.initListeners();
    this.updateLineNumbers();
  }

  initListeners() {
    // Save initial state to history stack after first load
    setTimeout(() => this.saveHistoryState(), 100);

    // Live input event for live preview rendering & universal auto-closing pair completion
    this.textarea.addEventListener('input', (e) => {
      if (this.isUpdatingTextarea) return;

      const inputType = e ? e.inputType : '';
      const val = this.textarea.value;
      const start = this.textarea.selectionStart;
      const end = this.textarea.selectionEnd;

      // Clear syntax error banner immediately while typing so it never bothers the user
      this.clearEditorErrorsWhileTyping();

      // --- Universal Post-Input Auto-Closing Pairs & Overtyping ---
      if (start === end && start > 0 && !this.isUndoRedoAction) {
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
        if (pairs[charBefore] && charBefore === charAfter && (inputType === 'insertText' || inputType === 'insertCompositionText' || !inputType)) {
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
        else if (pairs[charBefore] && charAfter !== pairs[charBefore] && (inputType === 'insertText' || inputType === 'insertCompositionText' || !inputType)) {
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
      if ((inputType === 'insertLineBreak' || inputType === 'insertParagraph' || (val && val.charAt(start - 1) === '\n')) && !this.isUndoRedoAction) {
        this.handlePostInputListContinuation();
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

        if (!this.isUndoRedoAction) {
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

      // 2. Tab key indentation
      if (e.key === 'Tab') {
        e.preventDefault();
        this.insertAtCursor('  ', '');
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
        // Clear empty task list item and exit list mode
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        // Continue task list item
        const prefix = `\n${indent}${bullet} [ ] `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 2. Unordered List: `- `, `* `, `+ `, `-a`, `*a`
    const unorderedMatch = /^(\s*)([-*+])\s*(.*)$/.exec(currentLine);
    if (unorderedMatch) {
      const indent = unorderedMatch[1];
      const bullet = unorderedMatch[2];
      const content = unorderedMatch[3];
      if (content.trim().length === 0) {
        // Clear empty list item and exit list mode
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        // Continue unordered list item
        const prefix = `\n${indent}${bullet} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 3. Ordered List: `1. `, `1.a`, `2) `, `10.`
    const orderedMatch = /^(\s*)(\d+)([\.\)])\s*(.*)$/.exec(currentLine);
    if (orderedMatch) {
      const indent = orderedMatch[1];
      const num = parseInt(orderedMatch[2], 10);
      const delimiter = orderedMatch[3];
      const content = orderedMatch[4];
      if (content.trim().length === 0) {
        // Clear empty ordered list item and exit list mode
        const newVal = val.substring(0, lineStart) + val.substring(start);
        this.applyTextMutation(newVal, lineStart, lineStart);
      } else {
        // Continue ordered list item with incremented number
        const prefix = `\n${indent}${num + 1}${delimiter} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    return false;
  }

  /**
   * Post-Input Auto-list Continuation fallback (Guaranteed for Android IMEs & Gboard)
   */
  handlePostInputListContinuation() {
    if (this.isUpdatingTextarea || this.isUndoRedoAction) return false;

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
        // Exit task list mode: clear previous empty line and newly inserted \n
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        // Continue task list
        const prefix = `${indent}${bullet} [ ] `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 2. Unordered List: `- `, `* `, `+ `, `-a`
    const unorderedMatch = /^(\s*)([-*+])\s*(.*)$/.exec(prevLine);
    if (unorderedMatch) {
      const indent = unorderedMatch[1];
      const bullet = unorderedMatch[2];
      const content = unorderedMatch[3];
      if (content.trim().length === 0) {
        // Exit list mode: clear previous empty line and newly inserted \n
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        // Continue unordered list
        const prefix = `${indent}${bullet} `;
        const newVal = val.substring(0, start) + prefix + val.substring(start);
        this.applyTextMutation(newVal, start + prefix.length, start + prefix.length);
      }
      return true;
    }

    // 3. Ordered List: `1. `, `1.a`, `2. `
    const orderedMatch = /^(\s*)(\d+)([\.\)])\s*(.*)$/.exec(prevLine);
    if (orderedMatch) {
      const indent = orderedMatch[1];
      const num = parseInt(orderedMatch[2], 10);
      const delimiter = orderedMatch[3];
      const content = orderedMatch[4];
      if (content.trim().length === 0) {
        // Exit ordered list mode: clear previous empty line and newly inserted \n
        const newVal = val.substring(0, prevLineStart) + val.substring(start);
        this.applyTextMutation(newVal, prevLineStart, prevLineStart);
      } else {
        // Continue ordered list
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
          <span class="error-badge-icon">⚠️</span>
          <span class="error-badge-title">TeX 構文エラー (${errors.length}件)</span>
        </div>
        <button type="button" class="banner-minimize-btn" title="${this.isErrorBannerMinimized ? '一覧を展開' : 'バナーを畳む'}">
          ${this.isErrorBannerMinimized ? '展開 ＋' : '畳む ─'}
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
                <span class="toggle-icon">▽</span>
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
          minBtn.textContent = this.isErrorBannerMinimized ? '展開 ＋' : '畳む ─';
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
          if (toggleIcon) toggleIcon.textContent = '▲';
          if (toggleText) toggleText.textContent = '閉じる';
        } else {
          detail.style.display = 'none';
          item.classList.remove('is-expanded');
          if (toggleIcon) toggleIcon.textContent = '▼';
          if (toggleText) toggleText.textContent = '詳細';
        }
      }
    };
  }

  jumpToLine(lineIndex) {
    const lines = (this.fullText || '').split('\n');
    let charOffset = 0;
    for (let i = 0; i < lineIndex - 1 && i < lines.length; i++) {
      charOffset += lines[i].length + 1;
    }
    const targetLineLength = (lines[lineIndex - 1] || '').length;
    this.textarea.setSelectionRange(charOffset, charOffset + targetLineLength);
    this.textarea.focus();

    const totalLines = lines.length;
    if (totalLines > 0) {
      const ratio = Math.max(0, lineIndex - 1) / totalLines;
      this.textarea.scrollTop = ratio * this.textarea.scrollHeight;
    }
  }

  escapeHtml(str) {
    return (str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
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
      this.saveHistoryState();
    }, 400);
  }

  undo() {
    if (this.historyIndex > 0) {
      this.historyIndex--;
      const state = this.historyStack[this.historyIndex];
      this.applyHistoryState(state);
    }
  }

  redo() {
    if (this.historyIndex < this.historyStack.length - 1) {
      this.historyIndex++;
      const state = this.historyStack[this.historyIndex];
      this.applyHistoryState(state);
    }
  }

  applyHistoryState(state) {
    if (!state) return;
    this.isUndoRedoAction = true;
    this.setValue(state.fullText);
    this.textarea.setSelectionRange(state.selectionStart, state.selectionEnd);
    this.textarea.focus();
    this.isUndoRedoAction = false;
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
      this.foldToggleBtn.innerHTML = '<span>▽ 画像折りたたみ [ON]</span>';
      this.foldToggleBtn.title = 'クリックするとBase64を全展開します';
    } else {
      this.foldToggleBtn.classList.remove('active');
      this.foldToggleBtn.innerHTML = '<span>△ 画像展開 [OFF]</span>';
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

  getFoldedText(text) {
    if (!text) return '';
    return text.replace(/data:image\/([a-zA-Z0-9\+\-]+);base64,([A-Za-z0-9+/=\s]{60,})/g, (match, format, base64Data) => {
      const cleanBase64 = base64Data.replace(/\s+/g, '');
      const kb = (cleanBase64.length * 0.75 / 1024).toFixed(1);
      return `data:image/${format};base64,... [${kb}KB ▽]`;
    });
  }

  reconstructFullText(currentTextareaVal) {
    if (!this.fullText) return currentTextareaVal;

    const base64Matches = [];
    const regex = /data:image\/([a-zA-Z0-9\+\-]+);base64,([A-Za-z0-9+/=\s]{60,})/g;
    let m;
    while ((m = regex.exec(this.fullText)) !== null) {
      base64Matches.push(m[0]);
    }

    if (base64Matches.length === 0) return currentTextareaVal;

    let result = currentTextareaVal;
    let idx = 0;
    result = result.replace(/data:image\/[a-zA-Z0-9\+\-]+;base64,\.\.\.\s*\[\d+(?:\.\d+)?KB\s*▽\]/g, () => {
      const original = base64Matches[idx] || '';
      idx++;
      return original;
    });

    return result;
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
        numbersHtml += `<div class="line-number-error" title="${this.escapeHtml(errMap.get(i))}">${i} ⚠️</div>`;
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
   * Inserts syntax around selected text or at current cursor location
   */
  insertAtCursor(prefix, suffix = '', defaultText = '') {
    const start = this.textarea.selectionStart;
    const end = this.textarea.selectionEnd;

    // Use fullText for insertion calculations
    const currentVal = this.fullText;
    const selectedText = currentVal.substring(start, end) || defaultText;
    const replacement = prefix + selectedText + suffix;

    const newFullText = currentVal.substring(0, start) + replacement + currentVal.substring(end);
    this.setValue(newFullText);

    this.textarea.focus();
  }
}
