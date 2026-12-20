-- Postis Production Batch 6 (R12-F26 to R12-F30) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_comms_delivery_log_f26" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ENQUEUED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_comms_delivery_log_f26_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_comms_delivery_log_f26_tenant_id_idempotency_key_key"
  ON "postis_comms_delivery_log_f26" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_comms_delivery_log_f26_tenant_id_status_deleted_at_idx"
  ON "postis_comms_delivery_log_f26" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_enterprise_scim_sync_f27" (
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
  CONSTRAINT "postis_enterprise_scim_sync_f27_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_enterprise_scim_sync_f27_tenant_id_idempotency_key_key"
  ON "postis_enterprise_scim_sync_f27" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_enterprise_scim_sync_f27_tenant_id_status_deleted_at_idx"
  ON "postis_enterprise_scim_sync_f27" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_graph_sync_entities_f28" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'INDEXED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_graph_sync_entities_f28_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_graph_sync_entities_f28_tenant_id_idempotency_key_key"
  ON "postis_graph_sync_entities_f28" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_graph_sync_entities_f28_tenant_id_status_deleted_at_idx"
  ON "postis_graph_sync_entities_f28" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_audio_media_sessions_f29" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'STREAMING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_audio_media_sessions_f29_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_audio_media_sessions_f29_tenant_id_idempotency_key_key"
  ON "postis_audio_media_sessions_f29" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_audio_media_sessions_f29_tenant_id_status_deleted_at_idx"
  ON "postis_audio_media_sessions_f29" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ocr_extraction_jobs_f30" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'EXTRACTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ocr_extraction_jobs_f30_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_ocr_extraction_jobs_f30_tenant_id_idempotency_key_key"
  ON "postis_ocr_extraction_jobs_f30" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_ocr_extraction_jobs_f30_tenant_id_status_deleted_at_idx"
  ON "postis_ocr_extraction_jobs_f30" ("tenant_id", "status", "deleted_at");
