import { lexer, Lexer } from 'marked';
import { getActiveTheme } from './themes.js';
import { extractCodeAndMath } from './math-extract.js';

// Typst 数式モード内の組み込みキーワード・関数・ドット修飾子一覧
export const TYPST_MATH_KEYWORDS = new Set([
  // Formatting & styles
  'bold', 'italic', 'upright', 'bb', 'cal', 'frak', 'mono', 'serif', 'sans',
  // Structures & delimiters
  'mat', 'vec', 'cases', 'delim', 'columns', 'align', 'none', 'limits', 'op',
  'sqrt', 'root', 'binom', 'abs', 'norm', 'floor', 'ceil', 'round',
  'cancel', 'underbrace', 'overbrace',
  // Accents & decorations
  'hat', 'tilde', 'overline', 'underline', 'arrow', 'dot', 'double', 'triple',
  'acute', 'grave', 'breve', 'caron',
  // Standard math functions
  'sin', 'cos', 'tan', 'cot', 'sec', 'csc',
  'sinh', 'cosh', 'tanh', 'coth',
  'arcsin', 'arccos', 'arctan',
  'log', 'ln', 'lg', 'exp',
  'lim', 'limsup', 'liminf',
  'max', 'min', 'sup', 'inf',
  'det', 'gcd', 'lcm', 'mod', 'arg', 'deg', 'dim', 'ker', 'hom', 'Pr',
  // Greek letters
  'alpha', 'beta', 'gamma', 'delta', 'epsilon', 'zeta', 'eta', 'theta',
  'iota', 'kappa', 'lambda', 'mu', 'nu', 'xi', 'pi', 'rho', 'sigma', 'tau',
  'upsilon', 'phi', 'chi', 'psi', 'omega',
  'Gamma', 'Delta', 'Theta', 'Lambda', 'Xi', 'Pi', 'Sigma', 'Upsilon',
  'Phi', 'Psi', 'Omega',
  // Calculus & big operators
  'infinity', 'integral', 'cont', 'sum', 'product', 'partial', 'nabla',
  // Operators, relations & logic
  'times', 'approx', 'equiv', 'div', 'prop', 'ast', 'star', 'compose', 'bullet',
  'subset', 'supset', 'subseteq', 'supseteq', 'in', 'not', 'sect', 'union', 'nothing', 'without',
  'forall', 'exists', 'and', 'or', 'dots',
  'perp', 'parallel', 'angle', 'triangle', 'ell', 'planck', 'reduce',
  'Re', 'Im', 'aleph', 'top', 'bot', 'dagger',
  // Spacing
  'thin', 'med', 'thick', 'quad', 'wide', 'space',
  // Dotted sub-identifiers used in Typst symbols
  'eq', 'alt', 'op', 'big', 'circle', 'plus', 'co', 'rev', 'down'
]);

// 単独 LaTeX コマンド -> Typst 数式表現マッピング
const LATEX_SYMBOL_MAP = {
  // Integrals
  iiint: 'integral.triple',
  iint: 'integral.double',
  oint: 'integral.cont',
  int: 'integral',

  // Big operators
  sum: 'sum',
  prod: 'product',
  coprod: 'product.co',
  bigcup: 'union.big',
  bigcap: 'sect.big',
  bigoplus: 'plus.circle.big',
  bigotimes: 'times.circle.big',

  // Calculus
  partial: 'partial',
  nabla: 'nabla',
  infty: 'infinity',

  // Greek lowercase
  alpha: 'alpha',
  beta: 'beta',
  gamma: 'gamma',
  delta: 'delta',
  epsilon: 'epsilon',
  varepsilon: 'epsilon',
  zeta: 'zeta',
  eta: 'eta',
  theta: 'theta',
  vartheta: 'theta.alt',
  iota: 'iota',
  kappa: 'kappa',
  lambda: 'lambda',
  mu: 'mu',
  nu: 'nu',
  xi: 'xi',
  pi: 'pi',
  varpi: 'pi.alt',
  rho: 'rho',
  varrho: 'rho.alt',
  sigma: 'sigma',
  varsigma: 'sigma.alt',
  tau: 'tau',
  upsilon: 'upsilon',
  phi: 'phi',
  varphi: 'phi.alt',
  chi: 'chi',
  psi: 'psi',
  omega: 'omega',

  // Greek uppercase
  Gamma: 'Gamma',
  Delta: 'Delta',
  Theta: 'Theta',
  Lambda: 'Lambda',
  Xi: 'Xi',
  Pi: 'Pi',
  Sigma: 'Sigma',
  Upsilon: 'Upsilon',
  Phi: 'Phi',
  Psi: 'Psi',
  Omega: 'Omega',

  // Standard functions
  sin: 'sin',
  cos: 'cos',
  tan: 'tan',
  cot: 'cot',
  sec: 'sec',
  csc: 'csc',
  sinh: 'sinh',
  cosh: 'cosh',
  tanh: 'tanh',
  coth: 'coth',
  arcsin: 'arcsin',
  arccos: 'arccos',
  arctan: 'arctan',
  log: 'log',
  ln: 'ln',
  lg: 'lg',
  exp: 'exp',
  lim: 'lim',
  limsup: 'limsup',
  liminf: 'liminf',
  max: 'max',
  min: 'min',
  sup: 'sup',
  inf: 'inf',
  det: 'det',
  gcd: 'gcd',
  lcm: 'lcm',
  arg: 'arg',
  deg: 'deg',
  dim: 'dim',
  ker: 'ker',
  hom: 'hom',
  Pr: 'Pr',
  mod: 'mod',

  // Arrows
  to: '->',
  rightarrow: '->',
  leftarrow: '<-',
  leftrightarrow: '<->',
  Rightarrow: '=>',
  implies: '=>',
  Leftarrow: '<=',
  Leftrightarrow: '<=>',
  iff: '<=>',
  mapsto: '|->',
  uparrow: 'arrow.t',
  downarrow: 'arrow.b',

  // Relations
  le: '<=',
  leq: '<=',
  ge: '>=',
  geq: '>=',
  neq: '!=',
  ne: '!=',
  ll: '<<',
  gg: '>>',
  approx: 'approx',
  equiv: 'equiv',
  sim: 'tilde.op',
  simeq: 'tilde.eq',
  cong: 'tilde.equiv',
  propto: 'prop',

  // Binary operators
  cdot: 'dot',
  times: 'times',
  div: 'div',
  pm: '+-',
  mp: '-+',
  ast: 'ast',
  star: 'star',
  circ: 'compose',
  bullet: 'bullet',
  oplus: 'plus.circle',
  otimes: 'times.circle',

  // Set & logic
  in: 'in',
  notin: 'in.not',
  ni: 'in.rev',
  subset: 'subset',
  supset: 'supset',
  subseteq: 'subset.eq',
  supseteq: 'supset.eq',
  cap: 'sect',
  cup: 'union',
  setminus: 'without',
  emptyset: 'nothing',
  varnothing: 'nothing',
  forall: 'forall',
  exists: 'exists',
  neg: 'not',
  lnot: 'not',
  land: 'and',
  wedge: 'and',
  lor: 'or',
  vee: 'or',

  // Dots
  dots: 'dots',
  ldots: 'dots',
  cdots: 'dots.c',
  vdots: 'dots.v',
  ddots: 'dots.down',

  // Spacing
  quad: 'quad',
  qquad: 'wide',
  enspace: 'thin',
  thinspace: 'thin',
  medspace: 'med',
  thickspace: 'thick',

  // Misc symbols
  perp: 'perp',
  parallel: 'parallel',
  angle: 'angle',
  triangle: 'triangle',
  ell: 'ell',
  hbar: 'planck.reduce',
  Re: 'Re',
  Im: 'Im',
  aleph: 'aleph',
  top: 'top',
  bot: 'bot',
  dagger: 'dagger',
  prime: "'",
  langle: 'angle.l',
  rangle: 'angle.r',
  lfloor: 'floor.l',
  rfloor: 'floor.r',
  lceil: 'ceil.l',
  rceil: 'ceil.r',
  mid: '|',
  vert: '|',
  Vert: '||'
};

// 括弧サイズ修飾コマンド（除去対象）
const SIZING_COMMANDS = new Set([
  'big', 'Big', 'bigg', 'Bigg',
  'bigl', 'bigr', 'Bigl', 'Bigr', 'biggl', 'biggr', 'Biggl', 'Biggr',
  'bigm', 'Bigm', 'biggm', 'Biggm',
  'displaystyle', 'textstyle', 'scriptstyle', 'scriptscriptstyle',
  'limits', 'nolimits'
]);

/**
 * 空白をスキップして次の文字位置を返す
 */
function skipSpaces(str, idx) {
  let i = idx;
  while (i < str.length && (str[i] === ' ' || str[i] === '\t' || str[i] === '\n' || str[i] === '\r')) {
    i++;
  }
  return i;
}

/**
 * 括弧の深さを数えながら `{...}` グループまたは単一トークン引数を読み取る
 */
function readLatexArg(str, startIdx) {
  let i = skipSpaces(str, startIdx);
  if (i >= str.length) return { content: '', endIndex: i, wasBraced: false };

  if (str[i] === '{') {
    let depth = 1;
    let pos = i + 1;
    while (pos < str.length && depth > 0) {
      if (str[pos] === '\\' && pos + 1 < str.length) {
        pos += 2;
        continue;
      }
      if (str[pos] === '{') depth++;
      else if (str[pos] === '}') depth--;
      pos++;
    }
    const content = depth === 0 ? str.slice(i + 1, pos - 1) : str.slice(i + 1);
    return { content, endIndex: pos, wasBraced: true };
  }

  // 単一トークン引数（例: \hat x, \frac 1 2, \vec \alpha）
  if (str[i] === '\\' && i + 1 < str.length) {
    let pos = i + 1;
    if (/[a-zA-Z]/.test(str[pos])) {
      while (pos < str.length && /[a-zA-Z]/.test(str[pos])) pos++;
    } else {
      pos++;
    }
    return { content: str.slice(i, pos), endIndex: pos, wasBraced: false };
  }

  return { content: str[i], endIndex: i + 1, wasBraced: false };
}

/**
 * オプション引数 `[...]` を読み取る
 */
function readOptionalBracket(str, startIdx) {
  let i = skipSpaces(str, startIdx);
  if (i >= str.length || str[i] !== '[') return null;

  let depth = 1;
  let pos = i + 1;
  while (pos < str.length && depth > 0) {
    if (str[pos] === '\\' && pos + 1 < str.length) {
      pos += 2;
      continue;
    }
    if (str[pos] === '[') depth++;
    else if (str[pos] === ']') depth--;
    pos++;
  }
  const content = depth === 0 ? str.slice(i + 1, pos - 1) : str.slice(i + 1);
  return { content, endIndex: pos };
}

/**
 * 対応する `\end{envName}` を入れ子深度を数えて探す
 */
function findMatchingEndEnv(str, startIdx, envName) {
  let depth = 1;
  let pos = startIdx;
  const beginTag = `\\begin{${envName}}`;
  const endTag = `\\end{${envName}}`;

  while (pos < str.length) {
    const nextBegin = str.indexOf(beginTag, pos);
    const nextEnd = str.indexOf(endTag, pos);
    if (nextEnd === -1) return -1;
    if (nextBegin !== -1 && nextBegin < nextEnd) {
      depth++;
      pos = nextBegin + beginTag.length;
    } else {
      depth--;
      if (depth === 0) return nextEnd;
      pos = nextEnd + endTag.length;
    }
  }
  return -1;
}

/**
 * トップレベル（括弧・環境深度 0）で行区切り `\\` または `\cr` で分割する
 */
function splitMatrixRows(content) {
  const rows = [];
  let current = '';
  let braceDepth = 0;
  let envDepth = 0;
  let i = 0;

  while (i < content.length) {
    if (content.startsWith('\\begin{', i)) {
      envDepth++;
      current += '\\begin{';
      i += 7;
      continue;
    }
    if (content.startsWith('\\end{', i)) {
      envDepth = Math.max(0, envDepth - 1);
      current += '\\end{';
      i += 5;
      continue;
    }
    if (braceDepth === 0 && envDepth === 0) {
      if (content[i] === '\\' && content[i + 1] === '\\') {
        rows.push(current);
        current = '';
        i += 2;
        // オプションの行間指定 \\[4pt] をスキップ
        const opt = readOptionalBracket(content, i);
        if (opt) i = opt.endIndex;
        continue;
      }
      if (content.startsWith('\\cr', i) && !/[a-zA-Z]/.test(content[i + 3] || '')) {
        rows.push(current);
        current = '';
        i += 3;
        continue;
      }
    }
    if (content[i] === '\\' && i + 1 < content.length) {
      current += content.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (content[i] === '{') braceDepth++;
    else if (content[i] === '}') braceDepth = Math.max(0, braceDepth - 1);
    current += content[i];
    i++;
  }
  if (current.trim().length > 0 || rows.length === 0) {
    rows.push(current);
  }
  return rows;
}

/**
 * トップレベルで列区切り `&` で分割する
 */
function splitMatrixCols(row) {
  const cols = [];
  let current = '';
  let braceDepth = 0;
  let envDepth = 0;
  let i = 0;

  while (i < row.length) {
    if (row.startsWith('\\begin{', i)) {
      envDepth++;
      current += '\\begin{';
      i += 7;
      continue;
    }
    if (row.startsWith('\\end{', i)) {
      envDepth = Math.max(0, envDepth - 1);
      current += '\\end{';
      i += 5;
      continue;
    }
    if (row[i] === '\\' && i + 1 < row.length) {
      current += row.slice(i, i + 2);
      i += 2;
      continue;
    }
    if (row[i] === '{') braceDepth++;
    else if (row[i] === '}') braceDepth = Math.max(0, braceDepth - 1);
    if (row[i] === '&' && braceDepth === 0 && envDepth === 0) {
      cols.push(current);
      current = '';
      i++;
      continue;
    }
    current += row[i];
    i++;
  }
  cols.push(current);
  return cols;
}

/**
 * トークンベース・括弧深度対応の再帰的 LaTeX -> Typst 変換コア
 */
function parseLatexToTypstCore(tex) {
  let out = '';
  let i = 0;
  const len = tex.length;

  const appendToken = (token) => {
    if (!token) return;
    if (
      out.length > 0 &&
      /[a-zA-Z0-9]$/.test(out) &&
      /^[a-zA-Z]/.test(token)
    ) {
      out += ' ';
    }
    out += token;
  };

  while (i < len) {
    const ch = tex[i];

    // 1. グループ `{...}`
    if (ch === '{') {
      const grp = readLatexArg(tex, i);
      const inner = grp.content;
      const trimmed = inner.trim();

      // 左上付き・左下付き文字 ({^B}\omega, {_A}\vec{x}, {^1} 等)
      if (trimmed.startsWith('^') || trimmed.startsWith('_')) {
        const scriptOp = trimmed[0];
        const rest = trimmed.slice(1).trim();
        const convertedRest = rest ? parseLatexToTypstCore(rest) : '';
        out += `""${scriptOp}(${convertedRest})`;
      } else {
        const convertedInner = parseLatexToTypstCore(inner);
        out += `(${convertedInner})`;
      }
      i = grp.endIndex;
      continue;
    }

    // 2. 上付き `^` / 下付き `_`
    if (ch === '^' || ch === '_') {
      const nextNonSpace = skipSpaces(tex, i + 1);
      if (nextNonSpace < len && tex[nextNonSpace] === '{') {
        const grp = readLatexArg(tex, nextNonSpace);
        const convertedInner = parseLatexToTypstCore(grp.content);
        out += `${ch}(${convertedInner})`;
        i = grp.endIndex;
        continue;
      }
      if (nextNonSpace < len && tex[nextNonSpace] === '\\') {
        const arg = readLatexArg(tex, nextNonSpace);
        const convertedInner = parseLatexToTypstCore(arg.content);
        out += `${ch}(${convertedInner})`;
        i = arg.endIndex;
        continue;
      }
      out += ch;
      i++;
      continue;
    }

    // 3. バックスラッシュコマンド・エスケープ
    if (ch === '\\') {
      if (i + 1 >= len) {
        i++;
        continue;
      }
      const next = tex[i + 1];

      // 改行 `\\` (オプションの `[4pt]` 等も吸収)
      if (next === '\\') {
        i += 2;
        const opt = readOptionalBracket(tex, i);
        if (opt) i = opt.endIndex;
        out += ' \\ ';
        continue;
      }

      // スペーシング記号
      if (next === ',') {
        appendToken('thin');
        out += ' ';
        i += 2;
        continue;
      }
      if (next === ':' || next === '>') {
        appendToken('med');
        out += ' ';
        i += 2;
        continue;
      }
      if (next === ';') {
        appendToken('thick');
        out += ' ';
        i += 2;
        continue;
      }
      if (next === '!') {
        out += ' ';
        i += 2;
        continue;
      }
      if (next === ' ') {
        out += ' ';
        i += 2;
        continue;
      }

      // エスケープ記号
      if (next === '{' || next === '}') {
        out += `\\${next}`;
        i += 2;
        continue;
      }
      if (next === '|') {
        out += '||';
        i += 2;
        continue;
      }
      if (next === '%' || next === '#' || next === '&' || next === '_' || next === '$') {
        out += `\\${next}`;
        i += 2;
        continue;
      }

      // アルファベットコマンド名を読み取る
      if (/[a-zA-Z]/.test(next)) {
        let cmdEnd = i + 1;
        while (cmdEnd < len && /[a-zA-Z]/.test(tex[cmdEnd])) {
          cmdEnd++;
        }
        const cmd = tex.slice(i + 1, cmdEnd);
        i = cmdEnd;

        // 環境 \begin{...} ... \end{...}
        if (cmd === 'begin') {
          const envArg = readLatexArg(tex, i);
          const envName = envArg.content.trim();
          const endPos = findMatchingEndEnv(tex, envArg.endIndex, envName);
          if (endPos !== -1) {
            const envBody = tex.slice(envArg.endIndex, endPos);
            i = endPos + `\\end{${envName}}`.length;

            if (
              envName === 'pmatrix' ||
              envName === 'bmatrix' ||
              envName === 'vmatrix' ||
              envName === 'Bmatrix' ||
              envName === 'Vmatrix' ||
              envName === 'matrix'
            ) {
              const rows = splitMatrixRows(envBody.trim())
                .filter(r => r.trim().length > 0)
                .map(r =>
                  splitMatrixCols(r)
                    .map(c => parseLatexToTypstCore(c.trim()).trim())
                    .join(', ')
                )
                .join('; ');

              if (envName === 'pmatrix') {
                appendToken(`mat(${rows})`);
              } else if (envName === 'bmatrix') {
                appendToken(`mat(delim: "[", ${rows})`);
              } else if (envName === 'vmatrix') {
                appendToken(`mat(delim: "|", ${rows})`);
              } else if (envName === 'Bmatrix') {
                appendToken(`mat(delim: "{", ${rows})`);
              } else if (envName === 'Vmatrix') {
                appendToken(`mat(delim: "||", ${rows})`);
              } else {
                appendToken(`mat(delim: #none, ${rows})`);
              }
            } else if (envName === 'cases') {
              const rows = splitMatrixRows(envBody.trim())
                .filter(r => r.trim().length > 0)
                .map(r => {
                  const cols = splitMatrixCols(r).map(c => parseLatexToTypstCore(c.trim()).trim());
                  return cols.join(' & ');
                })
                .join(', ');
              appendToken(`cases(${rows})`);
            } else {
              // aligned, align, align*, equation, equation*, gather, gather*, split 等
              const convertedBody = parseLatexToTypstCore(envBody.trim());
              appendToken(convertedBody);
            }
            continue;
          }
          i = envArg.endIndex;
          continue;
        }

        // \left / \right 自動サイジング括弧
        if (cmd === 'left' || cmd === 'right') {
          const delimPos = skipSpaces(tex, i);
          if (delimPos < len) {
            const dCh = tex[delimPos];
            if (dCh === '.') {
              i = delimPos + 1;
              continue;
            }
            if (dCh === '(' || dCh === ')' || dCh === '[' || dCh === ']' || dCh === '|') {
              out += dCh;
              i = delimPos + 1;
              continue;
            }
            if (dCh === '\\' && delimPos + 1 < len) {
              const dNext = tex[delimPos + 1];
              if (dNext === '{' || dNext === '}') {
                out += `\\${dNext}`;
                i = delimPos + 2;
                continue;
              }
              if (dNext === '|') {
                out += '||';
                i = delimPos + 2;
                continue;
              }
              if (/[a-zA-Z]/.test(dNext)) {
                let dEnd = delimPos + 1;
                while (dEnd < len && /[a-zA-Z]/.test(tex[dEnd])) dEnd++;
                const dCmd = tex.slice(delimPos + 1, dEnd);
                if (LATEX_SYMBOL_MAP[dCmd]) {
                  appendToken(LATEX_SYMBOL_MAP[dCmd]);
                }
                i = dEnd;
                continue;
              }
            }
          }
          continue;
        }

        // サイジング修飾子はスキップ
        if (SIZING_COMMANDS.has(cmd)) {
          continue;
        }

        // 分数: \frac{a}{b}, \dfrac{a}{b}, \tfrac{a}{b}, \cfrac{a}{b}
        if (cmd === 'frac' || cmd === 'dfrac' || cmd === 'tfrac' || cmd === 'cfrac') {
          const num = readLatexArg(tex, i);
          const den = readLatexArg(tex, num.endIndex);
          i = den.endIndex;
          const convNum = parseLatexToTypstCore(num.content).trim();
          const convDen = parseLatexToTypstCore(den.content).trim();
          out += `(${convNum}) / (${convDen})`;
          continue;
        }

        // 二項係数: \binom{n}{k}
        if (cmd === 'binom' || cmd === 'dbinom' || cmd === 'tbinom') {
          const a = readLatexArg(tex, i);
          const b = readLatexArg(tex, a.endIndex);
          i = b.endIndex;
          const convA = parseLatexToTypstCore(a.content).trim();
          const convB = parseLatexToTypstCore(b.content).trim();
          appendToken(`binom(${convA}, ${convB})`);
          continue;
        }

        // 平方根・n乗根: \sqrt[n]{x} -> root(n, x), \sqrt{x} -> sqrt(x)
        if (cmd === 'sqrt') {
          const opt = readOptionalBracket(tex, i);
          const bodyArg = readLatexArg(tex, opt ? opt.endIndex : i);
          i = bodyArg.endIndex;
          const convBody = parseLatexToTypstCore(bodyArg.content).trim();
          if (opt) {
            const convN = parseLatexToTypstCore(opt.content).trim();
            appendToken(`root(${convN}, ${convBody})`);
          } else {
            appendToken(`sqrt(${convBody})`);
          }
          continue;
        }

        // 上下添え字配置: \overset, \underset
        if (cmd === 'overset' || cmd === 'underset') {
          const scriptArg = readLatexArg(tex, i);
          const baseArg = readLatexArg(tex, scriptArg.endIndex);
          i = baseArg.endIndex;
          const convScript = parseLatexToTypstCore(scriptArg.content).trim();
          const convBase = parseLatexToTypstCore(baseArg.content).trim();
          const opChar = cmd === 'overset' ? '^' : '_';
          appendToken(`limits(${convBase})${opChar}(${convScript})`);
          continue;
        }

        // テキスト系コマンド
        if (cmd === 'text' || cmd === 'textrm' || cmd === 'mbox' || cmd === 'operatorname') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          if (cmd === 'operatorname') {
            appendToken(`op(${JSON.stringify(arg.content)})`);
          } else {
            appendToken(JSON.stringify(arg.content));
          }
          continue;
        }
        if (cmd === 'textbf') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`bold(${JSON.stringify(arg.content)})`);
          continue;
        }
        if (cmd === 'textit') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`italic(${JSON.stringify(arg.content)})`);
          continue;
        }

        // 書体コマンド
        if (cmd === 'mathbf' || cmd === 'boldsymbol' || cmd === 'bm') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`bold(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathit') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`italic(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathrm') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          if (/^[a-zA-Z0-9\s.,+-]+$/.test(arg.content) && !/[\\^_]/.test(arg.content)) {
            appendToken(`upright(${JSON.stringify(arg.content)})`);
          } else {
            appendToken(`upright(${parseLatexToTypstCore(arg.content).trim()})`);
          }
          continue;
        }
        if (cmd === 'mathbb') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`bb(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathcal') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`cal(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathfrak') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`frak(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathsf') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`sans(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'mathtt') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`mono(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }

        // アクセント・装飾コマンド
        if (cmd === 'hat' || cmd === 'widehat') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`hat(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'tilde' || cmd === 'widetilde') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`tilde(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'bar' || cmd === 'overline') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`overline(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'underline') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`underline(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'vec' || cmd === 'overrightarrow') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`arrow(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'dot') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`dot(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'ddot') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`dot.double(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'acute' || cmd === 'grave' || cmd === 'breve' || cmd === 'cancel' || cmd === 'underbrace' || cmd === 'overbrace') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`${cmd}(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }
        if (cmd === 'check') {
          const arg = readLatexArg(tex, i);
          i = arg.endIndex;
          appendToken(`caron(${parseLatexToTypstCore(arg.content).trim()})`);
          continue;
        }

        // 既知シンボル・関数マップ
        if (Object.prototype.hasOwnProperty.call(LATEX_SYMBOL_MAP, cmd)) {
          appendToken(LATEX_SYMBOL_MAP[cmd]);
          continue;
        }

        // Typst 組み込みキーワードとして有効なコマンド
        if (TYPST_MATH_KEYWORDS.has(cmd)) {
          appendToken(cmd);
          continue;
        }

        // 未知の LaTeX コマンドは削除せず安全に文字列リテラルとして保持
        appendToken(JSON.stringify(cmd));
        continue;
      }

      // その他のバックスラッシュ + 非英字記号
      out += next;
      i += 2;
      continue;
    }

    // 4. 通常文字（&= 等の整列記号も含めそのまま保持）
    out += ch;
    i++;
  }

  return out;
}

/**
 * LaTeX 数式表記を Typst 数式表記に変換するヘルパー
 * @param {string} tex
 * @returns {string} typstMath
 */
export function convertTexToTypstMath(tex) {
  if (!tex) return '';

  let typst = parseLatexToTypstCore(tex);

  // 1. 孤立した ^ や _ (前に文字やグループが無い場合) をガードして unexpected hat エラーを防止
  typst = typst
    .replace(/(^|[^a-zA-Z0-9)\]}"'\w])\^/g, '$1""^')
    .replace(/(^|[^a-zA-Z0-9)\]}"'\w])_/g, '$1""_');

  // 2. 数式内の非ASCII日本語マルチバイト文字列を自動クォート保護
  typst = typst.replace(/"(?:\\.|[^"\\])*"|([\u3040-\u30ff\u3400-\u4dbf\u4e00-\u9fff\uff00-\uffef]+)/g, (match, jpText) => {
    if (!jpText) return match;
    return `"${jpText}"`;
  });

  // 3. クォート内およびドット記法（例: integral.double, dots.c, dot.double, subset.eq）を保護しつつ
  //    未知の複数文字アルファベット（例: mc, nt, dx 等）を安全クォート化
  typst = typst.replace(/"(?:\\.|[^"\\])*"|([a-zA-Z]+(?:\.[a-zA-Z]+)+)|\b([a-zA-Z]{2,})\b/g, (match, dotted, word) => {
    if (dotted) return dotted;
    if (!word) return match;
    if (TYPST_MATH_KEYWORDS.has(word) || word.startsWith('integral')) {
      return word;
    }
    return `"${word}"`;
  });

  // 4. 数字直後にクォート文字列が隣接する場合にスペースを補って invalid number suffix を防止
  typst = typst.replace(/([0-9])(")/g, '$1 $2');

  return typst.trim();
}

/**
 * Base64 文字列を Uint8Array にデコードする（ブラウザ / Node 両対応）
 */
function decodeBase64ToBytes(base64Data) {
  const clean = base64Data.replace(/\s+/g, '');
  if (typeof atob === 'function') {
    const binaryStr = atob(clean);
    const len = binaryStr.length;
    const bytes = new Uint8Array(len);
    for (let i = 0; i < len; i++) {
      bytes[i] = binaryStr.charCodeAt(i);
    }
    return bytes;
  }
  return Uint8Array.from(Buffer.from(clean, 'base64'));
}

/**
 * Base64 文字列を UTF-8 テキストとしてデコードする（日本語 SVG 文字化け防止）
 */
function decodeBase64Utf8(base64Data) {
  const bytes = decodeBase64ToBytes(base64Data);
  return new TextDecoder('utf-8').decode(bytes);
}

/**
 * UTF-8 文字列を Uint8Array にエンコードする
 */
function encodeUtf8ToBytes(str) {
  return new TextEncoder().encode(str);
}

/**
 * プレースホルダーを含むテキストを分解して、Typst の #text("...") と 数式 $...$ に復元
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
      result += `#text(${JSON.stringify(plain)})`;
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
        // インライン数式は前後にスペースを入れず $...$ とする
        result += `$${mathItem.converted}$`;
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
 * 基本的なインライン HTML タグを Typst 構文へ変換
 */
function convertSingleHtmlChunk(rawHtml, mathMap, mathBlockFrame, theme) {
  if (!rawHtml) return '';
  const trimmed = rawHtml.trim();

  // <br> / <br/> / <br />
  if (/^<br\s*\/?>$/i.test(trimmed)) {
    return ' \\ ';
  }

  // 単一チャンク内に完結した <sub>...</sub>, <sup>...</sup>, <b>, <i>, <strong>, <em>, <s>, <del>, <code>, <kbd>
  const pairedMatch = /^<(sub|sup|b|strong|i|em|s|del|code|kbd)(?:\s[^>]*)?>([\s\S]*?)<\/\1>$/i.exec(trimmed);
  if (pairedMatch) {
    const tag = pairedMatch[1].toLowerCase();
    const inner = restoreTextAndMathPlaceholders(pairedMatch[2], mathMap, mathBlockFrame, theme);
    if (tag === 'sub') return `#sub[${inner}]`;
    if (tag === 'sup') return `#super[${inner}]`;
    if (tag === 'b' || tag === 'strong') return `#strong[${inner}]`;
    if (tag === 'i' || tag === 'em') return `#emph[${inner}]`;
    if (tag === 's' || tag === 'del') return `#strike[${inner}]`;
    if (tag === 'code' || tag === 'kbd') return `#raw(${JSON.stringify(pairedMatch[2])})`;
  }

  return '';
}

/**
 * インライン要素を Typst 構文へ変換
 */
function convertInlineTokens(tokens, mathMap, mathBlockFrame = true, theme = {}, assetContext = null) {
  if (!tokens || !tokens.length) return '';

  const parts = [];
  let idx = 0;

  while (idx < tokens.length) {
    const token = tokens[idx];

    // ペアの HTML タグ（例: <sub> + text("2") + </sub>）をまとめて変換
    if (token.type === 'html') {
      const rawHtml = (token.raw || token.text || '').trim();
      const openMatch = /^<(sub|sup|b|strong|i|em|s|del|code|kbd)(?:\s[^>]*)?>$/i.exec(rawHtml);
      if (openMatch) {
        const tagName = openMatch[1].toLowerCase();
        const closeRegex = new RegExp(`^<\\/${tagName}>$`, 'i');
        let closeIdx = -1;
        for (let j = idx + 1; j < tokens.length; j++) {
          if (tokens[j].type === 'html' && closeRegex.test((tokens[j].raw || tokens[j].text || '').trim())) {
            closeIdx = j;
            break;
          }
        }
        if (closeIdx !== -1) {
          const innerTokens = tokens.slice(idx + 1, closeIdx);
          if (tagName === 'code' || tagName === 'kbd') {
            const rawInnerText = innerTokens.map(t => t.text || t.raw || '').join('');
            parts.push(`#raw(${JSON.stringify(rawInnerText)})`);
          } else {
            const innerTypst = convertInlineTokens(innerTokens, mathMap, mathBlockFrame, theme, assetContext);
            if (tagName === 'sub') parts.push(`#sub[${innerTypst}]`);
            else if (tagName === 'sup') parts.push(`#super[${innerTypst}]`);
            else if (tagName === 'b' || tagName === 'strong') parts.push(`#strong[${innerTypst}]`);
            else if (tagName === 'i' || tagName === 'em') parts.push(`#emph[${innerTypst}]`);
            else if (tagName === 's' || tagName === 'del') parts.push(`#strike[${innerTypst}]`);
          }
          idx = closeIdx + 1;
          continue;
        }
      }

      parts.push(convertSingleHtmlChunk(rawHtml, mathMap, mathBlockFrame, theme));
      idx++;
      continue;
    }

    switch (token.type) {
      case 'text':
        if (token.tokens && token.tokens.length > 0) {
          parts.push(convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext));
        } else {
          parts.push(restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme));
        }
        break;
      case 'strong':
        parts.push(`#strong[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext)}]`);
        break;
      case 'em':
        parts.push(`#emph[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext)}]`);
        break;
      case 'del':
        parts.push(`#strike[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext)}]`);
        break;
      case 'codespan':
        parts.push(`#raw(${JSON.stringify(token.text)})`);
        break;
      case 'link':
        parts.push(`#link(${JSON.stringify(token.href || '')})[${convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext)}]`);
        break;
      case 'image':
        parts.push(convertImageTokenToTypst(token.href, token.text || '', theme, assetContext));
        break;
      case 'br':
        parts.push(' \\ ');
        break;
      case 'escape':
        parts.push(restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme));
        break;
      default:
        if (token.tokens) {
          parts.push(convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext));
        } else {
          parts.push(restoreTextAndMathPlaceholders(token.text || '', mathMap, mathBlockFrame, theme));
        }
        break;
    }
    idx++;
  }

  return parts.join('');
}

/**
 * 画像トークンを Typst 構文（仮想 FS パス参照または image.decode / フォールバック）へ変換
 */
function convertImageTokenToTypst(href, altText = '', theme = {}, assetContext = null) {
  if (!href) return '';

  const borderColor = theme.borderColor || '#475569';
  const subtextColor = theme.textMuted || '#94a3b8';

  if (href.startsWith('data:')) {
    const matches = /^data:image\/([a-zA-Z0-9\+\-]+);base64,([\s\S]+)$/.exec(href);
    if (matches) {
      let format = matches[1].toLowerCase();
      const base64Data = matches[2].trim();

      if (format === 'svg+xml' || format === 'svg') {
        try {
          const svgBytes = decodeBase64ToBytes(base64Data);
          if (assetContext && assetContext.shadowFiles) {
            const virtualPath = `/assets/img-${assetContext.nextId++}.svg`;
            assetContext.shadowFiles.set(virtualPath, svgBytes);
            return `#align(center, image(${JSON.stringify(virtualPath)}, width: 80%))\n`;
          }
          const svgString = new TextDecoder('utf-8').decode(svgBytes);
          return `#align(center, image.decode(${JSON.stringify(svgString)}, format: "svg", width: 80%))\n`;
        } catch (e) {
          console.warn('[mdToTypst] Base64 SVG decode failed:', e);
          return `#text(${JSON.stringify('[画像デコードエラー]')})`;
        }
      }

      if (format === 'jpeg' || format === 'jpg') format = 'jpg';
      else if (format === 'png') format = 'png';
      else if (format === 'gif') format = 'gif';
      else if (format === 'webp') format = 'webp';
      else format = 'png';

      try {
        const byteArray = decodeBase64ToBytes(base64Data);
        if (assetContext && assetContext.shadowFiles) {
          const virtualPath = `/assets/img-${assetContext.nextId++}.${format}`;
          assetContext.shadowFiles.set(virtualPath, byteArray);
          return `#align(center, image(${JSON.stringify(virtualPath)}, width: 80%))\n`;
        }
        const bytesContent = Array.from(byteArray).join(', ');
        return `#align(center, image.decode(bytes((${bytesContent})), format: "${format}", width: 80%))\n`;
      } catch (err) {
        console.warn('[mdToTypst] Base64 image decode failed:', err);
        return `#text(${JSON.stringify('[画像デコードエラー]')})`;
      }
    }

    if (href.startsWith('data:image/svg+xml,')) {
      try {
        const svgContent = decodeURIComponent(href.slice('data:image/svg+xml,'.length));
        if (assetContext && assetContext.shadowFiles) {
          const virtualPath = `/assets/img-${assetContext.nextId++}.svg`;
          assetContext.shadowFiles.set(virtualPath, encodeUtf8ToBytes(svgContent));
          return `#align(center, image(${JSON.stringify(virtualPath)}, width: 80%))\n`;
        }
        return `#align(center, image.decode(${JSON.stringify(svgContent)}, format: "svg", width: 80%))\n`;
      } catch (err) {
        console.warn('[mdToTypst] URL-encoded SVG decode failed:', err);
        return `#text(${JSON.stringify('[画像デコードエラー]')})`;
      }
    }
  }

  // 既に仮想 FS にマウント済みのパスの場合はそのまま参照
  if (assetContext && assetContext.shadowFiles && assetContext.shadowFiles.has(href)) {
    return `#align(center, image(${JSON.stringify(href)}, width: 80%))\n`;
  }

  // 外部 URL や未取得のローカル画像パスはコンパイルエラーを避けてフォールバック表示
  const label = altText ? `[画像: ${altText}]` : `[画像: ${href}]`;
  if (/^https?:\/\//i.test(href)) {
    return `#align(center, block(inset: 6pt, radius: 4pt, stroke: 0.5pt + rgb("${borderColor}"))[#link(${JSON.stringify(href)})[#text(size: 9pt)[${JSON.stringify(label).slice(1, -1)}]]])\n`;
  }
  return `#align(center, block(inset: 6pt, radius: 4pt, stroke: 0.5pt + rgb("${borderColor}"))[#text(size: 9pt, fill: rgb("${subtextColor}"), ${JSON.stringify(label)})])\n`;
}

/**
 * Callout 情報取得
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
 * 複数行のブロック出力に対して、リストアイテム内の継続インデントを付与する
 */
function indentBlockLines(text, indentStr) {
  return text
    .split('\n')
    .map(line => (line.length > 0 ? indentStr + line : line))
    .join('\n');
}

/**
 * Markdown トークン配列から Typst コードを生成する
 */
function renderTokensToTypst(tokens, depth = 0, options = {}, mathMap = [], assetContext = null) {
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
        const headingText = convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext);
        result += `\n${prefix} ${headingText}\n\n`;
        break;
      }

      case 'paragraph': {
        const rawText = token.text || '';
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
              // 単独インライン数式は前後にスペースを入れずインライン数式として出力
              result += `$${mItem.converted}$\n\n`;
            }
            break;
          }
        }

        const pText = convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext);
        result += `${pText}\n\n`;
        break;
      }

      case 'list': {
        const indent = '  '.repeat(depth);
        const childIndent = '  '.repeat(depth + 1);

        for (let i = 0; i < token.items.length; i++) {
          const item = token.items[i];
          const marker = item.task ? '-' : (token.ordered ? '+' : '-');
          const taskPrefix = item.task
            ? (item.checked
              ? `#rect(width: 8pt, height: 8pt, fill: rgb("${accentColor}"), radius: 2pt) `
              : `#rect(width: 8pt, height: 8pt, radius: 2pt) `)
            : '';

          const itemTokens = item.tokens || [];
          const firstToken = itemTokens[0];
          let firstLineContent = '';
          let restTokens = itemTokens;

          if (firstToken && (firstToken.type === 'text' || firstToken.type === 'paragraph')) {
            if (firstToken.tokens && firstToken.tokens.length > 0) {
              firstLineContent = convertInlineTokens(firstToken.tokens, mathMap, mathBlockFrame, theme, assetContext).trim();
            } else {
              firstLineContent = restoreTextAndMathPlaceholders(firstToken.text || '', mathMap, mathBlockFrame, theme).trim();
            }
            restTokens = itemTokens.slice(1);
          }

          result += `${indent}${marker} ${taskPrefix}${firstLineContent}\n`;

          for (const subTok of restTokens) {
            if (subTok.type === 'space') continue;
            if (subTok.type === 'list') {
              result += renderTokensToTypst([subTok], depth + 1, options, mathMap, assetContext);
            } else {
              const subRendered = renderTokensToTypst([subTok], depth + 1, options, mathMap, assetContext).trim();
              if (subRendered) {
                result += `\n${indentBlockLines(subRendered, childIndent)}\n`;
              }
            }
          }
        }
        if (depth === 0) {
          result += '\n';
        }
        break;
      }

      case 'blockquote': {
        const callout = getCalloutInfo(token);
        if (callout) {
          const colors = getCalloutColors(callout.type, theme);
          const escapedTitle = restoreTextAndMathPlaceholders(callout.title, mathMap, mathBlockFrame, theme);
          const bodyParts = [];

          if (callout.remainingFirstParaText) {
            const firstParaInlineTokens = Lexer.lexInline(callout.remainingFirstParaText);
            bodyParts.push(convertInlineTokens(firstParaInlineTokens, mathMap, mathBlockFrame, theme, assetContext));
          }
          if (callout.bodyTokens && callout.bodyTokens.length > 0) {
            bodyParts.push(renderTokensToTypst(callout.bodyTokens, depth, options, mathMap, assetContext).trim());
          }
          const bodyText = bodyParts.filter(Boolean).join('\n\n');

          result += `#block(width: 100%, fill: rgb("${colors.bg}"), stroke: (left: 4pt + rgb("${colors.border}")), inset: 10pt, radius: (right: 4pt))[\n  #text(weight: "bold", fill: rgb("${colors.border}"))[${escapedTitle}]\n  #v(4pt)\n  ${bodyText}\n]\n\n`;
        } else {
          const quoteContent = renderTokensToTypst(token.tokens, depth, options, mathMap, assetContext).trim();
          result += `#quote(block: true)[\n${quoteContent}\n]\n\n`;
        }
        break;
      }

      case 'code': {
        const lang = token.lang ? token.lang.trim().split(/\s+/)[0] : '';
        const trimmedCode = (token.text || '').trim();

        if (lang === 'mermaid' && mermaidSvgMap && mermaidSvgMap.has(trimmedCode)) {
          const svgData = mermaidSvgMap.get(trimmedCode);
          if (assetContext && assetContext.shadowFiles) {
            const virtualPath = `/assets/mermaid-${assetContext.nextId++}.svg`;
            assetContext.shadowFiles.set(virtualPath, encodeUtf8ToBytes(svgData));
            result += `#align(center, image(${JSON.stringify(virtualPath)}, width: 90%))\n\n`;
          } else {
            const escapedSvg = JSON.stringify(svgData);
            result += `#align(center, image.decode(${escapedSvg}, format: "svg", width: 90%))\n\n`;
          }
        } else {
          const jsonContent = JSON.stringify(token.text);
          const langParam = lang ? `, lang: ${JSON.stringify(lang)}` : '';
          result += `#raw(${jsonContent}, block: true${langParam})\n\n`;
        }
        break;
      }

      case 'table': {
        const colCount = token.header.length || 1;
        const alignList = Array.isArray(token.align)
          ? token.align.map(a => (a === 'left' || a === 'center' || a === 'right' ? a : 'auto'))
          : [];
        const alignParam = alignList.length > 0
          ? `  align: (${alignList.join(', ')}),\n`
          : '';

        let tableTypst = `#table(\n  columns: ${colCount},\n${alignParam}`;

        // table.header でヘッダー行を定義
        tableTypst += '  table.header(\n';
        for (const h of token.header) {
          tableTypst += `    [#strong[${convertInlineTokens(h.tokens, mathMap, mathBlockFrame, theme, assetContext)}]],\n`;
        }
        tableTypst += '  ),\n';

        // データ行
        for (const row of token.rows) {
          for (const cell of row) {
            tableTypst += `  [${convertInlineTokens(cell.tokens, mathMap, mathBlockFrame, theme, assetContext)}],\n`;
          }
        }

        tableTypst += ')\n\n';
        result += tableTypst;
        break;
      }

      case 'hr':
        result += `#line(length: 100%)\n\n`;
        break;

      case 'html': {
        const rawHtml = (token.raw || token.text || '').trim();
        if (/^<br\s*\/?>$/i.test(rawHtml)) {
          result += ' \\ \n';
        } else if (/^<hr\s*\/?>$/i.test(rawHtml)) {
          result += '#line(length: 100%)\n\n';
        } else {
          const converted = convertSingleHtmlChunk(rawHtml, mathMap, mathBlockFrame, theme);
          if (converted) {
            result += `${converted}\n\n`;
          }
        }
        break;
      }

      default:
        if (token.tokens) {
          result += convertInlineTokens(token.tokens, mathMap, mathBlockFrame, theme, assetContext);
        } else if (token.text) {
          result += restoreTextAndMathPlaceholders(token.text, mathMap, mathBlockFrame, theme);
        }
        break;
    }
  }

  return result;
}

/**
 * Markdown 全体を Typst 構文のドキュメントに変換し、仮想 FS アセットも返す
 * @param {string} markdown
 * @param {object} options - { theme, mathBlockFrame, mermaidSvgMap, pageHeight, hideFooter }
 * @returns {{ typstCode: string, shadowFiles: Map<string, Uint8Array>, assets: Array<{ virtualPath: string, bytes: Uint8Array }> }}
 */

/**
 * 数式抽出の前にコードブロック・インラインコードを先行退避する
 * (行内の通貨記号 $20 等が後続のインラインコード内 $HOME と誤結合するのを防止)
 */
function protectCodeBeforeMath(markdown) {
  const codeStore = [];
  const masked = markdown.replace(/(^[ \t]{0,3}(`{3,}|~{3,})[^\n]*\n[\s\S]*?^[ \t]{0,3}\2[ \t]*$|(`+)[^\n]*?\3)/gm, (match) => {
    const token = `TYPSTKEYCODEPH${codeStore.length}ENDPH`;
    codeStore.push({ token, raw: match });
    return token;
  });
  return {
    masked,
    restore(str) {
      let out = str;
      for (const item of codeStore) {
        out = out.replace(item.token, () => item.raw);
      }
      return out;
    }
  };
}

export function mdToTypstWithAssets(markdown, options = {}) {
  const shadowFiles = options.shadowFiles instanceof Map ? options.shadowFiles : new Map();
  const typstCode = mdToTypst(markdown, { ...options, shadowFiles });
  const assets = [];
  for (const [virtualPath, bytes] of shadowFiles.entries()) {
    assets.push({ virtualPath, bytes });
  }
  return { typstCode, shadowFiles, assets };
}

/**
 * Markdown 全体を完全に Typst 構文のドキュメントに変換する
 * @param {string} markdown
 * @param {object} options - { theme: object, mathBlockFrame: boolean, mermaidSvgMap: Map, shadowFiles: Map, pageHeight: string, hideFooter: boolean }
 * @returns {string} typstCode
 */
export function mdToTypst(markdown, options = {}) {
  if (!markdown) return '';

  const theme = options.theme || getActiveTheme();
  const mathBlockFrame = options.mathBlockFrame !== undefined ? options.mathBlockFrame : true;
  const pageHeight = options.pageHeight || null;
  const hideFooter = !!options.hideFooter;

  const bgColor = theme.bgPrimary || '#0f172a';
  const textColor = theme.textPrimary || '#f8fafc';
  const headingColor = theme.headingColor || '#38bdf8';
  const subtextColor = theme.textMuted || '#94a3b8';
  const accentColor = theme.accentColor || '#38bdf8';
  const borderColor = theme.borderColor || '#334155';
  const codeBgColor = theme.codeBgColor || '#1e293b';
  const codeStrokeColor = theme.codeStrokeColor || '#334155';
  const quoteBgColor = theme.quoteBgColor || codeBgColor;
  const quoteBorderColor = theme.quoteBorderColor || accentColor;

  // 1. コードブロック・インラインコードを先行退避した上で数式 ($, \[\], $, \(\)) と \$ を抽出
  const preCode = protectCodeBeforeMath(markdown);
  const extracted = extractCodeAndMath(preCode.masked);
  let protectedMarkdown = extracted.text;
  const mathMap = [];

  for (let i = 0; i < extracted.mathItems.length; i++) {
    const item = extracted.mathItems[i];
    const ph = `TYPSTKEYMATHPH${i}ENDPH`;
    const isBlock = item.type === 'block';
    const converted = convertTexToTypstMath((item.content || '').trim());

    mathMap.push({
      original: item.content,
      converted,
      isBlock
    });

    protectedMarkdown = protectedMarkdown.replace(item.token, () => ph);
  }

  // コードブロック・インラインコード・\$ を復元してから marked.lexer へ渡す
  protectedMarkdown = preCode.restore(extracted.restoreCode(protectedMarkdown));

  const pageSizeConfig = pageHeight === 'auto'
    ? '  width: 21cm,\n  height: auto,'
    : '  paper: "a4",';

  const footerConfig = hideFooter
    ? ''
    : `,
  footer: [
    #align(center, text(fill: rgb("${subtextColor}"), size: 8pt)[
      #context counter(page).display("1 / 1", both: true)
    ])
  ]`;

  const header = `#set page(
${pageSizeConfig}
  margin: (x: 1.8cm, y: 1.8cm),
  fill: rgb("${bgColor}")${footerConfig}
)
#set text(
  font: ("Noto Sans JP", "Libertinus Serif"),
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
#show link: set text(fill: rgb("${accentColor}"))
#set table(
  stroke: 0.5pt + rgb("${borderColor}"),
  inset: 6pt,
  fill: (_, y) => if y == 0 { rgb("${codeBgColor}") } else { none }
)
#show quote.where(block: true): it => block(
  width: 100%,
  fill: rgb("${quoteBgColor}"),
  stroke: (left: 3pt + rgb("${quoteBorderColor}")),
  inset: (left: 10pt, right: 8pt, y: 6pt),
  radius: (right: 4pt),
  it.body
)
#show raw: set text(font: ("DejaVu Sans Mono", "Noto Sans JP"), size: 9pt)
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

  const assetContext = options.shadowFiles instanceof Map
    ? { shadowFiles: options.shadowFiles, nextId: options.shadowFiles.size }
    : null;

  const tokens = lexer(protectedMarkdown);
  const typstBody = renderTokensToTypst(tokens, 0, { ...options, theme, mathBlockFrame }, mathMap, assetContext);

  return header + typstBody;
}
