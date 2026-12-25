package cn.dsh.pocket;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.os.Bundle;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.SurfaceHolder;
import android.view.SurfaceView;
import android.view.View;
import android.view.Window;
import android.widget.Button;
import android.widget.FrameLayout;
import android.widget.TextView;

import com.google.zxing.BinaryBitmap;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;

import java.util.Arrays;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Minimal camera QR scanner for pairing. The decoded text is validated by the
 * web layer with the same parser used for pasted pairing links; this activity
 * accepts any QR and never opens URLs itself.
 */
public final class QrScanActivity extends Activity implements SurfaceHolder.Callback {
    public static final String EXTRA_RESULT = "qr_result";
    private static final int CAMERA_PERMISSION_REQUEST = 5301;
    private static final long DECODE_INTERVAL_MS = 180;

    private SurfaceView previewView;
    private TextView statusText;
    private Camera camera;
    private boolean surfaceReady = false;
    private volatile boolean finished = false;
    private int previewWidth = 0;
    private int previewHeight = 0;
    private long lastDecodeAt = 0;

    private final AtomicBoolean decoding = new AtomicBoolean(false);
    private final MultiFormatReader reader = new MultiFormatReader();
    private ExecutorService decoder;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        decoder = Executors.newSingleThreadExecutor();
        buildUi();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissions(new String[]{Manifest.permission.CAMERA}, CAMERA_PERMISSION_REQUEST);
        }
    }

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private void buildUi() {
        Window window = getWindow();
        window.setStatusBarColor(Color.BLACK);
        window.setNavigationBarColor(Color.BLACK);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        previewView = new SurfaceView(this);
        previewView.getHolder().addCallback(this);
        root.addView(previewView, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));

        // A simple viewfinder square. Scanning also works when the code is
        // outside this square; it is a visual aim guide only.
        View frame = new View(this);
        GradientDrawable border = new GradientDrawable();
        border.setColor(Color.TRANSPARENT);
        border.setCornerRadius(dp(22));
        border.setStroke(dp(2), Color.argb(235, 255, 255, 255));
        frame.setBackground(border);
        FrameLayout.LayoutParams frameParams = new FrameLayout.LayoutParams(dp(240), dp(240), Gravity.CENTER);
        frameParams.topMargin = -dp(36);
        root.addView(frame, frameParams);

        TextView title = new TextView(this);
        title.setText("扫描配对码");
        title.setTextColor(Color.WHITE);
        title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        title.setGravity(Gravity.CENTER);
        FrameLayout.LayoutParams titleParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP | Gravity.CENTER_HORIZONTAL);
        titleParams.topMargin = dp(18);
        titleParams.leftMargin = dp(64);
        titleParams.rightMargin = dp(64);
        root.addView(title, titleParams);

        Button cancel = new Button(this);
        cancel.setText("取消");
        cancel.setAllCaps(false);
        cancel.setTextColor(Color.WHITE);
        cancel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16);
        cancel.setBackgroundColor(Color.argb(120, 0, 0, 0));
        cancel.setMinHeight(dp(44));
        cancel.setMinimumHeight(dp(44));
        cancel.setMinWidth(dp(64));
        cancel.setPadding(dp(16), 0, dp(16), 0);
        cancel.setOnClickListener(view -> finishCancelled());
        FrameLayout.LayoutParams cancelParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, dp(44), Gravity.TOP | Gravity.END);
        cancelParams.topMargin = dp(8);
        cancelParams.rightMargin = dp(12);
        root.addView(cancel, cancelParams);

        statusText = new TextView(this);
        statusText.setText("对准电脑配对中心上的二维码\n识别后会自动返回手机并连接");
        statusText.setTextColor(Color.argb(235, 255, 255, 255));
        statusText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        statusText.setGravity(Gravity.CENTER);
        statusText.setLineSpacing(0, 1.25f);
        statusText.setPadding(dp(16), dp(12), dp(16), dp(12));
        statusText.setBackgroundColor(Color.argb(140, 0, 0, 0));
        FrameLayout.LayoutParams statusParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        statusParams.bottomMargin = dp(64);
        statusParams.leftMargin = dp(24);
        statusParams.rightMargin = dp(24);
        root.addView(statusText, statusParams);

        setContentView(root);
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] grantResults) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode != CAMERA_PERMISSION_REQUEST || finished) return;
        boolean granted = grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
        if (granted) {
            maybeStartCamera();
        } else {
            statusText.setText("无法使用相机，请在系统设置中允许 DSH Pocket 使用相机。");
        }
    }

    @Override
    public void surfaceCreated(SurfaceHolder holder) {
        surfaceReady = true;
        maybeStartCamera();
    }

    @Override
    public void surfaceChanged(SurfaceHolder holder, int format, int width, int height) {
        // Camera preview size is fixed at start; no action needed.
    }

    @Override
    public void surfaceDestroyed(SurfaceHolder holder) {
        surfaceReady = false;
        releaseCamera();
    }

    @SuppressWarnings("deprecation")
    private void maybeStartCamera() {
        if (finished || camera != null || !surfaceReady) return;
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) return;
        try {
            if (Camera.getNumberOfCameras() <= 0) {
                statusText.setText("这台设备没有可用的相机。");
                return;
            }
            int cameraId = 0;
            Camera.CameraInfo info = new Camera.CameraInfo();
            for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                Camera.getCameraInfo(i, info);
                if (info.facing == Camera.CameraInfo.CAMERA_FACING_BACK) {
                    cameraId = i;
                    break;
                }
            }
            camera = Camera.open(cameraId);
            if (camera == null) {
                statusText.setText("无法打开相机，请稍后重试。");
                return;
            }
            Camera.Parameters parameters = camera.getParameters();
            List<String> focusModes = parameters.getSupportedFocusModes();
            if (focusModes != null && focusModes.contains(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE)) {
                parameters.setFocusMode(Camera.Parameters.FOCUS_MODE_CONTINUOUS_PICTURE);
            }
            camera.setParameters(parameters);
            Camera.Size previewSize = camera.getParameters().getPreviewSize();
            previewWidth = previewSize.width;
            previewHeight = previewSize.height;
            camera.setDisplayOrientation(90);
            camera.setPreviewDisplay(previewView.getHolder());
            camera.setPreviewCallback(this::onPreviewFrame);
            camera.startPreview();
        } catch (Throwable error) {
            releaseCamera();
            statusText.setText("无法打开相机，请检查相机是否被其它应用占用。");
        }
    }

    @SuppressWarnings("deprecation")
    private void releaseCamera() {
        Camera active = camera;
        camera = null;
        if (active == null) return;
        try {
            active.setPreviewCallback(null);
            active.stopPreview();
        } catch (Throwable ignored) {}
        try {
            active.release();
        } catch (Throwable ignored) {}
    }

    private void onPreviewFrame(byte[] data, Camera source) {
        if (finished || data == null || previewWidth <= 0 || previewHeight <= 0) return;
        long now = System.currentTimeMillis();
        if (now - lastDecodeAt < DECODE_INTERVAL_MS) return;
        lastDecodeAt = now;
        if (!decoding.compareAndSet(false, true)) return;
        final int width = previewWidth;
        final int height = previewHeight;
        final byte[] copy;
        try {
            copy = Arrays.copyOf(data, data.length);
        } catch (Throwable error) {
            decoding.set(false);
            return;
        }
        decoder.execute(() -> {
            try {
                String text = decodeFrame(copy, width, height);
                if (text != null && !text.isEmpty()) {
                    runOnUiThread(() -> finishWithResult(text));
                }
            } catch (Throwable ignored) {
            } finally {
                decoding.set(false);
            }
        });
    }

    private String decodeFrame(byte[] data, int width, int height) {
        String text = decodeY(data, width, height);
        if (text != null) return text;
        // The sensor's frames are normally landscape while the phone is held
        // portrait. A cheap Y-plane rotation lets ZXing see the QR upright.
        byte[] rotated = rotateYClockwise(data, width, height);
        return decodeY(rotated, height, width);
    }

    private String decodeY(byte[] yPlane, int width, int height) {
        if (yPlane == null || yPlane.length < width * height) return null;
        try {
            PlanarYUVLuminanceSource source = new PlanarYUVLuminanceSource(
                    yPlane, width, height, 0, 0, width, height, false);
            BinaryBitmap bitmap = new BinaryBitmap(new HybridBinarizer(source));
            Result result = reader.decodeWithState(bitmap);
            return result == null ? null : result.getText();
        } catch (Throwable notFound) {
            return null;
        } finally {
            reader.reset();
        }
    }

    private static byte[] rotateYClockwise(byte[] data, int width, int height) {
        int rotatedWidth = height;
        byte[] rotated = new byte[width * height];
        for (int y = 0; y < height; y++) {
            int row = y * width;
            for (int x = 0; x < width; x++) {
                int destinationX = height - 1 - y;
                int destinationY = x;
                rotated[destinationY * rotatedWidth + destinationX] = data[row + x];
            }
        }
        return rotated;
    }

    private void finishWithResult(String text) {
        if (finished) return;
        finished = true;
        releaseCamera();
        Intent result = new Intent();
        result.putExtra(EXTRA_RESULT, text);
        setResult(RESULT_OK, result);
        finish();
    }

    private void finishCancelled() {
        if (finished) return;
        finished = true;
        releaseCamera();
        setResult(RESULT_CANCELED);
        finish();
    }

    @Override
    public void onBackPressed() {
        finishCancelled();
    }

    @Override
    protected void onPause() {
        releaseCamera();
        super.onPause();
    }

    @Override
    protected void onResume() {
        super.onResume();
        maybeStartCamera();
    }

    @Override
    protected void onDestroy() {
        finished = true;
        releaseCamera();
        if (decoder != null) decoder.shutdownNow();
        super.onDestroy();
    }
}
