# WATCHTOWER — Database Backup & Recovery Verification

## 1. Automated Production Tooling

- **Backup Script**: [scripts/backup-postgres.sh](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/scripts/backup-postgres.sh) runs `pg_dump --format=custom --compress=9`, encrypts the archive (`watchtower_<UTC>.dump.enc`), generates a `.sha256` checksum manifest, sets `0600` permissions, and prunes archives older than `BACKUP_RETENTION_DAYS` (default `30`).
- **Restore Script**: [scripts/restore-postgres.sh](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/scripts/restore-postgres.sh) validates the `.sha256` manifest, decrypts the archive into a `0600` temporary file (cleaned on exit), and restores inside `--single-transaction` using `pg_restore --clean --if-exists`.

## 2. Actual Restoration Verification Executed (`docs/BACKUP_RESTORE_REPORT.json`)

Executed [scripts/db-backup-restore.js](file:///d:/Sheshank-projects/Web%20dev/Projects/Watchtower/scripts/db-backup-restore.js) against two clean PostgreSQL 18.7 databases (`watchtower_source` -> `watchtower_restored`):
- **Encrypted Archive Size**: `1,854` bytes (gzip + AES-256-GCM)
- **SHA-256 Checksum**: `c1e0309eb57080ec543f8a879856cdc75002115647a5fc2d977322c3d91cc6f7`
- **Tamper Rejection Check**: Mutating 1 ciphertext byte caused AES-256-GCM authentication-tag rejection (`aes256GcmTamperRejected: true`).
- **Backup Duration / Restore Duration**: `17 ms` / `265 ms` (total exercise `18,260 ms` including DB init & migrations).
- **Entity & Retention Integrity Verified**:
  - Restored `users: 1`, `organizations: 1`, `monitors: 1`, `checksBeforeRetention: 2`, `invoicesPreserved: 1`, `auditLogsPreserved: 1`.
  - Exercised 90-day check pruning (`checksAfter90dRetention: 1`) while verifying financial `Invoice` and `AuditLog` records remained untouched (`1/1`).
- **Limitation**: Local Windows dev host uses `db-backup-restore.js` logical snapshot encryption because `embedded-postgres` does not ship `pg_dump.exe`; production Linux containers (`postgres:16-alpine`) run native `pg_dump`/`pg_restore` via `backup-postgres.sh`/`restore-postgres.sh`.
