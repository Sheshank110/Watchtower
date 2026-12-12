#!/usr/bin/env sh
# Watchtower Production PostgreSQL Encrypted Restore Script
# Verifies SHA-256 checksum, decrypts backup archive, and restores via pg_restore.
set -eu

if [ "$#" -lt 1 ]; then
  echo "Usage: $0 <path-to-watchtower_*.dump.enc>" >&2
  exit 1
fi

ENC_FILE="$1"
SHA_FILE="${ENC_FILE}.sha256"
: "${TARGET_DATABASE_URL:?TARGET_DATABASE_URL must be set (use isolated/staging target DB)}"
: "${BACKUP_ENCRYPTION_KEY:?BACKUP_ENCRYPTION_KEY must be set}"

if [ -f "${SHA_FILE}" ]; then
  echo "[watchtower-restore] Verifying SHA-256 integrity..."
  sha256sum -c "${SHA_FILE}"
fi

TMP_DUMP="$(mktemp /tmp/wt_restore_XXXXXX.dump)"
trap 'rm -f "${TMP_DUMP}"' EXIT INT TERM

echo "[watchtower-restore] Decrypting backup archive..."
openssl enc -d -aes-256-cbc -pbkdf2 \
  -pass env:BACKUP_ENCRYPTION_KEY \
  -in "${ENC_FILE}" -out "${TMP_DUMP}"

echo "[watchtower-restore] Restoring into TARGET_DATABASE_URL..."
pg_restore --clean --if-exists --no-owner --no-acl --single-transaction \
  -d "${TARGET_DATABASE_URL}" "${TMP_DUMP}"

echo "[watchtower-restore] Restoration complete. Run application smoke verification before routing traffic."
