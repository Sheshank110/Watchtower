#!/usr/bin/env sh
# Watchtower Production PostgreSQL Encrypted Backup Script
# Uses pg_dump + gzip + AES-256-CBC/PBKDF2 (OpenSSL) + SHA-256 integrity manifest.
set -eu

: "${DATABASE_URL:?DATABASE_URL must be set}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be set}"

BACKUP_DIR="${BACKUP_DIR:-/var/backups/watchtower}"
RETENTION_DAYS="${BACKUP_RETENTION_DAYS:-30}"
TIMESTAMP="$(date -u +%Y%m%dT%H%M%SZ)"
DUMP_FILE="${BACKUP_DIR}/watchtower_${TIMESTAMP}.dump"
ENC_FILE="${DUMP_FILE}.enc"
SHA_FILE="${ENC_FILE}.sha256"

mkdir -p "${BACKUP_DIR}"
chmod 700 "${BACKUP_DIR}"

echo "[watchtower-backup] Starting pg_dump at ${TIMESTAMP}..."
pg_dump --format=custom --compress=9 --no-owner --no-acl "${DATABASE_URL}" -f "${DUMP_FILE}"

echo "[watchtower-backup] Encrypting dump archive..."
openssl enc -aes-256-cbc -pbkdf2 -salt \
  -pass env:BACKUP_ENCRYPTION_KEY \
  -in "${DUMP_FILE}" -out "${ENC_FILE}"
rm -f "${DUMP_FILE}"

chmod 600 "${ENC_FILE}"
sha256sum "${ENC_FILE}" > "${SHA_FILE}"

echo "[watchtower-backup] Pruning backups older than ${RETENTION_DAYS} days..."
find "${BACKUP_DIR}" -type f \( -name "watchtower_*.dump.enc" -o -name "watchtower_*.dump.enc.sha256" \) -mtime +"${RETENTION_DAYS}" -delete

echo "[watchtower-backup] Completed: ${ENC_FILE}"
