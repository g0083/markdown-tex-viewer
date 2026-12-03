import { marked } from 'marked';
import katex from 'katex';
import DOMPurify from 'dompurify';
import Prism from 'prismjs';
import mermaid from 'mermaid';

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

import { extractCodeAndMath, escapeHtml } from './math-extract.js';

export { escapeHtml };

let mermaidCounter = 0;

const SAFE_URI_REGEXP = /^(?:(?:https?|mailto|tel):|data:image\/(?:png|jpe?g|gif|webp|bmp|avif);base64,|(?![a-zA-Z][a-zA-Z0-9+.\-]*:))/i;

const DOMPURIFY_CONFIG = {
  ALLOWED_TAGS: [
    'h1', 'h2', 'h3', 'h4', 'h5', 'h6',
    'p', 'br', 'hr', 'blockquote', 'pre', 'code',
    'ul', 'ol', 'li', 'dl', 'dt', 'dd',
    'table', 'thead', 'tbody', 'tfoot', 'tr', 'th', 'td',
    'a', 'strong', 'b', 'em', 'i', 'u', 's', 'del', 'ins',
    'mark', 'small', 'sub', 'sup', 'span', 'div', 'img',
    'details', 'summary', 'kbd', 'abbr', 'cite', 'q',
    'figure', 'figcaption', 'input',
  ],
  ALLOWED_ATTR: [
    'href', 'title', 'alt', 'src', 'width', 'height',
    'class', 'id', 'align', 'colspan', 'rowspan',
    'start', 'type', 'checked', 'disabled', 'open', 'target', 'rel',
  ],
  ALLOW_DATA_ATTR: false,
  ALLOWED_URI_REGEXP: SAFE_URI_REGEXP,
};

const CALLOUT_TITLE_PURIFY_CONFIG = {
  ALLOWED_TAGS: ['strong', 'b', 'em', 'i', 'code', 'del', 's', 'sup', 'sub'],
  ALLOWED_ATTR: [],
  ALLOW_DATA_ATTR: false,
};

const PRISM_LANG_ALIASES = {
  js: 'javascript',
  mjs: 'javascript',
  cjs: 'javascript',
  ts: 'typescript',
  py: 'python',
  sh: 'bash',
  shell: 'bash',
  zsh: 'bash',
  'c++': 'cpp',
  cxx: 'cpp',
  cc: 'cpp',
  h: 'c',
  hpp: 'cpp',
};

/**
 * Auto-quotes unquoted Mermaid edge labels containing parentheses or brackets
 * to prevent Mermaid parser errors.
 * @param {string} code
 * @returns {string}
 */
export function sanitizeMermaidSyntax(code) {
  if (!code) return '';
  return code.replace(/\|([^"\n|]+?)\|/g, (match, label) => {
    if (label.includes('(') || label.includes(')') || label.includes('[') || label.includes(']')) {
      return `|"${label.trim()}"|`;
    }
    return match;
  });
}

/**
 * Returns inline SVG icon markup for Obsidian-style callouts.
 * @param {string} type
 * @returns {string}
 */
export function getCalloutIconSvg(type) {
  switch (type) {
    case 'note':
    case 'info':
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>';
    case 'tip':
    case 'hint':
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M8.5 14.5A5 5 0 1 1 15.5 10c0 1.66-.67 2.34-1.5 3.5-.83 1.16-1 2.5-1 3.5h-2c0-1 0-2.34-1-3.5-.83-1.16-1.5-1.84-1.5-3.5z"/><line x1="9" y1="21" x2="15" y2="21"/></svg>';
    case 'warning':
    case 'caution':
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg>';
    case 'important':
    case 'danger':
    case 'bug':
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="10"/><line x1="15" y1="9" x2="9" y2="15"/><line x1="9" y1="9" x2="15" y2="15"/></svg>';
    default:
      return '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/></svg>';
  }
}

/**
 * Sanitizes raw HTML string using DOMPurify with strict tag/attribute/URI rules.
 * @param {string} rawHtml
 * @returns {string}
 */
export function sanitizeHtml(rawHtml) {
  if (!rawHtml) return '';
  return DOMPurify.sanitize(String(rawHtml), DOMPURIFY_CONFIG);
}

/**
 * Transforms Obsidian-style callout blockquotes in-place within a root container.
 * Restricts matching strictly to `bq.firstElementChild?.tagName === 'P'`.
 * @param {HTMLElement} rootEl
 */
function transformCallouts(rootEl) {
  const blockquotes = Array.from(rootEl.querySelectorAll('blockquote'));
  for (const bq of blockquotes) {
    const firstChild = bq.firstElementChild;
    if (!firstChild || firstChild.tagName !== 'P') continue;

    const trimmedHtml = firstChild.innerHTML.trim();
    const match = /^\[!([a-zA-Z0-9_-]+)\](?:[ \t]+([^\n<]*(?:<(?!br\s*\/?>)[^>]*>[^\n<]*)*))?(?:<br\s*\/?>|\n|$)/i.exec(trimmedHtml);
    if (!match) continue;

    const type = match[1].toLowerCase();
    const rawTitle = match[2] ? match[2].trim() : '';
    const defaultTitle = type.charAt(0).toUpperCase() + type.slice(1);
    const safeTitleHtml = rawTitle
      ? DOMPurify.sanitize(rawTitle, CALLOUT_TITLE_PURIFY_CONFIG)
      : escapeHtml(defaultTitle);

    const cleanedHtml = trimmedHtml.slice(match[0].length).trim();
    firstChild.innerHTML = cleanedHtml;
    if (!cleanedHtml && firstChild.children.length === 0) {
      firstChild.remove();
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
    titleTextSpan.innerHTML = safeTitleHtml;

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
  }
}

/**
 * Highlights code blocks using Prism with language validation and safe fallback,
 * and converts mermaid code blocks to `.mermaid` containers.
 * @param {HTMLElement} rootEl
 */
function processCodeBlocks(rootEl) {
  const codeBlocks = Array.from(rootEl.querySelectorAll('pre code'));
  for (const block of codeBlocks) {
    if (block.classList.contains('language-mermaid')) {
      const pre = block.parentElement;
      if (pre) {
        const mermaidDiv = document.createElement('div');
        mermaidDiv.className = 'mermaid';
        mermaidDiv.textContent = block.textContent || '';
        pre.replaceWith(mermaidDiv);
      }
      continue;
    }

    const langMatch = /\blanguage-([a-zA-Z0-9_+-]+)\b/.exec(block.className || '');
    if (!langMatch) continue;

    const rawLang = langMatch[1].toLowerCase();
    const resolvedLang = PRISM_LANG_ALIASES[rawLang] || rawLang;
    const grammar = Prism.languages[resolvedLang];
    if (!grammar) continue;

    try {
      const codeText = block.textContent || '';
      block.innerHTML = Prism.highlight(codeText, grammar, resolvedLang);
    } catch (e) {
      console.warn('[HTML Pipeline] Prism highlight fallback:', e);
    }
  }
}

/**
 * Renders `.mermaid` nodes inside `rootEl` using Mermaid in strict security mode.
 * Cleans up temporary `#d<id>` elements on error to prevent DOM leaks.
 * @param {HTMLElement} rootEl
 * @param {boolean} isDark
 * @param {() => boolean} isCancelled
 * @returns {Promise<{ hasMermaid: boolean, cancelled: boolean }>}
 */
async function renderMermaidBlocks(rootEl, isDark, isCancelled) {
  const mermaidElements = Array.from(rootEl.querySelectorAll('.mermaid'));
  if (mermaidElements.length === 0) {
    return { hasMermaid: false, cancelled: false };
  }

  mermaid.initialize({
    startOnLoad: false,
    theme: isDark ? 'dark' : 'default',
    securityLevel: 'strict',
    htmlLabels: true,
  });

  for (const el of mermaidElements) {
    if (isCancelled()) {
      return { hasMermaid: true, cancelled: true };
    }

    const rawCode = (el.textContent || '').trim();
    if (!rawCode) continue;

    const sanitized = sanitizeMermaidSyntax(rawCode);
    const id = `mermaid-pipe-${Date.now()}-${++mermaidCounter}`;

    const tempContainer = document.createElement('div');
    tempContainer.style.cssText = 'position:fixed;top:-99999px;left:-99999px;visibility:hidden;pointer-events:none;';
    document.body.appendChild(tempContainer);

    try {
      const renderResult = await mermaid.render(id, sanitized, tempContainer);
      if (isCancelled()) {
        return { hasMermaid: true, cancelled: true };
      }
      const svg = renderResult?.svg || '';
      if (svg) {
        el.innerHTML = svg;
      } else {
        el.innerHTML = '<div class="mermaid-error"><strong>Mermaidダイアグラムの生成に失敗しました</strong></div>';
      }
    } catch (err) {
      console.warn('[HTML Pipeline] Mermaid render error:', err);
      const errMsg = escapeHtml(String(err?.message || err || 'ダイアグラムのレンダリングに失敗しました'));
      el.innerHTML = `<div class="mermaid-error" style="padding:10px; background:rgba(239,68,68,0.1); border:1px solid #ef4444; border-radius:6px; font-size:0.82rem; color:var(--text-primary);"><strong>Mermaidダイアグラム構文エラー:</strong><div style="margin-top:4px; font-family:var(--font-mono, monospace); font-size:0.75rem;">${errMsg}</div></div>`;
    } finally {
      if (tempContainer.parentNode) {
        tempContainer.parentNode.removeChild(tempContainer);
      }
      // Clean up stray Mermaid error elements (#d<id> / #<id>) left on document.body
      const strayD = document.getElementById(`d${id}`);
      if (strayD) strayD.remove();
      const strayEl = document.getElementById(id);
      if (strayEl && !rootEl.contains(strayEl)) strayEl.remove();
    }
  }

  return { hasMermaid: true, cancelled: false };
}

/**
 * Renders Markdown into sanitized HTML with KaTeX math, Obsidian callouts,
 * Prism syntax highlighting, and Mermaid diagrams.
 *
 * @param {string} markdown
 * @param {{ isDark?: boolean, mathBlockFrame?: boolean, isCancelled?: () => boolean }} [options]
 * @returns {Promise<{ html: string, hasMermaid: boolean } | null>}
 */
export async function renderHtmlContent(markdown, options = {}) {
  const {
    isDark = true,
    mathBlockFrame = true,
    isCancelled = () => false,
  } = options;

  if (!markdown || typeof markdown !== 'string') {
    return { html: '', hasMermaid: false };
  }

  if (isCancelled()) return null;

  // 1. Extract code and math, then restore code and \$ for marked
  const { text, mathItems, restoreCode } = extractCodeAndMath(markdown);
  const mdForMarked = restoreCode(text);

  // 2. Parse Markdown to HTML and sanitize with DOMPurify
  const rawHtml = marked.parse(mdForMarked, { gfm: true, breaks: true });
  let html = sanitizeHtml(rawHtml);

  if (isCancelled()) return null;

  // 3. Render KaTeX math and inject via callback replacement (prevents $1/$& corruption)
  const frameClass = mathBlockFrame ? 'is-framed' : 'is-minimal';

  for (const item of mathItems) {
    const isBlock = item.type === 'block';
    let rendered = '';
    try {
      rendered = katex.renderToString(item.content, {
        displayMode: isBlock,
        throwOnError: false,
        strict: 'ignore',
        output: 'htmlAndMathml',
      });
    } catch (e) {
      console.warn('[HTML Pipeline] KaTeX render fallback:', e);
      rendered = `<span class="katex-draft-text">${escapeHtml(item.content)}</span>`;
    }

    if (isBlock) {
      const wrappedBlock = `<div class="katex-display-wrapper ${frameClass}">${rendered}</div>`;
      const pWrappedRegex = new RegExp(`<p>\\s*${item.token}\\s*<\\/p>`, 'g');
      html = html.replace(pWrappedRegex, () => wrappedBlock);
      if (html.includes(item.token)) {
        html = html.replaceAll(item.token, () => wrappedBlock);
      }
    } else {
      html = html.replaceAll(item.token, () => rendered);
    }
  }

  if (isCancelled()) return null;

  // 4. DOM-based post-processing: Callouts, Prism highlighting, Mermaid diagrams
  const wrapper = document.createElement('div');
  wrapper.innerHTML = html;

  // Remove any non-checkbox input elements that might have slipped through
  wrapper.querySelectorAll('input').forEach((inp) => {
    if ((inp.getAttribute('type') || '').toLowerCase() !== 'checkbox') {
      inp.remove();
    } else {
      inp.setAttribute('disabled', '');
    }
  });

  transformCallouts(wrapper);
  processCodeBlocks(wrapper);

  const { hasMermaid, cancelled } = await renderMermaidBlocks(wrapper, isDark, isCancelled);
  if (cancelled || isCancelled()) {
    return null;
  }

  return {
    html: wrapper.innerHTML,
    hasMermaid,
  };
}
