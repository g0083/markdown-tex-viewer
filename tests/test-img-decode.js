import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import { mdToTypst, mdToTypstWithAssets } from '../src/js/md-to-typst.js';
import { getTheme } from '../src/js/themes.js';
import { $typst, loadFonts } from '@myriaddreamin/typst.ts';

async function testImageDecodeAndShadowMount() {
  try {
    const fontPath = path.resolve(process.cwd(), 'src/assets/fonts/NotoSansJP-Regular.ttf');
    const fontUint8Array = new Uint8Array(fs.readFileSync(fontPath));

    $typst.setCompilerInitOptions({
      getWrapper: () => import('@myriaddreamin/typst-ts-web-compiler'),
      beforeBuild: [loadFonts([fontUint8Array])]
    });
    $typst.setRendererInitOptions({
      getWrapper: () => import('@myriaddreamin/typst-ts-renderer')
    });

    const theme = getTheme('github-light');
    const base64Png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const utf8Svg = '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><rect width="160" height="40" fill="#eee"/><text x="12" y="25" fill="#111">テスト図表</text></svg>';
    const base64Svg = Buffer.from(utf8Svg, 'utf-8').toString('base64');

    const testMd = [
      '# テスト画像文書',
      '',
      `![サンプルPNG](data:image/png;base64,${base64Png})`,
      '',
      `![サンプルSVG](data:image/svg+xml;base64,${base64Svg})`
    ].join('\n');

    // 1. 仮想 FS マウント方式の検証
    const { typstCode, shadowFiles } = mdToTypstWithAssets(testMd, { theme });
    assert.equal(shadowFiles.size, 2, 'PNG と SVG の 2 アセットが仮想 FS へ登録されていません');

    for (const [virtualPath, bytes] of shadowFiles.entries()) {
      await $typst.mapShadow(virtualPath, bytes);
    }

    let svgString = await $typst.svg({ mainContent: typstCode });
    assert.ok(svgString && svgString.includes('<svg'), 'Typst SVG 出力が空です');

    for (const virtualPath of shadowFiles.keys()) {
      await $typst.unmapShadow(virtualPath);
    }

    // 2. 互換モード (image.decode) での UTF-8 日本語 SVG デコード検証
    const compatTypst = mdToTypst(testMd, { theme });
    assert.ok(compatTypst.includes('テスト図表'), '互換モードで UTF-8 日本語 SVG が正しくデコードされていません');

    // 3. SVG 属性補正および Base64 Data URL 変換検証
    if (!svgString.includes('xmlns=')) {
      svgString = svgString.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!svgString.includes('xmlns:xlink=')) {
      svgString = svgString.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    }
    svgString = svgString.replace(/<image([^>]+)\bhref=([^>]+)>/g, (m, p1, p2) => {
      if (m.includes('xlink:href=')) return m;
      return `<image${p1} href=${p2} xlink:href=${p2}>`;
    });

    const outBase64Svg = Buffer.from(svgString, 'utf-8').toString('base64');
    const dataUrl = `data:image/svg+xml;base64,${outBase64Svg}`;
    assert.ok(dataUrl.length > 100, 'SVG Data URL の生成に失敗しました');
    console.log('[PASS] 画像仮想FSマウント・UTF-8 SVGデコード・SVG属性補正テスト成功 (Data URL length:', dataUrl.length, ')');
  } catch (err) {
    console.error('[FAIL] 画像デコードテストエラー:', err);
    process.exit(1);
  }
}

testImageDecodeAndShadowMount();
