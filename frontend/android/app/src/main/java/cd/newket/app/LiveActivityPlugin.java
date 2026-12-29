package cd.newket.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.graphics.Color;
import android.os.Build;
import android.view.View;
import android.widget.RemoteViews;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import com.getcapacitor.JSObject;
import android.Manifest;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;

import java.util.concurrent.ConcurrentHashMap;

@CapacitorPlugin(
    name = "LiveActivityPlugin",
    permissions = {
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class LiveActivityPlugin extends Plugin {

    public static final String CHANNEL_ID = "newket_order_tracking";
    public static final String CHANNEL_NAME = "Suivi de commande en direct";
    public static final String CHANNEL_DESC = "Notifications persistantes de suivi de livraison en direct";

    // Brand palette matching iOS NewKetOrderLiveActivity.swift
    private static final int BRAND_COLOR = Color.rgb(10, 74, 46);      // #0A4A2E
    private static final int ACCENT_MINT = Color.rgb(51, 212, 153);    // #33D499
    private static final int TRACK_GRAY = Color.argb(46, 255, 255, 255); // white 18%
    private static final int CANCELLED_RED = Color.rgb(239, 68, 68);   // #EF4444
    private static final int ICON_MUTED = Color.argb(102, 255, 255, 255); // white 40%

    // Track active notifications per orderId
    private static final ConcurrentHashMap<String, Integer> activeOrders = new ConcurrentHashMap<>();

    @Override
    public void load() {
        super.load();
        createNotificationChannel();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    CHANNEL_NAME,
                    NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription(CHANNEL_DESC);
            channel.enableLights(true);
            channel.setLightColor(BRAND_COLOR);
            channel.setLockscreenVisibility(NotificationCompat.VISIBILITY_PUBLIC);
            channel.setShowBadge(true);

            NotificationManager manager = getContext().getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    // MARK: - isAvailable
    @PluginMethod
    public void isAvailable(PluginCall call) {
        boolean notificationsEnabled = NotificationManagerCompat.from(getContext()).areNotificationsEnabled();
        JSObject ret = new JSObject();
        ret.put("available", true);
        ret.put("enabled", notificationsEnabled);
        ret.put("platform", "android");
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    // MARK: - openNotificationSettings
    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        Context context = getContext();
        try {
            Intent intent = new Intent();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                intent.setAction(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                intent.putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, context.getPackageName());
            } else {
                intent.setAction(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                intent.setData(android.net.Uri.fromParts("package", context.getPackageName(), null));
            }
            intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("success", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Cannot open settings: " + e.getMessage());
        }
    }

    // MARK: - startActivity
    @PluginMethod
    public void startActivity(PluginCall call) {
        String orderId = call.getString("orderId", String.valueOf(System.currentTimeMillis()));
        String orderNumber = call.getString("orderNumber", "#NK-" + orderId);
        String shopName = call.getString("shopName", "NewKet");
        String status = call.getString("status", "PROCESSING");
        String statusTitle = call.getString("statusTitle", "Commande en cours");
        String statusDescription = call.getString("statusDescription", "Votre commande est prise en charge.");
        double progress = call.getDouble("progress", 0.25);
        int currentStep = call.getInt("currentStep", 1);
        int totalSteps = call.getInt("totalSteps", 4);
        String etaText = call.getString("etaText", null);
        boolean isCancelled = Boolean.TRUE.equals(call.getBoolean("isCancelled", false));

        int notifId = getNotificationId(orderId);
        activeOrders.put(orderId, notifId);

        buildAndPostNotification(
                notifId,
                orderId,
                orderNumber,
                shopName,
                statusTitle,
                statusDescription,
                progress,
                currentStep,
                totalSteps,
                etaText,
                isCancelled,
                true // ongoing
        );

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("orderId", orderId);
        call.resolve(ret);
    }

    // MARK: - updateActivity
    @PluginMethod
    public void updateActivity(PluginCall call) {
        String orderId = call.getString("orderId");
        if (orderId == null) {
            call.reject("Missing 'orderId' parameter.");
            return;
        }

        Integer notifId = activeOrders.get(orderId);
        if (notifId == null) {
            notifId = getNotificationId(orderId);
            activeOrders.put(orderId, notifId);
        }

        String orderNumber = call.getString("orderNumber", "#NK-" + orderId);
        String shopName = call.getString("shopName", "NewKet");
        String statusTitle = call.getString("statusTitle", "Mise à jour");
        String statusDescription = call.getString("statusDescription", "");
        double progress = call.getDouble("progress", 0.5);
        int currentStep = call.getInt("currentStep", 2);
        int totalSteps = call.getInt("totalSteps", 4);
        String etaText = call.getString("etaText", null);
        boolean isCancelled = Boolean.TRUE.equals(call.getBoolean("isCancelled", false));

        boolean ongoing = !isCancelled && progress < 1.0;

        buildAndPostNotification(
                notifId,
                orderId,
                orderNumber,
                shopName,
                statusTitle,
                statusDescription,
                progress,
                currentStep,
                totalSteps,
                etaText,
                isCancelled,
                ongoing
        );

        JSObject ret = new JSObject();
        ret.put("success", true);
        ret.put("orderId", orderId);
        call.resolve(ret);
    }

    // MARK: - endActivity
    @PluginMethod
    public void endActivity(PluginCall call) {
        String orderId = call.getString("orderId");
        NotificationManagerCompat notificationManager = NotificationManagerCompat.from(getContext());

        if (orderId != null) {
            Integer notifId = activeOrders.remove(orderId);
            if (notifId != null) {
                notificationManager.cancel(notifId);
            } else {
                notificationManager.cancel(getNotificationId(orderId));
            }
        } else {
            for (Integer notifId : activeOrders.values()) {
                notificationManager.cancel(notifId);
            }
            activeOrders.clear();
        }

        JSObject ret = new JSObject();
        ret.put("success", true);
        call.resolve(ret);
    }

    // MARK: - getDiagnostics
    @PluginMethod
    public void getDiagnostics(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("platform", "android");
        ret.put("osVersion", android.os.Build.VERSION.RELEASE);
        ret.put("sdkInt", android.os.Build.VERSION.SDK_INT);
        ret.put("deviceModel", android.os.Build.MODEL);
        ret.put("activityKitSupported", false);
        ret.put("notificationsSupported", true);
        ret.put("areActivitiesEnabled", androidx.core.app.NotificationManagerCompat.from(getContext()).areNotificationsEnabled());
        ret.put("activeActivitiesCount", activeOrders.size());
        call.resolve(ret);
    }

    private int getNotificationId(String orderId) {
        return Math.abs(orderId.hashCode() % 100000) + 1000;
    }

    private void buildAndPostNotification(
            int notifId,
            String orderId,
            String orderNumber,
            String shopName,
            String statusTitle,
            String statusDescription,
            double progress,
            int currentStep,
            int totalSteps,
            String etaText,
            boolean isCancelled,
            boolean ongoing
    ) {
        Context context = getContext();

        // Tap action: open app on the order details page
        Intent intent = new Intent(context, MainActivity.class);
        intent.setAction(Intent.ACTION_VIEW);
        intent.putExtra("orderId", orderId);
        intent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);

        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(context, notifId, intent, flags);

        // Header and ETA formatting
        String contentTitle = statusTitle;
        if (etaText != null && !etaText.trim().isEmpty()) {
            contentTitle += " • " + etaText;
        }

        // Stepper text summary: e.g. "Étape 3/4 • En route"
        String stepSummary = String.format("Étape %d/%d : %s", currentStep, totalSteps, statusDescription);

        // Select clean vector icon (cart for buyer, shop for seller)
        int iconRes = 0;
        try {
            boolean isVendor = orderNumber != null && (orderNumber.toUpperCase().contains("VENTE"));
            String iconName = isVendor ? "ic_widget_shop" : "ic_widget_cart";
            iconRes = context.getResources().getIdentifier(iconName, "drawable", context.getPackageName());
        } catch (Exception ignored) {}

        if (iconRes == 0) {
            iconRes = context.getApplicationInfo().icon;
        }

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(iconRes)
                .setColor(BRAND_COLOR)
                .setContentTitle(contentTitle)
                .setContentText(stepSummary)
                .setSubText(shopName + " (" + orderNumber + ")")
                .setContentIntent(pendingIntent)
                .setOngoing(ongoing)
                .setOnlyAlertOnce(true)
                .setAutoCancel(!ongoing)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setCategory(NotificationCompat.CATEGORY_PROGRESS)
                .setPriority(ongoing ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT);

        // Apply custom iOS-inspired dark RemoteViews (compact + expanded)
        try {
            String pkg = context.getPackageName();

            RemoteViews compactView = new RemoteViews(pkg, R.layout.notification_live_activity_compact);
            compactView.setTextViewText(R.id.live_compact_title, statusTitle);
            compactView.setTextViewText(R.id.live_compact_subtitle, statusDescription);
            compactView.setTextColor(R.id.live_compact_title, isCancelled ? CANCELLED_RED : Color.WHITE);
            String compactEta = (etaText != null && !etaText.trim().isEmpty())
                    ? etaText
                    : shortStepTitle(currentStep);
            compactView.setTextViewText(R.id.live_compact_eta, compactEta);

            RemoteViews expandedView = new RemoteViews(pkg, R.layout.notification_live_activity_expanded);
            expandedView.setTextViewText(R.id.live_shop_name, shopName);
            expandedView.setTextViewText(R.id.live_order_number, orderNumber);
            expandedView.setTextViewText(R.id.live_status_title, statusTitle);
            expandedView.setTextColor(R.id.live_status_title, isCancelled ? CANCELLED_RED : Color.WHITE);
            expandedView.setTextViewText(R.id.live_status_description, statusDescription);

            if (etaText != null && !etaText.trim().isEmpty()) {
                expandedView.setViewVisibility(R.id.live_eta_container, View.VISIBLE);
                expandedView.setTextViewText(R.id.live_eta_text, etaText);
            } else {
                expandedView.setViewVisibility(R.id.live_eta_container, View.GONE);
            }

            // Update 4-step timeline stepper matching iOS OrderStepperView
            int[] dotIds = {
                    R.id.live_step_1_dot,
                    R.id.live_step_2_dot,
                    R.id.live_step_3_dot,
                    R.id.live_step_4_dot
            };
            int[] iconIds = {
                    R.id.live_step_1_icon,
                    R.id.live_step_2_icon,
                    R.id.live_step_3_icon,
                    R.id.live_step_4_icon
            };
            int[] lineIds = {
                    R.id.live_line_1,
                    R.id.live_line_2,
                    R.id.live_line_3
            };

            for (int i = 0; i < 4; i++) {
                int stepNumber = i + 1;
                boolean isPassed = stepNumber < currentStep;
                boolean isCurrent = stepNumber == currentStep;

                int dotBg;
                int iconColor;
                if (isCancelled) {
                    dotBg = R.drawable.bg_live_dot_cancelled;
                    iconColor = Color.WHITE;
                } else if (isCurrent) {
                    dotBg = R.drawable.bg_live_dot_current;
                    iconColor = Color.BLACK;
                } else if (isPassed) {
                    dotBg = R.drawable.bg_live_dot_passed;
                    iconColor = Color.WHITE;
                } else {
                    dotBg = R.drawable.bg_live_dot_pending;
                    iconColor = ICON_MUTED;
                }

                expandedView.setInt(dotIds[i], "setBackgroundResource", dotBg);
                expandedView.setInt(iconIds[i], "setColorFilter", iconColor);

                if (i < 3) {
                    int lineColor = (!isCancelled && stepNumber < currentStep) ? ACCENT_MINT : TRACK_GRAY;
                    expandedView.setInt(lineIds[i], "setBackgroundColor", lineColor);
                }
            }

            builder.setCustomContentView(compactView)
                   .setCustomBigContentView(expandedView)
                   .setCustomHeadsUpContentView(compactView);
        } catch (Exception ignored) {
            // Fallback to default progress bar if custom RemoteViews fail
            if (ongoing && progress >= 0.0 && progress <= 1.0) {
                int progressPercent = (int) Math.round(progress * 100);
                builder.setProgress(100, progressPercent, false);
            } else {
                builder.setProgress(0, 0, false);
            }
        }

        try {
            NotificationManagerCompat.from(context).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
            // Android 13 POST_NOTIFICATIONS permission not granted
        }
    }

    private String shortStepTitle(int step) {
        switch (step) {
            case 1: return "Validé";
            case 2: return "Prêt";
            case 3: return "En route";
            case 4: return "Livré";
            default: return "Suivi";
        }
    }
}
