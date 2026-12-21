-- Postis Production Batch 5 Migration (R12-F21 through R12-F25)
-- Part of #1 (R12-F21, R12-F22, R12-F23, R12-F24, R12-F25)

CREATE TABLE IF NOT EXISTS "postis_perf_benchmark_runs_f21" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SLA_PASSED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_perf_benchmark_runs_f21_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_perf_benchmark_runs_f21_tenant_id_idempotency_key_key"
  ON "postis_perf_benchmark_runs_f21"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_perf_benchmark_runs_f21_tenant_id_status_deleted_at_idx"
  ON "postis_perf_benchmark_runs_f21"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_collab_crdt_snapshots_f22" (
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
  CONSTRAINT "postis_collab_crdt_snapshots_f22_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_collab_crdt_snapshots_f22_tenant_id_idempotency_key_key"
  ON "postis_collab_crdt_snapshots_f22"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_collab_crdt_snapshots_f22_tenant_id_status_deleted_at_idx"
  ON "postis_collab_crdt_snapshots_f22"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_report_schedules_f23" (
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
  CONSTRAINT "postis_report_schedules_f23_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_report_schedules_f23_tenant_id_idempotency_key_key"
  ON "postis_report_schedules_f23"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_report_schedules_f23_tenant_id_status_deleted_at_idx"
  ON "postis_report_schedules_f23"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_document_export_jobs_f24" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'RENDERED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_document_export_jobs_f24_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_document_export_jobs_f24_tenant_id_idempotency_key_key"
  ON "postis_document_export_jobs_f24"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_document_export_jobs_f24_tenant_id_status_deleted_at_idx"
  ON "postis_document_export_jobs_f24"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_experiment_assignments_f25" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'EVALUATED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_experiment_assignments_f25_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_experiment_assignments_f25_tenant_id_idempotency_key_key"
  ON "postis_experiment_assignments_f25"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_experiment_assignments_f25_tenant_id_status_deleted_at_idx"
  ON "postis_experiment_assignments_f25"("tenant_id", "status", "deleted_at");
