'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch12FeatureKey =
  | 'R12-F56'
  | 'R12-F57'
  | 'R12-F58'
  | 'R12-F59'
  | 'R12-F60';

const FEATURE_TABS: Array<{
  key: Batch12FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F56',
    label: 'F56 FINRA/SEC WORM Archive',
    endpoint: '/api/v2/postis/immutable-finra-sec-archive-export',
    defaultBody: () => ({
      idempotencyKey: `ui-f56-${Date.now()}`,
      regulation: 'SEC_17A4',
      retentionYears: 7,
      recordBatchId: 'batch-2026-q4',
      parquetRollupEnabled: true,
    }),
  },
  {
    key: 'R12-F57',
    label: 'F57 Inbox Priority Triage',
    endpoint: '/api/v2/postis/unified-social-inbox-priority-triage',
    defaultBody: () => ({
      idempotencyKey: `ui-f57-${Date.now()}`,
      commentId: 'cmt-vip-901',
      r38Intent: 'VIP_SUPPORT',
      r26VipTag: true,
      containsSlurOrSpam: false,
      responseSlaSeconds: 60,
    }),
  },
  {
    key: 'R12-F58',
    label: 'F58 A/B Creative Lab',
    endpoint: '/api/v2/postis/ab-hook-thumbnail-timing-lab',
    defaultBody: () => ({
      idempotencyKey: `ui-f58-${Date.now()}`,
      experimentKey: 'exp-hook-v2',
      variantACtrPct: 3.5,
      variantBCtrPct: 4.2,
      sampleSize: 240,
    }),
  },
  {
    key: 'R12-F59',
    label: 'F59 Community-Rule Linter',
    endpoint: '/api/v2/postis/reddit-bluesky-community-rule-linter',
    defaultBody: () => ({
      idempotencyKey: `ui-f59-${Date.now()}`,
      platform: 'reddit',
      communityId: 'r/saas',
      violatesRule: false,
      ruleCacheAgeHours: 6,
    }),
  },
  {
    key: 'R12-F60',
    label: 'F60 Cultural Adaptation (646)',
    endpoint: '/api/v2/postis/646-locale-cultural-adaptation-engine',
    defaultBody: () => ({
      idempotencyKey: `ui-f60-${Date.now()}`,
      campaignKey: 'global-launch-2026',
      targetLocales: ['en-US', 'fr-FR', 'ja-JP'],
      idiomRiskScore: 0.25,
      timezoneSlotCount: 3,
    }),
  },
];

export function PostisBatch12Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch12-workspace"
      title="Postis Production Batch 12 (R12-F56 to R12-F60 — Issue #2)"
      subtitle="FINRA/SEC WORM Archive, Inbox Priority Triage, A/B Creative Lab, Community-Rule Linter & 646-Locale Cultural Adaptation Engine"
      degradedMessage="Degraded fallback (stale cache refresh, native cultural review, or fail-closed WORM lock) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
