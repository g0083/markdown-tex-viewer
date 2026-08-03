import katexCss from 'katex/dist/katex.min.css?inline';
import { compileTypstToPdf } from './typst-compiler.js';
import { mdToTypst } from './md-to-typst.js';
import { generateMermaidSvgMap } from './renderer.js';
import { getActiveTheme, getMathBlockFrame } from './themes.js';
import { showToast } from './app.js';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

let currentPdfRendererMode = 'html'; // 'html' | 'typst'

function escapeHtml(str) {
  return str ? String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;') : '';
}

function getFullMarkdownText() {
  if (window.app && window.app.editor && typeof window.app.editor.getValue === 'function') {
    return window.app.editor.getValue();
  }
  const editorEl = document.getElementById('markdown-editor');
  return editorEl ? editorEl.value : '';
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
      await exportPdfViaHtmlPrint(filename);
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

    console.log('[PDF Exporter] Compiling Typst Wasm PDF binary...');
    const pdfBuffer = await compileTypstToPdf(typstCode);
    const pdfFilename = filename.endsWith('.pdf') ? filename : `${filename}.pdf`;

    if (mode === 'share') {
      await sharePdf(pdfBuffer, pdfFilename);
    } else {
      await savePdfToStorage(pdfBuffer, pdfFilename, targetDirectory);
    }

    console.log('[PDF Exporter] Export completed successfully.');
  } catch (error) {
    console.error('[PDF Exporter] Export failed:', error);
    showToast(`PDF出力エラー: ${error.message || error}`);
  } finally {
    if (exportBtn) {
      exportBtn.disabled = false;
      exportBtn.style.opacity = '1';
    }
  }
}

/**
 * HTML/OS標準印刷機能を使ったPDF出力
 */
async function exportPdfViaHtmlPrint(filename = 'document.pdf') {
  const markdownText = getFullMarkdownText();

  if (!markdownText || !markdownText.trim()) {
    showToast('エディタにドキュメントを入力してください。');
    return;
  }

  showToast('PDF印刷ページを生成中...');

  let cleanTitle = (filename || 'document').trim();
  if (cleanTitle.endsWith('.pdf')) cleanTitle = cleanTitle.slice(0, -4);
  if (!cleanTitle) cleanTitle = 'document';

  const renderedHtml = await buildPrintHtml(markdownText, cleanTitle);

  if (window.AndroidPdf && typeof window.AndroidPdf.printHtmlContent === 'function') {
    window.AndroidPdf.printHtmlContent(renderedHtml, cleanTitle);
  } else if (window.AndroidPdf && typeof window.AndroidPdf.printWebpage === 'function') {
    window.AndroidPdf.printWebpage();
  } else {
    const printWin = window.open('', '_blank');
    if (printWin) {
      printWin.document.write(renderedHtml);
      printWin.document.close();
      setTimeout(() => {
        printWin.print();
        printWin.close();
      }, 800);
    } else {
      window.print();
    }
  }
}

/**
 * Markdown テキストから印刷専用の完全 HTML ページを生成する
 */
async function buildPrintHtml(markdownText, title = 'Document') {
  const { marked } = await import('marked');
  const katex = (await import('katex')).default;

  const mathStore = [];
  const codeStore = [];

  let processed = markdownText.replace(/(```[\s\S]*?```|`[^`\n]+?`)/g, (match) => {
    const token = `CODETOKEN${codeStore.length}END`;
    codeStore.push({ token, match });
    return token;
  });

  processed = processed.replace(/(\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\])/g, (match) => {
    const content = match.startsWith('$$') ? match.slice(2, -2) : match.slice(2, -2);
    const token = `MATHBLOCK${mathStore.length}END`;
    mathStore.push({ token, content: content.trim(), displayMode: true });
    return `\n\n${token}\n\n`;
  });

  processed = processed.replace(/\\\$|\$([^\$\n]+?)\$|\\\([\s\S]+?\\\)/g, (match, p1, p2) => {
    if (match === '\\$') return '$';
    const content = (p1 || p2 || '').trim();
    if (!content) return match;
    const token = `MATHINLINE${mathStore.length}END`;
    mathStore.push({ token, content, displayMode: false });
    return token;
  });

  for (const item of codeStore) {
    processed = processed.replace(item.token, () => item.match);
  }

  marked.setOptions({ gfm: true, breaks: true });
  let html = marked.parse(processed);

  for (const item of mathStore) {
    let rendered = '';
    try {
      rendered = katex.renderToString(item.content, {
        displayMode: item.displayMode,
        throwOnError: false,
        strict: 'ignore',
        output: 'htmlAndMathml',
      });
    } catch {
      rendered = `<code>${item.content}</code>`;
    }
    if (item.displayMode) {
      const block = `<div class="katex-display-wrapper">${rendered}</div>`;
      html = html.replace(new RegExp(`<p>\\s*${item.token}\\s*<\\/p>`, 'g'), block);
      html = html.replaceAll(item.token, block);
    } else {
      html = html.replaceAll(item.token, rendered);
    }
  }

  html = processCalloutsHtml(html);

  const theme = getActiveTheme();
  const mathBlockFrame = getMathBlockFrame();

  return `<!DOCTYPE html>
<html lang="ja" data-theme="${theme.id}">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${escapeHtml(title)}</title>
<style>${katexCss}</style>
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
    word-break: break-all;
    color: var(--text-primary) !important;
  }
  code {
    font-family: "Fira Code", Consolas, Monaco, monospace;
    background: var(--code-bg-color) !important;
    border: 1px solid var(--code-stroke-color) !important;
    border-radius: 3px;
    padding: 1px 5px;
    font-size: 9.5pt;
    color: var(--text-primary) !important;
  }
  pre code { background: transparent !important; border: none !important; padding: 0 !important; }
  table {
    width: 100%;
    border-collapse: collapse;
    margin: 1em 0;
    font-size: 10pt;
  }
  th, td { border: 1px solid var(--border-color); padding: 6px 12px; text-align: left; color: var(--text-primary); }
  th { background: var(--bg-tertiary); font-weight: 600; color: var(--text-primary); }
  img { max-width: 100%; height: auto; display: block; margin: 0.5em 0; }
  hr { border: none; border-top: 1px solid var(--border-color); margin: 1.5em 0; }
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

  @page { size: A4 portrait; margin: 0; }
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
      padding: 12mm 15mm;
      background: var(--bg-primary) !important;
    }
    h1, h2, h3, h4 { page-break-after: avoid; break-after: avoid; }
    pre, table, blockquote, .katex-display-wrapper, .callout { page-break-inside: avoid; break-inside: avoid; }
  }
</style>
</head>
<body>
<div class="page-content">
${html}
</div>
</body>
</html>`;
}

function processCalloutsHtml(html) {
  return html.replace(/<blockquote>\s*<p>\s*\[!([a-zA-Z0-9_-]+)\](?:\s+(.*?))?(?:<br\s*\/?>|\n|$)([\s\S]*?)<\/p>\s*([\s\S]*?)<\/blockquote>/gi, (match, typeGroup, titleGroup, pRest, bqRest) => {
    const type = typeGroup.toLowerCase();
    const title = titleGroup ? titleGroup.trim() : (type.charAt(0).toUpperCase() + type.slice(1));
    const content = (pRest + (bqRest || '')).trim();
    const iconSvg = getCalloutIconSvgHtml(type);
    return `
<div class="callout callout-${type}">
  <div class="callout-title">
    <span class="callout-icon">${iconSvg}</span>
    <span class="callout-title-text">${title}</span>
  </div>
  <div class="callout-content">${content}</div>
</div>`;
  });
}

function getCalloutIconSvgHtml(type) {
  switch (type) {
    case 'note':
    case 'info':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
    case 'tip':
    case 'hint':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8.5 14.5A5 5 0 0 1 12 5a5 5 0 0 1 3.5 9.5V17a1 1 0 0 1-1 1h-5a1 1 0 0 1-1-1v-2.5z"/><line x1="9" y1="21" x2="15" y2="21"/></svg>`;
    case 'warning':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>`;
    case 'important':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
    case 'caution':
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><polygon points="7.86 2 16.14 2 22 7.86 22 16.14 16.14 22 7.86 22 2 16.14 2 7.86 7.86 2"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>`;
    default:
      return `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>`;
  }
}

/**
 * ファイルマネージャーへの直接保存
 */
async function savePdfToStorage(pdfBuffer, filename, targetDirectory = 'PICKER') {
  const base64Data = uint8ArrayToBase64(pdfBuffer);

  if (window.AndroidPdf) {
    if (targetDirectory === 'DOWNLOADS') {
      window.AndroidPdf.savePdfToDownloads(filename, base64Data);
    } else if (targetDirectory === 'DOCUMENTS') {
      window.AndroidPdf.savePdfToDocuments(filename, base64Data);
    } else {
      window.AndroidPdf.savePdfWithPicker(filename, base64Data);
    }
    return;
  }

  if (Capacitor.isNativePlatform()) {
    try {
      try {
        const permStatus = await Filesystem.checkPermissions();
        if (permStatus.publicStorage !== 'granted') {
          await Filesystem.requestPermissions();
        }
      } catch (pErr) {}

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
        recursive: true
      });

      console.log('[PDF Save Native] Saved to:', writeResult.uri);
      showToast(`${dirLabel} に ${filename} を保存しました`);
    } catch (err) {
      console.error('[PDF Save Native] Write failed:', err);
      showToast(`保存に失敗しました: ${err.message || '権限エラー'}`);
    }
    return;
  }

  if ('showSaveFilePicker' in window) {
    try {
      const handle = await window.showSaveFilePicker({
        suggestedName: filename,
        types: [{
          description: 'PDF Document',
          accept: { 'application/pdf': ['.pdf'] }
        }]
      });
      const writable = await handle.createWritable();
      await writable.write(pdfBuffer);
      await writable.close();
      showToast('選択した保存先にPDFを保存しました');
      return;
    } catch (err) {
      if (err.name === 'AbortError') return;
    }
  }

  exportPdfWebDownload(pdfBuffer, filename);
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
      directory: Directory.Cache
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
    exportPdfWebDownload(pdfBuffer, filename);
  }
}

/**
 * Webブラウザ用アンカーダウンロード処理
 */
function exportPdfWebDownload(pdfBuffer, filename) {
  const blob = new Blob([pdfBuffer], { type: 'application/pdf' });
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
 * Uint8Array バイナリを Base64 文字列へ高速変換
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
  const encoder = new TextEncoder();
  const buffer = encoder.encode(typstCode);

  await savePdfToStorage(buffer, typFilename, targetDirectory);
  return typstCode;
}

/**
 * PNG 画像エクスポート（html2canvas を同一ドキュメント内 div で使用）
 * iframe/SVG foreignObject を一切使わないため Android WebView でも動作する
 */
export async function exportToImage(filename = 'document', format = 'png', targetDirectory = 'DOCUMENTS') {
  showToast(`${format.toUpperCase()}画像を生成中...`);

  if (format === 'svg') {
    showToast('SVGエクスポートはサポートされていません。PNGをご利用ください。');
    return;
  }

  const markdownText = getFullMarkdownText();
  if (!markdownText || !markdownText.trim()) {
    showToast('エディタにドキュメントを入力してください。');
    return;
  }

  let container = null;
  let styleEl = null;

  try {
    // 1. Markdown → 完全な standalone HTML を生成
    const htmlContent = await buildPrintHtml(markdownText, filename);

    // 2. <style> タグの内容を全て抽出
    const styleMatches = [...htmlContent.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/gi)];
    const allStyles = styleMatches.map(m => m[1]).join('\n');

    // 3. <body> の内容を抽出
    const bodyMatch = htmlContent.match(/<body[^>]*>([\s\S]*?)<\/body>/i);
    const bodyHtml = bodyMatch ? bodyMatch[1] : '';

    // 4. 同一ドキュメント内の隠し div に注入（iframe なし → セキュリティ制限ゼロ）
    styleEl = document.createElement('style');
    styleEl.id = 'png-export-tmp-style';
    styleEl.textContent = allStyles;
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
      'background:' + (getActiveTheme().bgPrimary || '#ffffff'),
      'pointer-events:none',
    ].join(';');
    container.innerHTML = bodyHtml;
    document.body.appendChild(container);

    // 5. DOM レンダリングが安定するまで待機
    await new Promise(r => setTimeout(r, 700));

    // 6. html2canvas で描画（dynamic import）
    const h2cMod = await import('html2canvas');
    const html2canvas = h2cMod.default || h2cMod;

    const theme = getActiveTheme();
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
        // data: URL 画像から crossOrigin 属性を除去（taint を防ぐ）
        clonedDoc.querySelectorAll('img').forEach(img => {
          if (img.src && img.src.startsWith('data:')) {
            img.removeAttribute('crossorigin');
          }
        });
      }
    });

    // 7. クリーンアップ
    try { document.body.removeChild(container); container = null; } catch(_) {}
    try { document.head.removeChild(styleEl); styleEl = null; } catch(_) {}

    // 8. Canvas → PNG バイナリ → 保存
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
    await savePdfToStorage(pngBuffer, cleanFilename, targetDirectory);
    showToast(`PNG画像を保存しました: ${cleanFilename}`);

  } catch (exportErr) {
    try { if (container) document.body.removeChild(container); } catch(_) {}
    try { if (styleEl) document.head.removeChild(styleEl); } catch(_) {}
    console.error('[PNG Export Exception]', exportErr);
    showToast(`画像生成エラー: ${exportErr.message || 'エラー発生'}`);
  }
}
