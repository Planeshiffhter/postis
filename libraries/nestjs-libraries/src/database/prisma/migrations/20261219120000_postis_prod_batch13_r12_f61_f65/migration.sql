-- Postis Production Batch 13 (R12-F61 to R12-F65) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_crisis_kill_switches_f61" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'FROZEN',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_crisis_kill_switches_f61_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "postis_crisis_kill_switches_f61_tenant_id_idempotency_key_key"
  ON "postis_crisis_kill_switches_f61" ("tenant_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "postis_crisis_kill_switches_f61_tenant_id_status_deleted_at_idx"
  ON "postis_crisis_kill_switches_f61" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ugc_rights_vault_f62" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'CLEARED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ugc_rights_vault_f62_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "postis_ugc_rights_vault_f62_tenant_id_idempotency_key_key"
  ON "postis_ugc_rights_vault_f62" ("tenant_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "postis_ugc_rights_vault_f62_tenant_id_status_deleted_at_idx"
  ON "postis_ugc_rights_vault_f62" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_exec_client_reports_f63" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'GENERATED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_exec_client_reports_f63_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "postis_exec_client_reports_f63_tenant_id_idempotency_key_key"
  ON "postis_exec_client_reports_f63" ("tenant_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "postis_exec_client_reports_f63_tenant_id_status_deleted_at_idx"
  ON "postis_exec_client_reports_f63" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_newsletter_digests_f64" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DIGEST_READY',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_newsletter_digests_f64_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "postis_newsletter_digests_f64_tenant_id_idempotency_key_key"
  ON "postis_newsletter_digests_f64" ("tenant_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "postis_newsletter_digests_f64_tenant_id_status_deleted_at_idx"
  ON "postis_newsletter_digests_f64" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_bulk_post_sync_f65" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SYNCED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_bulk_post_sync_f65_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "postis_bulk_post_sync_f65_tenant_id_idempotency_key_key"
  ON "postis_bulk_post_sync_f65" ("tenant_id", "idempotency_key");

CREATE INDEX IF NOT EXISTS "postis_bulk_post_sync_f65_tenant_id_status_deleted_at_idx"
  ON "postis_bulk_post_sync_f65" ("tenant_id", "status", "deleted_at");
