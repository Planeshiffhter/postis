-- Postis Production Batch 15 (R12-F71 to R12-F75, Issue #2)

CREATE TABLE IF NOT EXISTS "postis_utm_taxonomy_f71" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'GOVERNED_CLEAN',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_utm_taxonomy_f71_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_utm_taxonomy_f71_tenant_id_idempotency_key_key"
  ON "postis_utm_taxonomy_f71"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_utm_taxonomy_f71_tenant_id_status_deleted_at_idx"
  ON "postis_utm_taxonomy_f71"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_media_semantic_search_f72" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'INDEXED_READY',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_media_semantic_search_f72_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_media_semantic_search_f72_tenant_id_idempotency_key_key"
  ON "postis_media_semantic_search_f72"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_media_semantic_search_f72_tenant_id_status_deleted_at_idx"
  ON "postis_media_semantic_search_f72"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_launch_war_room_f73" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'COUNTDOWN_ARMED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_launch_war_room_f73_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_launch_war_room_f73_tenant_id_idempotency_key_key"
  ON "postis_launch_war_room_f73"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_launch_war_room_f73_tenant_id_status_deleted_at_idx"
  ON "postis_launch_war_room_f73"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_sovereign_pods_f74" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'REGION_PINNED',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_sovereign_pods_f74_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_sovereign_pods_f74_tenant_id_idempotency_key_key"
  ON "postis_sovereign_pods_f74"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_sovereign_pods_f74_tenant_id_status_deleted_at_idx"
  ON "postis_sovereign_pods_f74"("tenant_id", "status", "deleted_at");

CREATE TABLE IF NOT EXISTS "postis_dm_lead_funnels_f75" (
  "id" TEXT NOT NULL,
  "tenant_id" TEXT NOT NULL,
  "idempotency_key" TEXT NOT NULL,
  "version" INTEGER NOT NULL DEFAULT 1,
  "status" TEXT NOT NULL DEFAULT 'FUNNEL_ACTIVE',
  "payload_json" JSONB NOT NULL,
  "audit_checksum" TEXT NOT NULL,
  "degraded_fallback" BOOLEAN NOT NULL DEFAULT false,
  "latency_ms" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "deleted_at" TIMESTAMP(3),
  CONSTRAINT "postis_dm_lead_funnels_f75_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "postis_dm_lead_funnels_f75_tenant_id_idempotency_key_key"
  ON "postis_dm_lead_funnels_f75"("tenant_id", "idempotency_key");
CREATE INDEX IF NOT EXISTS "postis_dm_lead_funnels_f75_tenant_id_status_deleted_at_idx"
  ON "postis_dm_lead_funnels_f75"("tenant_id", "status", "deleted_at");
