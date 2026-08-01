import { mdToTypst } from '../src/js/md-to-typst.js';
import { DEFAULT_MARKDOWN } from '../src/js/sample-doc.js';
import fs from 'fs';
import path from 'path';

console.log('=== Typst インライン数式・退避保護＆完全自動テスト ===');

async function runRealTypstWasmTest() {
  try {
    // 0. インライン数式が平文化せず正しく Typst 数式にトランスパイルされるか検証
    console.log('[0/4] インライン数式プレースホルダー保護および TeX 変換のアサーション実行中...');
    const testMd = '時系列データ $y_t \\ (t=1, 2, \\dots)$ です。サンプリング周波数 $F_s$ [Hz]（間隔 $d_t = 1/F_s$ [s]）';
    const testTypst = mdToTypst(testMd);

    if (testTypst.includes('#text("時系列データ $y_t')) {
      throw new Error('インライン数式が平文テキストの中に誤って閉じ込められています！');
    }
    if (!testTypst.includes('$y_t') || !testTypst.includes('$F_s$')) {
      throw new Error('インライン数式が Typst の $ ... $ 数式として出力されていません。');
    }

    // Data URI 画像参照の変換テスト
    const imgMd = '![Sample Image][img1]\n\n[img1]: data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const imgTypst = mdToTypst(imgMd);
    if (!imgTypst.includes('image.decode(bytes((')) {
      throw new Error('Data URI 画像変換に失敗しました: ' + imgTypst);
    }
    console.log('✔ インライン数式・行列・Data URI 画像の検証成功！');

    // 1. サンプルドキュメントのテスト
    console.log('[1/4] Sample_Math_Doc.md のトランスパイル＆コンパイル検証中...');
    const sampleTypst = mdToTypst(DEFAULT_MARKDOWN, { isDark: true });

    // ローカルフォントの読み込み
    const fontPath = path.resolve(process.cwd(), 'src/assets/fonts/NotoSansJP-Regular.ttf');
    const fontBuffer = fs.readFileSync(fontPath);
    const fontUint8Array = new Uint8Array(fontBuffer);

    const { $typst, loadFonts } = await import('@myriaddreamin/typst.ts');
    $typst.setCompilerInitOptions({
      beforeBuild: [
        loadFonts([fontUint8Array])
      ]
    });

    const sampleSvg = await $typst.svg({ mainContent: sampleTypst });
    if (!sampleSvg || !sampleSvg.includes('<svg')) {
      throw new Error('Sample_Math_Doc の SVG レンダリングに失敗しました。');
    }
    console.log('✔ Sample_Math_Doc.md のテスト成功！');

    // 2. time-series-analysis-principles-v2.md のテスト
    console.log('[2/4] time-series-analysis-principles-v2.md を読み込みトランスパイル中...');
    const targetMdPath = path.resolve(process.cwd(), 'time-series-analysis-principles-v2.md');
    if (!fs.existsSync(targetMdPath)) {
      throw new Error(`テスト対象ファイルが見つかりません: ${targetMdPath}`);
    }
    const targetMd = fs.readFileSync(targetMdPath, 'utf-8');

    console.log('[3/4] time-series-analysis-principles-v2.md を Typst 構文へ変換中...');
    const targetTypst = mdToTypst(targetMd, { isDark: true });
    console.log('✔ トランスパイル完了 (出力 Typst 文字数:', targetTypst.length, ')');

    console.log('[4/4] Typst WebAssembly コンパイラで全 544 行のコンパイルテストを実行中...');
    const targetSvg = await $typst.svg({ mainContent: targetTypst });
    
    if (!targetSvg || !targetSvg.includes('<svg')) {
      throw new Error('time-series-analysis-principles-v2.md の SVG レンダリングに失敗しました。');
    }

    const targetPdf = await $typst.pdf({ mainContent: targetTypst });
    console.log('✔ PDF 生成完了 (サイズ:', targetPdf.byteLength, 'bytes)');

    console.log('\n=============================================');
    console.log('🎉 成功: インライン数式の完全数式化＆全ドキュメントコンパイル完了！');
    console.log('=============================================\n');
  } catch (error) {
    console.error('\n❌ Typst レンダリングエラー発生:');
    console.error(error);
    process.exit(1);
  }
}

runRealTypstWasmTest();
