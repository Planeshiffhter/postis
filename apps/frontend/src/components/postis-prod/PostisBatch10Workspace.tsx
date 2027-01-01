'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch10FeatureKey =
  | 'R12-F46'
  | 'R12-F47'
  | 'R12-F48'
  | 'R12-F49'
  | 'R12-F50';

const FEATURE_TABS: Array<{
  key: Batch10FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F46',
    label: 'F46 R21 Support Escalation',
    endpoint: '/api/v2/postis/r21-deep-support-ticket-escalation',
    defaultBody: () => ({
      idempotencyKey: `ui-f46-${Date.now()}`,
      socialThreadId: 'dm-thread-9941',
      senderHandle: '@founder_ops',
      triageCategory: 'billing',
      containsPii: true,
      r22PiiScopeApproved: true,
      messagePreview: 'Invoice charge duplicated on Pro plan renewal',
    }),
  },
  {
    key: 'R12-F47',
    label: 'F47 BullMQ Rate-Limit Orchestrator',
    endpoint: '/api/v2/postis/bullmq-rate-limit-backoff-orchestrator',
    defaultBody: () => ({
      idempotencyKey: `ui-f47-${Date.now()}`,
      provider: 'linkedin',
      priorityTier: 'P0_LAUNCH',
      rawProviderToken: 'oauth-token-prod-sample-991234',
      backoffAttempt: 1,
      observedDropRatePct: 0.005,
    }),
  },
  {
    key: 'R12-F48',
    label: 'F48 Exec Ghostwriting Queue',
    endpoint: '/api/v2/postis/employee-advocacy-exec-ghostwriting',
    defaultBody: () => ({
      idempotencyKey: `ui-f48-${Date.now()}`,
      execProfileHandle: 'in/ceo-meridian',
      authMode: 'ZERO_PASSWORD_OAUTH',
      r22DelegateTuple: 'user:ghostwriter#delegate@exec:ceo',
      r38VoiceMatchScore: 0.92,
      tokenExpiryDaysRemaining: 14,
    }),
  },
  {
    key: 'R12-F49',
    label: 'F49 Thread & Carousel Compiler',
    endpoint: '/api/v2/postis/native-thread-carousel-split-compiler',
    defaultBody: () => ({
      idempotencyKey: `ui-f49-${Date.now()}`,
      platform: 'x',
      sourceText:
        'Shipping zero-truncation multi-platform threads requires exact AST token splitting and BullMQ chained delays across every social channel.',
      chainedDelayMsPerSegment: 1500,
    }),
  },
  {
    key: 'R12-F50',
    label: 'F50 First-Comment Auto-Linker',
    endpoint: '/api/v2/postis/platform-safe-first-comment-auto-linker',
    defaultBody: () => ({
      idempotencyKey: `ui-f50-${Date.now()}`,
      platform: 'linkedin',
      parentPostId: 'post-li-8812',
      targetUrl: 'https://meridian.example.com/launch-guide',
      commentBlocked: false,
    }),
  },
];

export function PostisBatch10Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch10-workspace"
      title="Postis Production Batch 10 (R12-F46 to R12-F50 — Issue #2)"
      subtitle="R21 Support Escalation, BullMQ Rate-Limit Orchestrator, Exec Ghostwriting, Thread/Carousel Compiler & First-Comment Auto-Linker"
      degradedMessage="Degraded fallback active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
