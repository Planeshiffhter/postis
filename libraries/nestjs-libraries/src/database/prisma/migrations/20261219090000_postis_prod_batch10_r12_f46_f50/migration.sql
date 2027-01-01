-- Postis Production Batch 10 (R12-F46 to R12-F50) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_support_ticket_escalations_f46" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ESCALATED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_support_ticket_escalations_f46_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_support_ticket_escalations_f46_tenant_id_idempotency_key_key"
  ON "postis_support_ticket_escalations_f46" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_support_ticket_escalations_f46_tenant_id_status_deleted_at_idx"
  ON "postis_support_ticket_escalations_f46" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_rate_limit_orchestrations_f47" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SCHEDULED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_rate_limit_orchestrations_f47_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_rate_limit_orchestrations_f47_tenant_id_idempotency_key_key"
  ON "postis_rate_limit_orchestrations_f47" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_rate_limit_orchestrations_f47_tenant_id_status_deleted_at_idx"
  ON "postis_rate_limit_orchestrations_f47" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_exec_ghostwriting_queues_f48" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DRAFT_PENDING_EXEC',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_exec_ghostwriting_queues_f48_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_exec_ghostwriting_queues_f48_tenant_id_idempotency_key_key"
  ON "postis_exec_ghostwriting_queues_f48" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_exec_ghostwriting_queues_f48_tenant_id_status_deleted_at_idx"
  ON "postis_exec_ghostwriting_queues_f48" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_thread_carousel_compilations_f49" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'COMPILED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_thread_carousel_compilations_f49_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_thread_carousel_compilations_f49_tenant_id_idempotency_key_key"
  ON "postis_thread_carousel_compilations_f49" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_thread_carousel_compilations_f49_tenant_id_status_deleted_at_idx"
  ON "postis_thread_carousel_compilations_f49" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_first_comment_auto_links_f50" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ARMED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_first_comment_auto_links_f50_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_first_comment_auto_links_f50_tenant_id_idempotency_key_key"
  ON "postis_first_comment_auto_links_f50" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_first_comment_auto_links_f50_tenant_id_status_deleted_at_idx"
  ON "postis_first_comment_auto_links_f50" ("tenant_id", "status", "deleted_at");
