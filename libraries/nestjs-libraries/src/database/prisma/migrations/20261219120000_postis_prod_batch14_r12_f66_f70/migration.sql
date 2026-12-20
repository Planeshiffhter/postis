-- Postis Production Batch 14 (R12-F66 to R12-F70, Issue #2)

CREATE TABLE IF NOT EXISTS "postis_wcag_alt_caption_f66" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'COMPLIANT',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_wcag_alt_caption_f66_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_wcag_alt_caption_f66_tenant_id_idempotency_key_key"
  ON "postis_wcag_alt_caption_f66"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_wcag_alt_caption_f66_tenant_id_status_deleted_at_idx"
  ON "postis_wcag_alt_caption_f66"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_deal_signal_listening_f67" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SQL_QUALIFIED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_deal_signal_listening_f67_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_deal_signal_listening_f67_tenant_id_idempotency_key_key"
  ON "postis_deal_signal_listening_f67"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_deal_signal_listening_f67_tenant_id_status_deleted_at_idx"
  ON "postis_deal_signal_listening_f67"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_agency_brand_billing_f68" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'INVOICE_DRAFTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_agency_brand_billing_f68_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_agency_brand_billing_f68_tenant_id_idempotency_key_key"
  ON "postis_agency_brand_billing_f68"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_agency_brand_billing_f68_tenant_id_status_deleted_at_idx"
  ON "postis_agency_brand_billing_f68"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_oauth_token_health_f69" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'HEALTHY',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_oauth_token_health_f69_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_oauth_token_health_f69_tenant_id_idempotency_key_key"
  ON "postis_oauth_token_health_f69"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_oauth_token_health_f69_tenant_id_status_deleted_at_idx"
  ON "postis_oauth_token_health_f69"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_enterprise_mcp_guard_f70" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DRAFT_CREATED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_enterprise_mcp_guard_f70_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_enterprise_mcp_guard_f70_tenant_id_idempotency_key_key"
  ON "postis_enterprise_mcp_guard_f70"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_enterprise_mcp_guard_f70_tenant_id_status_deleted_at_idx"
  ON "postis_enterprise_mcp_guard_f70"("tenant_id", "status", "deleted_at");
