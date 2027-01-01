-- Postis Production Batch 9 (R12-F41 to R12-F45) Idempotent PostgreSQL Migration

CREATE TABLE IF NOT EXISTS "postis_agency_client_portals_f41" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'ACTIVE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_agency_client_portals_f41_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_agency_client_portals_f41_tenant_id_idempotency_key_key"
  ON "postis_agency_client_portals_f41" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_agency_client_portals_f41_tenant_id_status_deleted_at_idx"
  ON "postis_agency_client_portals_f41" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_compliance_approval_gates_f42" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'PENDING_REVIEW',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_compliance_approval_gates_f42_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_compliance_approval_gates_f42_tenant_id_idempotency_key_key"
  ON "postis_compliance_approval_gates_f42" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_compliance_approval_gates_f42_tenant_id_status_deleted_at_idx"
  ON "postis_compliance_approval_gates_f42" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_revenue_attribution_links_f43" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'TRACKED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_revenue_attribution_links_f43_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_revenue_attribution_links_f43_tenant_id_idempotency_key_key"
  ON "postis_revenue_attribution_links_f43" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_revenue_attribution_links_f43_tenant_id_status_deleted_at_idx"
  ON "postis_revenue_attribution_links_f43" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_programmatic_video_jobs_f44" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'QUEUED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT FALSE,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_programmatic_video_jobs_f44_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_programmatic_video_jobs_f44_tenant_id_idempotency_key_key"
  ON "postis_programmatic_video_jobs_f44" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_programmatic_video_jobs_f44_tenant_id_status_deleted_at_idx"
  ON "postis_programmatic_video_jobs_f44" ("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_generative_visual_assets_f45" (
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
  CONSTRAINT "postis_generative_visual_assets_f45_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_generative_visual_assets_f45_tenant_id_idempotency_key_key"
  ON "postis_generative_visual_assets_f45" ("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_generative_visual_assets_f45_tenant_id_status_deleted_at_idx"
  ON "postis_generative_visual_assets_f45" ("tenant_id", "status", "deleted_at");
