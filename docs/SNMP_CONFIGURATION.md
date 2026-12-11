# SNMPv3 Security & Configuration

Watchtower uses `net-snmp` for cross-platform TypeScript SNMP polling and enforces **SNMPv3** security defaults.

## 1. Secure-by-Default Policy

- **Default Version**: `v3` (`SnmpSecurityLevel.AUTH_PRIV` with `SHA256` authentication and `AES` privacy encryption).
- **Supported V3 Protocols**:
  - `snmpSecurityLevel`: `AUTH_PRIV` (recommended), `AUTH_NO_PRIV`, `NO_AUTH_NO_PRIV`.
  - `snmpAuthProtocol`: `SHA256`, `SHA512`, `SHA`, `MD5`.
  - `snmpPrivProtocol`: `AES`, `DES`.
- **Legacy SNMPv2c Opt-In**: Requests passing `snmpVersion: 'v2c'` are rejected by [advanced.validator.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/validators/src/advanced.validator.ts) (`400 Bad Request`) unless the administrator explicitly supplies `allowLegacySnmp: true` alongside `snmpCommunity` to acknowledge plaintext community string risk. SNMPv1 is not enabled.

## 2. Credential Encryption & Non-Disclosure

- Every sensitive SNMP field (`snmpUsernameEnc`, `snmpAuthPassEnc`, `snmpPrivPassEnc`, `snmpCommunityEnc`) is encrypted before persistence using AES-256-GCM (`encryptSecret(plaintext, ENCRYPTION_KEY)`) in [encryption.util.ts](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/packages/monitoring/src/encryption.util.ts) with a fresh 96-bit random IV and GCM authentication tag (`enc:v1:<iv>:<tag>:<ciphertext>`).
- Passphrases and community strings are **never returned** in list, detail, poll, audit, or Swagger API responses, and are decrypted only in memory immediately prior to issuing a `net-snmp` session call.

## 3. API Endpoints

- `POST /api/v1/organizations/:organizationId/network-devices` (`MONITOR_WRITE`)
- `GET /api/v1/organizations/:organizationId/network-devices` (`MONITOR_READ`)
- `GET /api/v1/organizations/:organizationId/network-devices/:deviceId` (`MONITOR_READ`)
- `GET /api/v1/organizations/:organizationId/network-devices/:deviceId/metrics` (`MONITOR_READ`)
- `POST /api/v1/organizations/:organizationId/network-devices/:deviceId/poll` (`MONITOR_WRITE`)
- `DELETE /api/v1/organizations/:organizationId/network-devices/:deviceId` (`MONITOR_WRITE`)
