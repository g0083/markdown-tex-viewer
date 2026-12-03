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
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintJob;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.contract.ActivityResultContracts;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.BridgeActivity;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {

    private ActivityResultLauncher<Intent> createDocumentLauncher;
    private final ExecutorService ioExecutor = Executors.newSingleThreadExecutor();
    private final Handler mainHandler = new Handler(Looper.getMainLooper());

    private String pendingPdfBase64 = null;
    private String pendingPdfFilename = "document.pdf";
    private volatile String pendingOpenedTitle = null;
    private volatile String pendingOpenedContent = null;
    private WebView activePrintWebView = null;
    private Runnable activePrintMonitorRunnable = null;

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

            // Expose AndroidPdf JS interface (SAF & MediaStore based)
            this.bridge.getWebView().addJavascriptInterface(
                new AndroidPdfInterface(this), "AndroidPdf"
            );
        }

        handleIncomingIntent(getIntent());
    }

    @Override
    public void onDestroy() {
        cleanupActivePrintWebView();
        ioExecutor.shutdownNow();
        super.onDestroy();
    }

    private void cleanupActivePrintWebView() {
        if (activePrintMonitorRunnable != null) {
            mainHandler.removeCallbacks(activePrintMonitorRunnable);
            activePrintMonitorRunnable = null;
        }
        if (activePrintWebView != null) {
            activePrintWebView.stopLoading();
            activePrintWebView.destroy();
            activePrintWebView = null;
        }
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        Uri uri = intent.getData();
        if ((Intent.ACTION_VIEW.equals(action) || Intent.ACTION_EDIT.equals(action)) && uri != null) {
            processOpenedUri(uri);
        }
    }

    private void processOpenedUri(final Uri uri) {
        ioExecutor.execute(() -> {
            try {
                String filename = getFileNameFromUri(uri);
                String content = readTextFromUri(uri);
                if (content != null) {
                    this.pendingOpenedTitle = filename;
                    this.pendingOpenedContent = content;
                    notifyJsOpenedFile(filename, content);
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        });
    }

    private String getFileNameFromUri(Uri uri) {
        String result = null;
        if ("content".equals(uri.getScheme())) {
            try (android.database.Cursor cursor = getContentResolver().query(uri, null, null, null, null)) {
                if (cursor != null && cursor.moveToFirst()) {
                    int nameIndex = cursor.getColumnIndex(android.provider.OpenableColumns.DISPLAY_NAME);
                    if (nameIndex != -1) {
                        result = cursor.getString(nameIndex);
                    }
                }
            } catch (Exception e) {
                e.printStackTrace();
            }
        }
        if (result == null) {
            result = uri.getLastPathSegment();
        }
        if (result == null || result.trim().isEmpty()) {
            result = "Opened_Document.md";
        }
        if (!result.toLowerCase().endsWith(".md") && !result.toLowerCase().endsWith(".markdown") && !result.contains(".")) {
            result = result + ".md";
        }
        return result;
    }

    private String readTextFromUri(Uri uri) {
        try (InputStream inputStream = getContentResolver().openInputStream(uri)) {
            if (inputStream == null) {
                return null;
            }
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(inputStream, StandardCharsets.UTF_8))) {
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line).append("\n");
                }
                return sb.toString();
            }
        } catch (Exception e) {
            e.printStackTrace();
            return null;
        }
    }

    private void notifyJsOpenedFile(final String title, final String content) {
        runOnUiThread(() -> {
            if (bridge != null && bridge.getWebView() != null) {
                try {
                    org.json.JSONObject obj = new org.json.JSONObject();
                    obj.put("title", title);
                    obj.put("content", content);
                    String jsonStr = org.json.JSONObject.quote(obj.toString());
                    bridge.getWebView().evaluateJavascript(
                        "if (window.onAndroidFileOpened) { window.onAndroidFileOpened(JSON.parse(" + jsonStr + ")); }",
                        null
                    );
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }
        });
    }

    /**
     * SAFで選択されたURIへ Base64 PDF データを書き込み
     */
    private boolean writePdfToUri(Uri uri, String base64Data) {
        try {
            byte[] pdfBytes = Base64.decode(base64Data, Base64.DEFAULT);
            try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                if (out != null) {
                    out.write(pdfBytes);
                    out.flush();
                    return true;
                }
            }
        } catch (IOException | IllegalArgumentException e) {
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
                    try (OutputStream out = getContentResolver().openOutputStream(uri)) {
                        if (out != null) {
                            out.write(fileBytes);
                            out.flush();
                        }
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
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                fos.write(fileBytes);
                fos.flush();
            }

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
         * アプリ起動時に Intent 経由で開かれた pending ファイル（タイトル・内容）を JSON で返す
         */
        @JavascriptInterface
        public String getPendingOpenedFile() {
            if (pendingOpenedContent != null) {
                try {
                    org.json.JSONObject obj = new org.json.JSONObject();
                    obj.put("title", pendingOpenedTitle != null ? pendingOpenedTitle : "Opened_Document.md");
                    obj.put("content", pendingOpenedContent);
                    pendingOpenedContent = null;
                    pendingOpenedTitle = null;
                    return obj.toString();
                } catch (Exception e) {
                    e.printStackTrace();
                }
            }
            return null;
        }

        /**
         * Android SAF システムファイルピッカー (ACTION_CREATE_DOCUMENT) を起動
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
                    PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                    if (printManager != null && bridge != null && bridge.getWebView() != null) {
                        PrintDocumentAdapter printAdapter = bridge.getWebView().createPrintDocumentAdapter("MD_Math_Studio_Document");
                        printManager.print("MD_Math_Studio_Document", printAdapter, new PrintAttributes.Builder().build());
                    }
                } catch (Exception e) {
                    e.printStackTrace();
                    showToastFromNative("印刷エラー: " + e.getMessage());
                }
            });
        }

        /**
         * Markdownコンテンツのみの独立した HTML を専用 WebView に読み込んで印刷する。
         * PrintJob の完了・キャンセル・失敗を監視してから WebView を破棄する。
         */
        @JavascriptInterface
        public void printHtmlContent(final String htmlContent, final String filename) {
            runOnUiThread(() -> {
                try {
                    cleanupActivePrintWebView();

                    final String rawName = (filename != null && !filename.trim().isEmpty()) ? filename.trim() : "Document";
                    final String jobName = rawName.endsWith(".pdf") ? rawName.substring(0, rawName.length() - 4) : rawName;

                    // 印刷専用の独立 WebView を生成（ローカルファイルアクセス無効化）
                    final WebView printWebView = new WebView(MainActivity.this);
                    activePrintWebView = printWebView;
                    printWebView.getSettings().setJavaScriptEnabled(true);
                    printWebView.getSettings().setLoadWithOverviewMode(true);
                    printWebView.getSettings().setUseWideViewPort(true);
                    printWebView.getSettings().setAllowFileAccess(false);
                    printWebView.getSettings().setAllowContentAccess(false);
                    printWebView.getSettings().setDomStorageEnabled(false);
                    printWebView.setBackgroundColor(Color.WHITE);

                    // WebView のレンダリング完了後に印刷ダイアログを起動
                    printWebView.setWebViewClient(new WebViewClient() {
                        @Override
                        public void onPageFinished(final WebView view, String url) {
                            try {
                                PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                                if (printManager != null) {
                                    PrintDocumentAdapter adapter = view.createPrintDocumentAdapter(jobName);
                                    PrintAttributes attrs = new PrintAttributes.Builder()
                                        .setMediaSize(PrintAttributes.MediaSize.ISO_A4)
                                        .setResolution(new PrintAttributes.Resolution("pdf", "pdf", 600, 600))
                                        .setMinMargins(PrintAttributes.Margins.NO_MARGINS)
                                        .build();
                                    final PrintJob printJob = printManager.print(jobName, adapter, attrs);

                                    final long startTime = System.currentTimeMillis();
                                    final long maxWaitMs = 5 * 60 * 1000L; // 5分上限の安全フォールバック
                                    activePrintMonitorRunnable = new Runnable() {
                                        @Override
                                        public void run() {
                                            boolean finished = (printJob == null)
                                                || printJob.isCompleted()
                                                || printJob.isCancelled()
                                                || printJob.isFailed()
                                                || (System.currentTimeMillis() - startTime > maxWaitMs);
                                            if (finished) {
                                                if (activePrintWebView == view) {
                                                    cleanupActivePrintWebView();
                                                } else {
                                                    view.stopLoading();
                                                    view.destroy();
                                                }
                                            } else {
                                                mainHandler.postDelayed(this, 1000);
                                            }
                                        }
                                    };
                                    mainHandler.postDelayed(activePrintMonitorRunnable, 1500);
                                    return;
                                }
                            } catch (Exception e) {
                                e.printStackTrace();
                                showToastFromNative("印刷エラー: " + e.getMessage());
                            }
                            if (activePrintWebView == view) {
                                cleanupActivePrintWebView();
                            } else {
                                view.stopLoading();
                                view.destroy();
                            }
                        }
                    });

                    // base URL を CDN に設定して KaTeX 等の相対リソースを解決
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
