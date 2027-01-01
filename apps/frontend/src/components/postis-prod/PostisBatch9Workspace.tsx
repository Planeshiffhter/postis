'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch9FeatureKey =
  | 'R12-F41'
  | 'R12-F42'
  | 'R12-F43'
  | 'R12-F44'
  | 'R12-F45';

const FEATURE_TABS: Array<{
  key: Batch9FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F41',
    label: 'F41 White-Label Agency Portals',
    endpoint: '/api/v2/postis/white-label-agency-client-portals',
    defaultBody: () => ({
      idempotencyKey: `ui-f41-${Date.now()}`,
      clientOrgName: 'Apex Growth Partners',
      customDomain: 'approve.apexgrowth.agency',
      dnsVerified: true,
      brandPrimaryHex: '#2563eb',
      approvalSlaSeconds: 75,
    }),
  },
  {
    key: 'R12-F42',
    label: 'F42 R22 Compliance Approvals',
    endpoint: '/api/v2/postis/multi-stage-r22-compliance-approvals',
    defaultBody: () => ({
      idempotencyKey: `ui-f42-${Date.now()}`,
      regime: 'FINRA',
      r38LintScore: 0.94,
      r03SlaNudgeHours: 12,
      stages: [
        {
          stageId: 'brand-review',
          spicedbTuple: 'role:brand_lead#approver@post:q1',
          dependsOn: [],
          approved: true,
        },
        {
          stageId: 'legal-signoff',
          spicedbTuple: 'role:finra_principal#approver@post:q1',
          dependsOn: ['brand-review'],
          approved: false,
        },
      ],
    }),
  },
  {
    key: 'R12-F43',
    label: 'F43 R29 Revenue Attribution',
    endpoint: '/api/v2/postis/r29-closed-loop-link-revenue-attribution',
    defaultBody: () => ({
      idempotencyKey: `ui-f43-${Date.now()}`,
      platform: 'linkedin',
      destinationUrl: 'https://meridian.example.com/demo',
      utmCampaign: 'q2-founder-launch',
      r26DealId: 'deal-r26-9012',
      attributedRevenueUsd: 24000,
    }),
  },
  {
    key: 'R12-F44',
    label: 'F44 R09 Programmatic Video',
    endpoint: '/api/v2/postis/r09-programmatic-video-template-hook',
    defaultBody: () => ({
      idempotencyKey: `ui-f44-${Date.now()}`,
      templateId: 'reel-saas-launch-v2',
      aspectRatio: '9:16',
      scriptText: 'Three metrics every agency tracks before scaling social.',
      r2MediaTtlSeconds: 900,
      renderDurationSec: 34,
    }),
  },
  {
    key: 'R12-F45',
    label: 'F45 R17 Generative Visuals',
    endpoint: '/api/v2/postis/r17-generative-visual-asset-slot',
    defaultBody: () => ({
      idempotencyKey: `ui-f45-${Date.now()}`,
      brandLoraModelId: 'lora-meridian-brand-v3',
      promptText: 'Minimal editorial studio shot of analytics dashboard',
      r38NsfwScore: 0.01,
      ctrUpliftPct: 28,
    }),
  },
];

export function PostisBatch9Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch9-workspace"
      title="Postis Production Batch 9 (R12-F41 to R12-F45 — Issue #2)"
      subtitle="White-Label Agency Portals, Multi-Stage R22 Approvals, R29 Revenue Attribution, R09 Programmatic Video & R17 Generative Visuals"
      degradedMessage="Degraded fallback active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
