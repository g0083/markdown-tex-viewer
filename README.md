# Markdown TeX Viewer 📄✨

> **Markdown TeX Viewer** は、Markdown 執筆および TeX / LaTeX 数式のリアルタイム表示、Typst WebAssembly による高精度ベクター PDF 出力を実現するクロスプラットフォーム（Web PWA / Android）高性能エディタです。

---

## 🌟 主な機能 (Features)

### 1. ⚡ Markdown & TeX/LaTeX リアルタイム同期プレビュー
- **KaTeX 統合**: インライン数式 (`$E=mc^2$`) やブロック数式 (`$$\int_{-\infty}^{\infty} e^{-x^2} dx$$`) を高速かつ綺麗にリアルタイム描画。
- **Obsidian 風コールアウト**: `> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`, `> [!IMPORTANT]`, `> [!CAUTION]` などの拡張記述に対応。
- **Mermaid ダイアグラム & Prism コードハイライト**: フローチャートやシーケンス図、各種言語のコードブロック表示をフルサポート。

### 2. 📄 Typst Wasm によるベクター PDF 高品質出力
- ブラウザ上で独立動作する **Typst (WebAssembly)** レンダラーを内蔵。
- 文字化けや解像度劣化のない、学術・論文レベルの高度なベクター PDF を直接出力・保存可能。

### 3. 📱 Progressive Web App (PWA) & オフライン動作
- **オフライン完全対応**: Service Worker が静的リソースおよび WASM モジュールを自動キャッシュ。
- **ワンタップ・インストール**: Android / PC (Chrome, Edge) でのインストールプロンプトに対応。
- **iOS Safari ガイド**: iOS 端末向けに「ホーム画面に追加」を案内するステップダイアグラム表示を標準搭載。
- **自動更新通知**: 新バージョンがデプロイされると、アプリ上にトースト通知を表示し1タップで即座にアップデート。

### 4. 📂 Web File System Access API
- PC / Chrome / Edge などの Web 環境では、ローカルの Markdown ファイルを直接開き、`Ctrl+S` または保存ボタンでそのまま**直接上書き保存**が可能。

### 5. 🎨 豊富なカラーテーマ & カスタム配色エディタ
- 公式テーマ: **GitHub Dark / Light**, **Dracula**, **One Dark Pro**, **Monokai Pro**, **Tokyo Night**, **Mono White / Black**
- **カスタムテーマ機能**: 自分好みのカラーパレット（背景、アクセント、コード枠、ヘッダー等）を自在に配色・作成・保存。

---

## 🚀 開発 & ビルド手順 (Local Development)

### 動作環境
- **Node.js**: v18.0.0 以上

### セットアップ & 起動
```bash
# 依存パッケージのインストール
npm install

# 開発用ローカルサーバーの起動 (localhost:3000)
npm run dev

# 自動レンダリング・トランスパイルテストの実行
npm test

# 本番用プロダクションビルド (dist/ へ出力)
npm run build
```

### 📱 Android ビルド (Capacitor)
```bash
# Android プロジェクトへの同期
npm run build
npx cap sync android

# デバッグ版 APK の生成
cd android
.\gradlew.bat assembleDebug
```

---

## ☁️ Cloudflare Pages デプロイ設定

Cloudflare Pages の GitHub 連携を使用する場合の推奨設定：

- **Framework preset**: `Vite`
- **Build command**: `npm run build`
- **Build output directory**: `dist`
- **Environment variables**: 不要

---

## 📄 ライセンス (License)
MIT License
