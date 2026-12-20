'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch13FeatureKey =
  | 'R12-F61'
  | 'R12-F62'
  | 'R12-F63'
  | 'R12-F64'
  | 'R12-F65';

const FEATURE_TABS: Array<{
  key: Batch13FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F61',
    label: 'F61 Crisis Pause Kill-Switch',
    endpoint: '/api/v2/postis/crisis-pause-global-kill-switch',
    defaultBody: () => ({
      idempotencyKey: `ui-f61-${Date.now()}`,
      workspaceKey: 'brand-global-prod',
      reason: 'Executive incident hold',
      r22ExecAuthorized: true,
      inFlightJobsPreSendBlocked: 14,
    }),
  },
  {
    key: 'R12-F62',
    label: 'F62 UGC Rights Vault',
    endpoint: '/api/v2/postis/creator-ugc-rights-clearance-vault',
    defaultBody: () => ({
      idempotencyKey: `ui-f62-${Date.now()}`,
      creatorHandle: '@creator_alex',
      assetUrl: 'https://cdn.postis.app/ugc/clip-902.mp4',
      r33EsignEnvelopeId: 'r33-env-2026-01',
      consentSigned: true,
      daysPending: 1,
    }),
  },
  {
    key: 'R12-F63',
    label: 'F63 Exec PDF/Slide Reports',
    endpoint: '/api/v2/postis/executive-pdf-slide-client-reports',
    defaultBody: () => ({
      idempotencyKey: `ui-f63-${Date.now()}`,
      clientName: 'Acme Corp',
      reportMonth: '2026-12',
      outputFormat: 'BOTH',
      whiteLabelDomain: 'https://reports.acme-agency.com',
      metrics: { impressions: 420000, clicks: 18500, pipelineUsd: null },
    }),
  },
  {
    key: 'R12-F64',
    label: 'F64 Newsletter Repurposer',
    endpoint: '/api/v2/postis/social-to-email-newsletter-repurposer',
    defaultBody: () => ({
      idempotencyKey: `ui-f64-${Date.now()}`,
      digestTitle: 'Weekly Top 5 Growth Threads',
      selectedThreadIds: ['thr-101', 'thr-102', 'thr-103'],
      canSpamGdprOptInVerified: true,
      toneClashDetected: false,
    }),
  },
  {
    key: 'R12-F65',
    label: 'F65 Bulk 1k-Post Sync',
    endpoint: '/api/v2/postis/bulk-csv-notion-airtable-1k-post-sync',
    defaultBody: () => ({
      idempotencyKey: `ui-f65-${Date.now()}`,
      sourceType: 'CSV',
      rowCount: 250,
      mediaUrls: [
        'https://cdn.postis.app/media/hero-1.png',
        'https://cdn.postis.app/media/hero-2.png',
      ],
      atomicAllOrNothing: true,
    }),
  },
];

export function PostisBatch13Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch13-workspace"
      title="Postis Production Batch 13 (R12-F61 to R12-F65 — Issue #2)"
      subtitle="Crisis Pause Kill-Switch, UGC Rights-Clearance Vault, Executive PDF/Slide Client Reports, Newsletter Repurposer & Bulk 1k-Post Sync"
      degradedMessage="Degraded fallback (DB-atomic freeze, N/A metric badge, tone review, or auto-expired UGC) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
