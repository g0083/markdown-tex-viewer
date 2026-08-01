import katex from 'katex';

/**
 * TeX Syntax Validator backed directly by KaTeX's official parser engine.
 * Completely eliminates false positives for $$ and detects true KaTeX parse errors.
 */
export function validateTexSyntax(markdownText) {
  const errors = [];
  if (!markdownText) return errors;

  // 1. Identify code block ranges to ignore code blocks ```...``` and inline code `...`
  const codeRanges = [];
  const codeBlockRegex = /(```[\s\S]*?```|`[^`\n]+?`)/g;
  let match;
  while ((match = codeBlockRegex.exec(markdownText)) !== null) {
    codeRanges.push({ start: match.index, end: match.index + match[0].length });
  }

  const isInsideCode = (idx) => {
    return codeRanges.some(r => idx >= r.start && idx < r.end);
  };

  // 2. Check for truly unclosed block math $$ by stripping all valid closed $$ ... $$ blocks
  let textWithoutCode = markdownText.replace(/(```[\s\S]*?```|`[^`\n]+?`)/g, '');
  // Strip all valid matched $$ ... $$ blocks
  let textWithoutValidBlocks = textWithoutCode.replace(/\$\$[\s\S]*?\$\$/g, '');

  // If any dangling $$ remains in the unclosed text, report unclosed block math
  if (textWithoutValidBlocks.includes('$$')) {
    const lastOpenIndex = markdownText.indexOf('$$');
    const lineNo = markdownText.substring(0, lastOpenIndex >= 0 ? lastOpenIndex : 0).split('\n').length;
    errors.push({
      type: 'unclosed_block',
      message: `ブロック数式記号 '$$' の閉じ記号が見つかりません (開始行: ${lineNo}行目)`,
      line: lineNo
    });
  }

  // 3. KaTeX Official Parse Validation for extracted math expressions
  const mathRegex = /(\$\$[\s\S]*?\$\$|\$([^\$\n]+?)\$)/g;
  let m;
  while ((m = mathRegex.exec(markdownText)) !== null) {
    if (isInsideCode(m.index)) continue;

    const fullMatch = m[0];
    const isBlockMode = fullMatch.startsWith('$$');
    const expr = isBlockMode ? fullMatch.slice(2, -2).trim() : fullMatch.slice(1, -1).trim();

    if (!expr) continue;

    try {
      // Use KaTeX official parser to validate syntax
      katex.renderToString(expr, {
        displayMode: isBlockMode,
        throwOnError: true,
        strict: 'ignore'
      });
    } catch (kErr) {
      let friendlyMsg = kErr.message || String(kErr);
      friendlyMsg = friendlyMsg.replace(/^KaTeX parse error:\s*/i, '');

      // Translate common KaTeX errors to clear Japanese
      if (friendlyMsg.includes('Expected \'}\'')) {
        friendlyMsg = `閉じカッコ '}' が不足しているか閉じられていません: ${friendlyMsg}`;
      } else if (friendlyMsg.includes('Undefined control sequence')) {
        friendlyMsg = `未定義のTeXコマンドが使用されています: ${friendlyMsg}`;
      } else if (friendlyMsg.includes('Expected \'EOF\'')) {
        friendlyMsg = `数式構文エラー: ${friendlyMsg}`;
      }

      const textBefore = markdownText.substring(0, m.index);
      const lineNo = textBefore.split('\n').length;

      errors.push({
        type: 'katex_parse',
        message: friendlyMsg,
        rawMessage: kErr.message || String(kErr),
        snippet: expr.length > 35 ? expr.substring(0, 35) + '...' : expr,
        fullExpr: expr,
        line: lineNo
      });
    }
  }

  return errors;
}
