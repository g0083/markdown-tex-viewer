import '../styles/main.css';
import { Editor } from './editor.js';
import { renderMarkdown, getPreviewRendererMode, setPreviewRendererMode } from './renderer.js';
import { exportToPdf, getPdfRendererMode, setPdfRendererMode, exportTypstCode, exportToImage } from './pdf-exporter.js';
import { DEFAULT_MARKDOWN } from './sample-doc.js';
import { TEX_TEMPLATES, TEX_SYMBOLS } from './tex-helpers.js';
import { Splitter } from './splitter.js';
import { triggerHaptic } from './haptics.js';
import { TocManager } from './toc.js';
import { PwaManager, isIOS } from './pwa-manager.js';
import { 
  BUILTIN_THEMES, 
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

class MDTexViewerApp {
  constructor() {
    this.currentViewMode = 'split'; // 'split' | 'editor' | 'preview'
    this.editor = null;
    this.splitter = null;
    this.documentTitle = 'Sample_Math_Doc.md';
    this.fileHandle = null;
    this.logs = [];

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

      // Keyboard Companion Bar
      keyboardCompanionBar: document.getElementById('keyboard-companion-bar'),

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
      this.updateDebugConsoleUI();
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
      return `<div class="log-entry ${colorClass}"><span class="log-time">[${log.timestamp}]</span> ${this.escapeHtml(log.message)}</div>`;
    }).join('');
    this.elements.debugConsoleOutput.innerHTML = html;
    this.elements.debugConsoleOutput.scrollTop = this.elements.debugConsoleOutput.scrollHeight;
  }

  escapeHtml(str) {
    return str ? str.replace(/"/g, '&quot;') : '';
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
          if (editorTitleName) editorTitleName.textContent = `🎨 ${activeTheme.name} (カスタムカラー設定)`;
          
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
          <span class="add-icon">＋</span>
          <span class="add-text">新規作成</span>
        </div>
        ${allThemes.map(t => {
          const themeObj = getTheme(t.id);
          return `
            <div class="theme-card ${t.id === activeId ? 'active' : ''}" data-theme-id="${t.id}">
              <div class="theme-card-header">
                <span class="theme-card-name">${this.escapeHtml(themeObj.name)}</span>
              </div>
              <span class="theme-card-desc">${this.escapeHtml(themeObj.desc)}</span>
              <div class="theme-swatches">
                ${themeObj.swatch.map(c => `<span class="swatch-dot" style="background: ${c};"></span>`).join('')}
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
          updateCustomTheme(activeId, { [prop]: hex });

          if (prop === 'codeBgColor') {
            updateCustomTheme(activeId, { mathBgColor: hex });
          }
          if (prop === 'borderColor') {
            updateCustomTheme(activeId, { codeStrokeColor: hex, mathStrokeColor: hex });
          }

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
    const savedPreview = localStorage.getItem('md_studio_preview_renderer') || 'html';
    const savedPdf = localStorage.getItem('md_studio_pdf_renderer') || 'html';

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
    // Undo / Redo Toolbar Buttons
    this.elements.btnTbUndo?.addEventListener('click', (e) => {
      e.preventDefault();
      this.editor?.undo();
    });
    this.elements.btnTbRedo?.addEventListener('click', (e) => {
      e.preventDefault();
      this.editor?.redo();
    });

    // TOC Toggle & Close Buttons
    this.elements.btnTocToggle?.addEventListener('click', (e) => {
      e.preventDefault();
      this.tocManager?.updateToc(this.editor ? this.editor.getValue() : '');
      this.tocManager?.toggleDrawer();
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

    [this.elements.fileModal, this.elements.pdfModal, this.elements.settingsModal, typstCodeModal].forEach(modal => {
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
      localStorage.removeItem('md_studio_recent_files');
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
        localStorage.setItem('md_studio_preview_renderer', mode);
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
        localStorage.setItem('md_studio_pdf_renderer', mode);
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
      navigator.clipboard.writeText(text).then(() => alert('デバッグログをコピーしました'));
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
        localStorage.setItem('saved_md_title', this.documentTitle);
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
        localStorage.setItem('saved_md_content', content);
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

    let lastScrollTop = 0;
    preview.addEventListener('scroll', () => {
      // ONLY collapse header when in 'preview' view mode! Never in editor/split mode!
      if (this.currentViewMode !== 'preview') {
        document.body.classList.remove('preview-header-collapsed');
        return;
      }

      const st = preview.scrollTop;
      if (st > lastScrollTop && st > 60) {
        document.body.classList.add('preview-header-collapsed');
      } else if (st < lastScrollTop || st <= 20) {
        document.body.classList.remove('preview-header-collapsed');
      }
      lastScrollTop = Math.max(0, st);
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
        <button class="tex-item-btn tex-btn-template" data-tex="${this.escapeHtml(item.tex)}">
          <span class="tex-name">${this.escapeHtml(item.name)}</span>
          <span class="tex-preview">${this.escapeHtml(item.display || item.tex)}</span>
        </button>
      `).join('');
    }

    if (this.elements.texSymbolsContainer) {
      this.elements.texSymbolsContainer.innerHTML = TEX_SYMBOLS.map(item => `
        <button class="tex-item-btn tex-btn-symbol" data-tex="${this.escapeHtml(item.tex)}" title="${this.escapeHtml(item.name || item.tex)}">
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

  loadOpenedFile(title, content) {
    if (content === undefined || content === null) return;
    const docTitle = title || 'Opened_Document.md';
    this.setDocumentTitle(docTitle);
    this.editor.setValue(content);
    localStorage.setItem('saved_md_content', content);
    localStorage.setItem('saved_md_title', docTitle);
    this.saveToRecentFiles(docTitle, content);
    renderMarkdown(content, this.elements.previewContainer);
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

  loadInitialContent() {
    const openedFromIntent = this.initAndroidFileOpenHandler();
    if (openedFromIntent) {
      return;
    }

    const savedContent = localStorage.getItem('saved_md_content');
    const savedTitle = localStorage.getItem('saved_md_title');

    if (savedContent !== null && savedContent.trim().length > 0) {
      this.setDocumentTitle(savedTitle || 'Saved_Document.md');
      this.editor.setValue(savedContent);
      renderMarkdown(savedContent, this.elements.previewContainer);
    } else {
      this.loadSampleDocument();
    }
  }

  setViewMode(mode) {
    this.currentViewMode = mode;
    if (mode !== 'preview') {
      document.body.classList.remove('preview-header-collapsed');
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
    } else {
      drawer.classList.remove('open', 'visible');
    }
  }

  toggleTexDrawer(forceState) {
    const drawer = this.elements.texDrawer;
    if (!drawer) return;
    const isVisible = forceState !== undefined ? forceState : (!drawer.classList.contains('open') && !drawer.classList.contains('visible'));
    if (isVisible) {
      drawer.classList.add('open', 'visible');
    } else {
      drawer.classList.remove('open', 'visible');
    }
  }

  openModal(modal) {
    if (modal) {
      modal.classList.add('open', 'visible');
    }
  }

  closeModal(modal) {
    if (modal) {
      modal.classList.remove('open', 'visible');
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
    this.setDocumentTitle('Untitled.md');
    this.editor.setValue('');
    localStorage.removeItem('saved_md_content');
    localStorage.setItem('saved_md_title', this.documentTitle);
  }

  loadSampleDocument() {
    this.setDocumentTitle('Sample_Math_Doc.md');
    this.editor.setValue(DEFAULT_MARKDOWN);
    localStorage.setItem('saved_md_content', DEFAULT_MARKDOWN);
    localStorage.setItem('saved_md_title', this.documentTitle);
    this.saveToRecentFiles(this.documentTitle, DEFAULT_MARKDOWN);
    renderMarkdown(DEFAULT_MARKDOWN, this.elements.previewContainer);
  }

  handleFileOpen(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    this.setDocumentTitle(file.name);

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = event.target.result;
      this.editor.setValue(content);
      localStorage.setItem('saved_md_content', content);
      localStorage.setItem('saved_md_title', this.documentTitle);
      this.saveToRecentFiles(this.documentTitle, content);
      renderMarkdown(content, this.elements.previewContainer);
    };
    reader.readAsText(file);
    e.target.value = '';
  }

  initPwaManager() {
    this.pwaManager = new PwaManager({
      onUpdateAvailable: (applyUpdate) => {
        showToast('新しいバージョンが利用可能です');
        this.pwaManager.showUpdateToast();
      }
    });

    const iosModal = document.getElementById('ios-install-modal');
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
          this.fileHandle = handle;
          this.setDocumentTitle(file.name);
          const text = await file.text();
          this.editor.setValue(text);
          localStorage.setItem('saved_md_content', text);
          localStorage.setItem('saved_md_title', this.documentTitle);
          this.saveToRecentFiles(this.documentTitle, text);
          renderMarkdown(text, this.elements.previewContainer);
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

    // Try direct overwrite using Web File System Access API
    if (this.fileHandle && typeof this.fileHandle.createWritable === 'function') {
      try {
        const writable = await this.fileHandle.createWritable();
        await writable.write(content);
        await writable.close();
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
    showToast('Markdownファイルをダウンロードしました');
  }

  handleImageInsert(e) {
    const file = e.target.files && e.target.files[0];
    if (!file) return;

    showToast('画像を処理中...');
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target.result;
      const altName = file.name ? file.name.replace(/\.[^/.]+$/, '') : 'image';
      this.editor.insertAtCursor(`\n![${altName}](${dataUrl})\n`, '');
      showToast(`画像 [${altName}] を挿入しました`);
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
      localStorage.setItem('md_studio_recent_files', JSON.stringify(list));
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
        <div class="recent-file-card" data-recent-id="${item.id}" style="display: flex; justify-content: space-between; align-items: center; background: var(--bg-secondary); border: 1px solid var(--border-color); border-radius: 6px; padding: 6px 10px; cursor: pointer;">
          <div class="recent-file-info" style="display: flex; flex-direction: column; overflow: hidden; margin-right: 8px;">
            <span style="font-size: 0.8rem; font-weight: 600; color: var(--text-primary); text-overflow: ellipsis; overflow: hidden; white-space: nowrap;">📄 ${this.escapeHtml(item.title)}</span>
            <span style="font-size: 0.68rem; color: var(--text-muted);">${item.updatedAt}</span>
          </div>
          <button type="button" class="btn-delete-recent" data-recent-id="${item.id}" title="履歴から削除" style="background: none; border: none; color: #ef4444; font-size: 0.8rem; cursor: pointer; padding: 2px 6px;">✕</button>
        </div>
      `).join('');
    } catch (e) {
      container.innerHTML = '<div style="font-size: 0.75rem; color: var(--text-muted);">履歴読み込みエラー</div>';
    }
  }

  loadRecentFile(id) {
    try {
      const list = JSON.parse(localStorage.getItem('md_studio_recent_files') || '[]');
      const item = list.find(t => t.id === id);
      if (item) {
        this.setDocumentTitle(item.title);
        this.editor.setValue(item.content);
        localStorage.setItem('saved_md_content', item.content);
        localStorage.setItem('saved_md_title', this.documentTitle);
        renderMarkdown(item.content, this.elements.previewContainer);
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
      localStorage.setItem('md_studio_recent_files', JSON.stringify(list));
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
  toastEl.textContent = message;
  toastEl.classList.remove('show');
  void toastEl.offsetWidth;
  toastEl.classList.add('show');
  setTimeout(() => {
    toastEl.classList.remove('show');
  }, duration);
}

document.addEventListener('DOMContentLoaded', () => {
  window.app = new MDTexViewerApp();
});
