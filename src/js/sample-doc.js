// sample-doc.js
// Using regular template literal. Backslashes for LaTeX must be doubled: \\frac
// Code fences are built with string concatenation to avoid backtick escaping issues.

const fence = '```';

export const DEFAULT_MARKDOWN = `# Markdown TeX Viewer - 高性能 Markdown & TeX エディタ

Markdown TeX Viewer は、Android端末およびWebブラウザでのMarkdown執筆・TeX/LaTeX数式のリアルタイム表示・高品質PDF出力を実現するエディタです。

---

> [!NOTE] 6種類の公式カラーテーマ & 自由なカスタムテーマ作成
> 「設定」メニューから **GitHub Dark/Light**, **Dracula**, **One Dark Pro**, **Monokai Pro**, **Tokyo Night**、**完全白黒 (Mono White/Black)** などのテーマを選べるほか、テーマ選択バー左端の **「＋ 新規作成」** ボタンから独自のカスタムテーマ（桜ピンク、エメラルド等）を名前付きでいくつでも作成・配色編集・保存できます。

> [!TIP] Obsidian風コールアウト機能
> `+ '`> [!NOTE]`' + `, `+ '`> [!TIP]`' + `, `+ '`> [!WARNING]`' + `, `+ '`> [!IMPORTANT]`' + `, `+ '`> [!CAUTION]`' + ` などの記法を記述すると、左枠線・カラー・アイコン付きの綺麗なコールアウトボックスとしてレンダリングされます。

> [!INFO] レンダリング方式・PDF出力の特徴
> - **HTML 方式 (KaTeX + Prism)**: デフォルトの標準モード。動作が軽量・高速で、Web標準のHTML/KaTeX/Mermaid描画に対応。
> - **Typst 方式 (Wasm)**: 高精度なレイアウト計算と、文字崩れのない高度な内部ベクターPDF直接出力に対応。

---

## 1. TeX / LaTeX 数式表示

### インライン数式

アインシュタインの質量エネルギー等価性: $E = mc^2$

オイラーの等式: $e^{i\\pi} + 1 = 0$

正規分布の確率密度関数: $f(x) = \\frac{1}{\\sqrt{2\\pi}\\sigma} e^{-\\frac{(x-\\mu)^2}{2\\sigma^2}}$

時系列データとは、ある現象の時間的な変化を連続的に観測して得られた値の系列 $y_t$ ($t = 1, 2, \\dots$) を指します。

### ブロック数式 (複数行・高等数学)

設定で「数式ブロックの背景枠・枠線表示」をON/OFF変更することで、数式をカード囲み風に装飾できます。

#### ガウス積分:
$$
\\int_{-\\infty}^{\\infty} e^{-x^2} dx = \\sqrt{\\pi}
$$

#### マクスウェル方程式:
$$
\\begin{aligned}
\\nabla \\cdot \\mathbf{E} &= \\frac{\\rho}{\\varepsilon_0} \\\\
\\nabla \\cdot \\mathbf{B} &= 0 \\\\
\\nabla \\times \\mathbf{E} &= -\\frac{\\partial \\mathbf{B}}{\\partial t} \\\\
\\nabla \\times \\mathbf{B} &= \\mu_0 \\mathbf{J} + \\mu_0 \\varepsilon_0 \\frac{\\partial \\mathbf{E}}{\\partial t}
\\end{aligned}
$$

#### 行列計算:
$$
\\mathbf{A} = \\begin{pmatrix}
a_{11} & a_{12} & a_{13} \\\\
a_{21} & a_{22} & a_{23} \\\\
a_{31} & a_{32} & a_{33}
\\end{pmatrix}
$$

---

> [!WARNING] 入力ヒント
> クイックツールバーの「TeX入力助手」ボタンをタップすると、行列・積分・ギリシャ文字・複雑なテンプレートを1タップでエディタに挿入できます。

---

## 2. GFM テーブル

| 機能 | HTML モード (標準/軽量) | Typst モード (高度PDF) | 備考 |
| :--- | :---: | :---: | :--- |
| **特徴** | 軽量・高速動作 | 高精度ベクター直接出力 | 設定から簡単切替 |
| **数式** | KaTeX | Typst Wasm | インライン・ブロック対応 |
| **コード強調** | Prism.js | Typst Syntax | 構文自動判定 |
| **テーマ連動** | 100% 完全同期 | 100% 完全同期 | カスタムテーマ対応 |

---

## 3. タスクリスト

- [x] 設定モーダルの縦スクロール & 横スクロールテーマバー
- [x] 「＋ 新規作成」ボタンによる複数カスタムテーマ管理
- [x] 完全白黒 (Mono White / Mono Black) モノクロテーマ
- [x] HTMLモードをデフォルト軽量レンダラーとして設定
- [x] Obsidian風コールアウト & 数式ブロック背景枠対応
- [ ] 学術論文・研究ノートの執筆

---

## 4. コードブロック構文ハイライト

${fence}python
# Python 階乗計算プログラム
def factorial(n: int) -> int:
    if n <= 1:
        return 1
    return n * factorial(n - 1)

print(f"5! = {'{'}factorial(5){'}'}")
${fence}

---

## 5. ダイアグラム (Mermaid)

${fence}mermaid
graph TD
    A["Markdown入力"] --> B{"レンダラー選択"}
    B -->|"HTML方式"| C["KaTeX + Prism 高速表示"]
    B -->|"Typst方式"| D["Typst Wasm PDF出力"]
    C --> E["プレビュー / PDF出力"]
    D --> E
${fence}
`;
