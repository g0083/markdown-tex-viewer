import { $typst, loadFonts } from '@myriaddreamin/typst.ts';
import japaneseFontUrl from '../assets/fonts/NotoSansJP-Regular.ttf?url';

// Use CDN URLs for WASM modules to bypass Cloudflare Pages 25MB single file limit
const compilerWasmUrl = 'https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-web-compiler@0.7.0/pkg/typst_ts_web_compiler_bg.wasm';
const rendererWasmUrl = 'https://cdn.jsdelivr.net/npm/@myriaddreamin/typst-ts-renderer@0.7.0/pkg/typst_ts_renderer_bg.wasm';

let isInitialized = false;
let initPromise = null;
let cachedFontBytes = null;

// Promise チェーンによるコンパイル直列化キュー
let compileQueue = Promise.resolve();

// 現在仮想 FS にマウントされているパス一覧
const mountedShadowPaths = new Set();

/**
 * コンパイル・レンダリング処理を直列実行する
 * @template T
 * @param {() => Promise<T>} taskFn
 * @returns {Promise<T>}
 */
function enqueueCompile(taskFn) {
  const run = compileQueue.then(taskFn, taskFn);
  compileQueue = run.catch(() => {});
  return run;
}

/**
 * Typst コンパイル / WASM 初期化エラーを人間が読みやすい文字列へ整形する
 * @param {unknown} err
 * @returns {string}
 */
export function formatTypstError(err) {
  if (!err) return '不明な Typst エラーが発生しました。';

  if (Array.isArray(err)) {
    const msgs = err
      .map(item => {
        if (!item) return '';
        if (typeof item === 'string') return item;
        const msg = item.message || item.hint || JSON.stringify(item);
        return item.range ? `${msg} (${item.range})` : msg;
      })
      .filter(Boolean);
    if (msgs.length > 0) return msgs.join('; ');
  }

  const rawMsg = err instanceof Error ? err.message : String(err);

  if (
    /Failed to fetch|NetworkError|Load failed|ERR_INTERNET_DISCONNECTED|offline/i.test(rawMsg) ||
    (typeof navigator !== 'undefined' && navigator.onLine === false)
  ) {
    return `Typst WASM モジュールまたはフォントの読み込みに失敗しました（オフラインまたはネットワークエラー）。接続を確認するか、HTML モードへ切り替えてください。詳細: ${rawMsg}`;
  }

  if (/WebAssembly|wasm|instantiate/i.test(rawMsg)) {
    return `Typst WebAssembly の初期化に失敗しました。ブラウザの対応状況やネットワーク接続を確認してください。詳細: ${rawMsg}`;
  }

  return rawMsg || '不明な Typst エラーが発生しました。';
}

/**
 * shadowFiles (Map<string, Uint8Array> または Array<{ virtualPath, bytes }>) を正規化する
 * @param {Map<string, Uint8Array>|Array<{ virtualPath: string, bytes: Uint8Array }>|null|undefined} shadowFiles
 * @returns {Map<string, Uint8Array>}
 */
function normalizeShadowFiles(shadowFiles) {
  const normalized = new Map();
  if (!shadowFiles) return normalized;

  if (shadowFiles instanceof Map) {
    for (const [virtualPath, bytes] of shadowFiles.entries()) {
      if (typeof virtualPath === 'string' && bytes instanceof Uint8Array) {
        normalized.set(virtualPath, bytes);
      }
    }
  } else if (Array.isArray(shadowFiles)) {
    for (const entry of shadowFiles) {
      if (entry && typeof entry.virtualPath === 'string' && entry.bytes instanceof Uint8Array) {
        normalized.set(entry.virtualPath, entry.bytes);
      }
    }
  }
  return normalized;
}

/**
 * 仮想 FS へ画像などのバイナリファイルをマウントし、不要になった古いファイルを解放する
 * @param {Map<string, Uint8Array>|Array<{ virtualPath: string, bytes: Uint8Array }>|null|undefined} shadowFiles
 * @returns {Promise<string[]>} 今回マウントしたパス一覧
 */
export async function syncShadowFiles(shadowFiles) {
  const nextMap = normalizeShadowFiles(shadowFiles);

  // 不要になった既存マウントファイルを解除
  for (const existingPath of Array.from(mountedShadowPaths)) {
    if (!nextMap.has(existingPath)) {
      try {
        await $typst.unmapShadow(existingPath);
      } catch (e) {
        console.warn('[TypstCompiler] Failed to unmap shadow file:', existingPath, e);
      }
      mountedShadowPaths.delete(existingPath);
    }
  }

  // 新規・更新ファイルをマウント
  const mounted = [];
  for (const [virtualPath, bytes] of nextMap.entries()) {
    await $typst.mapShadow(virtualPath, bytes);
    mountedShadowPaths.add(virtualPath);
    mounted.push(virtualPath);
  }
  return mounted;
}

/**
 * 指定された仮想 FS ファイル（省略時は全管理対象）をアンマウントする
 * @param {Iterable<string>} [paths]
 */
export async function cleanupShadowFiles(paths = null) {
  const targets = paths ? Array.from(paths) : Array.from(mountedShadowPaths);
  for (const p of targets) {
    try {
      await $typst.unmapShadow(p);
    } catch (e) {
      console.warn('[TypstCompiler] Failed to cleanup shadow file:', p, e);
    }
    mountedShadowPaths.delete(p);
  }
}

/**
 * Typst コンパイラが初期化済みかどうかを返す
 * @returns {boolean}
 */
export function isTypstInitialized() {
  return isInitialized;
}

/**
 * Typst WebAssembly コンパイラの初期化およびローカル日本語フォント (NotoSansJP) バイナリ注入
 * フォント取得失敗・WASM ロード失敗時は isInitialized を立てずリトライ可能とする
 */
export async function initTypstCompiler() {
  if (isInitialized) return;
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      if (typeof navigator !== 'undefined' && navigator.onLine === false) {
        throw new Error('オフライン状態のため Typst WASM を初期化できません。');
      }

      // 1. ローカルフォントのアセットバイナリを取得（失敗時はリトライ可能とするため例外送出）
      if (!cachedFontBytes) {
        const res = await fetch(japaneseFontUrl);
        if (!res.ok) {
          throw new Error(`日本語フォントの取得に失敗しました (HTTP ${res.status})`);
        }
        const fontArrayBuffer = await res.arrayBuffer();
        if (!fontArrayBuffer || fontArrayBuffer.byteLength === 0) {
          throw new Error('取得した日本語フォントバイナリが空です。');
        }
        cachedFontBytes = new Uint8Array(fontArrayBuffer);
        console.log('[TypstCompiler] Loaded local NotoSansJP-Regular.ttf binary:', cachedFontBytes.byteLength, 'bytes');
      }

      // 2. WASM モジュール初期化オプションおよびフォントバイナリの注入
      $typst.setCompilerInitOptions({
        getModule: () => compilerWasmUrl,
        beforeBuild: [
          loadFonts([cachedFontBytes])
        ]
      });
      $typst.setRendererInitOptions({
        getModule: () => rendererWasmUrl
      });

      // 3. 実際にコンパイラ・レンダラー WASM のロード完了を検証する
      await $typst.getCompiler();
      await $typst.getRenderer();

      isInitialized = true;
      console.log('[TypstCompiler] Wasm compiler & local NotoSansJP font initialized successfully.');
    } catch (err) {
      isInitialized = false;
      initPromise = null;
      const formatted = formatTypstError(err);
      console.error('[TypstCompiler] Failed to initialize Wasm modules:', formatted);
      throw new Error(formatted, { cause: err });
    }
  })();

  return initPromise;
}

/**
 * Typst コードから SVG 文字列を取得（直列化キュー・仮想 FS マウント対応）
 * @param {string} typstCode
 * @param {{ shadowFiles?: Map<string, Uint8Array>|Array<{ virtualPath: string, bytes: Uint8Array }> }} [options]
 * @returns {Promise<string>} SVG html
 */
export function renderTypstToSvg(typstCode, options = {}) {
  return enqueueCompile(async () => {
    try {
      await initTypstCompiler();
      await syncShadowFiles(options?.shadowFiles);
      const svg = await $typst.svg({
        mainContent: typstCode
      });
      return svg;
    } catch (err) {
      console.error('[TypstCompiler] SVG rendering error:', err);
      throw err;
    }
  });
}

/**
 * Typst コードから PDF バイナリ (Uint8Array) を生成（直列化キュー・仮想 FS マウント対応）
 * @param {string} typstCode
 * @param {{ shadowFiles?: Map<string, Uint8Array>|Array<{ virtualPath: string, bytes: Uint8Array }> }} [options]
 * @returns {Promise<Uint8Array>} PDF binary
 */
export function compileTypstToPdf(typstCode, options = {}) {
  return enqueueCompile(async () => {
    try {
      await initTypstCompiler();
      await syncShadowFiles(options?.shadowFiles);
      const pdfBuffer = await $typst.pdf({
        mainContent: typstCode
      });
      return pdfBuffer;
    } catch (err) {
      console.error('[TypstCompiler] PDF compilation error:', err);
      throw err;
    }
  });
}
