-- CreateEnum
CREATE TYPE "CheckOutcome" AS ENUM ('SUCCESS', 'FAILURE', 'TIMEOUT', 'ERROR');

-- CreateEnum
CREATE TYPE "DnsRecordType" AS ENUM ('A', 'AAAA', 'CNAME', 'MX', 'TXT');

-- CreateEnum
CREATE TYPE "DomainVerificationStatus" AS ENUM ('PENDING', 'VERIFIED');

-- AlterEnum
ALTER TYPE "IncidentStatus" ADD VALUE IF NOT EXISTS 'OPEN';

-- AlterEnum
ALTER TYPE "MonitorStatus" ADD VALUE IF NOT EXISTS 'UNKNOWN';
ALTER TYPE "MonitorStatus" ADD VALUE IF NOT EXISTS 'MAINTENANCE';

-- AlterEnum
ALTER TYPE "MonitorType" ADD VALUE IF NOT EXISTS 'API';
