-- Postis Production Batch 12 (R12-F56 to R12-F60) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_worm_archive_exports_f56" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'WORM_SEALED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_worm_archive_exports_f56_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_worm_archive_exports_f56_tenant_id_idempotency_key_key"
  ON "postis_worm_archive_exports_f56" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_worm_archive_exports_f56_tenant_id_status_deleted_at_idx"
  ON "postis_worm_archive_exports_f56" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_inbox_priority_triage_f57" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PRIORITIZED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_inbox_priority_triage_f57_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_inbox_priority_triage_f57_tenant_id_idempotency_key_key"
  ON "postis_inbox_priority_triage_f57" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_inbox_priority_triage_f57_tenant_id_status_deleted_at_idx"
  ON "postis_inbox_priority_triage_f57" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ab_creative_lab_f58" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ab_creative_lab_f58_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_ab_creative_lab_f58_tenant_id_idempotency_key_key"
  ON "postis_ab_creative_lab_f58" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_ab_creative_lab_f58_tenant_id_status_deleted_at_idx"
  ON "postis_ab_creative_lab_f58" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_community_rule_lints_f59" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'CLEARED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_community_rule_lints_f59_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_community_rule_lints_f59_tenant_id_idempotency_key_key"
  ON "postis_community_rule_lints_f59" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_community_rule_lints_f59_tenant_id_status_deleted_at_idx"
  ON "postis_community_rule_lints_f59" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_cultural_adaptations_f60" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ADAPTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_cultural_adaptations_f60_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_cultural_adaptations_f60_tenant_id_idempotency_key_key"
  ON "postis_cultural_adaptations_f60" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_cultural_adaptations_f60_tenant_id_status_deleted_at_idx"
  ON "postis_cultural_adaptations_f60" ("tenant_id", "status", "deleted_at");
