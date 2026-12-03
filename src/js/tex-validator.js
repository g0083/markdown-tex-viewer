import katex from 'katex';
import { extractCodeAndMath } from './math-extract.js';

/**
 * TeX Syntax Validator backed directly by KaTeX's official parser engine.
 * Uses extractCodeAndMath to accurately handle code blocks, escaped dollars (\$),
 * block math ($$...$$, \[...\]), inline math ($...$, \(...\)), and unclosed $$.
 */
export function validateTexSyntax(markdownText) {
  const errors = [];
  if (!markdownText) return errors;

  const { mathItems, unclosedBlocks } = extractCodeAndMath(markdownText);

  // 1. Report any unclosed $$ block math with its exact start line
  if (Array.isArray(unclosedBlocks)) {
    for (const block of unclosedBlocks) {
      if (block.delimiter === '$$') {
        errors.push({
          type: 'unclosed_block',
          message: `ブロック数式記号 '$$' の閉じ記号が見つかりません (開始行: ${block.line}行目)`,
          line: block.line,
        });
      }
    }
  }

  // 2. KaTeX Official Parse Validation for all extracted math expressions
  for (const item of mathItems) {
    const expr = (item.content || '').trim();
    if (!expr) continue;

    const isBlockMode = item.type === 'block';

    try {
      katex.renderToString(expr, {
        displayMode: isBlockMode,
        throwOnError: true,
        strict: 'ignore',
      });
    } catch (kErr) {
      let friendlyMsg = kErr.message || String(kErr);
      friendlyMsg = friendlyMsg.replace(/^KaTeX parse error:\s*/i, '');

      // Translate common KaTeX errors to clear Japanese
      if (friendlyMsg.includes("Expected '}'")) {
        friendlyMsg = `閉じカッコ '}' が不足しているか閉じられていません: ${friendlyMsg}`;
      } else if (friendlyMsg.includes('Undefined control sequence')) {
        friendlyMsg = `未定義のTeXコマンドが使用されています: ${friendlyMsg}`;
      } else if (friendlyMsg.includes("Expected 'EOF'")) {
        friendlyMsg = `数式構文エラー: ${friendlyMsg}`;
      }

      errors.push({
        type: 'katex_parse',
        message: friendlyMsg,
        rawMessage: kErr.message || String(kErr),
        snippet: expr.length > 35 ? expr.substring(0, 35) + '...' : expr,
        fullExpr: expr,
        line: item.line,
      });
    }
  }

  return errors;
}
