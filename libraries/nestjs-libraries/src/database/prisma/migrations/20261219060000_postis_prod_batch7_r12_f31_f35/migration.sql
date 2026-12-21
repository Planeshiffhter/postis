-- Postis Production Batch 7 (R12-F31 to R12-F35) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_deployment_release_meta_f31" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'RECONCILED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_deployment_release_meta_f31_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_deployment_release_meta_f31_tenant_id_idempotency_key_key"
  ON "postis_deployment_release_meta_f31" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_deployment_release_meta_f31_tenant_id_status_deleted_at_idx"
  ON "postis_deployment_release_meta_f31" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_installed_extensions_f32" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_installed_extensions_f32_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_installed_extensions_f32_tenant_id_idempotency_key_key"
  ON "postis_installed_extensions_f32" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_installed_extensions_f32_tenant_id_status_deleted_at_idx"
  ON "postis_installed_extensions_f32" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_i18n_override_bundles_f33" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PUBLISHED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_i18n_override_bundles_f33_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_i18n_override_bundles_f33_tenant_id_idempotency_key_key"
  ON "postis_i18n_override_bundles_f33" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_i18n_override_bundles_f33_tenant_id_status_deleted_at_idx"
  ON "postis_i18n_override_bundles_f33" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_mobile_sync_cursors_f34" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SYNCED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_mobile_sync_cursors_f34_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_mobile_sync_cursors_f34_tenant_id_idempotency_key_key"
  ON "postis_mobile_sync_cursors_f34" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_mobile_sync_cursors_f34_tenant_id_status_deleted_at_idx"
  ON "postis_mobile_sync_cursors_f34" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_autonomous_agent_runs_f35" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PLANNED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_autonomous_agent_runs_f35_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_autonomous_agent_runs_f35_tenant_id_idempotency_key_key"
  ON "postis_autonomous_agent_runs_f35" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_autonomous_agent_runs_f35_tenant_id_status_deleted_at_idx"
  ON "postis_autonomous_agent_runs_f35" ("tenant_id", "status", "deleted_at");
