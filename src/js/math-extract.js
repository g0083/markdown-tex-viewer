/**
 * Shared Code & Math Extraction Utility
 * Extracts fenced/inline code, escaped dollar signs, and LaTeX math expressions
 * ($$...$$, \[...\], $...$, \(...\)) in a single linear pass with accurate
 * offsets and 1-indexed line numbers.
 */

let nonceCounter = 0;

/**
 * Escapes HTML special characters (&, <, >, ", ').
 * @param {unknown} str
 * @returns {string}
 */
export function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function generateNonce() {
  nonceCounter = (nonceCounter + 1) >>> 0;
  const rand = Math.random().toString(36).slice(2, 10).toUpperCase();
  return `${rand}${nonceCounter.toString(36).toUpperCase()}`;
}

function countNewlines(str) {
  let count = 0;
  for (let i = 0; i < str.length; i++) {
    if (str.charCodeAt(i) === 10) count++;
  }
  return count;
}

function isEscapedAt(str, index) {
  let backslashes = 0;
  let pos = index - 1;
  while (pos >= 0 && str.charCodeAt(pos) === 92) { // '\\'
    backslashes++;
    pos--;
  }
  return (backslashes & 1) === 1;
}

function isWhitespaceChar(ch) {
  return ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r' || ch === '\f' || ch === '\v';
}

function isAsciiDigit(ch) {
  if (!ch) return false;
  const code = ch.charCodeAt(0);
  return code >= 48 && code <= 57;
}

/**
 * Attempts to match a fenced code block starting at `startIdx` (which must be at line start).
 * Supports 3+ backticks or 3+ tildes with up to 3 leading spaces.
 * @returns {number} End index (exclusive) if matched, otherwise -1.
 */
function matchFencedCodeBlock(src, startIdx) {
  const len = src.length;
  let pos = startIdx;
  let spaces = 0;
  while (pos < len && src[pos] === ' ' && spaces < 3) {
    pos++;
    spaces++;
  }
  if (pos >= len) return -1;

  const fenceChar = src[pos];
  if (fenceChar !== '`' && fenceChar !== '~') return -1;

  let fenceLen = 0;
  while (pos < len && src[pos] === fenceChar) {
    pos++;
    fenceLen++;
  }
  if (fenceLen < 3) return -1;

  // Scan info string to end of opening line
  const infoStart = pos;
  while (pos < len && src[pos] !== '\n') {
    pos++;
  }
  const infoStr = src.slice(infoStart, pos);
  // CommonMark: backtick fence info string cannot contain backticks
  if (fenceChar === '`' && infoStr.includes('`')) {
    return -1;
  }

  // Advance past newline if present
  if (pos < len && src[pos] === '\n') {
    pos++;
  } else {
    return len;
  }

  // Search for closing fence on subsequent lines
  while (pos < len) {
    let linePos = pos;
    let leadSpaces = 0;
    while (linePos < len && src[linePos] === ' ' && leadSpaces < 3) {
      linePos++;
      leadSpaces++;
    }

    let closeLen = 0;
    while (linePos < len && src[linePos] === fenceChar) {
      linePos++;
      closeLen++;
    }

    if (closeLen >= fenceLen) {
      while (linePos < len && (src[linePos] === ' ' || src[linePos] === '\t' || src[linePos] === '\r')) {
        linePos++;
      }
      if (linePos >= len || src[linePos] === '\n') {
        return linePos < len ? linePos + 1 : len;
      }
    }

    // Move to next line
    const nextNl = src.indexOf('\n', pos);
    if (nextNl === -1) {
      return len;
    }
    pos = nextNl + 1;
  }

  // Unclosed fence extends to EOF
  return len;
}

/**
 * Attempts to match an inline code span starting at `startIdx` (pointing at '`').
 * Supports multi-backtick spans (e.g. ``code with `tick` ``).
 * @returns {number} End index (exclusive) if closed, otherwise -1.
 */
function matchInlineCodeSpan(src, startIdx) {
  const len = src.length;
  let tickLen = 0;
  while (startIdx + tickLen < len && src[startIdx + tickLen] === '`') {
    tickLen++;
  }
  if (tickLen === 0) return -1;

  let pos = startIdx + tickLen;
  while (pos < len) {
    if (src[pos] === '`') {
      let run = 0;
      while (pos + run < len && src[pos + run] === '`') {
        run++;
      }
      if (run === tickLen) {
        return pos + run;
      }
      pos += run;
    } else {
      pos++;
    }
  }
  return -1;
}

/**
 * Finds the closing `$$` starting from `fromIdx`, ignoring escaped `\$`.
 * @returns {number} Index of the opening `$` of the closing `$$`, or -1.
 */
function findClosingDoubleDollar(src, fromIdx) {
  const len = src.length;
  let pos = fromIdx;
  while (pos < len - 1) {
    if (src[pos] === '$' && src[pos + 1] === '$' && !isEscapedAt(src, pos)) {
      return pos;
    }
    pos++;
  }
  return -1;
}

/**
 * Finds a closing 2-char backslash sequence (e.g. `\]` or `\)`), ignoring escaped backslashes.
 * @returns {number} Index of the `\` of the closing delimiter, or -1.
 */
function findClosingBackslashDelim(src, fromIdx, secondChar) {
  const len = src.length;
  let pos = fromIdx;
  while (pos < len - 1) {
    if (src[pos] === '\\' && src[pos + 1] === secondChar && !isEscapedAt(src, pos)) {
      return pos;
    }
    pos++;
  }
  return -1;
}

/**
 * Finds the closing `$` for Pandoc/GitHub-style inline math starting at `openIdx`.
 * Rules:
 * - No whitespace immediately after opening `$`
 * - No whitespace immediately before closing `$`
 * - No ASCII digit immediately after closing `$`
 * - Single-line (does not cross `\n`)
 * @returns {number} Index of closing `$`, or -1.
 */
function findClosingInlineDollar(src, openIdx) {
  const len = src.length;
  if (openIdx + 1 >= len) return -1;
  if (isWhitespaceChar(src[openIdx + 1])) return -1;

  let pos = openIdx + 1;
  while (pos < len) {
    const ch = src[pos];
    if (ch === '\n') {
      return -1;
    }
    if (ch === '$' && !isEscapedAt(src, pos)) {
      // Do not treat `$$` as a closing single dollar
      if (src[pos + 1] === '$') {
        return -1;
      }
      const prevCh = src[pos - 1];
      const nextCh = pos + 1 < len ? src[pos + 1] : '';
      if (!isWhitespaceChar(prevCh) && !isAsciiDigit(nextCh) && pos > openIdx + 1) {
        return pos;
      }
      // Unescaped '$' cannot appear inside inline math
      return -1;
    }
    pos++;
  }
  return -1;
}

/**
 * Extracts code blocks/spans, escaped `$`, and LaTeX math expressions into unique nonce tokens.
 *
 * @param {string} markdown
 * @returns {{
 *   text: string,
 *   mathItems: Array<{ id: number, token: string, type: 'block'|'inline', content: string, offset: number, line: number }>,
 *   codeItems: Array<{ id: number, token: string, raw: string, offset: number, line: number }>,
 *   unclosedBlocks: Array<{ delimiter: string, offset: number, line: number }>,
 *   restoreCode: (str: string) => string
 * }}
 */
export function extractCodeAndMath(markdown) {
  if (!markdown || typeof markdown !== 'string') {
    return {
      text: '',
      mathItems: [],
      codeItems: [],
      unclosedBlocks: [],
      restoreCode: (str) => (str === null || str === undefined ? '' : String(str)),
    };
  }

  const nonce = generateNonce();
  const escapedDollarToken = `XESCDOL${nonce}X`;
  const mathItems = [];
  const codeItems = [];
  const unclosedBlocks = [];

  const len = markdown.length;
  let i = 0;
  let line = 1;
  let out = '';

  while (i < len) {
    const atLineStart = i === 0 || markdown.charCodeAt(i - 1) === 10;

    // 1. Fenced code block at line start
    if (atLineStart) {
      const fenceEnd = matchFencedCodeBlock(markdown, i);
      if (fenceEnd !== -1) {
        const raw = markdown.slice(i, fenceEnd);
        const id = codeItems.length;
        const token = `XCODE${nonce}N${id}X`;
        codeItems.push({ id, token, raw, offset: i, line });
        out += token;
        line += countNewlines(raw);
        i = fenceEnd;
        continue;
      }
    }

    const ch = markdown[i];

    // 2. Inline code span
    if (ch === '`') {
      const spanEnd = matchInlineCodeSpan(markdown, i);
      if (spanEnd !== -1) {
        const raw = markdown.slice(i, spanEnd);
        const id = codeItems.length;
        const token = `XCODE${nonce}N${id}X`;
        codeItems.push({ id, token, raw, offset: i, line });
        out += token;
        line += countNewlines(raw);
        i = spanEnd;
        continue;
      }
      // Unclosed backtick run: consume the whole run literally
      let runEnd = i;
      while (runEnd < len && markdown[runEnd] === '`') runEnd++;
      out += markdown.slice(i, runEnd);
      i = runEnd;
      continue;
    }

    // 3. Backslash escapes and \[...\] / \(...\)
    if (ch === '\\' && i + 1 < len) {
      const next = markdown[i + 1];

      // Escaped backslash: keep both so subsequent `$` is not treated as escaped
      if (next === '\\') {
        out += '\\\\';
        i += 2;
        continue;
      }

      // Escaped dollar sign
      if (next === '$') {
        out += escapedDollarToken;
        i += 2;
        continue;
      }

      // Block math \[ ... \]
      if (next === '[') {
        const closeIdx = findClosingBackslashDelim(markdown, i + 2, ']');
        if (closeIdx !== -1) {
          const raw = markdown.slice(i, closeIdx + 2);
          const content = markdown.slice(i + 2, closeIdx).trim();
          const id = mathItems.length;
          const token = `XMATHB${nonce}N${id}X`;
          mathItems.push({ id, token, type: 'block', content, offset: i, line });
          out += token;
          line += countNewlines(raw);
          i = closeIdx + 2;
          continue;
        }
        out += '\\[';
        i += 2;
        continue;
      }

      // Inline math \( ... \)
      if (next === '(') {
        const closeIdx = findClosingBackslashDelim(markdown, i + 2, ')');
        if (closeIdx !== -1) {
          const raw = markdown.slice(i, closeIdx + 2);
          const content = markdown.slice(i + 2, closeIdx).trim();
          if (content) {
            const id = mathItems.length;
            const token = `XMATHI${nonce}N${id}X`;
            mathItems.push({ id, token, type: 'inline', content, offset: i, line });
            out += token;
          } else {
            out += raw;
          }
          line += countNewlines(raw);
          i = closeIdx + 2;
          continue;
        }
        out += '\\(';
        i += 2;
        continue;
      }
    }

    // 4. Block math $$ ... $$
    if (ch === '$' && i + 1 < len && markdown[i + 1] === '$') {
      const closeIdx = findClosingDoubleDollar(markdown, i + 2);
      if (closeIdx !== -1) {
        const raw = markdown.slice(i, closeIdx + 2);
        const content = markdown.slice(i + 2, closeIdx).trim();
        const id = mathItems.length;
        const token = `XMATHB${nonce}N${id}X`;
        mathItems.push({ id, token, type: 'block', content, offset: i, line });
        out += token;
        line += countNewlines(raw);
        i = closeIdx + 2;
        continue;
      }
      // Unclosed $$: record accurate start line and leave literal $$ in text
      unclosedBlocks.push({ delimiter: '$$', offset: i, line });
      out += '$$';
      i += 2;
      continue;
    }

    // 5. Inline math $ ... $ (Pandoc / GitHub rules)
    if (ch === '$') {
      const closeIdx = findClosingInlineDollar(markdown, i);
      if (closeIdx !== -1) {
        const content = markdown.slice(i + 1, closeIdx).trim();
        if (content) {
          const id = mathItems.length;
          const token = `XMATHI${nonce}N${id}X`;
          mathItems.push({ id, token, type: 'inline', content, offset: i, line });
          out += token;
          i = closeIdx + 1;
          continue;
        }
      }
      out += '$';
      i += 1;
      continue;
    }

    // 6. Regular character
    out += ch;
    if (ch === '\n') {
      line++;
    }
    i++;
  }

  /**
   * Restores extracted code tokens and escaped `\$` placeholders back to original source.
   * Uses callback replacement to prevent `$&` / `$1` corruption.
   * @param {string} str
   * @returns {string}
   */
  const restoreCode = (str) => {
    if (str === null || str === undefined) return '';
    let result = String(str);
    for (let idx = 0; idx < codeItems.length; idx++) {
      const item = codeItems[idx];
      if (result.includes(item.token)) {
        result = result.replaceAll(item.token, () => item.raw);
      }
    }
    if (result.includes(escapedDollarToken)) {
      result = result.replaceAll(escapedDollarToken, () => '\\$');
    }
    return result;
  };

  return {
    text: out,
    mathItems,
    codeItems,
    unclosedBlocks,
    restoreCode,
  };
}
