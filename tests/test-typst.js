import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  mdToTypst,
  mdToTypstWithAssets,
  convertTexToTypstMath
} from '../src/js/md-to-typst.js';
import { DEFAULT_MARKDOWN } from '../src/js/sample-doc.js';
import { getTheme } from '../src/js/themes.js';

console.log('=== Typst トランスパイラ＆WASMコンパイラ総合テスト ===');

async function runRealTypstWasmTest() {
  try {
    const darkTheme = getTheme('github-dark');
    const lightTheme = getTheme('github-light');

    // [0/6] LaTeX -> Typst 数式変換ユニットテスト
    console.log('[0/6] LaTeX -> Typst 数式変換アサーション実行中...');

    const trigTypst = convertTexToTypstMath('\\sin(x) + \\cos(y) \\times \\log(z) \\approx \\equiv \\div \\forall x \\exists y');
    assert.ok(trigTypst.includes('sin'), `\\sin が消失しています: ${trigTypst}`);
    assert.ok(trigTypst.includes('cos'), `\\cos が消失しています: ${trigTypst}`);
    assert.ok(trigTypst.includes('times'), `\\times が変換されていません: ${trigTypst}`);
    assert.ok(trigTypst.includes('log'), `\\log が消失しています: ${trigTypst}`);
    assert.ok(trigTypst.includes('approx'), `\\approx が変換されていません: ${trigTypst}`);
    assert.ok(trigTypst.includes('equiv'), `\\equiv が変換されていません: ${trigTypst}`);
    assert.ok(trigTypst.includes('div'), `\\div が変換されていません: ${trigTypst}`);
    assert.ok(trigTypst.includes('forall'), `\\forall が変換されていません: ${trigTypst}`);
    assert.ok(trigTypst.includes('exists'), `\\exists が変換されていません: ${trigTypst}`);

    const nestedFrac = convertTexToTypstMath('\\frac{\\frac{a+1}{b}}{c+d}');
    assert.equal(nestedFrac, '((a+1) / (b)) / (c+d)', `ネスト \\frac の変換結果が不正です: ${nestedFrac}`);

    const nthRoot = convertTexToTypstMath('\\sqrt[3]{x^2 + 1}');
    assert.ok(nthRoot.includes('root(3, x^2 + 1)'), `\\sqrt[n] の変換が不正です: ${nthRoot}`);

    const vecAccents = convertTexToTypstMath('\\vec{v} + \\hat{x} + \\tilde{y} + \\overline{z} + \\mathbf{A} + \\mathrm{d}t');
    assert.ok(vecAccents.includes('arrow(v)'), `\\vec が arrow(...) に変換されていません: ${vecAccents}`);
    assert.ok(vecAccents.includes('hat(x)'), `\\hat の変換が不正です: ${vecAccents}`);
    assert.ok(vecAccents.includes('tilde(y)'), `\\tilde の変換が不正です: ${vecAccents}`);
    assert.ok(vecAccents.includes('overline(z)'), `\\overline の変換が不正です: ${vecAccents}`);
    assert.ok(vecAccents.includes('bold(A)'), `\\mathbf の変換が不正です: ${vecAccents}`);
    assert.ok(vecAccents.includes('upright("d")'), `\\mathrm の変換が不正です: ${vecAccents}`);

    const alignedMath = convertTexToTypstMath('\\begin{aligned} a &= b + c \\\\ d &= e + f \\end{aligned}');
    assert.ok(alignedMath.includes('&='), `aligned の &= が保持されていません: ${alignedMath}`);
    assert.ok(alignedMath.includes(' \\ '), `aligned の改行 \\\\ が Typst 改行 \\ に変換されていません: ${alignedMath}`);

    const spacingMath = convertTexToTypstMath('a\\,b\\:c\\;d\\!e');
    assert.ok(spacingMath.includes('thin') && spacingMath.includes('med') && spacingMath.includes('thick'), `スペーシング変換が不正です: ${spacingMath}`);

    console.log('[PASS] LaTeX -> Typst 数式変換ユニットテスト成功');

    // [1/6] コード・\$・通貨保護、インライン数式、\( \)/\[ \] テスト
    console.log('[1/6] コード内 $ 保護・通貨保護・Markdown 構造変換テスト実行中...');

    const protectMd = [
      '時系列データ $y_t \\ (t=1, 2, \\dots)$ です。サンプリング周波数 $F_s$ [Hz]（間隔 $d_t = 1/F_s$ [s]）',
      '',
      'インライン数式 \\(a^2 + b^2 = c^2\\) とブロック数式:',
      '',
      '\\[ \\int_0^1 x^2 \\, \\mathrm{d}x = \\frac{1}{3} \\]',
      '',
      '単独インライン数式:',
      '',
      '$E = mc^2$',
      '',
      '価格は $10 または $20 で、エスケープは \\$100 です。コード内は `$HOME` と `${val}` をそのまま保持します。',
      '',
      '```bash title="env.sh"',
      'echo "$HOME ${USER} $100"',
      '```',
      '',
      '日本語の**太字**と*斜体*、および H<sub>2</sub>O と x<sup>2</sup> と改行<br/>テスト。',
      '',
      '> [!NOTE] 注意 [重要] #1',
      '> 1段落目の**太字**と`code`と $x+1$ です。',
      '>',
      '> 2段落目の本文です。',
      '',
      '- 親項目1',
      '  - 子項目1-1',
      '  - 子項目1-2',
      '',
      '  親項目1の2段落目です。',
      '- 親項目2',
      '',
      '| 左寄せ | 中央 | 右寄せ |',
      '| :--- | :---: | ---: |',
      '| A | B | 100 |',
      '',
      '外部画像フォールバック: ![外部図](https://example.com/chart.png)',
      '',
      'リンク: [テスト](https://example.com/a?x=1&y="2")'
    ].join('\n');

    const protectTypst = mdToTypst(protectMd, { theme: darkTheme });

    assert.ok(!protectTypst.includes('#text("時系列データ $y_t'), 'インライン数式が平文テキストに閉じ込められています');
    assert.ok(protectTypst.includes('$y_t'), 'インライン数式 y_t が出力されていません');
    assert.ok(protectTypst.includes('$F_s$'), 'インライン数式 F_s が前後スペースなしで出力されていません');
    assert.ok(protectTypst.includes('$E = "mc"^2$\n\n'), '単独インライン数式がインライン形式で出力されていません');
    assert.ok(protectTypst.includes('a^2 + b^2 = c^2'), '\\(...\\) が変換されていません');
    assert.ok(protectTypst.includes('integral_0^1'), '\\[...\\] が変換されていません');
    assert.ok(protectTypst.includes('#raw("$HOME")'), 'インラインコード内 $HOME が保護されていません');
    assert.ok(protectTypst.includes('#raw("${val}")'), 'インラインコード内 ${val} が保護されていません');
    assert.ok(protectTypst.includes('lang: "bash"'), 'コードブロックの info string から最初の言語名が抽出されていません');
    assert.ok(protectTypst.includes('#strong[#text("太字")]'), '日本語太字が #strong[...] で出力されていません');
    assert.ok(protectTypst.includes('#emph[#text("斜体")]'), '日本語斜体が #emph[...] で出力されていません');
    assert.ok(protectTypst.includes('#sub['), '<sub> タグが #sub[...] に変換されていません');
    assert.ok(protectTypst.includes('#super['), '<sup> タグが #super[...] に変換されていません');
    assert.ok(protectTypst.includes('#text("注意 [重要] #1")'), 'コールアウトタイトルが安全にエスケープされていません');
    assert.ok(protectTypst.includes('table.header('), 'テーブルヘッダーに table.header が使用されていません');
    assert.ok(protectTypst.includes('align: (left, center, right)'), 'テーブルの align が反映されていません');
    assert.ok(!protectTypst.includes('image("https://example.com/chart.png"'), '外部URL画像が直接 image() に渡されています');
    assert.ok(!protectTypst.includes('"sans-serif"'), '無効な sans-serif フォント指定が残っています');

    console.log('[PASS] コード保護・コールアウト・リスト・テーブル・HTMLタグ検証成功');

    // [2/6] 画像デコード（仮想 FS マウント & UTF-8 日本語 SVG）検証
    console.log('[2/6] 画像仮想 FS マウント & UTF-8 日本語 SVG デコード検証中...');

    const pngB64 = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const jpSvg = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="40"><text x="10" y="25">日本語ラベル</text></svg>';
    const jpSvgB64 = Buffer.from(jpSvg, 'utf-8').toString('base64');

    const imgMd = [
      '![Sample PNG][img1]',
      '',
      `![日本語SVG](data:image/svg+xml;base64,${jpSvgB64})`,
      '',
      `[img1]: data:image/png;base64,${pngB64}`
    ].join('\n');

    // 仮想 FS 方式 (mdToTypstWithAssets)
    const { typstCode: imgTypstVirtual, shadowFiles, assets } = mdToTypstWithAssets(imgMd, { theme: lightTheme });
    assert.equal(assets.length, 2, `仮想 FS アセット数が一致しません: ${assets.length}`);
    assert.ok(imgTypstVirtual.includes('image("/assets/img-0.png"'), 'PNG 仮想パスが生成されていません');
    assert.ok(imgTypstVirtual.includes('image("/assets/img-1.svg"'), 'SVG 仮想パスが生成されていません');
    assert.ok(!imgTypstVirtual.includes('bytes(('), '仮想 FS モードで巨大な bytes(()) が埋め込まれています');

    // 互換モード (mdToTypst 直接呼び出し) でも UTF-8 日本語 SVG が文字化けしないこと
    const imgTypstCompat = mdToTypst(imgMd, { theme: lightTheme });
    assert.ok(imgTypstCompat.includes('日本語ラベル'), 'Base64 SVG の UTF-8 日本語デコードが文字化けしています');

    console.log('[PASS] 画像仮想 FS マウント & UTF-8 日本語 SVG デコード検証成功');

    // [3/6] Typst WebAssembly コンパイラ初期化
    console.log('[3/6] Typst WebAssembly コンパイラ初期化および実コンパイル検証中...');
    const fontPath = path.resolve(process.cwd(), 'src/assets/fonts/NotoSansJP-Regular.ttf');
    const fontBuffer = fs.readFileSync(fontPath);
    const fontUint8Array = new Uint8Array(fontBuffer);

    const { $typst, loadFonts } = await import('@myriaddreamin/typst.ts');
    $typst.setCompilerInitOptions({
      getWrapper: () => import('@myriaddreamin/typst-ts-web-compiler'),
      beforeBuild: [
        loadFonts([fontUint8Array])
      ]
    });
    $typst.setRendererInitOptions({
      getWrapper: () => import('@myriaddreamin/typst-ts-renderer')
    });

    // 仮想 FS マウント画像のコンパイル確認
    for (const [vPath, bytes] of shadowFiles.entries()) {
      await $typst.mapShadow(vPath, bytes);
    }
    const imgSvgOut = await $typst.svg({ mainContent: imgTypstVirtual });
    assert.ok(imgSvgOut && imgSvgOut.includes('<svg'), '仮想 FS 画像の SVG レンダリングに失敗しました');
    for (const vPath of shadowFiles.keys()) {
      await $typst.unmapShadow(vPath);
    }

    // 総合テスト Markdown の実コンパイル確認
    const protectSvg = await $typst.svg({ mainContent: protectTypst });
    assert.ok(protectSvg && protectSvg.includes('<svg'), '総合テストドキュメントの SVG レンダリングに失敗しました');
    console.log('[PASS] 総合テストドキュメント＆仮想FS画像の WASM コンパイル成功');

    // [4/6] Sample_Math_Doc (DEFAULT_MARKDOWN) のテスト
    console.log('[4/6] DEFAULT_MARKDOWN のトランスパイル＆コンパイル検証中...');
    const { typstCode: sampleTypst, shadowFiles: sampleShadows } = mdToTypstWithAssets(DEFAULT_MARKDOWN, { theme: darkTheme });
    for (const [vPath, bytes] of sampleShadows.entries()) {
      await $typst.mapShadow(vPath, bytes);
    }
    const sampleSvg = await $typst.svg({ mainContent: sampleTypst });
    assert.ok(sampleSvg && sampleSvg.includes('<svg'), 'DEFAULT_MARKDOWN の SVG レンダリングに失敗しました');
    for (const vPath of sampleShadows.keys()) {
      await $typst.unmapShadow(vPath);
    }
    console.log('[PASS] DEFAULT_MARKDOWN のテスト成功');

    // [5/6] time-series-analysis-principles-v2.md のテスト
    console.log('[5/6] time-series-analysis-principles-v2.md を読み込みトランスパイル中...');
    const targetMdPath = path.resolve(process.cwd(), 'time-series-analysis-principles-v2.md');
    if (!fs.existsSync(targetMdPath)) {
      throw new Error(`テスト対象ファイルが見つかりません: ${targetMdPath}`);
    }
    const targetMd = fs.readFileSync(targetMdPath, 'utf-8');
    const { typstCode: targetTypst, shadowFiles: targetShadows } = mdToTypstWithAssets(targetMd, { theme: darkTheme });
    console.log('[PASS] トランスパイル完了 (出力 Typst 文字数:', targetTypst.length, ')');

    // [6/6] 全ドキュメント SVG / PDF コンパイル検証
    console.log('[6/6] Typst WebAssembly コンパイラで全ドキュメントの SVG / PDF コンパイル実行中...');
    for (const [vPath, bytes] of targetShadows.entries()) {
      await $typst.mapShadow(vPath, bytes);
    }
    const targetSvg = await $typst.svg({ mainContent: targetTypst });
    assert.ok(targetSvg && targetSvg.includes('<svg'), 'time-series-analysis-principles-v2.md の SVG レンダリングに失敗しました');

    const targetPdf = await $typst.pdf({ mainContent: targetTypst });
    assert.ok(targetPdf && targetPdf.byteLength > 0, 'PDF 生成バイナリが空です');
    for (const vPath of targetShadows.keys()) {
      await $typst.unmapShadow(vPath);
    }
    console.log('[PASS] PDF 生成完了 (サイズ:', targetPdf.byteLength, 'bytes)');

    console.log('\n=============================================');
    console.log('ALL TESTS PASSED: Typst 数式変換・保護・仮想FS画像・全ドキュメントコンパイル完了');
    console.log('=============================================\n');
  } catch (error) {
    console.error('\n[FAIL] Typst テストエラー発生:');
    console.error(error);
    process.exit(1);
  }
}

runRealTypstWasmTest();
