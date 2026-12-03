import { lexer } from 'marked';
import mermaid from 'mermaid';

import 'katex/dist/katex.min.css';
import 'prismjs/themes/prism-tomorrow.css';

import { mdToTypstWithAssets } from './md-to-typst.js';
import { renderTypstToSvg, formatTypstError, isTypstInitialized } from './typst-compiler.js';
import { renderHtmlContent, sanitizeMermaidSyntax, escapeHtml } from './html-pipeline.js';
import { PinchZoomController } from './pinch-zoom.js';
import { getActiveTheme, getMathBlockFrame } from './themes.js';

let currentPreviewRendererMode = 'html'; // 'html' | 'typst'
let currentTypstCode = '';
let debounceTimer = null;
let mermaidCounter = 0;
let pinchZoomController = null;
let renderGeneration = 0;
let debugLogger = null;

function logDebug(...args) {
  if (typeof debugLogger === 'function') {
    try {
      debugLogger(...args);
    } catch {
      // ignore logger errors
    }
  }
}

/**
 * デバッグロガーを設定
 * @param {((...args: unknown[]) => void) | null} loggerFn
 */
export function setDebugLogger(loggerFn) {
  debugLogger = typeof loggerFn === 'function' ? loggerFn : null;
}

/**
 * レンダラーを初期化する（任意初期化フック）
 * @param {{ mode?: 'html'|'typst', logger?: Function }} [options]
 */
export function initRenderer(options = {}) {
  if (options.logger) {
    setDebugLogger(options.logger);
  }
  if (options.mode) {
    setPreviewRendererMode(options.mode);
  } else {
    updatePaneBadge();
  }
}

/**
 * プレビューレンダラーのモードを取得 ('typst' | 'html')
 */
export function getPreviewRendererMode() {
  return currentPreviewRendererMode;
}

/**
 * プレビューレンダラーのモードを設定 ('typst' | 'html')
 */
export function setPreviewRendererMode(mode) {
  const nextMode = mode === 'html' ? 'html' : 'typst';
  if (nextMode !== currentPreviewRendererMode) {
    renderGeneration++;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    invalidateRenderCache();
  }
  currentPreviewRendererMode = nextMode;
  updatePaneBadge();
}

function updatePaneBadge(customText = null, customClass = null) {
  if (typeof document === 'undefined') return;
  const badgeEl = document.querySelector('#preview-pane .pane-badge');
  if (!badgeEl) return;

  if (customText !== null) {
    badgeEl.textContent = customText;
    if (customClass) badgeEl.className = customClass;
    return;
  }

  if (currentPreviewRendererMode === 'html') {
    badgeEl.textContent = 'HTML (KaTeX)';
    badgeEl.className = 'pane-badge info';
  } else {
    badgeEl.textContent = 'リアルタイムTypst同期';
    badgeEl.className = 'pane-badge success';
  }
}

/**
 * 最後に変換された Typst コードを取得
 */
export function getCurrentTypstCode() {
  return currentTypstCode;
}

let lastRenderState = {
  markdown: null,
  mode: null,
  themeId: null,
  mathFrame: null,
  themeHash: null
};

/**
 * 最後にレンダリングした状態キャッシュを強制クリア (テーマ切り替え時などに使用)
 */
export function invalidateRenderCache() {
  lastRenderState = {
    markdown: null,
    mode: null,
    themeId: null,
    mathFrame: null,
    themeHash: null
  };
}

/**
 * 指定された世代・モードが既に失効しているかを判定
 */
function isStale(gen, expectedMode = null) {
  if (gen !== renderGeneration) return true;
  if (expectedMode && currentPreviewRendererMode !== expectedMode) return true;
  return false;
}

/**
 * Markdown テキストを設定されたレンダラーモード（Typst / HTML）に応じて表示更新
 * @param {string} markdown
 * @param {HTMLElement} container
 * @param {boolean} force - 強制再描画フラグ
 */
export function renderMarkdown(markdown, container, force = false) {
  if (!container) return;

  if (!markdown || !markdown.trim()) {
    renderGeneration++;
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    pinchZoomController?.resetTransform?.();
    container.innerHTML = '<div class="preview-placeholder">エディタにMarkdownを入力するとプレビューが表示されます。</div>';
    currentTypstCode = '';
    invalidateRenderCache();
    updatePaneBadge();
    return;
  }

  const activeTheme = getActiveTheme();
  const mathFrame = getMathBlockFrame();
  const themeHash = JSON.stringify(activeTheme);
  const targetMode = currentPreviewRendererMode;

  // レンダリング条件（本文内容、モード、テーマ、数式枠）に変更が一切なければキャンセル
  if (
    !force &&
    lastRenderState.markdown === markdown &&
    lastRenderState.mode === targetMode &&
    lastRenderState.themeId === activeTheme.id &&
    lastRenderState.mathFrame === mathFrame &&
    lastRenderState.themeHash === themeHash
  ) {
    return;
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  const gen = ++renderGeneration;

  debounceTimer = setTimeout(async () => {
    debounceTimer = null;
    if (isStale(gen, targetMode)) return;

    lastRenderState = {
      markdown,
      mode: targetMode,
      themeId: activeTheme.id,
      mathFrame,
      themeHash
    };

    if (targetMode === 'html') {
      await renderHtmlMarkdown(markdown, container, gen);
    } else {
      await renderTypstMarkdown(markdown, container, gen);
    }
  }, 120);
}

/**
 * marked トークンツリーを再帰的に走査し、すべての Mermaid コードブロックを収集する
 * @param {Array} tokens
 * @param {Array} out
 * @returns {Array}
 */
function collectMermaidTokens(tokens, out = []) {
  if (!Array.isArray(tokens)) return out;

  for (const token of tokens) {
    if (!token || typeof token !== 'object') continue;

    if (token.type === 'code') {
      const lang = token.lang ? token.lang.trim().split(/\s+/)[0].toLowerCase() : '';
      if (lang === 'mermaid') {
        out.push(token);
      }
      continue;
    }

    if (Array.isArray(token.tokens)) {
      collectMermaidTokens(token.tokens, out);
    }

    if (Array.isArray(token.items)) {
      for (const item of token.items) {
        if (item && Array.isArray(item.tokens)) {
          collectMermaidTokens(item.tokens, out);
        }
      }
    }

    if (Array.isArray(token.header)) {
      for (const cell of token.header) {
        if (cell && Array.isArray(cell.tokens)) {
          collectMermaidTokens(cell.tokens, out);
        }
      }
    }

    if (Array.isArray(token.rows)) {
      for (const row of token.rows) {
        if (!Array.isArray(row)) continue;
        for (const cell of row) {
          if (cell && Array.isArray(cell.tokens)) {
            collectMermaidTokens(cell.tokens, out);
          }
        }
      }
    }
  }

  return out;
}

/**
 * Markdown 内の全 Mermaid コードブロック（引用・リスト内含む）を検索し、SVG マップを生成する
 * Typst 用は htmlLabels: false、HTML 用は htmlLabels: true を明示指定して設定を隔離する
 * @param {string} markdown
 * @param {object|null} theme
 * @param {{ htmlLabels?: boolean }} [options]
 * @returns {Promise<Map<string, string>>}
 */
export async function generateMermaidSvgMap(markdown, theme = null, options = {}) {
  if (!theme) theme = getActiveTheme();
  const tokens = lexer(markdown || '');
  const mermaidTokens = collectMermaidTokens(tokens);
  const mermaidSvgMap = new Map();

  if (mermaidTokens.length === 0) {
    return mermaidSvgMap;
  }

  const useHtmlLabels = options.htmlLabels === true;

  mermaid.initialize({
    startOnLoad: false,
    theme: theme.isDark ? 'dark' : 'default',
    securityLevel: 'loose',
    fontFamily: 'sans-serif',
    htmlLabels: useHtmlLabels,
    flowchart: { htmlLabels: useHtmlLabels },
    sequence: { htmlLabels: useHtmlLabels },
    gantt: { htmlLabels: useHtmlLabels },
    class: { htmlLabels: useHtmlLabels },
    state: { htmlLabels: useHtmlLabels }
  });

  const seenCodes = new Set();

  for (const mToken of mermaidTokens) {
    const rawCode = (mToken.text || '').trim();
    if (!rawCode || seenCodes.has(rawCode)) continue;
    seenCodes.add(rawCode);

    const sanitized = sanitizeMermaidSyntax(rawCode);
    const id = `mermaid-svg-${Date.now()}-${++mermaidCounter}`;
    const tempContainer = document.createElement('div');
    tempContainer.style.visibility = 'hidden';
    tempContainer.style.position = 'absolute';
    document.body.appendChild(tempContainer);

    try {
      const renderResult = await mermaid.render(id, sanitized, tempContainer);
      const mermaidSvg = renderResult?.svg || '';
      if (mermaidSvg) {
        mermaidSvgMap.set(rawCode, mermaidSvg);
        mermaidSvgMap.set(sanitized, mermaidSvg);
      }
    } catch (mErr) {
      console.warn('[Mermaid] Pre-render failed:', mErr);
    } finally {
      if (tempContainer.parentNode) {
        document.body.removeChild(tempContainer);
      }
      const strayD = document.getElementById(`d${id}`);
      if (strayD) strayD.remove();
      const strayEl = document.getElementById(id);
      if (strayEl) strayEl.remove();
    }
  }

  return mermaidSvgMap;
}

/**
 * marked.lexer の links テーブルを Markdown 参照定義文字列にシリアライズする
 * フォールバック分割時に参照リンク・参照画像が失われないようにするため
 * @param {Record<string, { href: string, title?: string|null }>} links
 * @returns {string}
 */
function serializeLinkDefinitions(links) {
  if (!links || typeof links !== 'object') return '';
  const defs = [];
  for (const [key, info] of Object.entries(links)) {
    if (!info || !info.href) continue;
    const titlePart = info.title ? ` ${JSON.stringify(info.title)}` : '';
    defs.push(`[${key}]: ${info.href}${titlePart}`);
  }
  return defs.length > 0 ? `\n\n${defs.join('\n')}\n` : '';
}

/**
 * ピンチズームコントローラーを最新のプレビュー要素へ接続する
 */
function attachPinchZoom(container, targetSelector) {
  const previewTarget = container.querySelector(targetSelector);
  if (!previewTarget) return;
  if (!pinchZoomController) {
    pinchZoomController = new PinchZoomController(container, previewTarget);
  } else {
    pinchZoomController.setTarget(previewTarget, true);
  }
}

/**
 * Typst (Wasm/SVG) でプレビューに描画
 * @param {string} markdown
 * @param {HTMLElement} container
 * @param {number} [generation]
 */
export async function renderTypstMarkdown(markdown, container, generation = null) {
  if (!container) return;
  const gen = generation !== null ? generation : ++renderGeneration;
  const theme = getActiveTheme();
  const mathBlockFrame = getMathBlockFrame();

  // 初回ロード・コンパイル中インジケーター表示
  const hasExistingPreview = !!container.querySelector('.typst-rendered-preview');
  const loadingMessage = isTypstInitialized()
    ? 'Typst をコンパイル中...'
    : 'Typst エンジンと日本語フォントを読み込み中...';

  updatePaneBadge(loadingMessage, 'pane-badge info');
  if (!hasExistingPreview) {
    container.innerHTML = `<div class="preview-placeholder typst-loading-indicator">${escapeHtml(loadingMessage)}</div>`;
  }

  logDebug('[Renderer] Starting Typst render, gen:', gen);

  // 1. Mermaid コードブロックを Typst 用設定 (htmlLabels: false) で事前レンダリング
  const mermaidSvgMap = await generateMermaidSvgMap(markdown, theme, { htmlLabels: false });
  if (isStale(gen, 'typst')) return;

  // 2. Markdown を Typst 構文 + 仮想 FS アセットへ変換
  const { typstCode, shadowFiles } = mdToTypstWithAssets(markdown, {
    theme,
    mathBlockFrame,
    mermaidSvgMap
  });
  currentTypstCode = typstCode;

  // 3. Typst (Wasm) 全体コンパイル。失敗時はトップレベルトークン単位のフォールバック描画へ切り替え
  try {
    const svgHtml = await renderTypstToSvg(typstCode, { shadowFiles });
    if (isStale(gen, 'typst')) return;

    container.innerHTML = `<div class="typst-rendered-preview">${svgHtml}</div>`;
  } catch (fullError) {
    if (isStale(gen, 'typst')) return;
    console.warn('[Renderer] Full document Typst compile failed, activating token-level fallback rendering:', fullError);

    const topTokens = lexer(markdown);
    const linkDefsSuffix = serializeLinkDefinitions(topTokens.links);
    const renderedHtmlParts = [];

    for (let i = 0; i < topTokens.length; i++) {
      if (isStale(gen, 'typst')) return;

      const tok = topTokens[i];
      if (!tok || tok.type === 'space' || tok.type === 'def') continue;

      const blockRaw = (tok.raw || '').trim();
      if (!blockRaw) continue;

      const blockMarkdown = linkDefsSuffix ? `${blockRaw}${linkDefsSuffix}` : blockRaw;

      try {
        const { typstCode: blockTypst, shadowFiles: blockShadowFiles } = mdToTypstWithAssets(blockMarkdown, {
          theme,
          mathBlockFrame,
          mermaidSvgMap,
          pageHeight: 'auto',
          hideFooter: true
        });
        const blockSvg = await renderTypstToSvg(blockTypst, { shadowFiles: blockShadowFiles });
        if (isStale(gen, 'typst')) return;

        renderedHtmlParts.push(`<div class="typst-rendered-block">${blockSvg}</div>`);
      } catch (blockErr) {
        if (isStale(gen, 'typst')) return;

        const errDetail = formatTypstError(blockErr);
        renderedHtmlParts.push(`
          <div class="typst-block-error" style="margin: 12px 0; padding: 10px 14px; background: rgba(239, 68, 68, 0.1); border-left: 4px solid #ef4444; border-radius: 4px;">
            <div style="font-weight: bold; color: #ef4444; font-size: 13px; margin-bottom: 4px;">この箇所の数式・構文にエラーがあります（このブロックのみスキップ中）</div>
            <div style="font-size: 11px; opacity: 0.85; margin-bottom: 6px;">${escapeHtml(errDetail)}</div>
            <pre style="margin: 0; font-size: 11px; opacity: 0.7; overflow-x: auto; font-family: monospace;">${escapeHtml(blockRaw)}</pre>
          </div>
        `);
      }
    }

    if (isStale(gen, 'typst')) return;
    container.innerHTML = `<div class="typst-rendered-preview">${renderedHtmlParts.join('')}</div>`;
  }

  if (isStale(gen, 'typst')) return;

  // 4. ピンチズーム＆スワイプパンコントローラーをアタッチ (ズーム状態を維持)
  attachPinchZoom(container, '.typst-rendered-preview');
  updatePaneBadge();
}

/**
 * HTML (KaTeX + Prism + Mermaid via html-pipeline.js) でプレビューに描画
 * @param {string} markdownText
 * @param {HTMLElement} containerEl
 * @param {number} [generation]
 */
export async function renderHtmlMarkdown(markdownText, containerEl, generation = null) {
  if (!containerEl) return;

  if (!markdownText || !markdownText.trim()) {
    pinchZoomController?.resetTransform?.();
    containerEl.innerHTML = '<div class="preview-placeholder">テキストを入力するとプレビューが表示されます</div>';
    return;
  }

  const gen = generation !== null ? generation : ++renderGeneration;
  const theme = getActiveTheme();
  const mathBlockFrame = getMathBlockFrame();

  logDebug('[Renderer] Starting HTML render, gen:', gen);

  try {
    const result = await renderHtmlContent(markdownText, {
      isDark: !!theme.isDark,
      mathBlockFrame,
      isCancelled: () => isStale(gen, 'html')
    });

    if (!result || isStale(gen, 'html')) return;

    containerEl.innerHTML = `<div class="html-rendered-preview">${result.html}</div>`;

    setupCodeCopyButtons(containerEl);
    attachPinchZoom(containerEl, '.html-rendered-preview');
    updatePaneBadge();
  } catch (error) {
    if (isStale(gen, 'html')) return;
    console.error('HTML rendering error:', error);
    containerEl.innerHTML = `<div class="render-error">HTML レンダリングエラー: ${escapeHtml(error?.message || String(error))}</div>`;
  }
}

function setupCodeCopyButtons(containerEl) {
  containerEl.querySelectorAll('pre').forEach((pre) => {
    if (pre.querySelector('.copy-code-btn')) return;

    const copyBtn = document.createElement('button');
    copyBtn.className = 'copy-code-btn';
    copyBtn.innerHTML = `
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">
        <rect x="9" y="9" width="13" height="13" rx="2" ry="2"></rect>
        <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"></path>
      </svg>
      <span>コピー</span>
    `;

    copyBtn.addEventListener('click', () => {
      const code = pre.querySelector('code')?.innerText || pre.innerText;
      navigator.clipboard.writeText(code).then(() => {
        copyBtn.classList.add('copied');
        copyBtn.querySelector('span').textContent = '完了';
        setTimeout(() => {
          copyBtn.classList.remove('copied');
          copyBtn.querySelector('span').textContent = 'コピー';
        }, 2000);
      });
    });

    pre.style.position = 'relative';
    pre.appendChild(copyBtn);
  });
}
