BEGIN;
-- AlterTable
ALTER TABLE "Organization" ADD COLUMN     "postisApiKeyHash" TEXT;

-- AlterTable
ALTER TABLE "postis_agency_brand_billing_f68" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_ai_routing_traces_f10" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_api_key_grants_f16" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_autonomous_nl_exec_f80" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_best_time_ml_f76" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_billing_entitlements_f20" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_bulk_post_sync_f65" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_ci_quality_snapshots_f15" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_cloudevents_outbox_f13" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_collab_crdt_snapshots_f22" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f01_state_f01" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f02_state_f02" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f03_state_f03" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f04_state_f04" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f05_state_f05" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f06_state_f06" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f07_state_f07" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_core_f08_state_f08" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_crisis_kill_switches_f61" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_deal_signal_listening_f67" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_dm_lead_funnels_f75" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_document_export_jobs_f24" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_enterprise_mcp_guard_f70" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_exec_client_reports_f63" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_experiment_assignments_f25" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_launch_war_room_f73" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_mcp_tool_invocations_f12" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_media_semantic_search_f72" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_meridian_revos_blueprint_f78" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_newsletter_digests_f64" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_oauth_token_health_f69" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_onboarding_progress_f19" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_open_weight_registry_f79" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_perf_benchmark_runs_f21" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_reliability_incidents_f09" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_report_schedules_f23" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_search_sync_checkpoints_f14" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_security_audit_ledger_f18" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_sovereign_pods_f74" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_storage_partition_catalog_f17" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_tauri_offline_sync_f77" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_telemetry_slo_windows_f11" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_ugc_rights_vault_f62" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_utm_taxonomy_f71" ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "postis_wcag_alt_caption_f66" ALTER COLUMN "updated_at" DROP DEFAULT;

-- CreateTable
CREATE TABLE "postis_revision" (
    "tenant_id" TEXT NOT NULL,
    "feature_id" TEXT NOT NULL,
    "entity_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "previous_checksum" TEXT NOT NULL,
    "audit_checksum" TEXT NOT NULL,
    "proof" TEXT NOT NULL,
    "published_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "postis_revision_pkey" PRIMARY KEY ("tenant_id","feature_id","entity_id","version")
);

-- CreateIndex
CREATE INDEX "postis_revision_published_at_created_at_idx" ON "postis_revision"("published_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "Organization_postisApiKeyHash_key" ON "Organization"("postisApiKeyHash");

-- CreateIndex
CREATE UNIQUE INDEX "postis_core_f03_state_f03_tenant_id_id_key" ON "postis_core_f03_state_f03"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "postis_core_f05_state_f05_tenant_id_id_key" ON "postis_core_f05_state_f05"("tenant_id", "id");

-- CreateIndex
CREATE UNIQUE INDEX "postis_tenant_quota_ledger_tenant_id_feature_id_entity_id_key" ON "postis_tenant_quota_ledger"("tenant_id", "feature_id", "entity_id");

-- AddForeignKey
ALTER TABLE "postis_core_f03_video_assets" ADD CONSTRAINT "postis_core_f03_video_assets_tenant_id_job_id_fkey" FOREIGN KEY ("tenant_id", "job_id") REFERENCES "postis_core_f03_state_f03"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "postis_core_f05_inbox_messages" ADD CONSTRAINT "postis_core_f05_inbox_messages_tenant_id_cluster_id_fkey" FOREIGN KEY ("tenant_id", "cluster_id") REFERENCES "postis_core_f05_state_f05"("tenant_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- RenameIndex
ALTER INDEX "postis_agency_client_portals_f41_tenant_id_status_deleted_at_id" RENAME TO "postis_agency_client_portals_f41_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_autonomous_agent_runs_f35_tenant_id_status_deleted_at_id" RENAME TO "postis_autonomous_agent_runs_f35_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_collab_crdt_snapshots_f22_tenant_id_status_deleted_at_id" RENAME TO "postis_collab_crdt_snapshots_f22_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_competitor_sov_trackers_f55_tenant_id_idempotency_key_ke" RENAME TO "postis_competitor_sov_trackers_f55_tenant_id_idempotency_ke_key";

-- RenameIndex
ALTER INDEX "postis_competitor_sov_trackers_f55_tenant_id_status_deleted_at_" RENAME TO "postis_competitor_sov_trackers_f55_tenant_id_status_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_compliance_approval_gates_f42_tenant_id_idempotency_key_" RENAME TO "postis_compliance_approval_gates_f42_tenant_id_idempotency__key";

-- RenameIndex
ALTER INDEX "postis_compliance_approval_gates_f42_tenant_id_status_deleted_a" RENAME TO "postis_compliance_approval_gates_f42_tenant_id_status_delet_idx";

-- RenameIndex
ALTER INDEX "postis_core_f05_inbox_messages_tenant_id_cluster_id_deleted_at_" RENAME TO "postis_core_f05_inbox_messages_tenant_id_cluster_id_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_crdt_calendar_sessions_f53_tenant_id_status_deleted_at_i" RENAME TO "postis_crdt_calendar_sessions_f53_tenant_id_status_deleted__idx";

-- RenameIndex
ALTER INDEX "postis_deal_signal_listening_f67_tenant_id_status_deleted_at_id" RENAME TO "postis_deal_signal_listening_f67_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_deployment_release_meta_f31_tenant_id_idempotency_key_ke" RENAME TO "postis_deployment_release_meta_f31_tenant_id_idempotency_ke_key";

-- RenameIndex
ALTER INDEX "postis_deployment_release_meta_f31_tenant_id_status_deleted_at_" RENAME TO "postis_deployment_release_meta_f31_tenant_id_status_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_ecosystem_federation_links_f37_tenant_id_status_deleted_" RENAME TO "postis_ecosystem_federation_links_f37_tenant_id_status_dele_idx";

-- RenameIndex
ALTER INDEX "postis_evergreen_recycle_queue_f51_tenant_id_idempotency_key_ke" RENAME TO "postis_evergreen_recycle_queue_f51_tenant_id_idempotency_ke_key";

-- RenameIndex
ALTER INDEX "postis_evergreen_recycle_queue_f51_tenant_id_status_deleted_at_" RENAME TO "postis_evergreen_recycle_queue_f51_tenant_id_status_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_exec_ghostwriting_queues_f48_tenant_id_idempotency_key_k" RENAME TO "postis_exec_ghostwriting_queues_f48_tenant_id_idempotency_k_key";

-- RenameIndex
ALTER INDEX "postis_exec_ghostwriting_queues_f48_tenant_id_status_deleted_at" RENAME TO "postis_exec_ghostwriting_queues_f48_tenant_id_status_delete_idx";

-- RenameIndex
ALTER INDEX "postis_experiment_assignments_f25_tenant_id_status_deleted_at_i" RENAME TO "postis_experiment_assignments_f25_tenant_id_status_deleted__idx";

-- RenameIndex
ALTER INDEX "postis_first_comment_auto_links_f50_tenant_id_idempotency_key_k" RENAME TO "postis_first_comment_auto_links_f50_tenant_id_idempotency_k_key";

-- RenameIndex
ALTER INDEX "postis_first_comment_auto_links_f50_tenant_id_status_deleted_at" RENAME TO "postis_first_comment_auto_links_f50_tenant_id_status_delete_idx";

-- RenameIndex
ALTER INDEX "postis_generative_visual_assets_f45_tenant_id_idempotency_key_k" RENAME TO "postis_generative_visual_assets_f45_tenant_id_idempotency_k_key";

-- RenameIndex
ALTER INDEX "postis_generative_visual_assets_f45_tenant_id_status_deleted_at" RENAME TO "postis_generative_visual_assets_f45_tenant_id_status_delete_idx";

-- RenameIndex
ALTER INDEX "postis_i18n_override_bundles_f33_tenant_id_status_deleted_at_id" RENAME TO "postis_i18n_override_bundles_f33_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_inbox_priority_triage_f57_tenant_id_status_deleted_at_id" RENAME TO "postis_inbox_priority_triage_f57_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_media_semantic_search_f72_tenant_id_status_deleted_at_id" RENAME TO "postis_media_semantic_search_f72_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_meridian_revos_blueprint_f78_tenant_id_idempotency_key_k" RENAME TO "postis_meridian_revos_blueprint_f78_tenant_id_idempotency_k_key";

-- RenameIndex
ALTER INDEX "postis_meridian_revos_blueprint_f78_tenant_id_status_deleted_at" RENAME TO "postis_meridian_revos_blueprint_f78_tenant_id_status_delete_idx";

-- RenameIndex
ALTER INDEX "postis_platform_integration_bindings_f40_tenant_id_idempotency_" RENAME TO "postis_platform_integration_bindings_f40_tenant_id_idempote_key";

-- RenameIndex
ALTER INDEX "postis_platform_integration_bindings_f40_tenant_id_status_delet" RENAME TO "postis_platform_integration_bindings_f40_tenant_id_status_d_idx";

-- RenameIndex
ALTER INDEX "postis_programmatic_video_jobs_f44_tenant_id_idempotency_key_ke" RENAME TO "postis_programmatic_video_jobs_f44_tenant_id_idempotency_ke_key";

-- RenameIndex
ALTER INDEX "postis_programmatic_video_jobs_f44_tenant_id_status_deleted_at_" RENAME TO "postis_programmatic_video_jobs_f44_tenant_id_status_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_rate_limit_orchestrations_f47_tenant_id_idempotency_key_" RENAME TO "postis_rate_limit_orchestrations_f47_tenant_id_idempotency__key";

-- RenameIndex
ALTER INDEX "postis_rate_limit_orchestrations_f47_tenant_id_status_deleted_a" RENAME TO "postis_rate_limit_orchestrations_f47_tenant_id_status_delet_idx";

-- RenameIndex
ALTER INDEX "postis_regional_shard_directory_f36_tenant_id_idempotency_key_k" RENAME TO "postis_regional_shard_directory_f36_tenant_id_idempotency_k_key";

-- RenameIndex
ALTER INDEX "postis_regional_shard_directory_f36_tenant_id_status_deleted_at" RENAME TO "postis_regional_shard_directory_f36_tenant_id_status_delete_idx";

-- RenameIndex
ALTER INDEX "postis_reliability_incidents_f09_tenant_id_status_deleted_at_id" RENAME TO "postis_reliability_incidents_f09_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_revenue_attribution_links_f43_tenant_id_idempotency_key_" RENAME TO "postis_revenue_attribution_links_f43_tenant_id_idempotency__key";

-- RenameIndex
ALTER INDEX "postis_revenue_attribution_links_f43_tenant_id_status_deleted_a" RENAME TO "postis_revenue_attribution_links_f43_tenant_id_status_delet_idx";

-- RenameIndex
ALTER INDEX "postis_search_sync_checkpoints_f14_tenant_id_idempotency_key_ke" RENAME TO "postis_search_sync_checkpoints_f14_tenant_id_idempotency_ke_key";

-- RenameIndex
ALTER INDEX "postis_search_sync_checkpoints_f14_tenant_id_status_deleted_at_" RENAME TO "postis_search_sync_checkpoints_f14_tenant_id_status_deleted_idx";

-- RenameIndex
ALTER INDEX "postis_security_audit_ledger_f18_tenant_id_status_deleted_at_id" RENAME TO "postis_security_audit_ledger_f18_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_storage_partition_catalog_f17_tenant_id_idempotency_key_" RENAME TO "postis_storage_partition_catalog_f17_tenant_id_idempotency__key";

-- RenameIndex
ALTER INDEX "postis_storage_partition_catalog_f17_tenant_id_status_deleted_a" RENAME TO "postis_storage_partition_catalog_f17_tenant_id_status_delet_idx";

-- RenameIndex
ALTER INDEX "postis_support_ticket_escalations_f46_tenant_id_status_deleted_" RENAME TO "postis_support_ticket_escalations_f46_tenant_id_status_dele_idx";

-- RenameIndex
ALTER INDEX "postis_telemetry_slo_windows_f11_tenant_id_status_deleted_at_id" RENAME TO "postis_telemetry_slo_windows_f11_tenant_id_status_deleted_a_idx";

-- RenameIndex
ALTER INDEX "postis_thread_carousel_compilations_f49_tenant_id_idempotency_k" RENAME TO "postis_thread_carousel_compilations_f49_tenant_id_idempoten_key";

-- RenameIndex
ALTER INDEX "postis_thread_carousel_compilations_f49_tenant_id_status_delete" RENAME TO "postis_thread_carousel_compilations_f49_tenant_id_status_de_idx";

-- RenameIndex
ALTER INDEX "postis_web_workspace_sessions_f38_tenant_id_status_deleted_at_i" RENAME TO "postis_web_workspace_sessions_f38_tenant_id_status_deleted__idx";

COMMIT;
