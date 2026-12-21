-- Postis Production Batch 2 Migration (R12-F06 through R12-F10)
-- Part of #1 (R12-F06, R12-F07, R12-F08, R12-F09, R12-F10)

CREATE TABLE IF NOT EXISTS "postis_core_f06_state_f06" (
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
  CONSTRAINT "postis_core_f06_state_f06_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f06_state_f06_tenant_id_idempotency_key_key"
  ON "postis_core_f06_state_f06"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f06_state_f06_tenant_id_status_deleted_at_idx"
  ON "postis_core_f06_state_f06"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f07_state_f07" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'DISPATCHED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_core_f07_state_f07_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f07_state_f07_tenant_id_idempotency_key_key"
  ON "postis_core_f07_state_f07"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f07_state_f07_tenant_id_status_deleted_at_idx"
  ON "postis_core_f07_state_f07"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_core_f08_state_f08" (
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
  CONSTRAINT "postis_core_f08_state_f08_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_core_f08_state_f08_tenant_id_idempotency_key_key"
  ON "postis_core_f08_state_f08"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_core_f08_state_f08_tenant_id_status_deleted_at_idx"
  ON "postis_core_f08_state_f08"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_reliability_incidents_f09" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'VERIFIED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_reliability_incidents_f09_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_reliability_incidents_f09_tenant_id_idempotency_key_key"
  ON "postis_reliability_incidents_f09"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_reliability_incidents_f09_tenant_id_status_deleted_at_idx"
  ON "postis_reliability_incidents_f09"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_ai_routing_traces_f10" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ROUTED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_ai_routing_traces_f10_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_ai_routing_traces_f10_tenant_id_idempotency_key_key"
  ON "postis_ai_routing_traces_f10"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_ai_routing_traces_f10_tenant_id_status_deleted_at_idx"
  ON "postis_ai_routing_traces_f10"("tenant_id", "status", "deleted_at");
