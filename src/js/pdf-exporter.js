import katexCssRaw from 'katex/dist/katex.min.css?inline';
import prismDarkCssRaw from 'prismjs/themes/prism-tomorrow.css?inline';
import prismLightCssRaw from 'prismjs/themes/prism.css?inline';
import html2canvas from 'html2canvas';
import DOMPurify from 'dompurify';
import { compileTypstToPdf } from './typst-compiler.js';
import { mdToTypst } from './md-to-typst.js';
import { generateMermaidSvgMap } from './renderer.js';
import { getActiveTheme, getMathBlockFrame } from './themes.js';
import { showToast } from './app.js';
import { escapeHtml } from './math-extract.js';
import { renderHtmlContent } from './html-pipeline.js';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

const KATEX_CDN_FONTS_BASE = 'https://cdn.jsdelivr.net/npm/katex@0.16.21/dist/fonts/';

let currentPdfRendererMode = 'html'; // 'html' | 'typst'
let debugLogger = null;
let isExportingPng = false;

function logDebug(...args) {
  if (typeof debugLogger === 'function') {
    try {
      debugLogger(...args);
    } catch (_) {
      // Ignore logger errors
    }
  }
}

/**
 * デバッグロガーを設定する
 * @param {((...args: unknown[]) => void) | null} logger
 */
export function setDebugLogger(logger) {
  debugLogger = typeof logger === 'function' ? logger : null;
}

function getFullMarkdownText() {
  if (window.app && window.app.editor && typeof window.app.editor.getValue === 'function') {
    return window.app.editor.getValue();
  }
  const editorEl = document.getElementById('markdown-editor');
  return editorEl ? editorEl.value : '';
}

/**
 * Typst コンパイラのエラー（配列形式の診断オブジェクト等）を読みやすい文字列へ整形する
 * @param {unknown} error
 * @returns {string}
 */
function formatTypstError(error) {
  if (error === null || error === undefined) {
    return '不明なエラーが発生しました';
  }
  if (typeof error === 'string') {
    return error;
  }

  const formatSingleDiagnostic = (item) => {
    if (typeof item === 'string') return item;
    if (!item || typeof item !== 'object') return String(item);

    const parts = [];
    if (item.severity) {
      parts.push(`[${String(item.severity)}]`);
    }
    if (item.message) {
      parts.push(String(item.message));
    } else if (item.msg) {
      parts.push(String(item.msg));
    } else if (item.reason) {
      parts.push(String(item.reason));
    }
    if (item.range && typeof item.range === 'string') {
      parts.push(`(${item.range})`);
    } else if (item.line !== undefined) {
      parts.push(`(行 ${item.line})`);
    }
    if (Array.isArray(item.hints) && item.hints.length > 0) {
      parts.push(`ヒント: ${item.hints.map(String).join(', ')}`);
    }

    if (parts.length > 0) {
      return parts.join(' ');
    }
    try {
      return JSON.stringify(item);
    } catch (_) {
      return String(item);
    }
  };

  if (Array.isArray(error)) {
    const formatted = error.map(formatSingleDiagnostic).filter(Boolean);
    return formatted.length > 0 ? formatted.join(' / ') : 'Typstコンパイルエラーが発生しました';
  }

  if (typeof error === 'object') {
    if (Array.isArray(error.diagnostics) && error.diagnostics.length > 0) {
      return error.diagnostics.map(formatSingleDiagnostic).filter(Boolean).join(' / ');
    }
    if (error.message && typeof error.message === 'string') {
      return error.message;
    }
    return formatSingleDiagnostic(error);
  }

  return String(error);
}

/**
 * メインドキュメントのスタイルシートから解決済みの KaTeX フォント URL マップを収集する
 * @returns {Map<string, string>}
 */
function collectResolvedKatexFontUrls() {
  const fontMap = new Map();
  if (typeof document === 'undefined' || !document.styleSheets) {
    return fontMap;
  }

  for (const sheet of Array.from(document.styleSheets)) {
    let rules;
    try {
      rules = sheet.cssRules;
    } catch (_) {
      continue;
    }
    if (!rules) continue;

    const baseHref = sheet.href || window.location.href;
    for (const rule of Array.from(rules)) {
      if (rule.type !== CSSRule.FONT_FACE_RULE) continue;
      const cssText = rule.cssText || '';
      if (!cssText.includes('KaTeX_')) continue;

      const urlRegex = /url\(\s*['"]?([^'")]+)['"]?\s*\)/g;
      let m;
      while ((m = urlRegex.exec(cssText)) !== null) {
        const rawUrl = m[1];
        const fileMatch = /(KaTeX_[A-Za-z0-9_.-]+\.(?:woff2|woff|ttf))/i.exec(rawUrl);
        if (!fileMatch) continue;
        try {
          const absUrl = new URL(rawUrl, baseHref).href;
          fontMap.set(fileMatch[1], absUrl);
        } catch (_) {
          // Ignore malformed URLs
        }
      }
    }
  }
  return fontMap;
}

/**
 * KaTeX CSS 内の相対フォント URL を絶対 URL または解決済み URL へ変換する
 * @param {string} rawCss
 * @param {boolean} preferCdn
 * @returns {string}
 */
function resolveKatexCss(rawCss, preferCdn = false) {
  if (!rawCss) return '';
  const resolvedMap = preferCdn ? new Map() : collectResolvedKatexFontUrls();
  const baseHref = typeof window !== 'undefined' && window.location ? window.location.href : '';

  return rawCss.replace(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g, (fullMatch, quote, rawUrl) => {
    const trimmed = rawUrl.trim();
    if (!trimmed || /^(?:data:|https?:|blob:)/i.test(trimmed)) {
      return fullMatch;
    }

    const katexFontMatch = /(KaTeX_[A-Za-z0-9_.-]+\.(?:woff2|woff|ttf))/i.exec(trimmed);
    if (preferCdn && katexFontMatch) {
      return `url("${KATEX_CDN_FONTS_BASE}${katexFontMatch[1]}")`;
    }

    if (katexFontMatch && resolvedMap.has(katexFontMatch[1])) {
      return `url("${resolvedMap.get(katexFontMatch[1])}")`;
    }

    if (!trimmed.startsWith('fonts/') && baseHref) {
      try {
        const absUrl = new URL(trimmed, baseHref).href;
        return `url("${absUrl}")`;
      } catch (_) {
        // Fall through to CDN fallback
      }
    }

    if (katexFontMatch) {
      return `url("${KATEX_CDN_FONTS_BASE}${katexFontMatch[1]}")`;
    }

    return fullMatch;
  });
}

/**
 * CSS ルール群を指定したコンテナセレクタ配下にスコープする（グローバル汚染防止用）
 * @param {string} cssText
 * @param {string} scopeSelector
 * @returns {string}
 */
function scopeCssToSelector(cssText, scopeSelector) {
  if (!cssText) return '';
  const withoutComments = cssText.replace(/\/\*[\s\S]*?\*\//g, '');
  return withoutComments.replace(/(^|\})\s*([^{}@]+)\{/g, (match, prefix, selectors) => {
    const trimmed = selectors.trim();
    if (!trimmed || trimmed.startsWith('@') || trimmed.startsWith('from') || trimmed.startsWith('to') || /^\d+%/.test(trimmed)) {
      return match;
    }
    const scoped = trimmed
      .split(',')
      .map((sel) => {
        const s = sel.trim();
        if (!s) return '';
        if (s === 'html' || s === 'body' || s === ':root') {
          return scopeSelector;
        }
        return `${scopeSelector} ${s}`;
      })
      .filter(Boolean)
      .join(', ');
    return `${prefix}\n${scoped} {`;
  });
}

/**
 * PDFレンダラーモードを取得 ('typst' | 'html')
 */
export function getPdfRendererMode() {
  return currentPdfRendererMode;
}

/**
 * PDFレンダラーモードを設定 ('typst' | 'html')
 */
export function setPdfRendererMode(mode) {
  currentPdfRendererMode = mode === 'html' ? 'html' : 'typst';
}

/**
 * 設定された方式でPDFを出力・保存・共有する
 */
export async function exportToPdf(filename = 'document.pdf', mode = 'save', targetDirectory = 'DOCUMENTS') {
  const exportBtn = mode === 'save'
    ? document.getElementById('btn-pdf-save-action')
    : document.getElementById('btn-pdf-share-action');

  try {
    if (exportBtn) {
      exportBtn.disabled = true;
      exportBtn.style.opacity = '0.6';
    }

    if (currentPdfRendererMode === 'html') {
      await exportPdfViaHtmlPrint(filename, mode);
      return;
    }

    const markdownText = getFullMarkdownText();
    let typstCode = '';
    if (markdownText && markdownText.trim()) {
      const theme = getActiveTheme();
      const mathBlockFrame = getMathBlockFrame();
      const mermaidSvgMap = await generateMermaidSvgMap(markdownText, theme);
      typstCode = mdToTypst(markdownText, { theme, mathBlockFrame, mermaidSvgMap });
    }

    if (!typstCode || !typstCode.trim()) {
      showToast('エディタにドキュメントを入力してください。');
      return;
    }

    logDebug('[PDF Exporter] Compiling Typst Wasm PDF binary...');
    const pdfBuffer = await compileTypstToPdf(typstCode);
    const pdfFilename = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;

    if (mode === 'share') {
      await sharePdf(pdfBuffer, pdfFilename);
    } else {
      await savePdfToStorage(pdfBuffer, pdfFilename, targetDirectory);
    }

    logDebug('[PDF Exporter] Export completed successfully.');
  } catch (error) {
    const formattedMsg = formatTypstError(error);
    console.error('[PDF Exporter] Export failed:', error);
    showToast(`PDF出力エラー: ${formattedMsg}`);
  } finally {
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.style.opacity = '1';
    }
  }
}

/**
 * 印刷ウィンドウのフォントおよび画像のロード完了を待機する
 * @param {Window} printWin
 */
async function waitForPrintWindowReady(printWin) {
  const doc = printWin.document;

  // 1. Wait for web fonts (with timeout safety)
  if (doc.fonts && doc.fonts.ready) {
    await Promise.race([
      doc.fonts.ready.catch(() => {}),
      new Promise((resolve) => setTimeout(resolve, 4000)),
    ]);
  }

  // 2. Wait for all images to finish loading (with timeout safety)
  const imgs = Array.from(doc.images || []);
  const pendingImgs = imgs.filter((img) => !img.complete);
  if (pendingImgs.length > 0) {
    await Promise.race([
      Promise.all(
        pendingImgs.map(
          (img) =>
            new Promise((resolve) => {
              img.addEventListener('load', resolve, { once: true });
              img.addEventListener('error', resolve, { once: true });
            })
        )
      ),
      new Promise((resolve) => setTimeout(resolve, 5000)),
    ]);
  }

  // 3. Yield two animation frames for layout stabilization
  await new Promise((resolve) => {
    const raf = printWin.requestAnimationFrame || window.requestAnimationFrame;
    raf(() => raf(resolve));
  });
}

/**
 * HTML/OS標準印刷機能を使ったPDF出力
 */
async function exportPdfViaHtmlPrint(filename = 'document.pdf', mode = 'save') {
  if (mode === 'share') {
    showToast('HTML印刷モードでは直接共有できません。PDF保存（印刷ダイアログ）を使うか、設定からTypst方式に切り替えて共有してください。');
    return;
  }

  const markdownText = getFullMarkdownText();

  if (!markdownText || !markdownText.trim()) {
    showToast('エディタにドキュメントを入力してください。');
    return;
  }

  showToast('PDF印刷ページを生成中...');

  let cleanTitle = (filename || 'document').trim();
  if (cleanTitle.endsWith('.pdf')) cleanTitle = cleanTitle.slice(0, -4);
  if (!cleanTitle) cleanTitle = 'document';

  const isAndroidBridge = Boolean(window.AndroidPdf && typeof window.AndroidPdf.printHtmlContent === 'function');
  const renderedHtml = await buildPrintHtml(markdownText, cleanTitle, { preferCdnFonts: isAndroidBridge });

  if (isAndroidBridge) {
    window.AndroidPdf.printHtmlContent(renderedHtml, cleanTitle);
  } else if (window.AndroidPdf && typeof window.AndroidPdf.printWebpage === 'function') {
    window.AndroidPdf.printWebpage();
  } else {
    const printWin = window.open('', '_blank');
    if (printWin) {
      printWin.document.open();
      printWin.document.write(renderedHtml);
      printWin.document.close();

      await waitForPrintWindowReady(printWin);

      let closed = false;
      const closeWin = () => {
        if (closed) return;
        closed = true;
        try {
          if (!printWin.closed) {
            printWin.close();
          }
        } catch (_) {
          // Ignore window close errors
        }
      };

      printWin.addEventListener('afterprint', closeWin, { once: true });
      printWin.focus();
      printWin.print();
    } else {
      window.print();
    }
  }
}

/**
 * 共通のテーマ CSS 変数ブロックを生成する
 */
function buildThemeVariablesCss(theme) {
  return `
    --bg-primary: ${theme.bgPrimary};
    --bg-secondary: ${theme.bgSecondary};
    --bg-tertiary: ${theme.bgTertiary};
    --bg-surface: ${theme.bgSurface};
    --border-color: ${theme.borderColor};
    --border-focus: ${theme.borderFocus};
    --text-primary: ${theme.textPrimary};
    --text-secondary: ${theme.textSecondary};
    --text-muted: ${theme.textMuted};
    --accent-color: ${theme.accentColor};
    --accent-hover: ${theme.accentHover};
    --accent-light: ${theme.accentLight};
    --heading-color: ${theme.headingColor};
    --code-bg-color: ${theme.codeBgColor};
    --code-stroke-color: ${theme.codeStrokeColor};
    --math-bg-color: ${theme.mathBgColor};
    --math-stroke-color: ${theme.mathStrokeColor};
    --quote-bg-color: ${theme.quoteBgColor};
    --quote-border-color: ${theme.quoteBorderColor};
  `;
}

/**
 * Markdown テキストから印刷専用の完全 HTML ページを生成する
 */
async function buildPrintHtml(markdownText, title = 'Document', options = {}) {
  const { preferCdnFonts = false } = options;
  const theme = getActiveTheme();
  const mathBlockFrame = getMathBlockFrame();

  const rendered = await renderHtmlContent(markdownText, {
    isDark: Boolean(theme.isDark),
    mathBlockFrame: Boolean(mathBlockFrame),
  });
  const safeBodyHtml = rendered ? rendered.html : '';

  const resolvedKatexCss = resolveKatexCss(katexCssRaw, preferCdnFonts);
  const prismCss = theme.isDark ? prismDarkCssRaw : prismLightCssRaw;
  const safeThemeId = escapeHtml(theme.id || 'default');

  return `<!DOCTYPE html>
<html lang="ja" data-theme="${safeThemeId}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>${resolvedKatexCss}</style>
<style>${prismCss}</style>
<style>
  * {
    box-sizing: border-box;
    margin: 0;
    padding: 0;
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color-adjust: exact !important;
  }
  :root {
    ${buildThemeVariablesCss(theme)}
  }
  html, body {
    background: var(--bg-primary) !important;
    color: var(--text-primary) !important;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans JP", sans-serif;
    font-size: 11pt;
    line-height: 1.7;
    width: 100%;
    height: auto;
  }
  body { padding: 0; margin: 0; }
  .page-content {
    width: 100%;
    max-width: 100%;
    padding: 16mm 18mm;
    min-height: 100vh;
    background: var(--bg-primary) !important;
    color: var(--text-primary) !important;
  }
  h1, h2, h3, h4, h5, h6 { color: var(--heading-color) !important; }
  h1 { font-size: 1.8em; border-bottom: 2px solid var(--accent-color); padding-bottom: 0.3em; margin: 1.2em 0 0.6em; }
  h2 { font-size: 1.4em; border-bottom: 1px solid var(--border-color); padding-bottom: 0.2em; margin: 1.2em 0 0.6em; }
  h3 { font-size: 1.15em; margin: 1em 0 0.5em; }
  h4, h5, h6 { margin: 0.8em 0 0.4em; }
  p { margin-bottom: 0.9em; color: var(--text-primary); }
  a { color: var(--accent-color); text-decoration: underline; }
  blockquote {
    border-left: 4px solid var(--quote-border-color);
    background: var(--quote-bg-color);
    padding: 8px 16px;
    margin: 1em 0;
    color: var(--text-primary);
    border-radius: 0 4px 4px 0;
  }
  ul, ol { padding-left: 2em; margin-bottom: 0.9em; }
  li { margin-bottom: 0.3em; color: var(--text-primary); }
  pre {
    background: var(--code-bg-color) !important;
    border: 1px solid var(--code-stroke-color) !important;
    border-radius: 6px;
    padding: 12px 14px;
    margin: 1em 0;
    overflow-x: auto;
    font-family: "Fira Code", Consolas, Monaco, monospace;
    font-size: 9.5pt;
    line-height: 1.55;
    white-space: pre-wrap;
    word-break: break-word;
    color: var(--text-primary);
  }
  code {
    font-family: "Fira Code", Consolas, Monaco, monospace;
    background: var(--code-bg-color);
    border: 1px solid var(--code-stroke-color);
    border-radius: 3px;
    padding: 1px 5px;
    font-size: 9.5pt;
    color: var(--text-primary);
  }
  pre code { background: transparent !important; border: none !important; padding: 0 !important; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 1em 0;
    font-size: 10pt;
  }
  thead { display: table-header-group; }
  tr { page-break-inside: avoid; break-inside: avoid; }
  th, td { border: 1px solid var(--border-color); padding: 6px 12px; text-align: left; color: var(--text-primary); }
  th { background: var(--bg-tertiary); font-weight: 600; color: var(--text-primary); }
  img { max-width: 100%; height: auto; display: block; margin: 0.5em 0; }
  hr { border: none; border-top: 1px solid var(--border-color); margin: 1.5em 0; }
  .mermaid {
    display: flex;
    justify-content: center;
    margin: 1em 0;
    overflow-x: auto;
  }
  .mermaid svg {
    max-width: 100%;
    height: auto;
  }
  .katex-display-wrapper {
    display: block;
    text-align: center;
    margin: 1em 0;
    padding: 10px 12px;
    ${mathBlockFrame ? `
      background: var(--math-bg-color) !important;
      border: 1px solid var(--math-stroke-color) !important;
      border-radius: 6px;
    ` : `
      background: transparent !important;
      border: none !important;
    `}
    overflow-x: auto;
  }
  .katex-display { overflow-x: auto; overflow-y: hidden; color: var(--text-primary); }
  .katex { color: var(--text-primary) !important; }
  .callout {
    border-left: 4px solid var(--border-focus);
    background: var(--bg-secondary);
    border-radius: 0 6px 6px 0;
    padding: 10px 14px;
    margin: 1.2em 0;
  }
  .callout-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-weight: 700;
    margin-bottom: 6px;
    color: var(--accent-color);
  }
  .callout-note { border-left-color: #3b82f6; background: #3b82f612; }
  .callout-note .callout-title { color: #3b82f6; }
  .callout-tip { border-left-color: #10b981; background: #10b98112; }
  .callout-tip .callout-title { color: #10b981; }
  .callout-warning { border-left-color: #f59e0b; background: #f59e0b12; }
  .callout-warning .callout-title { color: #f59e0b; }
  .callout-important { border-left-color: #8b5cf6; background: #8b5cf612; }
  .callout-important .callout-title { color: #8b5cf6; }
  .callout-caution { border-left-color: #ef4444; background: #ef444412; }
  .callout-caution .callout-title { color: #ef4444; }

  @page { size: A4 portrait; margin: 14mm 15mm; }
  @media print {
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    html, body {
      background: var(--bg-primary) !important;
      color: var(--text-primary) !important;
    }
    .page-content {
      padding: 0 !important;
      min-height: auto !important;
      background: var(--bg-primary) !important;
    }
    h1, h2, h3, h4 { page-break-after: avoid; break-after: avoid; }
    thead { display: table-header-group; }
    tr { page-break-inside: avoid; break-inside: avoid; }
    pre, blockquote, .katex-display-wrapper, .callout, .mermaid {
      page-break-inside: avoid;
      break-inside: avoid;
    }
  }
</style>
</head>
<body>
<div class="page-content">
${safeBodyHtml}
</div>
</body>
</html>`;
}

/**
 * PNG エクスポート用に `#png-export-container` に厳密スコープされた CSS を生成する
 */
function buildScopedPngCss(theme, mathBlockFrame) {
  const scope = '#png-export-container';
  const prismCss = theme.isDark ? prismDarkCssRaw : prismLightCssRaw;
  const scopedPrism = scopeCssToSelector(prismCss, scope);

  return `
${scope} {
  ${buildThemeVariablesCss(theme)}
  box-sizing: border-box;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Noto Sans JP", sans-serif;
  font-size: 11pt;
  line-height: 1.7;
  padding: 40px 44px;
}
${scope} * {
  box-sizing: border-box;
}
${scope} h1, ${scope} h2, ${scope} h3, ${scope} h4, ${scope} h5, ${scope} h6 {
  color: var(--heading-color);
  margin: 0;
}
${scope} h1 { font-size: 1.8em; border-bottom: 2px solid var(--accent-color); padding-bottom: 0.3em; margin: 1.1em 0 0.6em; }
${scope} h2 { font-size: 1.4em; border-bottom: 1px solid var(--border-color); padding-bottom: 0.2em; margin: 1.1em 0 0.6em; }
${scope} h3 { font-size: 1.15em; margin: 1em 0 0.5em; }
${scope} h4, ${scope} h5, ${scope} h6 { margin: 0.8em 0 0.4em; }
${scope} p { margin: 0 0 0.9em; color: var(--text-primary); }
${scope} a { color: var(--accent-color); text-decoration: underline; }
${scope} blockquote {
  border-left: 4px solid var(--quote-border-color);
  background: var(--quote-bg-color);
  padding: 8px 16px;
  margin: 1em 0;
  color: var(--text-primary);
  border-radius: 0 4px 4px 0;
}
${scope} ul, ${scope} ol { padding-left: 2em; margin: 0 0 0.9em; }
${scope} li { margin-bottom: 0.3em; color: var(--text-primary); }
${scope} pre {
  background: var(--code-bg-color);
  border: 1px solid var(--code-stroke-color);
  border-radius: 6px;
  padding: 12px 14px;
  margin: 1em 0;
  overflow-x: auto;
  font-family: "Fira Code", Consolas, Monaco, monospace;
  font-size: 9.5pt;
  line-height: 1.55;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--text-primary);
}
${scope} code {
  font-family: "Fira Code", Consolas, Monaco, monospace;
  background: var(--code-bg-color);
  border: 1px solid var(--code-stroke-color);
  border-radius: 3px;
  padding: 1px 5px;
  font-size: 9.5pt;
  color: var(--text-primary);
}
${scope} pre code { background: transparent; border: none; padding: 0; }
${scope} table {
  width: 100%;
  border-collapse: collapse;
  margin: 1em 0;
  font-size: 10pt;
}
${scope} th, ${scope} td { border: 1px solid var(--border-color); padding: 6px 12px; text-align: left; color: var(--text-primary); }
${scope} th { background: var(--bg-tertiary); font-weight: 600; color: var(--text-primary); }
${scope} img { max-width: 100%; height: auto; display: block; margin: 0.5em 0; }
${scope} hr { border: none; border-top: 1px solid var(--border-color); margin: 1.5em 0; }
${scope} .mermaid { display: flex; justify-content: center; margin: 1em 0; }
${scope} .mermaid svg { max-width: 100%; height: auto; }
${scope} .katex-display-wrapper {
  display: block;
  text-align: center;
  margin: 1em 0;
  padding: 10px 12px;
  ${mathBlockFrame ? `
    background: var(--math-bg-color);
    border: 1px solid var(--math-stroke-color);
    border-radius: 6px;
  ` : `
    background: transparent;
    border: none;
  `}
  overflow-x: auto;
}
${scope} .katex { color: var(--text-primary); }
${scope} .callout {
  border-left: 4px solid var(--border-focus);
  background: var(--bg-secondary);
  border-radius: 0 6px 6px 0;
  padding: 10px 14px;
  margin: 1.2em 0;
}
${scope} .callout-title {
  display: flex;
  align-items: center;
  gap: 8px;
  font-weight: 700;
  margin-bottom: 6px;
  color: var(--accent-color);
}
${scope} .callout-note { border-left-color: #3b82f6; background: #3b82f612; }
${scope} .callout-note .callout-title { color: #3b82f6; }
${scope} .callout-tip { border-left-color: #10b981; background: #10b98112; }
${scope} .callout-tip .callout-title { color: #10b981; }
${scope} .callout-warning { border-left-color: #f59e0b; background: #f59e0b12; }
${scope} .callout-warning .callout-title { color: #f59e0b; }
${scope} .callout-important { border-left-color: #8b5cf6; background: #8b5cf612; }
${scope} .callout-important .callout-title { color: #8b5cf6; }
${scope} .callout-caution { border-left-color: #ef4444; background: #ef444412; }
${scope} .callout-caution .callout-title { color: #ef4444; }
${scopedPrism}
`;
}

/**
 * 汎用ファイル保存処理（PDF / .typ / PNG 等の MIME タイプと拡張子を分離管理）
 * @param {Blob | Uint8Array | string} data
 * @param {string} filename
 * @param {string} mimeType
 * @param {string} fileDesc
 * @param {string} successMsg
 * @param {string} targetDirectory
 */
async function saveFileToStorage(
  data,
  filename,
  mimeType,
  fileDesc,
  successMsg,
  targetDirectory = 'DOCUMENTS'
) {
  let blob;
  let bytes;

  if (data instanceof Blob) {
    blob = data;
    bytes = new Uint8Array(await data.arrayBuffer());
  } else if (data instanceof Uint8Array) {
    bytes = data;
    blob = new Blob([data], { type: mimeType });
  } else {
    const encoder = new TextEncoder();
    bytes = encoder.encode(String(data ?? ''));
    blob = new Blob([bytes], { type: mimeType });
  }

  const base64Data = uint8ArrayToBase64(bytes);

  // Android ネイティブ PDF 保存ブリッジは PDF 専用
  if (mimeType === 'application/pdf' && window.AndroidPdf) {
    if (targetDirectory === 'DOWNLOADS' && typeof window.AndroidPdf.savePdfToDownloads === 'function') {
      window.AndroidPdf.savePdfToDownloads(filename, base64Data);
      return;
    }
    if (targetDirectory === 'DOCUMENTS' && typeof window.AndroidPdf.savePdfToDocuments === 'function') {
      window.AndroidPdf.savePdfToDocuments(filename, base64Data);
      return;
    }
    if (typeof window.AndroidPdf.savePdfWithPicker === 'function') {
      window.AndroidPdf.savePdfWithPicker(filename, base64Data);
      return;
    }
  }

  if (Capacitor.isNativePlatform()) {
    try {
      try {
        const permStatus = await Filesystem.checkPermissions();
        if (permStatus.publicStorage !== 'granted') {
          await Filesystem.requestPermissions();
        }
      } catch (_) {
        // Ignore permission check failure on scoped storage
      }

      let dirOption = Directory.Documents;
      let dirLabel = 'ドキュメント';

      if (targetDirectory === 'DOWNLOADS' || targetDirectory === 'EXTERNAL') {
        dirOption = Directory.External;
        dirLabel = '外部ストレージ/ダウンロード';
      }

      const writeResult = await Filesystem.writeFile({
        path: filename,
        data: base64Data,
        directory: dirOption,
        recursive: true,
      });

      logDebug('[File Save Native] Saved to:', writeResult.uri);
      showToast(successMsg || `${dirLabel} に ${filename} を保存しました`);
    } catch (err) {
      console.error('[File Save Native] Write failed:', err);
      showToast(`保存に失敗しました: ${err.message || '権限エラー'}`);
    }
    return;
  }

  if ('showSaveFilePicker' in window) {
    try {
      const extMatch = /\.[^.]+$/.exec(filename);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.bin';
      const baseMime = mimeType.split(';')[0].trim();

      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: fileDesc || 'File',
          accept: { [baseMime]: [ext] },
        }],
      });
      const writable = await handle.createWritable();
      await writable.write(blob);
      await writable.close();
      showToast(successMsg || `選択した保存先に ${filename} を保存しました`);
      return;
    } catch (err) {
      if (err && err.name === 'AbortError') return;
    }
  }

  triggerWebDownload(blob, filename);
  if (successMsg) {
    showToast(successMsg);
  }
}

/**
 * PDF 専用保存ラッパー
 */
async function savePdfToStorage(pdfBuffer, filename, targetDirectory = 'PICKER') {
  const blob = new Blob([pdfBuffer], { type: 'application/pdf' });
  await saveFileToStorage(
    blob,
    filename,
    'application/pdf',
    'PDF Document',
    `PDFを保存しました: ${filename}`,
    targetDirectory
  );
}

/**
 * 他アプリへの共有ダイアログ
 */
async function sharePdf(pdfBuffer, filename) {
  if (Capacitor.isNativePlatform()) {
    const base64Data = uint8ArrayToBase64(pdfBuffer);
    const writeResult = await Filesystem.writeFile({
      path: filename,
      data: base64Data,
      directory: Directory.Cache,
    });

    if (await Share.canShare()) {
      await Share.share({
        title: filename,
        text: 'Typstで生成されたPDFドキュメントです。',
        url: writeResult.uri,
        dialogTitle: 'PDFを共有',
      });
    } else {
      showToast(`PDF作成しました: ${filename}`);
    }
  } else {
    const blob = new Blob([pdfBuffer], { type: 'application/pdf' });
    triggerWebDownload(blob, filename);
  }
}

/**
 * Webブラウザ用アンカーダウンロード処理
 */
function triggerWebDownload(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/**
 * Uint8Array バイナリを Base64 文字列へ変換
 */
function uint8ArrayToBase64(bytes) {
  let binary = '';
  const len = bytes.byteLength;
  for (let i = 0; i < len; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

/**
 * Typstコード (.typ) をダウンロードまたは取得
 */
export async function exportTypstCode(filename = 'document.typ', mode = 'save', targetDirectory = 'DOCUMENTS') {
  const markdownText = getFullMarkdownText();
  let typstCode = '';
  if (markdownText && markdownText.trim()) {
    const theme = getActiveTheme();
    const mathBlockFrame = getMathBlockFrame();
    const mermaidSvgMap = await generateMermaidSvgMap(markdownText, theme);
    typstCode = mdToTypst(markdownText, { theme, mathBlockFrame, mermaidSvgMap });
  }

  if (!typstCode || !typstCode.trim()) {
    showToast('エディタにドキュメントを入力してください。');
    return null;
  }

  if (mode === 'get') {
    return typstCode;
  }

  const typFilename = filename.endsWith('.typ') ? filename : `${filename}.typ`;
  const blob = new Blob([typstCode], { type: 'text/plain;charset=utf-8' });

  await saveFileToStorage(
    blob,
    typFilename,
    'text/plain;charset=utf-8',
    'Typst Source',
    `Typstコードを保存しました: ${typFilename}`,
    targetDirectory
  );
  return typstCode;
}

/**
 * PNG 画像エクスポート（html2canvas を `#png-export-container` スコープで使用）
 */
export async function exportToImage(filename = 'document', format = 'png', targetDirectory = 'DOCUMENTS') {
  if (format === 'svg') {
    showToast('SVGエクスポートはサポートされていません。PNGをご利用ください。');
    return;
  }

  if (isExportingPng) {
    showToast('PNG画像の生成が進行中です。完了までお待ちください。');
    return;
  }

  const markdownText = getFullMarkdownText();
  if (!markdownText || !markdownText.trim()) {
    showToast('エディタにドキュメントを入力してください。');
    return;
  }

  isExportingPng = true;
  showToast(`${format.toUpperCase()}画像を生成中...`);

  let container = null;
  let styleEl = null;

  try {
    const theme = getActiveTheme();
    const mathBlockFrame = getMathBlockFrame();

    // 1. 共通パイプライン（DOMPurify + KaTeX + Callouts + Prism + Mermaid）で HTML 生成
    const rendered = await renderHtmlContent(markdownText, {
      isDark: Boolean(theme.isDark),
      mathBlockFrame: Boolean(mathBlockFrame),
    });
    const safeHtml = rendered ? rendered.html : '';

    // 2. `#png-export-container` に厳密スコープしたスタイルを注入（ページ全体の CSS 汚染を防止）
    styleEl = document.createElement('style');
    styleEl.id = 'png-export-tmp-style';
    styleEl.textContent = buildScopedPngCss(theme, mathBlockFrame);
    document.head.appendChild(styleEl);

    container = document.createElement('div');
    container.id = 'png-export-container';
    container.style.cssText = [
      'position:fixed',
      'top:-9999999px',
      'left:-9999999px',
      'width:794px',
      'min-height:1122px',
      'overflow:visible',
      'z-index:-9999',
      'background:' + (theme.bgPrimary || '#ffffff'),
      'pointer-events:none',
    ].join(';');
    container.innerHTML = DOMPurify.sanitize(safeHtml, {
      USE_PROFILES: { html: true, svg: true, svgFilters: true, mathMl: true },
      ADD_TAGS: ['foreignObject', 'style'],
      FORBID_TAGS: ['script', 'iframe', 'object', 'embed', 'form'],
      ALLOW_DATA_ATTR: false,
    });
    document.body.appendChild(container);

    // 3. フォントおよびコンテナ内画像の読み込み完了を待機
    if (document.fonts && document.fonts.ready) {
      await Promise.race([
        document.fonts.ready.catch(() => {}),
        new Promise((resolve) => setTimeout(resolve, 3000)),
      ]);
    }

    const pendingImgs = Array.from(container.querySelectorAll('img')).filter((img) => !img.complete);
    if (pendingImgs.length > 0) {
      await Promise.race([
        Promise.all(
          pendingImgs.map(
            (img) =>
              new Promise((resolve) => {
                img.addEventListener('load', resolve, { once: true });
                img.addEventListener('error', resolve, { once: true });
              })
          )
        ),
        new Promise((resolve) => setTimeout(resolve, 4000)),
      ]);
    }

    await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));

    // 4. html2canvas で描画
    const captureHeight = Math.max(container.scrollHeight || 0, 1122);

    const canvas = await html2canvas(container, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: theme.bgPrimary || '#ffffff',
      width: 794,
      height: captureHeight,
      windowWidth: 794,
      scrollX: 0,
      scrollY: 0,
      logging: false,
      imageTimeout: 15000,
      onclone: (clonedDoc) => {
        clonedDoc.querySelectorAll('img').forEach((img) => {
          if (img.src && img.src.startsWith('data:')) {
            img.removeAttribute('crossorigin');
          }
        });
      },
    });

    // 5. Canvas → PNG バイナリ → 保存
    const dataUrl = canvas.toDataURL('image/png');
    const base64Data = dataUrl.replace(/^data:image\/png;base64,/, '');
    const binaryStr = atob(base64Data);
    const pngBuffer = new Uint8Array(binaryStr.length);
    for (let i = 0; i < binaryStr.length; i++) {
      pngBuffer[i] = binaryStr.charCodeAt(i);
    }

    let rawTitle = (filename || 'document').trim();
    if (rawTitle.endsWith('.pdf')) rawTitle = rawTitle.slice(0, -4);
    if (rawTitle.endsWith('.md')) rawTitle = rawTitle.slice(0, -3);
    const cleanFilename = rawTitle.endsWith('.png') ? rawTitle : `${rawTitle}.png`;

    const pngBlob = new Blob([pngBuffer], { type: 'image/png' });
    await saveFileToStorage(
      pngBlob,
      cleanFilename,
      'image/png',
      'PNG Image',
      `PNG画像を保存しました: ${cleanFilename}`,
      targetDirectory
    );
  } catch (exportErr) {
    console.error('[PNG Export Exception]', exportErr);
    showToast(`画像生成エラー: ${exportErr.message || 'エラー発生'}`);
  } finally {
    try {
      if (container && container.parentNode) container.parentNode.removeChild(container);
    } catch (_) {}
    try {
      if (styleEl && styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
    } catch (_) {}
    isExportingPng = false;
  }
}
