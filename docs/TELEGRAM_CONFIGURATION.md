# Telegram Bot Notifications Configuration

Watchtower integrates with the official Telegram Bot API (`POST ${TELEGRAM_API_BASE_URL}/bot<token>/sendMessage`) via [notification.dispatcher.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/notification.dispatcher.ts).

## 1. Setup & Credential Protection

1. Navigate to `/notifications` and click **Add Channel → TELEGRAM**.
2. Supply your Bot API token (`botToken`) and target group/channel `chatId`.
3. Watchtower encrypts both fields inside `NotificationChannel.configEnc` using AES-256-GCM and exposes only a masked prefix (`secretPrefix`).
4. Click **Test** (`POST /api/v1/organizations/:organizationId/notification-channels/:channelId/test`) to verify delivery and record status in `NotificationDelivery`.

## 2. Controlled Test Fixture Mode

When live external Telegram Bot credentials are unavailable in offline or CI environments, setting `isTestFixture: true` runs local validation cleanly and marks test delivery without claiming live upstream Telegram Cloud verification. Local HTTP tests (`notification.dispatcher.spec.ts`) verify JSON payload formatting and `chat_id` delivery against a local `node:http` Bot API stub.
