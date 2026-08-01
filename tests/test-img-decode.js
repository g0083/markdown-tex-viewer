import { mdToTypst } from '../src/js/md-to-typst.js';
import { $typst } from '@myriaddreamin/typst.ts';

async function testPngSvgExportDataUrl() {
  try {
    const base64Png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
    const testMd = `# テスト画像文書\n\n![サンプル](data:image/png;base64,${base64Png})\n`;

    const typstCode = mdToTypst(testMd);
    let svgString = await $typst.svg({ mainContent: typstCode });

    console.log('--- 1. Typst 出力 SVG のルート属性チェック ---');
    console.log('SVG Tag Start:', svgString.substring(0, 200));

    // Ensure root SVG has xmlns and xmlns:xlink
    if (!svgString.includes('xmlns=')) {
      svgString = svgString.replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
    }
    if (!svgString.includes('xmlns:xlink=')) {
      svgString = svgString.replace('<svg', '<svg xmlns:xlink="http://www.w3.org/1999/xlink"');
    }

    // Ensure image tags have xlink:href in addition to href
    svgString = svgString.replace(/<image([^>]+)\bhref=([^>]+)>/g, (m, p1, p2) => {
      if (m.includes('xlink:href=')) return m;
      return `<image${p1} href=${p2} xlink:href=${p2}>`;
    });

    console.log('--- 2. 加工後 SVG の Base64 Data URL 生成 ---');
    const base64Svg = Buffer.from(svgString, 'utf-8').toString('base64');
    const dataUrl = `data:image/svg+xml;base64,${base64Svg}`;
    console.log('Generated SVG Data URL Length:', dataUrl.length);
    console.log('✔ SVG 属性自動補正と Base64 Data URL 生成に成功！');

  } catch (err) {
    console.error('❌ エラー:', err);
  }
}

testPngSvgExportDataUrl();
