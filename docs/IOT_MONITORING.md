# IoT Device Monitoring

Watchtower Phase 5 implements read-only multi-tenant IoT telemetry ingestion (`IoTDevicesModule`) across `HTTPS_PUSH`, `MQTT`, `HTTP_POLL`, and `MODBUS_TCP` metadata models.

## 1. Security & Tenant Isolation

- **Independent Device Keys**: Registering an IoT or equipment device returns a single-use raw secret (`wt_iot_...`), stores only `sha256Hash(rawDeviceKey)` (`deviceSecretHash`) plus `deviceKeyPrefix`, and authenticates `POST /api/v1/iot-devices/:deviceId/telemetry` via `X-Device-Key` constant-time validation.
- **MQTT Topic Authorization**: When a telemetry payload includes `topic`, Watchtower rejects any mismatch against the device's configured `mqttTopic` (`403 Forbidden`) so devices cannot inject into other topics or organizations.
- **Payload Caps**: Requests exceeding `DEFAULT_IOT_MAX_PAYLOAD_BYTES` (131,072 bytes / 128 KiB) are rejected with `413 Payload Too Large`.
- **Read-Only Enforcement**: Watchtower never dispatches remote actuator commands, relay switches, alarms, or firmware changes to IoT devices.

## 2. Data Model & Health Transitions

- `IoTDevice`: Tracks `name`, `deviceType`, `category` (`EquipmentCategory`), `protocol` (`IoTProtocol`), `mqttTopic`, `endpointUrl`, `deviceKeyPrefix`, `isOnline`, `lastPingAt`, and `metadataJson` (`readOnlyEnforced: true`).
- `IoTTelemetry`: Stores validated readings (`metric`, `value`, `unit`) and status (`OK`, `DEGRADED`, `ERROR`) indexed by `(deviceId, collectedAt DESC)` and `(organizationId, collectedAt DESC)`.
- Telemetry reporting `ERROR` sets `isOnline = false` and creates a deduplicated `Incident` (`iotDeviceId`); subsequent `OK` telemetry sets `isOnline = true` and resolves open incidents.
