import { lexer } from 'marked';
import { getActiveTheme } from './themes.js';

// Typst数式モード内の全組み込みキーワード・関数一覧
const TYPST_MATH_KEYWORDS = new Set([
  'bold', 'italic', 'mat', 'vec', 'sqrt', 'root', 'binom', 'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'sinh', 'cosh', 'tanh', 'arcsin', 'arccos', 'arctan', 'log', 'ln', 'lg', 'lim', 'min', 'max',
  'det', 'dim', 'exp', 'deg', 'gcd', 'lcm', 'sup', 'inf', 'mod', 'arg', 'gcd', 'abs', 'norm',
  'floor', 'ceil', 'round', 'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta',
  'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau', 'upsilon', 'phi',
  'chi', 'psi', 'omega', 'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon',
  'Phi', 'Psi', 'Omega', 'infinity', 'integral', 'integral.double', 'integral.triple', 'integral.cont',
  'sum', 'product', 'partial', 'nabla', 'dot', 'in', 'sect', 'union', 'nothing', 'delim', 'columns',
  'align', 'bb', 'cal', 'frak', 'mono', 'serif', 'sans', 'cases', 'upright'
]);

/**
 * LaTeX数式表記をTypst数式表記に変換するヘルパー
 * @param {string} tex 
 * @returns {string} typstMath
 */
export function convertTexToTypstMath(tex) {
  if (!tex) return '';

  let typst = tex;

  // 0. 左上付き・左下付き文字 ({^B}\omega, {_A}\vec{x} 等) や {^1} の優先変換
  typst = typst
    .replace(/\{[\^]\s*([a-zA-Z0-9]+|\{[^}]+\})\}/g, '""^($1)')
    .replace(/\{[_]\s*([a-zA-Z0-9]+|\{[^}]+\})\}/g, '""_($1)')
    .replace(/\{[\^]\}/g, '""^()')
    .replace(/\{[_]\}/g, '""_()');

  // 1. 行列・環境変換（改行 \\ の分割より前に優先実行）
  typst = typst
    .replace(/\\begin\{pmatrix\}([\s\S]*?)\\end\{pmatrix\}/g, (_, content) => {
      const rows = content.trim().split(/\\\\|\\cr/).map(r => r.trim().split('&').map(c => c.trim()).join(', ')).join('; ');
      return `mat(${rows})`;
    })
    .replace(/\\begin\{bmatrix\}([\s\S]*?)\\end\{bmatrix\}/g, (_, content) => {
      const rows = content.trim().split(/\\\\|\\cr/).map(r => r.trim().split('&').map(c => c.trim()).join(', ')).join('; ');
      return `mat(delim: "[", ${rows})`;
    })
    .replace(/\\begin\{vmatrix\}([\s\S]*?)\\end\{vmatrix\}/g, (_, content) => {
      const rows = content.trim().split(/\\\\|\\cr/).map(r => r.trim().split('&').map(c => c.trim()).join(', ')).join('; ');
      return `mat(delim: "|", ${rows})`;
    })
    .replace(/\\begin\{aligned\}([\s\S]*?)\\end\{aligned\}/g, '$1')
    .replace(/\\begin\{equation\*?\}([\s\S]*?)\\end\{equation\*?\}/g, '$1');

  // 2. 積分記号の上下限 (\int_{-\infty}^{\infty} -> integral_(-infinity)^(infinity))
  typst = typst
    .replace(/\\int_\{([^}]+)\}\^\{([^}]+)\}/g, 'integral_($1)^($2)')
    .replace(/\\int_([^\s^]+)\^([^\s]+)/g, 'integral_($1)^($2)');

  // 3. 下付き文字付きギリシャ文字 (\mu_0, \varepsilon_0, \sigma_1 等) の優先変換
  typst = typst.replace(/\\(alpha|beta|gamma|delta|epsilon|varepsilon|zeta|eta|theta|iota|kappa|lambda|mu|nu|xi|pi|rho|sigma|tau|upsilon|phi|chi|psi|omega)_([a-zA-Z0-9]+|\{[^}]+\})/g, (_, g, sub) => {
    const normG = (g === 'varepsilon') ? 'epsilon' : g;
    const cleanSub = sub.replace(/^\{|\}$/g, '');
    return ` ${normG}_${cleanSub} `;
  });

  // 4. アクセント記号・装飾記号 (\hat{x}, \tilde{x}, \bar{x}, \vec{x}, \dot{x} 等)
  typst = typst
    .replace(/\\hat\{([^}]+)\}/g, 'hat($1)')
    .replace(/\\hat\s*([a-zA-Z0-9])/g, 'hat($1)')
    .replace(/\\tilde\{([^}]+)\}/g, 'tilde($1)')
    .replace(/\\tilde\s*([a-zA-Z0-9])/g, 'tilde($1)')
    .replace(/\\bar\{([^}]+)\}/g, 'overline($1)')
    .replace(/\\overline\{([^}]+)\}/g, 'overline($1)')
    .replace(/\\bar\s*([a-zA-Z0-9])/g, 'overline($1)')
    .replace(/\\vec\{([^}]+)\}/g, 'vec($1)')
    .replace(/\\vec\s*([a-zA-Z0-9])/g, 'vec($1)')
    .replace(/\\dot\{([^}]+)\}/g, 'dot($1)')
    .replace(/\\ddot\{([^}]+)\}/g, 'dot.double($1)');

  // 5. 左右の自動サイジング括弧 (\left(, \right), \left\{, \right. 等)
  typst = typst
    .replace(/\\left\\\s*\{/g, '\\{')
    .replace(/\\right\\\s*\}/g, '\\}')
    .replace(/\\left\(/g, '(')
    .replace(/\\right\)/g, ')')
    .replace(/\\left\[/g, '[')
    .replace(/\\right\]/g, ']')
    .replace(/\\left\./g, '')
    .replace(/\\right\./g, '')
    .replace(/\\left\\/g, '')
    .replace(/\\right\\/g, '');

  // 6. 一般的なLaTeXコマンドの置換
  typst = typst
    // 書体
    .replace(/\\mathbf\{([^}]+)\}/g, 'bold($1)')
    .replace(/\\mathit\{([^}]+)\}/g, 'italic($1)')
    .replace(/\\mathrm\{([^}]+)\}/g, 'upright("$1")')
    .replace(/\\text\{([^}]+)\}/g, '"$1"')
    .replace(/\\operatorname\{([^}]+)\}/g, '"$1"')
    .replace(/\\math\w+\{([^}]+)\}/g, '$1')
    // 積分
    .replace(/\\iiint\b/g, 'integral.triple')
    .replace(/\\iint\b/g, 'integral.double')
    .replace(/\\oint\b/g, 'integral.cont')
    .replace(/\\int\b/g, 'integral')
    // 分数: \frac{a}{b} -> (a) / (b)
    .replace(/\\frac\s*\{([^}]+)\}\s*\{([^}]+)\}/g, '($1) / ($2)')
    // 二項係数: \binom{a}{b} -> binom(a, b)
    .replace(/\\binom\s*\{([^}]+)\}\s*\{([^}]+)\}/g, 'binom($1, $2)')
    // 平方根: \sqrt{a} -> sqrt(a)
    .replace(/\\sqrt\s*\{([^}]+)\}/g, 'sqrt($1)')
    // 微分・偏微分
    .replace(/\\partial\b/g, 'partial')
    .replace(/\\nabla\b/g, 'nabla')
    // 単独ギリシャ文字
    .replace(/\\alpha\b/g, 'alpha')
    .replace(/\\beta\b/g, 'beta')
    .replace(/\\gamma\b/g, 'gamma')
    .replace(/\\delta\b/g, 'delta')
    .replace(/\\epsilon\b|\\varepsilon\b/g, 'epsilon')
    .replace(/\\zeta\b/g, 'zeta')
    .replace(/\\eta\b/g, 'eta')
    .replace(/\\theta\b/g, 'theta')
    .replace(/\\iota\b/g, 'iota')
    .replace(/\\kappa\b/g, 'kappa')
    .replace(/\\lambda\b/g, 'lambda')
    .replace(/\\mu\b/g, 'mu')
    .replace(/\\nu\b/g, 'nu')
    .replace(/\\xi\b/g, 'xi')
    .replace(/\\pi\b/g, 'pi')
    .replace(/\\rho\b/g, 'rho')
    .replace(/\\sigma\b/g, 'sigma')
    .replace(/\\tau\b/g, 'tau')
    .replace(/\\upsilon\b/g, 'upsilon')
    .replace(/\\phi\b/g, 'phi')
    .replace(/\\chi\b/g, 'chi')
    .replace(/\\psi\b/g, 'psi')
    .replace(/\\omega\b/g, 'omega')
    .replace(/\\Gamma\b/g, 'Gamma')
    .replace(/\\Delta\b/g, 'Delta')
    .replace(/\\Theta\b/g, 'Theta')
    .replace(/\\Lambda\b/g, 'Lambda')
    .replace(/\\Xi\b/g, 'Xi')
    .replace(/\\Pi\b/g, 'Pi')
    .replace(/\\Sigma\b/g, 'Sigma')
    .replace(/\\Upsilon\b/g, 'Upsilon')
    .replace(/\\Phi\b/g, 'Phi')
    .replace(/\\Psi\b/g, 'Psi')
    .replace(/\\Omega\b/g, 'Omega')
    // 演算子・記号
    .replace(/\\infty\b/g, 'infinity')
    .replace(/\\sum\b/g, 'sum')
    .replace(/\\prod\b/g, 'product')
    .replace(/\\lim\b/g, 'lim')
    .replace(/\\to\b|\\rightarrow\b/g, '->')
    .replace(/\\leftarrow\b/g, '<-')
    .replace(/\\implies\b/g, '=>')
    .replace(/\\iff\b/g, '<=>')
    .replace(/\\le\b|\\leq\b/g, '<=')
    .replace(/\\ge\b|\\geq\b/g, '>=')
    .replace(/\\neq\b|\\ne\b/g, '!=')
    .replace(/\\approx\b/g, 'approx')
    .replace(/\\equiv\b/g, 'equiv')
    .replace(/\\cdot\b/g, 'dot')
    .replace(/\\times\b/g, 'times')
    .replace(/\\div\b/g, 'div')
    .replace(/\\pm\b/g, '+-')
    .replace(/\\in\b/g, 'in')
    .replace(/\\notin\b/g, 'not in')
    .replace(/\\subset\b/g, 'subset')
    .replace(/\\supset\b/g, 'supset')
    .replace(/\\cap\b/g, 'sect')
    .replace(/\\cup\b/g, 'union')
    .replace(/\\emptyset\b/g, 'nothing')
    .replace(/\\dots\b|\\cdots\b/g, '...')
    .replace(/\\quad\b/g, ' ')
    .replace(/\\qquad\b/g, '  ');

  // 7. 改行記号 `\\` や `&=` などの整列記号
  typst = typst
    .replace(/\\\\/g, ' \n ')
    .replace(/&=/g, ' = ');

  // 8. 残存する未変換の LaTeX コマンド（例: \foo）の安全除去
  typst = typst.replace(/\\[a-zA-Z]+/g, '');

  // 9. 残存する LaTeX グループ化波括弧 { } を Typst 安全な ( ) に置換 (エスケープ済 \{ や \} は保持)
  typst = typst
    .replace(/(^|[^\\])\{([^}]*)\}/g, '$1($2)');

  // 10. 孤立した ^ や _ (前に文字やグループが無い場合) をガードして unexpected hat エラーを完全解決
  typst = typst
    .replace(/(^|[^a-zA-Z0-9)\]}"'\w])\^/g, '$1""^')
    .replace(/(^|[^a-zA-Z0-9)\]}"'\w])_/g, '$1""_');

  // 7. 数式内の非ASCII日本語マルチバイト文字列 (例: "すべて" や "が左右対称" 等) を自動クォート保護
  typst = typst.replace(/"[^"]*"|([\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]+)/g, (match, jpText) => {
    if (!jpText) return match;
    return `"${jpText}"`;
  });

  // 8. 数字の直後にアルファベットが接合して invalid number suffix (例: 21a21, 2a) になるのを防止
  typst = typst.replace(/([0-9]+)\s*"([a-zA-Z]+[0-9]*)"/g, '$1 $2');

  // 9. クォート内の文字列を保護しながら、クォート外の複数文字アルファベット（例: mc, nt, dx 等）を安全クォート化
  typst = typst.replace(/"[^"]*"|\b([a-zA-Z]{2,})\b/g, (match, word) => {
    if (!word) return match;
    if (TYPST_MATH_KEYWORDS.has(word) || word.startsWith('integral')) {
      return word;
    }
    return `"${word}"`;
  });

  return typst;
}

/**
 * プレースホルダーを含むテキストを分解して、Typst の #text("...") と 数式 $ ... $ に復元
 */
function restoreTextAndMathPlaceholders(text, mathMap, mathBlockFrame = true, theme = {}) {
  if (!text) return '';

  const mathBgColor = theme.mathBgColor || '#1e293b';
  const mathStrokeColor = theme.mathStrokeColor || '#334155';

  const regex = /TYPSTKEYMATHPH([0-9]+)ENDPH/g;
  let match;
  let lastIdx = 0;
  let result = '';

  while ((match = regex.exec(text)) !== null) {
    const plain = text.substring(lastIdx, match.index);
    if (plain) {
      result += `#text(${JSON.stringify(plain)}) `;
    }

    const phIndex = parseInt(match[1], 10);
    const mathItem = mathMap[phIndex];
    if (mathItem) {
      if (mathItem.isBlock) {
        if (mathBlockFrame) {
          result += `\n#align(center, block(fill: rgb("${mathBgColor}"), stroke: 1pt + rgb("${mathStrokeColor}"), inset: 10pt, radius: 6pt, width: 100%)[$ ${mathItem.converted} $])\n`;
        } else {
          result += `\n$ ${mathItem.converted} $\n`;
        }
      } else {
        result += ` $${mathItem.converted}$ `;
      }
    }

    lastIdx = regex.lastIndex;
  }

  const remaining = text.substring(lastIdx);
  if (remaining) {
    result += `#text(${JSON.stringify(remaining)})`;
  }

  return result;
}

/**
 * インライン要素を Typst 構文へ変換
 */
function convertInlineTokens(tokens, mathMap, mathBlockFrame = true, theme = {}) {
  if (!tokens || !tokens.length) return '';

  return tokens.map(token => {
    switch (token.type) {
      case 'text':
        return restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme);
      case 'strong':
        return `*${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme)}*`;
      case 'em':
        return `_${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme)}_`;
      case 'del':
        return `#strike[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme)}]`;
      case 'codespan':
        return `#raw(${JSON.stringify(token.text)})`;
      case 'link':
        return `#link("${token.href}")[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme)}]`;
      case 'image':
        return convertImageTokenToTypst(token.href);
      case 'br':
        return ' \\ ';
      case 'escape':
        return restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme);
      default:
        if (token.tokens) {
          return convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme);
        }
        return restoreTextAndMathPlaceholders(token.text || '', mathMap, mathBlockFrame, theme);
    }
  }).join('');
}

/**
 * 画像トークンを Typst 構文（または image.decode）へ変換
 */
function convertImageTokenToTypst(href) {
  if (!href) return '';

  if (href.startsWith('data:')) {
    const matches = /^data:image\/([a-zA-Z0-9\+\-]+);base64,(.+)$/s.exec(href);
    if (matches) {
      let format = matches[1].toLowerCase();
      const base64Data = matches[2].trim();

      if (format === 'svg+xml' || format === 'svg') {
        try {
          const svgString = typeof atob === 'function' ? atob(base64Data) : Buffer.from(base64Data, 'base64').toString('utf-8');
          return `#align(center, image.decode(${JSON.stringify(svgString)}, format: "svg", width: 80%))\n`;
        } catch (e) {
          console.warn('[mdToTypst] Base64 SVG decode failed:', e);
        }
      }

      if (format === 'jpeg' || format === 'jpg') format = 'jpg';
      else if (format === 'png') format = 'png';
      else if (format === 'gif') format = 'gif';
      else if (format === 'webp') format = 'webp';
      else format = 'png';

      try {
        let byteArray;
        if (typeof atob === 'function') {
          const binaryStr = atob(base64Data);
          const len = binaryStr.length;
          byteArray = new Uint8Array(len);
          for (let i = 0; i < len; i++) {
            byteArray[i] = binaryStr.charCodeAt(i);
          }
        } else {
          byteArray = Uint8Array.from(Buffer.from(base64Data, 'base64'));
        }
        const bytesContent = Array.from(byteArray).join(', ');
        return `#align(center, image.decode(bytes((${bytesContent})), format: "${format}", width: 80%))\n`;
      } catch (err) {
        console.warn('[mdToTypst] Base64 image decode failed:', err);
        return '[画像デコードエラー]';
      }
    }

    if (href.startsWith('data:image/svg+xml,')) {
      const svgContent = decodeURIComponent(href.slice('data:image/svg+xml,'.length));
      return `#align(center, image.decode(${JSON.stringify(svgContent)}, format: "svg", width: 80%))\n`;
    }
  }

  return `#align(center, image("${href}", width: 80%))\n`;
}

/**
 * Callout情報取得
 */
function getCalloutInfo(token) {
  if (!token.tokens || !token.tokens.length) return null;
  const firstTok = token.tokens[0];
  if (firstTok.type !== 'paragraph') return null;
  const rawText = (firstTok.text || '').trim();
  if (!rawText) return null;

  const lines = rawText.split('\n');
  const firstLine = lines[0].trim();
  const match = /^\[!([a-zA-Z0-9_-]+)\](?:\s+(.*))?$/i.exec(firstLine);
  if (!match) return null;

  const type = match[1].toLowerCase();
  const rawTitle = match[2] || '';
  const defaultTitle = type.charAt(0).toUpperCase() + type.slice(1);
  const title = rawTitle ? rawTitle : defaultTitle;

  const remainingFirstParaText = lines.slice(1).join('\n').trim();
  const bodyTokens = token.tokens.slice(1);

  return { type, title, remainingFirstParaText, bodyTokens };
}

function getCalloutColors(type, theme) {
  const isDark = theme.isDark !== undefined ? theme.isDark : true;
  switch (type) {
    case 'note':
    case 'info':
      return {
        border: theme.accentColor || '#3b82f6',
        bg: isDark ? '#1e293b' : '#eff6ff'
      };
    case 'tip':
    case 'hint':
      return {
        border: '#10b981',
        bg: isDark ? '#064e3b22' : '#ecfdf5'
      };
    case 'warning':
    case 'caution':
      return {
        border: '#f59e0b',
        bg: isDark ? '#78350f22' : '#fffbeb'
      };
    case 'important':
    case 'danger':
    case 'bug':
      return {
        border: '#ef4444',
        bg: isDark ? '#7f1d1d22' : '#fef2f2'
      };
    default:
      return {
        border: theme.accentColor || '#6366f1',
        bg: theme.quoteBgColor || (isDark ? '#1e293b' : '#f8fafc')
      };
  }
}

/**
 * Markdownトークン配列からTypstコードを生成する
 */
function renderTokensToTypst(tokens, depth = 0, options = {}, mathMap = []) {
  const theme = options.theme || getActiveTheme();
  const mathBlockFrame = options.mathBlockFrame !== undefined ? options.mathBlockFrame : true;
  const accentColor = theme.accentColor || '#6366f1';
  const mathBgColor = theme.mathBgColor || '#1e293b';
  const mathStrokeColor = theme.mathStrokeColor || '#334155';
  const mermaidSvgMap = options.mermaidSvgMap || null;
  let result = '';

  for (const token of tokens) {
    switch (token.type) {
      case 'space':
        result += '\n';
        break;

      case 'heading': {
        const prefix = '='.repeat(token.depth);
        const headingText = convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme);
        result += `\n${prefix} ${headingText}\n\n`;
        break;
      }

      case 'paragraph': {
        const rawText = token.text || '';
        // プレースホルダー単独でブロック数式の場合
        const singleMathMatch = /^TYPSTKEYMATHPH([0-9]+)ENDPH$/.exec(rawText.trim());
        if (singleMathMatch) {
          const mItem = mathMap[parseInt(singleMathMatch[1], 10)];
          if (mItem) {
            if (mItem.isBlock) {
              if (mathBlockFrame) {
                result += `\n#align(center, block(fill: rgb("${mathBgColor}"), stroke: 1pt + rgb("${mathStrokeColor}"), inset: 10pt, radius: 6pt, width: 100%)[$ ${mItem.converted} $])\n\n`;
              } else {
                result += `\n$ ${mItem.converted} $\n\n`;
              }
            } else {
              result += ` $ ${mItem.converted} $ \n\n`;
            }
            break;
          }
        }

        const pText = convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme);
        result += `${pText}\n\n`;
        break;
      }

      case 'list': {
        for (let i = 0; i < token.items.length; i++) {
          const item = token.items[i];
          const indent = '  '.repeat(depth);
          let itemContent = renderTokensToTypst(item.tokens, depth + 1, options, mathMap).trim();
          
          if (item.task) {
            const checkIcon = item.checked
              ? `#rect(width: 8pt, height: 8pt, fill: rgb("${accentColor}"), radius: 2pt)`
              : `#rect(width: 8pt, height: 8pt, radius: 2pt)`;
            result += `${indent}- ${checkIcon} ${itemContent}\n`;
          } else {
            const marker = token.ordered ? '+' : '-';
            result += `${indent}${marker} ${itemContent}\n`;
          }
        }
        result += '\n';
        break;
      }

      case 'blockquote': {
        const callout = getCalloutInfo(token);
        if (callout) {
          const colors = getCalloutColors(callout.type, theme);
          let bodyParts = [];
          if (callout.remainingFirstParaText) {
            bodyParts.push(restoreTextAndMathPlaceholders(callout.remainingFirstParaText, mathMap, mathBlockFrame, theme));
          }
          if (callout.bodyTokens && callout.bodyTokens.length > 0) {
            bodyParts.push(renderTokensToTypst(callout.bodyTokens, depth, options, mathMap).trim());
          }
          const bodyText = bodyParts.join('\n\n');

          result += `#block(width: 100%, fill: rgb("${colors.bg}"), stroke: (left: 4pt + rgb("${colors.border}")), inset: 10pt, radius: (right: 4pt))[\n  #text(weight: "bold", fill: rgb("${colors.border}"))[${callout.title}]\n  #v(4pt)\n  ${bodyText}\n]\n\n`;
        } else {
          const quoteContent = renderTokensToTypst(token.tokens, depth, options, mathMap).trim();
          result += `#quote(block: true)[\n${quoteContent}\n]\n\n`;
        }
        break;
      }

      case 'code': {
        const lang = token.lang ? token.lang : '';
        const trimmedCode = (token.text || '').trim();

        if (lang === 'mermaid' && mermaidSvgMap && mermaidSvgMap.has(trimmedCode)) {
          // Mermaid SVG を image.decode() で Typst ドキュメントに埋め込み (typst.ts v0.7 / Typst 0.12)
          const svgData = mermaidSvgMap.get(trimmedCode);
          const escapedSvg = JSON.stringify(svgData);
          result += `#align(center, image.decode(${escapedSvg}, format: "svg", width: 90%))\n\n`;
        } else {
          const jsonContent = JSON.stringify(token.text);
          const langParam = lang ? `, lang: "${lang}"` : '';
          result += `#raw(${jsonContent}, block: true${langParam})\n\n`;
        }
        break;
      }

      case 'table': {
        const colCount = token.header.length || 1;
        let tableTypst = `#table(\n  columns: ${colCount},\n`;
        
        // ヘッダー
        for (const h of token.header) {
          tableTypst += `  [*${convertInlineTokens(h.tokens, mathMap, mathBlockFrame, theme)}*],\n`;
        }

        // 行
        for (const row of token.rows) {
          for (const cell of row) {
            tableTypst += `  [${convertInlineTokens(cell.tokens, mathMap, mathBlockFrame, theme)}],\n`;
          }
        }

        tableTypst += `)\n\n`;
        result += tableTypst;
        break;
      }

      case 'hr':
        result += `#line(length: 100%)\n\n`;
        break;

      case 'html':
        break;

      default:
        if (token.tokens) {
          result += convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme);
        } else if (token.text) {
          result += restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme);
        }
        break;
    }
  }

  return result;
}

/**
 * Markdown全体を完全にTypst構文のドキュメントに変換する
 * @param {string} markdown 
 * @param {object} options - { theme: object, mathBlockFrame: boolean, mermaidSvgMap: Map }
 * @returns {string} typstCode
 */
export function mdToTypst(markdown, options = {}) {
  if (!markdown) return '';

  const theme = options.theme || getActiveTheme();
  const mathBlockFrame = options.mathBlockFrame !== undefined ? options.mathBlockFrame : true;

  const bgColor = theme.bgPrimary || '#0f172a';
  const textColor = theme.textPrimary || '#f8fafc';
  const headingColor = theme.headingColor || '#38bdf8';
  const subtextColor = theme.textMuted || '#94a3b8';
  const codeBgColor = theme.codeBgColor || '#1e293b';
  const codeStrokeColor = theme.codeStrokeColor || '#334155';

  // 1. 数式ブロック ($$ ... $$) および インライン数式 ($ ... $) を検出して退避保護
  const mathMap = [];
  const protectedMarkdown = markdown.replace(/\$\$([\s\S]+?)\$\$|\$([^\$\n]+)\$/g, (match, blockMath, inlineMath) => {
    const mathContent = blockMath || inlineMath;
    const isBlock = !!blockMath;
    const converted = convertTexToTypstMath(mathContent.trim());
    
    const idx = mathMap.length;
    mathMap.push({
      original: match,
      converted,
      isBlock
    });

    return `TYPSTKEYMATHPH${idx}ENDPH`;
  });

  const header = `#set page(
  paper: "a4",
  margin: (x: 1.8cm, y: 1.8cm),
  fill: rgb("${bgColor}"),
  footer: [
    #align(center, text(fill: rgb("${subtextColor}"), size: 8pt)[
      #context counter(page).display("1 / 1", both: true)
    ])
  ]
)
#set text(
  font: ("Noto Sans JP", "sans-serif"),
  size: 10pt,
  fill: rgb("${textColor}"),
  lang: "ja"
)
#set par(justify: true, leading: 0.65em)
#show heading: set text(fill: rgb("${headingColor}"))
#show heading.where(level: 1): it => block(
  above: 1.2em,
  below: 0.8em,
  text(weight: "bold", size: 16pt)[#it.body]
)
#show heading.where(level: 2): it => block(
  above: 1.2em,
  below: 0.6em,
  text(weight: "bold", size: 13pt)[#it.body]
)

#show raw.where(block: true): block.with(
  fill: rgb("${codeBgColor}"),
  inset: 10pt,
  radius: 6pt,
  width: 100%,
  stroke: 1pt + rgb("${codeStrokeColor}")
)
#show raw.where(block: false): box.with(
  fill: rgb("${codeBgColor}"),
  inset: (x: 4pt, y: 0pt),
  outset: (y: 3pt),
  radius: 3pt
)

`;

  const tokens = lexer(protectedMarkdown);
  const typstBody = renderTokensToTypst(tokens, 0, { ...options, theme, mathBlockFrame }, mathMap);

  return header + typstBody;
}
