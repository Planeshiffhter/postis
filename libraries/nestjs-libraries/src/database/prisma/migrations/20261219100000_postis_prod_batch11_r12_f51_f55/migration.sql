-- Postis Production Batch 11 (R12-F51 to R12-F55) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_evergreen_recycle_queue_f51" (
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
  CONSTRAINT "postis_evergreen_recycle_queue_f51_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_evergreen_recycle_queue_f51_tenant_id_idempotency_key_key"
  ON "postis_evergreen_recycle_queue_f51" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_evergreen_recycle_queue_f51_tenant_id_status_deleted_at_idx"
  ON "postis_evergreen_recycle_queue_f51" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_claim_truth_guards_f52" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'VERIFIED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_claim_truth_guards_f52_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_claim_truth_guards_f52_tenant_id_idempotency_key_key"
  ON "postis_claim_truth_guards_f52" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_claim_truth_guards_f52_tenant_id_status_deleted_at_idx"
  ON "postis_claim_truth_guards_f52" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_crdt_calendar_sessions_f53" (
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
  CONSTRAINT "postis_crdt_calendar_sessions_f53_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_crdt_calendar_sessions_f53_tenant_id_idempotency_key_key"
  ON "postis_crdt_calendar_sessions_f53" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_crdt_calendar_sessions_f53_tenant_id_status_deleted_at_idx"
  ON "postis_crdt_calendar_sessions_f53" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_paid_boost_triggers_f54" (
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
  CONSTRAINT "postis_paid_boost_triggers_f54_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_paid_boost_triggers_f54_tenant_id_idempotency_key_key"
  ON "postis_paid_boost_triggers_f54" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_paid_boost_triggers_f54_tenant_id_status_deleted_at_idx"
  ON "postis_paid_boost_triggers_f54" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_competitor_sov_trackers_f55" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'TRACKING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_competitor_sov_trackers_f55_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_competitor_sov_trackers_f55_tenant_id_idempotency_key_key"
  ON "postis_competitor_sov_trackers_f55" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_competitor_sov_trackers_f55_tenant_id_status_deleted_at_idx"
  ON "postis_competitor_sov_trackers_f55" ("tenant_id", "status", "deleted_at");
