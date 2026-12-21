-- Postis Production Batch 8 (R12-F36 to R12-F40) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_regional_shard_directory_f36" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ROUTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_regional_shard_directory_f36_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_regional_shard_directory_f36_tenant_id_idempotency_key_key"
  ON "postis_regional_shard_directory_f36" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_regional_shard_directory_f36_tenant_id_status_deleted_at_idx"
  ON "postis_regional_shard_directory_f36" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ecosystem_federation_links_f37" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'NEGOTIATED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ecosystem_federation_links_f37_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_ecosystem_federation_links_f37_tenant_id_idempotency_key_key"
  ON "postis_ecosystem_federation_links_f37" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_ecosystem_federation_links_f37_tenant_id_status_deleted_at_idx"
  ON "postis_ecosystem_federation_links_f37" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_web_workspace_sessions_f38" (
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
  CONSTRAINT "postis_web_workspace_sessions_f38_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_web_workspace_sessions_f38_tenant_id_idempotency_key_key"
  ON "postis_web_workspace_sessions_f38" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_web_workspace_sessions_f38_tenant_id_status_deleted_at_idx"
  ON "postis_web_workspace_sessions_f38" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_desktop_sync_state_f39" (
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
  CONSTRAINT "postis_desktop_sync_state_f39_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_desktop_sync_state_f39_tenant_id_idempotency_key_key"
  ON "postis_desktop_sync_state_f39" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_desktop_sync_state_f39_tenant_id_status_deleted_at_idx"
  ON "postis_desktop_sync_state_f39" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_platform_integration_bindings_f40" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'BOUND',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_platform_integration_bindings_f40_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_platform_integration_bindings_f40_tenant_id_idempotency_key_key"
  ON "postis_platform_integration_bindings_f40" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_platform_integration_bindings_f40_tenant_id_status_deleted_at_idx"
  ON "postis_platform_integration_bindings_f40" ("tenant_id", "status", "deleted_at");
