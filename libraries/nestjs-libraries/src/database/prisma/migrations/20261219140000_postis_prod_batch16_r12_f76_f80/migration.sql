-- Postis Production Batch 16 (R12-F76 to R12-F80, Issue #2)

CREATE TABLE IF NOT EXISTS "postis_best_time_ml_f76" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SLOT_PREDICTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_best_time_ml_f76_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_best_time_ml_f76_tenant_id_idempotency_key_key"
  ON "postis_best_time_ml_f76"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_best_time_ml_f76_tenant_id_status_deleted_at_idx"
  ON "postis_best_time_ml_f76"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_tauri_offline_sync_f77" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SYNCED_ONLINE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_tauri_offline_sync_f77_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_tauri_offline_sync_f77_tenant_id_idempotency_key_key"
  ON "postis_tauri_offline_sync_f77"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_tauri_offline_sync_f77_tenant_id_status_deleted_at_idx"
  ON "postis_tauri_offline_sync_f77"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_meridian_revos_blueprint_f78" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'SUITE_SYNCED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_meridian_revos_blueprint_f78_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_meridian_revos_blueprint_f78_tenant_id_idempotency_key_key"
  ON "postis_meridian_revos_blueprint_f78"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_meridian_revos_blueprint_f78_tenant_id_status_deleted_at_idx"
  ON "postis_meridian_revos_blueprint_f78"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_open_weight_registry_f79" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'APPROVED_COMMERCIAL',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_open_weight_registry_f79_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_open_weight_registry_f79_tenant_id_idempotency_key_key"
  ON "postis_open_weight_registry_f79"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_open_weight_registry_f79_tenant_id_status_deleted_at_idx"
  ON "postis_open_weight_registry_f79"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_autonomous_nl_exec_f80" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'HITL_PREVIEW_PENDING',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_autonomous_nl_exec_f80_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_autonomous_nl_exec_f80_tenant_id_idempotency_key_key"
  ON "postis_autonomous_nl_exec_f80"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_autonomous_nl_exec_f80_tenant_id_status_deleted_at_idx"
  ON "postis_autonomous_nl_exec_f80"("tenant_id", "status", "deleted_at");
