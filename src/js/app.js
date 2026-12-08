import '../styles/main.css';
import { Editor } from './editor.js';
import { renderMarkdown, getPreviewRendererMode, setPreviewRendererMode } from './renderer.js';
import { exportToPdf, getPdfRendererMode, setPdfRendererMode, exportTypstCode, exportToImage } from './pdf-exporter.js';
import { DEFAULT_MARKDOWN } from './sample-doc.js';
import { TEX_TEMPLATES, TEX_SYMBOLS } from './tex-helpers.js';
import { Splitter } from './splitter.js';
import { triggerHaptic } from './haptics.js';
import { TocManager } from './toc.js';
import { PwaManager } from './pwa-manager.js';
import {
  getAllThemes,
  getCustomThemesList,
  createCustomTheme,
  updateCustomTheme,
  deleteCustomTheme,
  getActiveThemeId,
  setActiveThemeId,
  getMathBlockFrame,
  setMathBlockFrame,
  applyThemeToDOM,
  getTheme
} from './themes.js';

const MAX_DEBUG_LOGS = 200;
const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled]):not([type="hidden"])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])'
].join(', ');

let toastTimer = null;

class MDTexViewerApp {
  constructor() {
    this.currentViewMode = 'split'; // 'split' | 'editor' | 'preview'
    this.editor = null;
    this.splitter = null;
    this.documentTitle = 'Sample_Math_Doc.md';
    this.fileHandle = null;
    this.logs = [];
    this.isDirty = false;
    this.isProgrammaticLoad = false;
    this.saveContentTimer = null;
    this.activeModal = null;
    this.lastFocusedElement = null;

    this.initDOMReferences();
    this.setupLogCapturing();
    this.initThemeManager();
    this.initPwaManager();
    this.loadSavedSettings();
    this.initEditor();
    this.initSplitter();
    this.initTeXHelperPanel();
    this.initEventListeners();
    this.initPreviewScrollHeaderHide();
    this.loadInitialContent();
    this.initPwaFileAndShareHandlers();
  }

  initDOMReferences() {
    this.elements = {
      appContainer: document.getElementById('app-container'),
      editorPane: document.getElementById('editor-pane'),
      previewPane: document.getElementById('preview-pane'),
      splitDivider: document.getElementById('split-divider'),
      editorTextarea: document.getElementById('markdown-editor'),
      lineNumbers: document.getElementById('line-numbers'),
      previewContainer: document.getElementById('markdown-preview'),
      docTitleInput: document.getElementById('doc-title'),

      // Bottom Nav Buttons
      btnNavEditor: document.getElementById('btn-nav-editor'),
      btnNavSplit: document.getElementById('btn-nav-split'),
      btnNavPreview: document.getElementById('btn-nav-preview'),
      btnNavPdf: document.getElementById('btn-nav-pdf'),
      btnNavFile: document.getElementById('btn-nav-file'),

      // Modals
      fileModal: document.getElementById('file-menu-modal'),
      btnCloseFileModal: document.getElementById('btn-close-file-modal'),
      pdfModal: document.getElementById('pdf-options-modal'),
      btnClosePdfModal: document.getElementById('btn-close-pdf-modal'),
      pdfFilenameInput: document.getElementById('pdf-filename-input'),
      settingsModal: document.getElementById('settings-modal'),
      btnCloseSettingsModal: document.getElementById('btn-close-settings-modal'),
      iosInstallModal: document.getElementById('ios-install-modal'),

      // File Modal Action Buttons
      btnMenuNew: document.getElementById('btn-menu-new'),
      btnMenuSample: document.getElementById('btn-menu-sample'),
      btnMenuOpen: document.getElementById('btn-menu-open'),
      btnMenuSave: document.getElementById('btn-menu-save'),

      // PDF Modal Elements
      btnPdfSaveAction: document.getElementById('btn-pdf-save-action'),
      btnPdfShareAction: document.getElementById('btn-pdf-share-action'),
      pdfSaveTitle: document.getElementById('pdf-save-title'),
      pdfSaveDesc: document.getElementById('pdf-save-desc'),
      pdfDirSection: document.getElementById('pdf-dir-section'),

      // Header & Modal Actions
      btnSettingsToggle: document.getElementById('btn-settings-toggle'),
      btnDebugToggle: document.getElementById('btn-debug-toggle'),
      btnTexHelperToggle: document.getElementById('btn-tex-helper-toggle'),
      toolbarBtns: document.querySelectorAll('[data-action]'),

      // Undo / Redo & TOC Buttons
      btnTbUndo: document.getElementById('btn-tb-undo'),
      btnTbRedo: document.getElementById('btn-tb-redo'),
      btnTocToggle: document.getElementById('btn-toc-toggle'),

      // Status Bar Elements
      statChars: document.getElementById('stat-chars'),
      statLines: document.getElementById('stat-lines'),
      statMath: document.getElementById('stat-math'),
      statTime: document.getElementById('stat-time'),

      // TOC Drawer
      tocDrawer: document.getElementById('toc-drawer'),
      tocDrawerList: document.getElementById('toc-drawer-list'),
      btnCloseTocDrawer: document.getElementById('btn-close-toc-drawer'),

      // Debug Console
      debugDrawer: document.getElementById('debug-console-drawer'),
      debugConsoleOutput: document.getElementById('debug-console-output'),
      btnCopyDebugLog: document.getElementById('btn-copy-debug-log'),
      btnClearDebugLog: document.getElementById('btn-clear-debug-log'),
      btnCloseDebugLog: document.getElementById('btn-close-debug-log'),

      // TeX Drawer
      texDrawer: document.getElementById('tex-drawer'),
      texTemplatesContainer: document.getElementById('tex-templates-list'),
      texSymbolsContainer: document.getElementById('tex-symbols-list'),
      btnCloseTexDrawer: document.getElementById('btn-close-tex-drawer'),

      // Custom Theme Editor
      customEditorPanel: document.getElementById('custom-theme-editor'),

      // File Input
      fileInput: document.getElementById('hidden-file-input')
    };
  }

  safeSetStorage(key, value) {
    try {
      localStorage.setItem(key, value);
      return true;
    } catch (err) {
      console.warn(`[Storage] Failed to save key "${key}":`, err);
      return false;
    }
  }

  safeRemoveStorage(key) {
    try {
      localStorage.removeItem(key);
    } catch (err) {
      console.warn(`[Storage] Failed to remove key "${key}":`, err);
    }
  }

  debouncedSaveContent(content) {
    if (this.saveContentTimer) {
      clearTimeout(this.saveContentTimer);
    }
    this.saveContentTimer = setTimeout(() => {
      this.saveContentTimer = null;
      this.safeSetStorage('saved_md_content', content);
    }, 400);
  }

  isDebugDrawerOpen() {
    const drawer = this.elements.debugDrawer;
    return Boolean(drawer && (drawer.classList.contains('open') || drawer.classList.contains('visible')));
  }

  setupLogCapturing() {
    const originalConsoleLog = console.log;
    const originalConsoleError = console.error;
    const originalConsoleWarn = console.warn;

    const appendLog = (type, args) => {
      const timestamp = new Date().toLocaleTimeString();
      const message = args.map(arg => {
        if (typeof arg === 'object') {
          try { return JSON.stringify(arg); } catch (e) { return String(arg); }
        }
        return String(arg);
      }).join(' ');

      this.logs.push({ timestamp, type, message });
      if (this.logs.length > MAX_DEBUG_LOGS) {
        this.logs.splice(0, this.logs.length - MAX_DEBUG_LOGS);
      }

      if (this.isDebugDrawerOpen()) {
        this.updateDebugConsoleUI();
      }
    };

    console.log = (...args) => {
      originalConsoleLog.apply(console, args);
      appendLog('info', args);
    };

    console.error = (...args) => {
      originalConsoleError.apply(console, args);
      appendLog('error', args);
    };

    console.warn = (...args) => {
      originalConsoleWarn.apply(console, args);
      appendLog('warn', args);
    };
  }

  updateDebugConsoleUI() {
    if (!this.elements.debugConsoleOutput) return;
    const html = this.logs.map(log => {
      const colorClass = log.type === 'error' ? 'log-error' : log.type === 'warn' ? 'log-warn' : 'log-info';
      return `<div class="log-entry ${colorClass}"><span class="log-time">[${this.escapeHtml(log.timestamp)}]</span> ${this.escapeHtml(log.message)}</div>`;
    }).join('');
    this.elements.debugConsoleOutput.innerHTML = html;
    this.elements.debugConsoleOutput.scrollTop = this.elements.debugConsoleOutput.scrollHeight;
  }

  escapeHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  initThemeManager() {
    applyThemeToDOM(getActiveThemeId());

    const grid = document.getElementById('theme-options-grid');
    const editorPanel = this.elements.customEditorPanel;
    const createForm = document.getElementById('create-theme-form');
    const editorTitleName = document.getElementById('custom-theme-editor-name');
    const btnDeleteTheme = document.getElementById('btn-delete-custom-theme');

    const updateThemeGridUI = () => {
      if (!grid) return;
      const activeId = getActiveThemeId();
      const activeTheme = getTheme(activeId);

      // Show editor panel if active theme is a custom theme
      if (editorPanel) {
        if (activeTheme && activeTheme.isCustom) {
          editorPanel.classList.add('show');
          if (editorTitleName) editorTitleName.textContent = `${activeTheme.name} (カスタムカラー設定)`;

          // Populate color pickers
          const pickers = [
            { id: 'picker-bg-primary', valId: 'val-bg-primary', prop: 'bgPrimary' },
            { id: 'picker-bg-secondary', valId: 'val-bg-secondary', prop: 'bgSecondary' },
            { id: 'picker-text-primary', valId: 'val-text-primary', prop: 'textPrimary' },
            { id: 'picker-heading-color', valId: 'val-heading-color', prop: 'headingColor' },
            { id: 'picker-accent-color', valId: 'val-accent-color', prop: 'accentColor' },
            { id: 'picker-code-bg', valId: 'val-code-bg', prop: 'codeBgColor' },
            { id: 'picker-border-color', valId: 'val-border-color', prop: 'borderColor' }
          ];
          pickers.forEach(({ id, valId, prop }) => {
            const pickerEl = document.getElementById(id);
            const valEl = document.getElementById(valId);
            if (pickerEl && activeTheme[prop]) {
              pickerEl.value = activeTheme[prop];
              if (valEl) valEl.textContent = activeTheme[prop];
            }
          });
        } else {
          editorPanel.classList.remove('show');
        }
      }

      const allThemes = getAllThemes();
      const cardsHtml = `
        <div class="theme-card theme-card-add" id="btn-add-custom-theme" title="新規カスタムテーマ作成">
          <span class="add-icon">+</span>
          <span class="add-text">新規作成</span>
        </div>
        ${allThemes.map(t => {
          const themeObj = getTheme(t.id);
          return `
            <div class="theme-card ${t.id === activeId ? 'active' : ''}" data-theme-id="${this.escapeHtml(t.id)}">
              <div class="theme-card-header">
                <span class="theme-card-name">${this.escapeHtml(themeObj.name)}</span>
              </div>
              <span class="theme-card-desc">${this.escapeHtml(themeObj.desc)}</span>
              <div class="theme-swatches">
                ${themeObj.swatch.map(c => `<span class="swatch-dot" style="background: ${this.escapeHtml(c)};"></span>`).join('')}
              </div>
            </div>
          `;
        }).join('')}
      `;
      grid.innerHTML = cardsHtml;
    };

    updateThemeGridUI();

    if (grid) {
      grid.addEventListener('click', (e) => {
        const addBtn = e.target.closest('#btn-add-custom-theme');
        if (addBtn) {
          if (createForm) createForm.style.display = 'block';
          const input = document.getElementById('input-new-theme-name');
          if (input) {
            input.value = `カスタム ${getCustomThemesList().length + 1}`;
            input.focus();
          }
          return;
        }

        const card = e.target.closest('.theme-card');
        if (card) {
          const id = card.getAttribute('data-theme-id');
          if (id) {
            setActiveThemeId(id);
            if (createForm) createForm.style.display = 'none';
            updateThemeGridUI();
            if (this.editor && this.elements.previewContainer) {
              renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
            }
          }
        }
      });
    }

    // New Custom Theme Form Buttons
    const btnConfirmCreate = document.getElementById('btn-confirm-create-theme');
    const btnCancelCreate = document.getElementById('btn-cancel-create-theme');
    const inputThemeName = document.getElementById('input-new-theme-name');

    btnConfirmCreate?.addEventListener('click', () => {
      const name = inputThemeName ? inputThemeName.value : '';
      const newTheme = createCustomTheme(name);
      setActiveThemeId(newTheme.id);
      if (createForm) createForm.style.display = 'none';
      updateThemeGridUI();
      if (this.editor && this.elements.previewContainer) {
        renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
      }
    });

    btnCancelCreate?.addEventListener('click', () => {
      if (createForm) createForm.style.display = 'none';
    });

    // Delete Custom Theme Button
    btnDeleteTheme?.addEventListener('click', () => {
      const activeId = getActiveThemeId();
      deleteCustomTheme(activeId);
      updateThemeGridUI();
      if (this.editor && this.elements.previewContainer) {
        renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
      }
    });

    // Color Pickers Input Handler
    const pickers = [
      { id: 'picker-bg-primary', valId: 'val-bg-primary', prop: 'bgPrimary' },
      { id: 'picker-bg-secondary', valId: 'val-bg-secondary', prop: 'bgSecondary' },
      { id: 'picker-text-primary', valId: 'val-text-primary', prop: 'textPrimary' },
      { id: 'picker-heading-color', valId: 'val-heading-color', prop: 'headingColor' },
      { id: 'picker-accent-color', valId: 'val-accent-color', prop: 'accentColor' },
      { id: 'picker-code-bg', valId: 'val-code-bg', prop: 'codeBgColor' },
      { id: 'picker-border-color', valId: 'val-border-color', prop: 'borderColor' }
    ];

    pickers.forEach(({ id, valId, prop }) => {
      const pickerEl = document.getElementById(id);
      const valEl = document.getElementById(valId);
      if (pickerEl) {
        pickerEl.addEventListener('input', (e) => {
          const hex = e.target.value;
          if (valEl) valEl.textContent = hex;

          const activeId = getActiveThemeId();
          const updates = { [prop]: hex };
          if (prop === 'codeBgColor') {
            updates.mathBgColor = hex;
          }
          if (prop === 'borderColor') {
            updates.codeStrokeColor = hex;
            updates.mathStrokeColor = hex;
          }
          updateCustomTheme(activeId, updates);

          applyThemeToDOM(getTheme(activeId));
          updateThemeGridUI();

          if (this.editor && this.elements.previewContainer) {
            renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
          }
        });
      }
    });

    const toggleMath = document.getElementById('toggle-math-frame');
    if (toggleMath) {
      toggleMath.checked = getMathBlockFrame();
      toggleMath.addEventListener('change', (e) => {
        setMathBlockFrame(e.target.checked);
        if (this.editor && this.elements.previewContainer) {
          renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
        }
      });
    }
  }

  loadSavedSettings() {
    let savedPreview = 'html';
    let savedPdf = 'html';
    try {
      savedPreview = localStorage.getItem('md_studio_preview_renderer') || 'html';
      savedPdf = localStorage.getItem('md_studio_pdf_renderer') || 'html';
    } catch (e) {
      console.warn('[Settings] Failed to read saved settings:', e);
    }

    setPreviewRendererMode(savedPreview);
    setPdfRendererMode(savedPdf);

    this.syncSettingsUI();
  }

  syncSettingsUI() {
    const currentPreview = getPreviewRendererMode();
    const currentPdf = getPdfRendererMode();

    // 1. Sync Preview Renderer buttons in Settings Modal
    document.querySelectorAll('.preview-renderer-btn').forEach(btn => {
      const renderer = btn.getAttribute('data-renderer');
      if (renderer === currentPreview) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // 2. Sync PDF Renderer buttons in Settings Modal & PDF Options Modal
    document.querySelectorAll('.pdf-renderer-btn, .pdf-engine-btn').forEach(btn => {
      const renderer = btn.getAttribute('data-renderer') || btn.getAttribute('data-engine');
      if (renderer === currentPdf) {
        btn.classList.add('active');
      } else {
        btn.classList.remove('active');
      }
    });

    // 3. Update PDF Modal UI based on PDF mode (HTML vs Typst)
    if (this.elements.pdfDirSection && this.elements.pdfSaveTitle && this.elements.pdfSaveDesc) {
      if (currentPdf === 'html') {
        this.elements.pdfDirSection.style.display = 'none';
        this.elements.pdfSaveTitle.textContent = '印刷画面（PDF保存）を起動';
        this.elements.pdfSaveDesc.textContent = 'OS/ブラウザ標準の印刷機能でPDF保存・出力';
      } else {
        this.elements.pdfDirSection.style.display = 'block';
        this.elements.pdfSaveTitle.textContent = 'ファイルマネージャーで保存';
        this.elements.pdfSaveDesc.textContent = '選択した保存先フォルダにPDFを直接保存';
      }
    }
  }

  initEventListeners() {
    // Warn before unloading page if unsaved changes exist
    window.addEventListener('beforeunload', (e) => {
      if (this.isDirty) {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // Global keyboard handler for Modal Escape close & Focus Trap
    document.addEventListener('keydown', (e) => {
      if (!this.activeModal) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        this.closeModal(this.activeModal);
        return;
      }

      if (e.key === 'Tab') {
        const focusables = Array.from(this.activeModal.querySelectorAll(FOCUSABLE_SELECTOR))
          .filter(el => el.offsetParent !== null);
        if (focusables.length === 0) {
          e.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (e.shiftKey) {
          if (document.activeElement === first || !this.activeModal.contains(document.activeElement)) {
            e.preventDefault();
            last.focus();
          }
        } else {
          if (document.activeElement === last || !this.activeModal.contains(document.activeElement)) {
            e.preventDefault();
            first.focus();
          }
        }
      }
    });

    // Undo / Redo Toolbar Buttons
    this.elements.btnTbUndo?.addEventListener('click', (e) => {
      e.preventDefault();
      this.editor?.undo();
    });
    this.elements.btnTbRedo?.addEventListener('click', (e) => {
      e.preventDefault();
      this.editor?.redo();
    });

    // TOC Toggle & Close Buttons (mutually exclusive with TeX drawer)
    this.elements.btnTocToggle?.addEventListener('click', (e) => {
      e.preventDefault();
      const willOpen = !(this.elements.tocDrawer?.classList.contains('open'));
      if (willOpen) {
        this.toggleTexDrawer(false);
        this.tocManager?.updateToc(this.editor ? this.editor.getValue() : '');
      }
      this.tocManager?.toggleDrawer(willOpen);
    });
    this.elements.btnCloseTocDrawer?.addEventListener('click', () => {
      this.tocManager?.toggleDrawer(false);
    });

    // Navigation Mode Switchers
    this.elements.btnNavEditor?.addEventListener('click', () => this.setViewMode('editor'));
    this.elements.btnNavSplit?.addEventListener('click', () => this.setViewMode('split'));
    this.elements.btnNavPreview?.addEventListener('click', () => this.setViewMode('preview'));

    // Modals Open / Close
    this.elements.btnNavFile?.addEventListener('click', (e) => {
      e.preventDefault();
      this.updateRecentFilesUI();
      this.openModal(this.elements.fileModal);
    });
    this.elements.btnCloseFileModal?.addEventListener('click', () => this.closeModal(this.elements.fileModal));

    this.elements.btnSettingsToggle?.addEventListener('click', (e) => {
      e.preventDefault();
      this.syncSettingsUI();
      this.openModal(this.elements.settingsModal);
    });
    this.elements.btnCloseSettingsModal?.addEventListener('click', () => this.closeModal(this.elements.settingsModal));

    this.elements.btnNavPdf?.addEventListener('click', (e) => {
      e.preventDefault();
      let pdfDefaultName = (this.documentTitle || 'document').trim();
      if (pdfDefaultName.endsWith('.md')) pdfDefaultName = pdfDefaultName.slice(0, -3);
      if (!pdfDefaultName.endsWith('.pdf')) pdfDefaultName += '.pdf';

      if (this.elements.pdfFilenameInput) {
        this.elements.pdfFilenameInput.value = pdfDefaultName;
      }

      this.syncSettingsUI();
      this.openModal(this.elements.pdfModal);
    });

    this.elements.btnClosePdfModal?.addEventListener('click', () => this.closeModal(this.elements.pdfModal));

    // Typst Code Modal Elements
    const typstCodeModal = document.getElementById('typst-code-modal');
    const btnCloseTypstModal = document.getElementById('btn-close-typst-modal');
    const btnCopyTypstCode = document.getElementById('btn-copy-typst-code');
    const btnSaveTypstFile = document.getElementById('btn-save-typst-file');
    const typstCodeTextarea = document.getElementById('typst-code-textarea');

    btnCloseTypstModal?.addEventListener('click', () => this.closeModal(typstCodeModal));

    [
      this.elements.fileModal,
      this.elements.pdfModal,
      this.elements.settingsModal,
      typstCodeModal,
      this.elements.iosInstallModal
    ].forEach(modal => {
      modal?.addEventListener('click', (e) => {
        if (e.target === modal) this.closeModal(modal);
      });
    });

    // Recent Files List Delegation
    const recentFilesListEl = document.getElementById('recent-files-list');
    recentFilesListEl?.addEventListener('click', (e) => {
      const deleteBtn = e.target.closest('.btn-delete-recent');
      if (deleteBtn) {
        e.stopPropagation();
        const id = deleteBtn.getAttribute('data-recent-id');
        this.deleteRecentFile(id);
        return;
      }

      const card = e.target.closest('.recent-file-card');
      if (card) {
        const id = card.getAttribute('data-recent-id');
        this.loadRecentFile(id);
      }
    });

    document.getElementById('btn-clear-recent-files')?.addEventListener('click', () => {
      this.safeRemoveStorage('md_studio_recent_files');
      this.updateRecentFilesUI();
    });

    // Export Option Buttons (Typst Code, PNG, SVG)
    document.getElementById('btn-export-typst-code')?.addEventListener('click', async () => {
      this.closeModal(this.elements.pdfModal);
      const code = await exportTypstCode(this.documentTitle, 'get');
      if (code && typstCodeTextarea) {
        typstCodeTextarea.value = code;
        this.openModal(typstCodeModal);
      }
    });

    btnCopyTypstCode?.addEventListener('click', () => {
      const code = typstCodeTextarea?.value || '';
      if (code) {
        navigator.clipboard.writeText(code).then(() => showToast('Typstコードをコピーしました'));
      }
    });

    btnSaveTypstFile?.addEventListener('click', () => {
      const targetDir = this.selectedPdfDir || 'PICKER';
      let title = (this.elements.pdfFilenameInput?.value || this.documentTitle || 'document').trim();
      if (title.endsWith('.md')) title = title.slice(0, -3);
      if (title.endsWith('.pdf')) title = title.slice(0, -4);
      this.closeModal(typstCodeModal);
      exportTypstCode(title, 'save', targetDir);
    });

    document.getElementById('btn-export-png-image')?.addEventListener('click', () => {
      const targetDir = this.selectedPdfDir || 'PICKER';
      let title = (this.elements.pdfFilenameInput?.value || this.documentTitle || 'document').trim();
      if (title.endsWith('.md')) title = title.slice(0, -3);
      if (title.endsWith('.pdf')) title = title.slice(0, -4);
      this.closeModal(this.elements.pdfModal);
      exportToImage(title, 'png', targetDir);
    });

    document.getElementById('btn-export-svg-image')?.addEventListener('click', () => {
      const targetDir = this.selectedPdfDir || 'PICKER';
      let title = (this.elements.pdfFilenameInput?.value || this.documentTitle || 'document').trim();
      if (title.endsWith('.md')) title = title.slice(0, -3);
      if (title.endsWith('.pdf')) title = title.slice(0, -4);
      this.closeModal(this.elements.pdfModal);
      exportToImage(title, 'svg', targetDir);
    });

    // Image Uploader Button & Input
    const btnTbImage = document.getElementById('btn-tb-image');
    const imageInputEl = document.getElementById('hidden-image-input');
    btnTbImage?.addEventListener('click', () => imageInputEl?.click());
    imageInputEl?.addEventListener('change', (e) => this.handleImageInsert(e));

    // Settings Modal Options Handler (Preview Renderer)
    document.querySelectorAll('.preview-renderer-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-renderer') || 'html';
        setPreviewRendererMode(mode);
        this.safeSetStorage('md_studio_preview_renderer', mode);
        this.syncSettingsUI();
        if (this.editor && this.elements.previewContainer) {
          renderMarkdown(this.editor.getValue(), this.elements.previewContainer);
        }
      });
    });

    // Settings Modal Options Handler (PDF Renderer)
    document.querySelectorAll('.pdf-renderer-btn, .pdf-engine-btn').forEach(btn => {
      btn.addEventListener('click', () => {
        const mode = btn.getAttribute('data-renderer') || btn.getAttribute('data-engine') || 'html';
        setPdfRendererMode(mode);
        this.safeSetStorage('md_studio_pdf_renderer', mode);
        this.syncSettingsUI();
      });
    });

    // File Menu Actions
    this.elements.btnMenuNew?.addEventListener('click', () => {
      this.closeModal(this.elements.fileModal);
      this.createNewDocument();
    });

    this.elements.btnMenuSample?.addEventListener('click', () => {
      this.closeModal(this.elements.fileModal);
      this.loadSampleDocument();
    });

    this.elements.btnMenuOpen?.addEventListener('click', () => {
      this.closeModal(this.elements.fileModal);
      this.openLocalFileWithPicker();
    });

    this.elements.btnMenuSave?.addEventListener('click', () => {
      this.closeModal(this.elements.fileModal);
      this.saveFile();
    });

    // PDF Export Actions
    this.selectedPdfDir = 'PICKER';

    const dirOptionBtns = document.querySelectorAll('#pdf-dir-options .dir-option-btn');
    dirOptionBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        dirOptionBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        this.selectedPdfDir = btn.getAttribute('data-value') || 'PICKER';
      });
    });

    this.elements.btnPdfSaveAction?.addEventListener('click', () => {
      const pdfTitle = this.elements.pdfFilenameInput?.value || this.documentTitle;
      const targetDir = this.selectedPdfDir || 'PICKER';
      this.closeModal(this.elements.pdfModal);
      exportToPdf(pdfTitle, 'save', targetDir);
    });

    this.elements.btnPdfShareAction?.addEventListener('click', () => {
      const pdfTitle = this.elements.pdfFilenameInput?.value || this.documentTitle;
      this.closeModal(this.elements.pdfModal);
      exportToPdf(pdfTitle, 'share');
    });

    // Debug Console Toggle Button (Inside Settings Modal)
    this.elements.btnDebugToggle?.addEventListener('click', () => {
      this.closeModal(this.elements.settingsModal);
      this.toggleDebugDrawer(true);
    });

    // TeX Helper Drawer Button
    this.elements.btnTexHelperToggle?.addEventListener('click', (e) => {
      e.preventDefault();
      this.toggleTexDrawer();
    });

    this.elements.btnCloseDebugLog?.addEventListener('click', () => this.toggleDebugDrawer(false));
    this.elements.btnClearDebugLog?.addEventListener('click', () => {
      this.logs = [];
      this.updateDebugConsoleUI();
    });
    this.elements.btnCopyDebugLog?.addEventListener('click', () => {
      const text = this.logs.map(l => `[${l.timestamp}] ${l.message}`).join('\n');
      navigator.clipboard.writeText(text).then(() => showToast('デバッグログをコピーしました'));
    });

    this.elements.btnCloseTexDrawer?.addEventListener('click', () => this.toggleTexDrawer(false));

    // Document Title Editable & Dynamic Width Fitting
    const updateTitleWidth = (inputEl) => {
      if (!inputEl) return;
      inputEl.size = Math.max(4, (inputEl.value || '').length + 1);
    };

    if (this.elements.docTitleInput) {
      updateTitleWidth(this.elements.docTitleInput);

      this.elements.docTitleInput.addEventListener('input', (e) => {
        updateTitleWidth(e.target);
      });

      this.elements.docTitleInput.addEventListener('change', (e) => {
        this.documentTitle = e.target.value || 'Untitled.md';
        this.safeSetStorage('saved_md_title', this.documentTitle);
        updateTitleWidth(e.target);
        this.saveToRecentFiles(this.documentTitle, this.editor ? this.editor.getValue() : '');
      });
    }

    // Toolbar Buttons Action Handler
    this.elements.toolbarBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const action = btn.getAttribute('data-action');
        if (action) {
          this.handleToolbarAction(action);
        }
      });
    });

    // Hidden File Input Event
    const fileInputEl = this.elements.fileInput || document.getElementById('hidden-file-input');
    if (fileInputEl) {
      fileInputEl.addEventListener('change', (e) => this.handleFileOpen(e));
    }
  }

  initEditor() {
    const foldBtn = document.getElementById('btn-toggle-fold-image');
    this.editor = new Editor(
      this.elements.editorTextarea,
      this.elements.lineNumbers,
      this.elements.previewContainer,
      (content) => {
        if (!this.isProgrammaticLoad) {
          this.isDirty = true;
          this.debouncedSaveContent(content);
        }
        renderMarkdown(content, this.elements.previewContainer);
        if (this.tocManager) this.tocManager.updateToc(content);
        this.updateEditorStatusBar();
      },
      foldBtn
    );

    this.tocManager = new TocManager(
      this.elements.tocDrawer,
      this.elements.tocDrawerList,
      this.editor,
      () => this.elements.previewContainer
    );

    this.elements.editorTextarea?.addEventListener('focus', () => {
      document.body.classList.remove('preview-header-collapsed');
    });

    this.updateEditorStatusBar();
  }

  initPreviewScrollHeaderHide() {
    const preview = this.elements.previewContainer;
    if (!preview) return;

    let lastScrollTop = preview.scrollTop || 0;
    let scrollDelta = 0;
    let rafId = null;

    const updateHeaderState = () => {
      rafId = null;
      // ONLY collapse header when in 'preview' view mode! Never in editor/split mode!
      if (this.currentViewMode !== 'preview') {
        document.body.classList.remove('preview-header-collapsed');
        lastScrollTop = 0;
        scrollDelta = 0;
        return;
      }

      const st = Math.max(0, preview.scrollTop);
      const maxScroll = Math.max(0, preview.scrollHeight - preview.clientHeight);

      if (st <= 24) {
        document.body.classList.remove('preview-header-collapsed');
        lastScrollTop = st;
        scrollDelta = 0;
        return;
      }

      const diff = st - lastScrollTop;
      lastScrollTop = st;

      // Ignore sub-pixel / micro jitter
      if (Math.abs(diff) < 2) return;

      // Ignore rubber-band bounce at the bottom edge
      if (maxScroll > 0 && st >= maxScroll - 4 && diff < 0) {
        return;
      }

      if ((diff > 0 && scrollDelta < 0) || (diff < 0 && scrollDelta > 0)) {
        scrollDelta = 0;
      }
      scrollDelta += diff;

      if (scrollDelta >= 20 && st > 72) {
        document.body.classList.add('preview-header-collapsed');
        scrollDelta = 0;
      } else if (scrollDelta <= -28) {
        document.body.classList.remove('preview-header-collapsed');
        scrollDelta = 0;
      }
    };

    preview.addEventListener('scroll', () => {
      if (rafId === null) {
        rafId = requestAnimationFrame(updateHeaderState);
      }
    }, { passive: true });
  }

  updateEditorStatusBar() {
    if (!this.editor) return;
    const stats = this.editor.getEditorStats();
    if (this.elements.statChars) this.elements.statChars.textContent = `文字数: ${stats.charCount}`;
    if (this.elements.statLines) this.elements.statLines.textContent = `行数: ${stats.lineCount}`;
    if (this.elements.statMath) this.elements.statMath.textContent = `数式: ${stats.mathCount}`;
    if (this.elements.statTime) this.elements.statTime.textContent = `読了: ${stats.readingTimeMin}分`;
  }

  initSplitter() {
    this.splitter = new Splitter(
      this.elements.splitDivider,
      this.elements.editorPane,
      this.elements.previewPane,
      this.elements.appContainer,
      (mode) => {
        if (mode !== this.currentViewMode) {
          this.setViewMode(mode);
        }
      }
    );
  }

  initTeXHelperPanel() {
    if (this.elements.texTemplatesContainer) {
      this.elements.texTemplatesContainer.innerHTML = TEX_TEMPLATES.map(item => `
        <button type="button" class="tex-item-btn tex-btn-template" data-tex="${this.escapeHtml(item.tex)}">
          <span class="tex-name">${this.escapeHtml(item.name)}</span>
          <span class="tex-preview">${this.escapeHtml(item.display || item.tex)}</span>
        </button>
      `).join('');
    }

    if (this.elements.texSymbolsContainer) {
      this.elements.texSymbolsContainer.innerHTML = TEX_SYMBOLS.map(item => `
        <button type="button" class="tex-item-btn tex-btn-symbol" data-tex="${this.escapeHtml(item.tex)}" title="${this.escapeHtml(item.name || item.tex)}">
          <span class="symbol-display">${this.escapeHtml(item.display)}</span>
          <span class="symbol-name">${this.escapeHtml(item.name || item.tex)}</span>
        </button>
      `).join('');
    }

    this.elements.texDrawer?.addEventListener('click', (e) => {
      const btn = e.target.closest('.tex-item-btn');
      if (btn) {
        const tex = btn.getAttribute('data-tex');
        if (tex) {
          this.editor.insertAtCursor(tex);
        }
      }
    });
  }

  confirmDiscardUnsaved() {
    if (!this.isDirty) return true;
    return window.confirm('未保存の変更があります。破棄して続行しますか？');
  }

  applyLoadedDocument(title, content, { resetFileHandle = true, saveRecent = true, persistContent = true } = {}) {
    if (resetFileHandle) {
      this.fileHandle = null;
    }
    this.setDocumentTitle(title);
    this.isProgrammaticLoad = true;
    try {
      this.editor.setValue(content);
      this.editor.resetHistory();
    } finally {
      this.isProgrammaticLoad = false;
    }
    this.isDirty = false;
    if (persistContent) {
      this.safeSetStorage('saved_md_content', content);
    } else {
      this.safeRemoveStorage('saved_md_content');
    }
    this.safeSetStorage('saved_md_title', this.documentTitle);
    if (saveRecent && content && content.trim()) {
      this.saveToRecentFiles(this.documentTitle, content);
    }
  }

  loadOpenedFile(title, content) {
    if (content === undefined || content === null) return;
    const docTitle = title || 'Opened_Document.md';
    this.applyLoadedDocument(docTitle, content, { resetFileHandle: true, saveRecent: true, persistContent: true });
    showToast(`${docTitle} を開きました`);
  }

  initAndroidFileOpenHandler() {
    // Registered callback for hot launch (onNewIntent)
    window.onAndroidFileOpened = (data) => {
      if (data && data.content !== undefined) {
        this.loadOpenedFile(data.title, data.content);
      }
    };

    // Check cold launch pending file from native Android intent
    if (window.AndroidPdf && typeof window.AndroidPdf.getPendingOpenedFile === 'function') {
      try {
        const pendingStr = window.AndroidPdf.getPendingOpenedFile();
        if (pendingStr) {
          const pending = JSON.parse(pendingStr);
          if (pending && pending.content !== undefined) {
            this.loadOpenedFile(pending.title, pending.content);
            return true;
          }
        }
      } catch (err) {
        console.warn('[Android File Open] Failed to load pending opened file:', err);
      }
    }
    return false;
  }

  initPwaFileAndShareHandlers() {
    // 1. Desktop PWA File Handling API (launchQueue)
    if ('launchQueue' in window && typeof window.launchQueue.setConsumer === 'function') {
      window.launchQueue.setConsumer(async (launchParams) => {
        if (!launchParams || !Array.isArray(launchParams.files) || launchParams.files.length === 0) return;
        const handle = launchParams.files[0];
        if (!handle || typeof handle.getFile !== 'function') return;
        try {
          const file = await handle.getFile();
          const text = await file.text();
          this.fileHandle = handle;
          this.applyLoadedDocument(file.name, text, {
            resetFileHandle: false,
            saveRecent: true,
            persistContent: true
          });
          showToast(`${file.name} を開きました`);
        } catch (err) {
          console.warn('[PWA File Handling] Failed to open launched file:', err);
          showToast('ファイルの読み込みに失敗しました');
        }
      });
    }

    // 2. Android PWA Web Share Target (payload staged in Cache Storage by sw.js)
    const params = new URLSearchParams(window.location.search);
    if (params.get('share-target') === '1' && 'caches' in window) {
      try {
        window.history.replaceState({}, document.title, window.location.pathname);
      } catch (_) {}

      (async () => {
        try {
          const cache = await caches.open('md-tex-share-target-v1');
          const res = await cache.match('/__shared-target-payload__');
          if (!res) return;
          const payload = await res.json();
          await cache.delete('/__shared-target-payload__');
          if (payload && payload.content !== undefined) {
            this.loadOpenedFile(payload.title || 'Shared_Document.md', payload.content);
          }
        } catch (err) {
          console.warn('[PWA Share Target] Failed to load shared payload:', err);
        }
      })();
    }
  }

  loadInitialContent() {
    const openedFromIntent = this.initAndroidFileOpenHandler();
    if (openedFromIntent) {
      return;
    }

    let savedContent = null;
    let savedTitle = null;
    try {
      savedContent = localStorage.getItem('saved_md_content');
      savedTitle = localStorage.getItem('saved_md_title');
    } catch (e) {
      console.warn('[Storage] Failed to read saved document:', e);
    }

    if (savedContent !== null && savedContent.trim().length > 0) {
      this.applyLoadedDocument(savedTitle || 'Saved_Document.md', savedContent, {
        resetFileHandle: true,
        saveRecent: false,
        persistContent: true
      });
    } else {
      this.loadSampleDocument(true);
    }
  }

  setViewMode(mode) {
    this.currentViewMode = mode;
    if (mode === 'preview') {
      document.body.classList.add('view-mode-preview');
    } else {
      document.body.classList.remove('view-mode-preview', 'preview-header-collapsed');
    }
    const container = this.elements.appContainer;
    container.classList.remove('view-split', 'view-editor-only', 'view-preview-only');

    [this.elements.btnNavEditor, this.elements.btnNavSplit, this.elements.btnNavPreview].forEach(btn => btn?.classList.remove('active'));

    if (mode === 'editor') {
      container.classList.add('view-editor-only');
      this.elements.btnNavEditor?.classList.add('active');
    } else if (mode === 'preview') {
      container.classList.add('view-preview-only');
      this.elements.btnNavPreview?.classList.add('active');
    } else {
      container.classList.add('view-split');
      this.elements.btnNavSplit?.classList.add('active');
      this.splitter.resetSplit();
    }
  }

  toggleDebugDrawer(forceState) {
    const drawer = this.elements.debugDrawer;
    if (!drawer) return;
    const isVisible = forceState !== undefined ? forceState : (!drawer.classList.contains('open') && !drawer.classList.contains('visible'));
    if (isVisible) {
      drawer.classList.add('open', 'visible');
      this.updateDebugConsoleUI();
    } else {
      drawer.classList.remove('open', 'visible');
    }
  }

  toggleTexDrawer(forceState) {
    const drawer = this.elements.texDrawer;
    if (!drawer) return;
    const isVisible = forceState !== undefined ? forceState : (!drawer.classList.contains('open') && !drawer.classList.contains('visible'));
    if (isVisible) {
      this.tocManager?.toggleDrawer(false);
      drawer.classList.add('open', 'visible');
    } else {
      drawer.classList.remove('open', 'visible');
    }
  }

  openModal(modal) {
    if (!modal) return;
    if (this.activeModal && this.activeModal !== modal) {
      this.closeModal(this.activeModal);
    }
    this.lastFocusedElement = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    modal.classList.add('open', 'visible');
    modal.setAttribute('aria-hidden', 'false');
    this.activeModal = modal;

    const firstFocusable = modal.querySelector(FOCUSABLE_SELECTOR);
    if (firstFocusable instanceof HTMLElement) {
      firstFocusable.focus();
    } else {
      const card = modal.querySelector('.modal-card');
      if (card instanceof HTMLElement) {
        if (!card.hasAttribute('tabindex')) card.setAttribute('tabindex', '-1');
        card.focus();
      }
    }
  }

  closeModal(modal) {
    if (!modal) return;
    modal.classList.remove('open', 'visible');
    modal.setAttribute('aria-hidden', 'true');
    if (this.activeModal === modal) {
      this.activeModal = null;
      if (this.lastFocusedElement && typeof this.lastFocusedElement.focus === 'function') {
        this.lastFocusedElement.focus();
      }
      this.lastFocusedElement = null;
    }
  }

  setDocumentTitle(title) {
    this.documentTitle = title || 'Untitled.md';
    if (this.elements.docTitleInput) {
      this.elements.docTitleInput.value = this.documentTitle;
      this.elements.docTitleInput.size = Math.max(4, this.documentTitle.length + 1);
    }
  }

  createNewDocument() {
    if (!this.confirmDiscardUnsaved()) return;
    this.applyLoadedDocument('Untitled.md', '', {
      resetFileHandle: true,
      saveRecent: false,
      persistContent: false
    });
  }

  loadSampleDocument(skipConfirm = false) {
    if (!skipConfirm && !this.confirmDiscardUnsaved()) return;
    this.applyLoadedDocument('Sample_Math_Doc.md', DEFAULT_MARKDOWN, {
      resetFileHandle: true,
      saveRecent: true,
      persistContent: true
    });
  }

  handleFileOpen(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;
    if (!this.confirmDiscardUnsaved()) {
      e.target.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = typeof event.target?.result === 'string' ? event.target.result : '';
      this.applyLoadedDocument(file.name, content, {
        resetFileHandle: true,
        saveRecent: true,
        persistContent: true
      });
      showToast(`${file.name} を開きました`);
    };
    reader.onerror = () => {
      console.error('[File Open] FileReader error:', reader.error);
      showToast('ファイルの読み込みに失敗しました');
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  initPwaManager() {
    // Let PwaManager display its single update toast banner without duplicate showToast calls
    this.pwaManager = new PwaManager({
      onOpenIosGuide: (modal) => this.openModal(modal)
    });

    const iosModal = this.elements.iosInstallModal;
    const btnCloseIos = document.getElementById('btn-close-ios-modal');
    const btnConfirmIos = document.getElementById('btn-confirm-ios-guide');

    btnCloseIos?.addEventListener('click', () => this.closeModal(iosModal));
    btnConfirmIos?.addEventListener('click', () => this.closeModal(iosModal));

    document.querySelectorAll('.btn-pwa-install').forEach(btn => {
      btn.addEventListener('click', () => {
        this.closeModal(this.elements.fileModal);
        this.pwaManager.promptInstall();
      });
    });
  }

  async openLocalFileWithPicker() {
    if (!this.confirmDiscardUnsaved()) return;

    if ('showOpenFilePicker' in window) {
      try {
        const [handle] = await window.showOpenFilePicker({
          types: [{
            description: 'Markdown / Text Document',
            accept: { 'text/markdown': ['.md', '.markdown', '.txt'] }
          }],
          multiple: false
        });
        if (handle) {
          const file = await handle.getFile();
          const text = await file.text();
          this.fileHandle = handle;
          this.applyLoadedDocument(file.name, text, {
            resetFileHandle: false,
            saveRecent: true,
            persistContent: true
          });
          showToast(`${file.name} を開きました`);
          return;
        }
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn('[FilePicker Open Fallback]', err);
      }
    }

    // Fallback to input file element
    const fileInputEl = this.elements.fileInput || document.getElementById('hidden-file-input');
    if (fileInputEl) {
      fileInputEl.click();
    }
  }

  async saveFile() {
    triggerHaptic('success');
    const content = this.editor.getValue();
    this.saveToRecentFiles(this.documentTitle, content);

    // Try direct overwrite using Web File System Access API (with permission verification)
    if (this.fileHandle && typeof this.fileHandle.createWritable === 'function') {
      try {
        if (typeof this.fileHandle.queryPermission === 'function') {
          let permission = await this.fileHandle.queryPermission({ mode: 'readwrite' });
          if (permission !== 'granted' && typeof this.fileHandle.requestPermission === 'function') {
            permission = await this.fileHandle.requestPermission({ mode: 'readwrite' });
          }
          if (permission !== 'granted') {
            throw new Error('Write permission was not granted');
          }
        }
        const writable = await this.fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
        this.isDirty = false;
        showToast(`${this.documentTitle} を上書き保存しました`);
        return;
      } catch (err) {
        console.warn('[File System Access] Direct write failed, trying picker:', err);
      }
    }

    // Try Save File Picker if supported
    if ('showSaveFilePicker' in window) {
      try {
        const handle = await window.showSaveFilePicker({
          suggestedName: this.documentTitle.endsWith('.md') ? this.documentTitle : `${this.documentTitle}.md`,
          types: [{
            description: 'Markdown Document',
            accept: { 'text/markdown': ['.md', '.markdown'] }
          }]
        });
        const writable = await handle.createWritable();
        await writable.write(content);
        await writable.close();
        this.fileHandle = handle;
        this.setDocumentTitle(handle.name);
        this.isDirty = false;
        showToast(`${handle.name} を保存しました`);
        return;
      } catch (err) {
        if (err.name === 'AbortError') return;
        console.warn('[File System Access] Save picker failed, fallback to download:', err);
      }
    }

    // Standard Blob Download Fallback
    const blob = new Blob([content], { type: 'text/markdown;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = this.documentTitle.endsWith('.md') ? this.documentTitle : `${this.documentTitle}.md`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    this.isDirty = false;
    showToast('Markdownファイルをダウンロードしました');
  }

  handleImageInsert(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    showToast('画像を処理中...');
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result;
      if (typeof dataUrl !== 'string') {
        showToast('画像の読み込みに失敗しました');
        return;
      }
      const altName = file.name ? file.name.replace(/\.[^/.]+$/, '') : 'image';
      this.editor.insertAtCursor(`\n![${altName}](${dataUrl})\n`, '');
      showToast(`画像 [${altName}] を挿入しました`);
    };
    reader.onerror = () => {
      console.error('[Image Insert] FileReader error:', reader.error);
      showToast('画像の読み込みに失敗しました');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  }

  saveToRecentFiles(title, content) {
    if (!title || !content || !content.trim()) return;
    try {
      let list = JSON.parse(localStorage.getItem('md_studio_recent_files') || '[]');
      if (!Array.isArray(list)) list = [];
      list = list.filter(item => item.title !== title);
      list.unshift({
        id: `recent_${Date.now()}`,
        title,
        content,
        updatedAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
      });
      if (list.length > 10) list = list.slice(0, 10);
      this.safeSetStorage('md_studio_recent_files', JSON.stringify(list));
    } catch (e) {
      console.warn('[Recent Files] Save failed:', e);
    }
  }

  updateRecentFilesUI() {
    const container = document.getElementById('recent-files-list');
    if (!container) return;
    try {
      const list = JSON.parse(localStorage.getItem('md_studio_recent_files') || '[]');
      if (!Array.isArray(list) || list.length === 0) {
        container.innerHTML = '<div style="font-size: 0.75rem; color: var(--text-muted); padding: 6px 0;">履歴はありません</div>';
        return;
      }

      container.innerHTML = list.map(item => `
        <div class="recent-file-card" data-recent-id="${this.escapeHtml(item.id)}" style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 10px; cursor: pointer;">
          <div class="recent-file-info" style="display: flex; flex-direction: column; overflow: hidden; margin-right: 8px;">
            <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">${this.escapeHtml(item.title)}</span>
            <span style="font-size: 0.68rem; color: var(--text-muted);">${this.escapeHtml(item.updatedAt)}</span>
          </div>
          <button type="button" class="btn-delete-recent" data-recent-id="${this.escapeHtml(item.id)}" title="履歴から削除" aria-label="履歴から削除" style="background: none; border: none; color: #ef4444; font-size: 0.9rem; cursor: pointer; padding: 2px 6px;">&times;</button>
        </div>
      `).join('');
    } catch (e) {
      container.innerHTML = '<div style="font-size: 0.75rem; color: var(--text-muted);">履歴読み込みエラー</div>';
    }
  }

  loadRecentFile(id) {
    if (!this.confirmDiscardUnsaved()) return;
    try {
      const list = JSON.parse(localStorage.getItem('md_studio_recent_files') || '[]');
      const item = list.find(t => t.id === id);
      if (item) {
        this.applyLoadedDocument(item.title, item.content, {
          resetFileHandle: true,
          saveRecent: false,
          persistContent: true
        });
        this.closeModal(this.elements.fileModal);
        showToast(`${item.title} を開きました`);
      }
    } catch (e) {
      console.warn('[Recent Files] Load failed:', e);
    }
  }

  deleteRecentFile(id) {
    try {
      let list = JSON.parse(localStorage.getItem('md_studio_recent_files') || '[]');
      list = list.filter(t => t.id !== id);
      this.safeSetStorage('md_studio_recent_files', JSON.stringify(list));
      this.updateRecentFilesUI();
    } catch (e) {
      console.warn('[Recent Files] Delete failed:', e);
    }
  }

  handleToolbarAction(action) {
    switch (action) {
      case 'bold':
        this.editor.insertAtCursor('**', '**', '太字');
        break;
      case 'italic':
        this.editor.insertAtCursor('*', '*', '斜体');
        break;
      case 'h1':
        this.editor.insertAtCursor('# ', '', '見出し1');
        break;
      case 'h2':
        this.editor.insertAtCursor('## ', '', '見出し2');
        break;
      case 'math-inline':
        this.editor.insertAtCursor('$', '$', 'E = mc^2');
        break;
      case 'math-block':
        this.editor.insertAtCursor('\n$$\n', '\n$$\n', 'f(x) = \\int_{-\\infty}^{\\infty} e^{-x^2} dx');
        break;
      case 'table':
        this.editor.insertAtCursor(
          '\n| ヘッダー1 | ヘッダー2 |\n| --------- | --------- |\n| セル1     | セル2     |\n',
          ''
        );
        break;
      case 'task-list':
        this.editor.insertAtCursor('\n- [ ] ', '', '未完了タスク');
        break;
      case 'code':
        this.editor.insertAtCursor('\n```python\n', '\n```\n', '# code here');
        break;
      case 'quote':
        this.editor.insertAtCursor('\n> ', '', '引用テキスト');
        break;
      case 'link':
        this.editor.insertAtCursor('[', '](https://example.com)', 'リンクテキスト');
        break;
    }
  }
}

export function showToast(message, duration = 3500) {
  let toastEl = document.getElementById('app-toast-notification');
  if (!toastEl) {
    toastEl = document.createElement('div');
    toastEl.id = 'app-toast-notification';
    toastEl.className = 'toast';
    document.body.appendChild(toastEl);
  }
  if (toastTimer) {
    clearTimeout(toastTimer);
    toastTimer = null;
  }
  toastEl.textContent = message;
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  toastTimer = setTimeout(() => {
    toastEl.classList.remove('show');
    toastTimer = null;
  }, duration);
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new MDTexViewerApp();
});
