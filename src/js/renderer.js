import { marked, lexer } from 'marked';
import katex from 'katex';
import prism from 'prismjs';
import mermaid from 'mermaid';

import 'katex/dist/katex.min.css';
import 'prismjs/themes/prism-tomorrow.css';

import 'prismjs/components/prism-python';
import 'prismjs/components/prism-javascript';
import 'prismjs/components/prism-typescript';
import 'prismjs/components/prism-css';
import 'prismjs/components/prism-json';
import 'prismjs/components/prism-bash';
import 'prismjs/components/prism-sql';
import 'prismjs/components/prism-c';
import 'prismjs/components/prism-cpp';
import 'prismjs/components/prism-java';

import { mdToTypst } from './md-to-typst.js';
import { renderTypstToSvg } from './typst-compiler.js';
import { PinchZoomController } from './pinch-zoom.js';
import { getActiveTheme, getMathBlockFrame } from './themes.js';
import { validateTexSyntax } from './tex-validator.js';

let currentPreviewRendererMode = 'html'; // 'html' | 'typst'
let currentTypstCode = '';
let debounceTimer = null;
let mermaidCounter = 0;
let pinchZoomController = null;

// Configure Marked options
marked.setOptions({
  gfm: true,
  breaks: true,
});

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
  currentPreviewRendererMode = mode === 'html' ? 'html' : 'typst';
  updatePaneBadge();
}

function updatePaneBadge() {
  const badgeEl = document.querySelector('#preview-pane .pane-badge');
  if (badgeEl) {
    if (currentPreviewRendererMode === 'html') {
      badgeEl.textContent = 'HTML (KaTeX)';
      badgeEl.className = 'pane-badge info';
    } else {
      badgeEl.textContent = 'リアルタイムTypst同期';
      badgeEl.className = 'pane-badge success';
    }
  }
}

/**
 * 最後に変換されたTypstコードを取得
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
 * Markdownテキストを設定されたレンダラーモード（Typst / HTML）に応じて表示更新
 * @param {string} markdown 
 * @param {HTMLElement} container 
 * @param {boolean} force - 強制再描画フラグ
 */
export function renderMarkdown(markdown, container, force = false) {
  if (!container) return;

  if (!markdown || !markdown.trim()) {
    container.innerHTML = '<div class="preview-placeholder">エディタにMarkdownを入力するとプレビューが表示されます。</div>';
    currentTypstCode = '';
    invalidateRenderCache();
    return;
  }

  const activeTheme = getActiveTheme();
  const mathFrame = getMathBlockFrame();
  const themeHash = JSON.stringify(activeTheme);

  // 1. レンダリング条件（本文内容、モード、テーマ、数式枠）に変更が一切なければ再レンダリングを完全にキャンセル
  if (
    !force &&
    lastRenderState.markdown === markdown &&
    lastRenderState.mode === currentPreviewRendererMode &&
    lastRenderState.themeId === activeTheme.id &&
    lastRenderState.mathFrame === mathFrame &&
    lastRenderState.themeHash === themeHash
  ) {
    return;
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  debounceTimer = setTimeout(async () => {
    lastRenderState = {
      markdown,
      mode: currentPreviewRendererMode,
      themeId: activeTheme.id,
      mathFrame,
      themeHash
    };

    if (currentPreviewRendererMode === 'html') {
      await renderHtmlMarkdown(markdown, container);
    } else {
      await renderTypstMarkdown(markdown, container);
    }
  }, 120);
}

function sanitizeMermaidSyntax(code) {
  if (!code) return '';
  // Auto-quote unquoted edge labels containing parentheses () or brackets [] to prevent Mermaid parser crashes
  // e.g. |HTML方式 (軽量)| -> |"HTML方式 (軽量)"|
  return code.replace(/\|([^"\n|]+?)\|/g, (match, label) => {
    if (label.includes('(') || label.includes(')') || label.includes('[') || label.includes(']')) {
      return `|"${label.trim()}"|`;
    }
    return match;
  });
}

/**
/**
 * Markdown内のMermaidコードブロックを検索し、事前にSVGマップを生成する
 */
export async function generateMermaidSvgMap(markdown, theme = null) {
  if (!theme) theme = getActiveTheme();
  const tokens = lexer(markdown);
  const mermaidTokens = tokens.filter(t => t.type === 'code' && t.lang === 'mermaid');
  const mermaidSvgMap = new Map();

  if (mermaidTokens.length > 0) {
    mermaid.initialize({
      startOnLoad: false,
      theme: theme.isDark ? 'dark' : 'default',
      securityLevel: 'loose',
      fontFamily: 'sans-serif',
      htmlLabels: false,
      flowchart: { htmlLabels: false },
      sequence: { htmlLabels: false },
      gantt: { htmlLabels: false },
      class: { htmlLabels: false },
      state: { htmlLabels: false }
    });

    for (const mToken of mermaidTokens) {
      const rawCode = (mToken.text || '').trim();
      if (rawCode) {
        try {
          const sanitized = sanitizeMermaidSyntax(rawCode);
          const id = `mermaid-svg-${Date.now()}-${++mermaidCounter}`;
          const tempContainer = document.createElement('div');
          tempContainer.style.visibility = 'hidden';
          tempContainer.style.position = 'absolute';
          document.body.appendChild(tempContainer);
          let renderResult;
          try {
            renderResult = await mermaid.render(id, sanitized, tempContainer);
          } finally {
            if (tempContainer.parentNode) {
              document.body.removeChild(tempContainer);
            }
          }
          const mermaidSvg = renderResult?.svg || '';
          if (mermaidSvg) {
            mermaidSvgMap.set(rawCode, mermaidSvg);
            mermaidSvgMap.set(sanitized, mermaidSvg);
          }
        } catch (mErr) {
          console.warn('[Mermaid] Pre-render failed:', JSON.stringify(mErr));
        }
      }
    }
  }

  return mermaidSvgMap;
}

/**
 * Typst (Wasm/SVG) でプレビューに描画
 */
export async function renderTypstMarkdown(markdown, container) {
  const theme = getActiveTheme();
  const mathBlockFrame = getMathBlockFrame();

  // 1. Mermaid コードブロックを並行処理で直前に SVG へ事前レンダリング
  const mermaidSvgMap = await generateMermaidSvgMap(markdown, theme);

  // 2. Markdown を Typst 構文へ変換 (アクティブテーマ & 数式枠設定同梱)
  const typstCode = mdToTypst(markdown, { theme, mathBlockFrame, mermaidSvgMap });
  currentTypstCode = typstCode;

  // 3. Typst (Wasm) レンダリング。全体試行に失敗した場合はブロック単位部分レンダリングへ切り替え
  try {
    const svgHtml = await renderTypstToSvg(typstCode);
    container.innerHTML = `<div class="typst-rendered-preview">${svgHtml}</div>`;
  } catch (fullError) {
    console.warn('[Renderer] Full document Typst compile failed, activating block-by-block resilient rendering:', fullError);
    
    // Markdown を段落・見出し・ブロック単位に分割して個別に安全レンダリング
    const rawBlocks = markdown.split(/\n\s*\n+/);
    const renderedHtmlParts = [];

    for (let i = 0; i < rawBlocks.length; i++) {
      const blockText = rawBlocks[i].trim();
      if (!blockText) continue;

      try {
        const blockTypst = mdToTypst(blockText, { theme, mathBlockFrame, mermaidSvgMap });
        const blockSvg = await renderTypstToSvg(blockTypst);
        renderedHtmlParts.push(`<div class="typst-rendered-block">${blockSvg}</div>`);
      } catch (blockErr) {
        let errDetail = '';
        if (Array.isArray(blockErr)) {
          errDetail = blockErr.map(e => e.message || JSON.stringify(e)).join('; ');
        } else {
          errDetail = blockErr.message || String(blockErr);
        }
        renderedHtmlParts.push(`
          <div class="typst-block-error" style="margin: 12px 0; padding: 10px 14px; background: rgba(239, 68, 68, 0.1); border-left: 4px solid #ef4444; border-radius: 4px;">
            <div style="font-weight: bold; color: #ef4444; font-size: 13px; margin-bottom: 4px;">⚠️ この箇所の数式・構文にエラーがあります（このブロックのみスキップ中）</div>
            <div style="font-size: 11px; opacity: 0.85; margin-bottom: 6px;">${escapeHtml(errDetail)}</div>
            <pre style="margin: 0; font-size: 11px; opacity: 0.7; overflow-x: auto; font-family: monospace;">${escapeHtml(blockText)}</pre>
          </div>
        `);
      }
    }

    container.innerHTML = `<div class="typst-rendered-preview">${renderedHtmlParts.join('')}</div>`;
  }

  // 4. ピンチズーム＆スワイプパンコントローラーをアタッチ (ズーム状態を維持)
  const previewTarget = container.querySelector('.typst-rendered-preview');
  if (previewTarget) {
    if (!pinchZoomController) {
      pinchZoomController = new PinchZoomController(container, previewTarget);
    } else {
      pinchZoomController.setTarget(previewTarget, true);
    }
  }

  updatePaneBadge();
}

/**
 * HTML (KaTeX + Prism + Mermaid) でプレビューに描画
 */
export async function renderHtmlMarkdown(markdownText, containerEl) {
  if (!containerEl) return;
  if (!markdownText) {
    containerEl.innerHTML = '<div class="preview-placeholder">テキストを入力するとプレビューが表示されます</div>';
    return;
  }

  const theme = getActiveTheme();

  try {
    const { processedMarkdown, mathStore } = extractMath(markdownText);
    let html = marked.parse(processedMarkdown);
    html = injectMath(html, mathStore);

    containerEl.innerHTML = `<div class="html-rendered-preview">${html}</div>`;

    // Setup Obsidian Callouts
    setupCallouts(containerEl);

    // Highlight code blocks and prepare Mermaid nodes
    const codeBlocks = containerEl.querySelectorAll('pre code');
    codeBlocks.forEach((block) => {
      if (block.classList.contains('language-mermaid')) {
        const pre = block.parentElement;
        const mermaidDiv = document.createElement('div');
        mermaidDiv.className = 'mermaid';
        mermaidDiv.textContent = block.textContent;
        pre.replaceWith(mermaidDiv);
      } else {
        try {
          prism.highlightElement(block);
        } catch (e) {
          console.warn('Prism highlight notice:', e);
        }
      }
    });

    // Render Mermaid diagrams
    const mermaidElements = containerEl.querySelectorAll('.mermaid');
    if (mermaidElements.length > 0) {
      mermaid.initialize({
        startOnLoad: false,
        theme: theme.isDark ? 'dark' : 'default',
        securityLevel: 'loose',
      });

      for (let i = 0; i < mermaidElements.length; i++) {
        const el = mermaidElements[i];
        const rawCode = (el.textContent || '').trim();
        const sanitized = sanitizeMermaidSyntax(rawCode);
        const id = `mermaid-chart-html-${Date.now()}-${++mermaidCounter}`;
        // Use el itself as container for Mermaid v11
        try {
          const renderResult = await mermaid.render(id, sanitized, el);
          const svg = renderResult?.svg || '';
          if (svg) {
            el.innerHTML = svg;
          } else {
            // Fallback: svg may already be injected into el by Mermaid
            if (!el.querySelector('svg')) {
              el.innerHTML = `<div class="mermaid-error"><strong>⚠️ ダイアグラムの生成に失敗しました</strong></div>`;
            }
          }
        } catch (err) {
          console.warn('Mermaid rendering notice:', JSON.stringify(err));
          el.innerHTML = `<div class="mermaid-error" style="padding:10px; background:rgba(239,68,68,0.1); border:1px solid #ef4444; border-radius:6px; font-size:0.82rem; color:var(--text-primary);"><strong>⚠️ Mermaidダイアグラム構文エラー:</strong><div style="margin-top:4px; font-family:var(--font-mono); font-size:0.75rem;">${escapeHtml(String(err?.message || err || 'ダイアグラムのレンダリングに失敗しました'))}</div></div>`;
        }
      }
    }

    setupCodeCopyButtons(containerEl);

    // ピンチズーム＆スワイプパンコントローラーをアタッチ (HTMLプレビュー)
    const previewTarget = containerEl.querySelector('.html-rendered-preview');
    if (previewTarget) {
      if (!pinchZoomController) {
        pinchZoomController = new PinchZoomController(containerEl, previewTarget);
      } else {
        pinchZoomController.setTarget(previewTarget, true);
      }
    }

    updatePaneBadge();
  } catch (error) {
    console.error('HTML rendering error:', error);
    containerEl.innerHTML = `<div class="render-error">HTML レンダリングエラー: ${escapeHtml(error.message || String(error))}</div>`;
  }
}

/**
 * TeX 数式プレースホルダー抽出
 */
function extractMath(markdown) {
  const codeStore = [];
  const mathStore = [];

  // Protect code blocks ``` ... ``` and inline code ` ... `
  let processed = markdown.replace(/(```[\s\S]*?```|`[^`\n]+?`)/g, (match) => {
    const token = `CODEBLOCKTOKEN${codeStore.length}ENDTOKEN`;
    codeStore.push({ token, match });
    return token;
  });

  // Extract block math $$ ... $$ or \[ ... \]
  processed = processed.replace(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])/g, (match) => {
    let content = match.startsWith('$$') ? match.slice(2, -2) : match.slice(2, -2);
    content = content.trim();
    const token = `MATHBLOCKTOKEN${mathStore.length}ENDTOKEN`;
    mathStore.push({ token, content, displayMode: true });
    return `\n\n${token}\n\n`;
  });

  // Extract inline math $ ... $ or \( ... \)
  processed = processed.replace(/\\\$|\$([^\$\n]+?)\$|\\\(([\s\S]+?)\\\)/g, (match, p1, p2) => {
    if (match === '\\$') return '\\$';
    const content = (p1 || p2 || '').trim();
    if (!content) return match;

    const token = `MATHINLINETOKEN${mathStore.length}ENDTOKEN`;
    mathStore.push({ token, content, displayMode: false });
    return token;
  });

  // Restore protected code blocks
  for (const item of codeStore) {
    processed = processed.replace(item.token, () => item.match);
  }

  return { processedMarkdown: processed, mathStore };
}

/**
 * KaTeX 数式 HTML 注入
 */
function injectMath(html, mathStore) {
  let finalHtml = html;
  const isFramed = getMathBlockFrame();
  const frameClass = isFramed ? 'is-framed' : 'is-minimal';

  for (const item of mathStore) {
    let rendered = '';
    try {
      rendered = katex.renderToString(item.content, {
        displayMode: item.displayMode,
        throwOnError: false,
        strict: 'ignore',
        output: 'htmlAndMathml',
      });
    } catch (e) {
      console.warn('KaTeX render notice:', e);
      rendered = `<span class="katex-draft-text">${escapeHtml(item.content)}</span>`;
    }

    if (item.displayMode) {
      const wrappedBlock = `<div class="katex-display-wrapper ${frameClass}">${rendered}</div>`;
      const pWrappedRegex = new RegExp(`<p>\\s*${item.token}\\s*<\\/p>`, 'g');
      if (pWrappedRegex.test(finalHtml)) {
        finalHtml = finalHtml.replace(pWrappedRegex, wrappedBlock);
      } else {
        finalHtml = finalHtml.replaceAll(item.token, wrappedBlock);
      }
    } else {
      finalHtml = finalHtml.replaceAll(item.token, rendered);
    }
  }

  return finalHtml;
}

/**
 * Setup Obsidian Callouts in HTML mode
 */
function setupCallouts(containerEl) {
  const blockquotes = containerEl.querySelectorAll('blockquote');
  blockquotes.forEach(bq => {
    const p = bq.querySelector('p');
    if (!p) return;
    const rawText = p.innerHTML;
    const match = /^\[!([a-zA-Z0-9_-]+)\](?:\s+(.*?))?(?:<br\s*\/?>|\n|$)/i.exec(rawText.trim());
    if (!match) return;

    const type = match[1].toLowerCase();
    const rawTitle = match[2] || '';
    const title = rawTitle ? rawTitle : (type.charAt(0).toUpperCase() + type.slice(1));

    const cleanedText = rawText.replace(/^\[!([a-zA-Z0-9_-]+)\](?:\s+(.*?))?(?:<br\s*\/?>|\n|$)/i, '').trim();
    p.innerHTML = cleanedText;
    if (!p.innerHTML.trim() && p.children.length === 0) {
      p.remove();
    }

    const calloutDiv = document.createElement('div');
    calloutDiv.className = `callout callout-${type}`;

    const titleDiv = document.createElement('div');
    titleDiv.className = 'callout-title';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'callout-icon';
    iconSpan.innerHTML = getCalloutIconSvg(type);

    const titleTextSpan = document.createElement('span');
    titleTextSpan.className = 'callout-title-text';
    titleTextSpan.innerHTML = title;

    titleDiv.appendChild(iconSpan);
    titleDiv.appendChild(titleTextSpan);

    const contentDiv = document.createElement('div');
    contentDiv.className = 'callout-content';
    while (bq.firstChild) {
      contentDiv.appendChild(bq.firstChild);
    }

    calloutDiv.appendChild(titleDiv);
    calloutDiv.appendChild(contentDiv);

    bq.replaceWith(calloutDiv);
  });
}

function getCalloutIconSvg(type) {
  switch (type) {
    case 'note':
    case 'info':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    case 'tip':
    case 'hint':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8.5 14.5A5 5 0 1 1 15.5 10c0 1.66-.67 2.34-1.5 3.5-.83 1.16-1 2.5-1 3.5h-2c0-1 0-2.34-1-3.5-.83-1.16-1.5-1.84-1.5-3.5z"/><line x1="9" y1="21" x2="15" y2="21"/></svg>`;
    case 'warning':
    case 'caution':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    case 'important':
    case 'danger':
    case 'bug':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>`;
    default:
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>`;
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

function escapeHtml(str) {
  return (str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}
