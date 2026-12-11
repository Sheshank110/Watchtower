# Physical Equipment & IP Camera Monitoring

Watchtower models physical infrastructure (IP cameras, UPS/power systems, environmental rack sensors, and industrial equipment) under a strict **read-only, non-invasive health monitoring contract**.

## 1. Supported Capabilities

- **IP Camera Health** (`EquipmentCategory.IP_CAMERA`, `IntegrationCategory.CAMERA`):
  - Reachability probes via vendor HTTP/HTTPS health endpoints (`httpVendorHealthAdapter`) and SNMP/MQTT health telemetry (`ir_illuminator_ok`, temperature, uptime).
  - Incident lifecycle creation on offline/error state and automatic resolution on recovery.
- **Power & Environmental Equipment** (`EquipmentCategory.UPS_POWER`, `EquipmentCategory.ENV_SENSOR`, `EquipmentCategory.INDUSTRIAL`):
  - Temperature, humidity, battery charge, power load, and operational health tracking.
  - Endpoint SSRF protection forbidding embedded URL credentials and blocking private IP targets unless explicitly opted in.

## 2. Explicit Safety Prohibitions

1. **Zero Video Footage Capture**: Watchtower never streams, records, proxies, or stores camera video/RTSP frames or still images.
2. **Zero Physical Control**: Watchtower never issues door-lock, alarm, relay, HVAC actuation, PTZ movement, or reboot commands to physical equipment.
