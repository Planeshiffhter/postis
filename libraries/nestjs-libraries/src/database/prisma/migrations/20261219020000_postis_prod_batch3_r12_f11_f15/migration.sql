-- Postis Production Batch 3 Migration (R12-F11 through R12-F15)
-- Part of #1 (R12-F11, R12-F12, R12-F13, R12-F14, R12-F15)

CREATE TABLE IF NOT EXISTS "postis_telemetry_slo_windows_f11" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'RECORDED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_telemetry_slo_windows_f11_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_telemetry_slo_windows_f11_tenant_id_idempotency_key_key"
  ON "postis_telemetry_slo_windows_f11"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_telemetry_slo_windows_f11_tenant_id_status_deleted_at_idx"
  ON "postis_telemetry_slo_windows_f11"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_mcp_tool_invocations_f12" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PENDING_APPROVAL',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_mcp_tool_invocations_f12_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_mcp_tool_invocations_f12_tenant_id_idempotency_key_key"
  ON "postis_mcp_tool_invocations_f12"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_mcp_tool_invocations_f12_tenant_id_status_deleted_at_idx"
  ON "postis_mcp_tool_invocations_f12"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_cloudevents_outbox_f13" (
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
  CONSTRAINT "postis_cloudevents_outbox_f13_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_cloudevents_outbox_f13_tenant_id_idempotency_key_key"
  ON "postis_cloudevents_outbox_f13"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_cloudevents_outbox_f13_tenant_id_status_deleted_at_idx"
  ON "postis_cloudevents_outbox_f13"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_search_sync_checkpoints_f14" (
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
  CONSTRAINT "postis_search_sync_checkpoints_f14_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_search_sync_checkpoints_f14_tenant_id_idempotency_key_key"
  ON "postis_search_sync_checkpoints_f14"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_search_sync_checkpoints_f14_tenant_id_status_deleted_at_idx"
  ON "postis_search_sync_checkpoints_f14"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ci_quality_snapshots_f15" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PASSED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ci_quality_snapshots_f15_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_ci_quality_snapshots_f15_tenant_id_idempotency_key_key"
  ON "postis_ci_quality_snapshots_f15"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_ci_quality_snapshots_f15_tenant_id_status_deleted_at_idx"
  ON "postis_ci_quality_snapshots_f15"("tenant_id", "status", "deleted_at");
