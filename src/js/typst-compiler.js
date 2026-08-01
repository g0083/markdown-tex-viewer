import { $typst, loadFonts } from '@myriaddreamin/typst.ts';
import japaneseFontUrl from '../assets/fonts/NotoSansJP-Regular.ttf?url';

// Use CDN URLs for WASM modules to bypass Cloudflare Pages 25MB single file limit
const compilerWasmUrl = 'https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm';
const rendererWasmUrl = 'https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@0.7.0/pkg/typst_ts_renderer_bg.wasm';

let isInitialized = false;
let initPromise = null;

/**
 * Typst WebAssembly コンパイラの初期化および完全ローカル日本語フォント(NotoSansJP)バイナリ直接注入
 */
export async function initTypstCompiler() {
  if (isInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      // ローカルフォントのアセットバイナリを取得
      let fontUint8Array = null;
      try {
        const res = await fetch(japaneseFontUrl);
        if (res.ok) {
          const fontArrayBuffer = await res.arrayBuffer();
          fontUint8Array = new Uint8Array(fontArrayBuffer);
          console.log('[TypstCompiler] Loaded local NotoSansJP-Regular.ttf Uint8Array binary:', fontUint8Array.byteLength, 'bytes');
        }
      } catch (fErr) {
        console.warn('[TypstCompiler] Failed to fetch local font asset:', fErr);
      }

      // Wasm モジュール初期化およびフォントバイナリの注入
      const fontList = fontUint8Array ? [fontUint8Array] : [];
      $typst.setCompilerInitOptions({
        getModule: () => compilerWasmUrl,
        beforeBuild: [
          loadFonts(fontList)
        ]
      });
      $typst.setRendererInitOptions({
        getModule: () => rendererWasmUrl
      });

      isInitialized = true;
      console.log('[TypstCompiler] Wasm compiler & local NotoSansJP font initialized successfully.');
    } catch (err) {
      console.error('[TypstCompiler] Failed to initialize Wasm modules:', err);
      initPromise = null;
      throw err;
    }
  })();

  return initPromise;
}

/**
 * Typst コードから SVG 文字列を取得
 * @param {string} typstCode 
 * @returns {Promise<string>} SVG html
 */
export function renderTypstToSvg(typstCode) {
  return (async () => {
    try {
      await initTypstCompiler();
      const svg = await $typst.svg({
        mainContent: typstCode
      });
      return svg;
    } catch (err) {
      console.error('[TypstCompiler] SVG rendering error:', err);
      throw err;
    }
  })();
}

/**
 * Typst コードから PDF バイナリ (Uint8Array) を生成
 * @param {string} typstCode 
 * @returns {Promise<Uint8Array>} PDF binary
 */
export function compileTypstToPdf(typstCode) {
  return (async () => {
    try {
      await initTypstCompiler();
      const pdfBuffer = await $typst.pdf({
        mainContent: typstCode
      });
      return pdfBuffer;
    } catch (err) {
      console.error('[TypstCompiler] PDF compilation error:', err);
      throw err;
    }
  })();
}
