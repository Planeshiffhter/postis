'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch11FeatureKey =
  | 'R12-F51'
  | 'R12-F52'
  | 'R12-F53'
  | 'R12-F54'
  | 'R12-F55';

const FEATURE_TABS: Array<{
  key: Batch11FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F51',
    label: 'F51 Evergreen Recycling Queue',
    endpoint: '/api/v2/postis/evergreen-content-recycling-queue',
    defaultBody: () => ({
      idempotencyKey: `ui-f51-${Date.now()}`,
      sourcePostId: 'post-top-101',
      contentText:
        'Consistent shipping beats sporadic viral spikes for compounding SaaS pipeline.',
      cooldownDays: 45,
      r38FreshRewriteApplied: true,
    }),
  },
  {
    key: 'R12-F52',
    label: 'F52 Claim-Truth Guard',
    endpoint: '/api/v2/postis/ai-brand-voice-claim-truth-guard',
    defaultBody: () => ({
      idempotencyKey: `ui-f52-${Date.now()}`,
      corpusId: 'brand-corpus-v1',
      draftText:
        'Meridian ships deterministic social scheduling with audit logs.',
      unverifiedClaimsCount: 0,
      r24RagLatencyMs: 22,
      manualEditRatePct: 1.1,
    }),
  },
  {
    key: 'R12-F53',
    label: 'F53 Live CRDT Calendar',
    endpoint: '/api/v2/postis/live-crdt-calendar-co-editing',
    defaultBody: () => ({
      idempotencyKey: `ui-f53-${Date.now()}`,
      calendarRoomId: 'launch-q3-calendar',
      r22WorkspaceAcl: 'workspace:mktg#editor',
      lamportClock: 10,
      cursorSyncLatencyMs: 24,
      offlineMerged: false,
    }),
  },
  {
    key: 'R12-F54',
    label: 'F54 Paid-Boost Trigger',
    endpoint: '/api/v2/postis/paid-boost-organic-winner-trigger',
    defaultBody: () => ({
      idempotencyKey: `ui-f54-${Date.now()}`,
      postId: 'post-viral-88',
      adNetwork: 'linkedin',
      engagementRatePct: 6.4,
      requestedDailySpendUsd: 150,
      hardDailyCapUsd: 500,
    }),
  },
  {
    key: 'R12-F55',
    label: 'F55 Competitor SOV Tracker',
    endpoint: '/api/v2/postis/competitor-share-of-voice-tracker',
    defaultBody: () => ({
      idempotencyKey: `ui-f55-${Date.now()}`,
      brandName: 'Meridian',
      rivalHandles: ['@rival_one', '@rival_two'],
      publicDataOnly: true,
      scrapeBlocked: false,
      shareOfVoicePct: 34.5,
    }),
  },
];

export function PostisBatch11Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch11-workspace"
      title="Postis Production Batch 11 (R12-F51 to R12-F55 — Issue #2)"
      subtitle="Evergreen Recycling Queue, Claim-Truth Guard, CRDT Calendar, Paid-Boost Spend Guardrails & Competitor SOV Tracker"
      degradedMessage="Degraded fallback (cache bypass, offline CRDT merge, or official API fallback) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
