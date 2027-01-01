-- Postis Production Batch 4 Migration (R12-F16 through R12-F20)
-- Part of #1 (R12-F16, R12-F17, R12-F18, R12-F19, R12-F20)

CREATE TABLE IF NOT EXISTS "postis_api_key_grants_f16" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_api_key_grants_f16_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_api_key_grants_f16_tenant_id_idempotency_key_key"
  ON "postis_api_key_grants_f16"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_api_key_grants_f16_tenant_id_status_deleted_at_idx"
  ON "postis_api_key_grants_f16"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_storage_partition_catalog_f17" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PROVISIONED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_storage_partition_catalog_f17_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_storage_partition_catalog_f17_tenant_id_idempotency_key_key"
  ON "postis_storage_partition_catalog_f17"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_storage_partition_catalog_f17_tenant_id_status_deleted_at_idx"
  ON "postis_storage_partition_catalog_f17"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_security_audit_ledger_f18" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SEALED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_security_audit_ledger_f18_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_security_audit_ledger_f18_tenant_id_idempotency_key_key"
  ON "postis_security_audit_ledger_f18"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_security_audit_ledger_f18_tenant_id_status_deleted_at_idx"
  ON "postis_security_audit_ledger_f18"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_onboarding_progress_f19" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'IMPORT_PENDING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_onboarding_progress_f19_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_onboarding_progress_f19_tenant_id_idempotency_key_key"
  ON "postis_onboarding_progress_f19"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_onboarding_progress_f19_tenant_id_status_deleted_at_idx"
  ON "postis_onboarding_progress_f19"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_billing_entitlements_f20" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_billing_entitlements_f20_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_billing_entitlements_f20_tenant_id_idempotency_key_key"
  ON "postis_billing_entitlements_f20"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_billing_entitlements_f20_tenant_id_status_deleted_at_idx"
  ON "postis_billing_entitlements_f20"("tenant_id", "status", "deleted_at");
