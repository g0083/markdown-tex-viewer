package com.mdviewer.app;

import android.Manifest;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.drawable.ColorDrawable;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebSettings;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;

public class MainActivity extends BridgeActivity {

    private ActivityResultLauncher<Intent> createDocumentLauncher;
    private String pendingPdfBase64 = null;
    private String pendingPdfFilename = "document.pdf";

    @Override
    public void onCreate(Bundle savedInstanceState) {
        setTheme(R.style.AppTheme_NoActionBar);
        
        // Register result launcher BEFORE super.onCreate
        createDocumentLauncher = registerForActivityResult(
            new ActivityResultContracts.StartActivityForResult(),
            result -> {
                if (result.getResultCode() == RESULT_OK && result.getData() != null) {
                    Uri uri = result.getData().getData();
                    if (uri != null && pendingPdfBase64 != null) {
                        boolean success = writePdfToUri(uri, pendingPdfBase64);
                        if (success) {
                            showToastFromNative(pendingPdfFilename + " を保存しました");
                        } else {
                            showToastFromNative("ファイルの保存に失敗しました");
                        }
                    }
                }
                pendingPdfBase64 = null;
            }
        );

        super.onCreate(savedInstanceState);

        // Replace splash background with dark solid color so native popups & handles never show splash logo
        if (getWindow() != null) {
            getWindow().setBackgroundDrawable(new ColorDrawable(Color.parseColor("#0f172a")));
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            this.bridge.getWebView().setBackgroundColor(Color.parseColor("#0f172a"));
            // Force WebView to clear disk cache on launch
            this.bridge.getWebView().clearCache(true);
            this.bridge.getWebView().getSettings().setCacheMode(WebSettings.LOAD_NO_CACHE);

            // Expose AndroidPdf JS interface (SAF & MediaStore based)
            this.bridge.getWebView().addJavascriptInterface(
                new AndroidPdfInterface(this), "AndroidPdf"
            );
        }
    }

    /**
     * SAFで選択されたURIへ Base64 PDF データを書き込み
     */
    private boolean writePdfToUri(Uri uri, String base64Data) {
        try {
            byte[] pdfBytes = Base64.decode(base64Data, Base64.DEFAULT);
            OutputStream out = getContentResolver().openOutputStream(uri);
            if (out != null) {
                out.write(pdfBytes);
                out.flush();
                out.close();
                return true;
            }
        } catch (IOException e) {
            e.printStackTrace();
        }
        return false;
    }

    /**
     * Android 9 以下向けストレージアクセス権限チェック・リクエスト
     */
    private void checkAndRequestStoragePermission(Runnable onGranted) {
        if (Build.VERSION.SDK_INT <= Build.VERSION_CODES.P) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.WRITE_EXTERNAL_STORAGE) != PackageManager.PERMISSION_GRANTED) {
                ActivityCompat.requestPermissions(this, new String[]{Manifest.permission.WRITE_EXTERNAL_STORAGE}, 1001);
                showToastFromNative("ストレージ書き込み権限が必要です。権限を許可して再度お試しください。");
                return;
            }
        }
        onGranted.run();
    }

    private String getMimeType(String filename) {
        if (filename == null) return "application/pdf";
        String lower = filename.toLowerCase();
        if (lower.endsWith(".png")) return "image/png";
        if (lower.endsWith(".jpg") || lower.endsWith(".jpeg")) return "image/jpeg";
        if (lower.endsWith(".svg")) return "image/svg+xml";
        if (lower.endsWith(".typ")) return "text/plain";
        if (lower.endsWith(".txt")) return "text/plain";
        if (lower.endsWith(".md")) return "text/markdown";
        if (lower.endsWith(".html")) return "text/html";
        return "application/pdf";
    }

    private String ensureExtension(String filename) {
        if (filename == null || filename.trim().isEmpty()) return "document.pdf";
        String name = filename.trim();
        String lower = name.toLowerCase();
        if (lower.endsWith(".pdf") || lower.endsWith(".png") || lower.endsWith(".jpg") || 
            lower.endsWith(".jpeg") || lower.endsWith(".svg") || lower.endsWith(".typ") || 
            lower.endsWith(".txt") || lower.endsWith(".md") || lower.endsWith(".html")) {
            return name;
        }
        return name + ".pdf";
    }

    /**
     * MediaStore API / Environment を使ったパブリックフォルダ保存
     */
    private void saveToPublicFolder(String filename, String base64Data, String subDir, String labelName) {
        try {
            byte[] fileBytes = Base64.decode(base64Data, Base64.DEFAULT);
            final String name = ensureExtension(filename);
            final String mimeType = getMimeType(name);
            final String finalLabel = labelName;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                // Android 10+ (API 29+): MediaStore API で保存
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mimeType);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, subDir);

                Uri collection;
                if (subDir.equals(Environment.DIRECTORY_DOWNLOADS)) {
                    collection = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
                } else if (subDir.equals(Environment.DIRECTORY_PICTURES) && mimeType.startsWith("image/")) {
                    collection = MediaStore.Images.Media.EXTERNAL_CONTENT_URI;
                } else {
                    collection = MediaStore.Files.getContentUri("external");
                }

                Uri uri = getContentResolver().insert(collection, values);
                if (uri != null) {
                    OutputStream out = getContentResolver().openOutputStream(uri);
                    if (out != null) {
                        out.write(fileBytes);
                        out.flush();
                        out.close();
                    }
                    showToastFromNative(finalLabel + " フォルダに " + name + " を保存しました");
                    return;
                }
            }

            // Android 9 以下（または API < 29）のフォールバック
            File targetDir = Environment.getExternalStoragePublicDirectory(subDir);
            if (!targetDir.exists()) {
                targetDir.mkdirs();
            }
            File outFile = new File(targetDir, name);
            FileOutputStream fos = new FileOutputStream(outFile);
            fos.write(fileBytes);
            fos.flush();
            fos.close();

            // MediaScannerConnection に通知してダウンロードアプリ・ファイルマネージャーへ即時スキャン反映
            MediaScannerConnection.scanFile(
                    this,
                    new String[]{outFile.getAbsolutePath()},
                    new String[]{mimeType},
                    (path, uri) -> showToastFromNative(finalLabel + " フォルダに " + name + " を保存しました")
            );

        } catch (Exception e) {
            e.printStackTrace();
            showToastFromNative("保存エラー: " + e.getMessage());
        }
    }

    private void showToastFromNative(String msg) {
        runOnUiThread(() -> Toast.makeText(this, msg, Toast.LENGTH_LONG).show());
    }

    /**
     * JavaScript Interface: window.AndroidPdf
     */
    public class AndroidPdfInterface {
        Context mContext;

        AndroidPdfInterface(Context c) {
            mContext = c;
        }

        /**
         * Android SAF システムファイルピッカー (ACTION_CREATE_DOCUMENT) を起動
         * ユーザーが任意の保存先フォルダ（ダウンロード/ドキュメント/SDカード等）とファイル名を選択できる
         */
        @JavascriptInterface
        public void savePdfWithPicker(final String filename, final String base64Data) {
            runOnUiThread(() -> {
                pendingPdfBase64 = base64Data;
                pendingPdfFilename = ensureExtension(filename);
                String mimeType = getMimeType(pendingPdfFilename);

                Intent intent = new Intent(Intent.ACTION_CREATE_DOCUMENT);
                intent.addCategory(Intent.CATEGORY_OPENABLE);
                intent.setType(mimeType);
                intent.putExtra(Intent.EXTRA_TITLE, pendingPdfFilename);

                createDocumentLauncher.launch(intent);
            });
        }

        /**
         * MediaStore API を使用して Android のパブリック「ダウンロード (Downloads)」フォルダへ直接保存
         */
        @JavascriptInterface
        public void savePdfToDownloads(final String filename, final String base64Data) {
            runOnUiThread(() -> {
                checkAndRequestStoragePermission(() -> {
                    saveToPublicFolder(filename, base64Data, Environment.DIRECTORY_DOWNLOADS, "ダウンロード");
                });
            });
        }

        /**
         * MediaStore API を使用して Android のパブリック「ドキュメント (Documents)」フォルダへ直接保存
         */
        @JavascriptInterface
        public void savePdfToDocuments(final String filename, final String base64Data) {
            runOnUiThread(() -> {
                checkAndRequestStoragePermission(() -> {
                    saveToPublicFolder(filename, base64Data, Environment.DIRECTORY_DOCUMENTS, "ドキュメント");
                });
            });
        }

        /**
         * Android OS 標準 PrintManager 印刷画面 - 現在の WebView をそのまま印刷 (レガシー)
         */
        @JavascriptInterface
        public void printWebpage() {
            runOnUiThread(() -> {
                try {
                    android.print.PrintManager printManager = (android.print.PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager != null && bridge != null && bridge.getWebView() != null) {
                        android.print.PrintDocumentAdapter printAdapter = bridge.getWebView().createPrintDocumentAdapter("MD_Math_Studio_Document");
                        printManager.print("MD_Math_Studio_Document", printAdapter, new android.print.PrintAttributes.Builder().build());
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                    showToastFromNative("印刷エラー: " + e.getMessage());
                }
            });
        }

        /**
         * Markdownコンテンツのみの独立した HTML を専用 WebView に読み込んで印刷する。
         * これにより、アプリのヘッダー・分割レイアウト枠が一切入らない全画面 PDF が生成される。
         * @param htmlContent 完全な HTML 文字列 (<!DOCTYPE html>...を含む)
         * @param filename 出力ファイル名
         */
        @JavascriptInterface
        public void printHtmlContent(final String htmlContent, final String filename) {
            runOnUiThread(() -> {
                try {
                    final String rawName = (filename != null && !filename.trim().isEmpty()) ? filename.trim() : "Document";
                    final String jobName = rawName.endsWith(".pdf") ? rawName.substring(0, rawName.length() - 4) : rawName;

                    // 印刷専用の独立 WebView を生成
                    android.webkit.WebView printWebView = new android.webkit.WebView(MainActivity.this);
                    printWebView.getSettings().setJavaScriptEnabled(true);
                    printWebView.getSettings().setLoadWithOverviewMode(true);
                    printWebView.getSettings().setUseWideViewPort(true);
                    printWebView.getSettings().setAllowFileAccess(true);
                    printWebView.getSettings().setAllowContentAccess(true);
                    printWebView.getSettings().setDomStorageEnabled(true);
                    printWebView.setBackgroundColor(android.graphics.Color.WHITE);

                    // WebView のレンダリング完了後に印刷ダイアログを起動
                    printWebView.setWebViewClient(new android.webkit.WebViewClient() {
                        @Override
                        public void onPageFinished(android.webkit.WebView view, String url) {
                            try {
                                android.print.PrintManager printManager = (android.print.PrintManager) getSystemService(Context.PRINT_SERVICE);
                                if (printManager != null) {
                                    android.print.PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                                    android.print.PrintAttributes attrs = new android.print.PrintAttributes.Builder()
                                        .setMediaSize(android.print.PrintAttributes.MediaSize.ISO_A4)
                                        .setResolution(new android.print.PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                                        .setMinMargins(android.print.PrintAttributes.Margins.NO_MARGINS)
                                        .build();
                                    printManager.print(jobName, adapter, attrs);
                                }
                            } catch (Exception e) {
                                e.printStackTrace();
                                showToastFromNative("印刷エラー: " + e.getMessage());
                            }
                            // 30秒後に WebView を破棄
                            new android.os.Handler().postDelayed(() -> {
                                view.stopLoading();
                                view.destroy();
                            }, 30000);
                        }
                    });

                    // base URL を assets に設定することで KaTeX 等の相対 CDN も解決できる
                    printWebView.loadDataWithBaseURL(
                        "https://cdn.jsdelivr.net/",
                        htmlContent,
                        "text/html",
                        "UTF-8",
                        null
                    );

                } catch (Exception e) {
                    e.printStackTrace();
                    showToastFromNative("印刷準備エラー: " + e.getMessage());
                }
            });
        }

        @JavascriptInterface
        public void printHtmlContent(final String htmlContent) {
            printHtmlContent(htmlContent, "Document");
        }
    }
}
