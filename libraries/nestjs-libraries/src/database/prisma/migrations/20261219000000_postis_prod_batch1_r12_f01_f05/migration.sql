-- Postis Production Batch 1 Migration (R12-F01 through R12-F05)
-- Part of #1 (R12-F01, R12-F02, R12-F03, R12-F04, R12-F05)

CREATE TABLE IF NOT EXISTS "postis_core_f01_state_f01" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f01_state_f01_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f01_state_f01_tenant_id_idempotency_key_key"
  ON "postis_core_f01_state_f01"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f01_state_f01_tenant_id_status_deleted_at_idx"
  ON "postis_core_f01_state_f01"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f02_state_f02" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DRAFT',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f02_state_f02_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f02_state_f02_tenant_id_idempotency_key_key"
  ON "postis_core_f02_state_f02"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f02_state_f02_tenant_id_status_deleted_at_idx"
  ON "postis_core_f02_state_f02"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f03_state_f03" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f03_state_f03_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f03_state_f03_tenant_id_idempotency_key_key"
  ON "postis_core_f03_state_f03"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f03_state_f03_tenant_id_status_deleted_at_idx"
  ON "postis_core_f03_state_f03"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f03_video_assets" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "job_id" TEXT NOT NULL,
  "scene_index" INTEGER NOT NULL,
  "caption" TEXT NOT NULL,
  "duration_sec" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f03_video_assets_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "postis_core_f03_video_assets_tenant_id_job_id_deleted_at_idx"
  ON "postis_core_f03_video_assets"("tenant_id", "job_id", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f04_state_f04" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'RUNNING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f04_state_f04_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f04_state_f04_tenant_id_idempotency_key_key"
  ON "postis_core_f04_state_f04"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f04_state_f04_tenant_id_status_deleted_at_idx"
  ON "postis_core_f04_state_f04"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f05_state_f05" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f05_state_f05_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f05_state_f05_tenant_id_idempotency_key_key"
  ON "postis_core_f05_state_f05"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f05_state_f05_tenant_id_status_deleted_at_idx"
  ON "postis_core_f05_state_f05"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f05_inbox_messages" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "cluster_id" TEXT NOT NULL,
  "message_id" TEXT NOT NULL,
  "channel" TEXT NOT NULL,
  "author_handle" TEXT NOT NULL,
  "body" TEXT NOT NULL,
  "priority" TEXT NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f05_inbox_messages_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f05_inbox_messages_tenant_id_message_id_key"
  ON "postis_core_f05_inbox_messages"("tenant_id", "message_id");
CREATE INDEX IF NOT EXISTS "postis_core_f05_inbox_messages_tenant_id_cluster_id_deleted_at_idx"
  ON "postis_core_f05_inbox_messages"("tenant_id", "cluster_id", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_tenant_quota_ledger" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "feature_id" TEXT NOT NULL,
  "entity_id" TEXT NOT NULL,
  "units" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "postis_tenant_quota_ledger_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "postis_tenant_quota_ledger_tenant_id_feature_id_created_at_idx"
  ON "postis_tenant_quota_ledger"("tenant_id", "feature_id", "created_at");
