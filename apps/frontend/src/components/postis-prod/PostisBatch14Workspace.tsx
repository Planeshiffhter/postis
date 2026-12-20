'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch14FeatureKey =
  | 'R12-F66'
  | 'R12-F67'
  | 'R12-F68'
  | 'R12-F69'
  | 'R12-F70';

const FEATURE_TABS: Array<{
  key: Batch14FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F66',
    label: 'F66 WCAG Alt-Text Enforcer',
    endpoint: '/api/v2/postis/wcag-alt-text-caption-enforcer',
    defaultBody: () => ({
      idempotencyKey: `ui-f66-${Date.now()}`,
      assetUrl: 'https://cdn.postis.app/media/launch-demo.mp4',
      mediaType: 'VIDEO',
      altText:
        'Product engineer walking through live Postis analytics dashboard on a dark UI',
      vttContent:
        'WEBVTT\n\n00:00:00.000 --> 00:00:04.000\nWelcome to the live dashboard walkthrough.',
      r10VttVerified: true,
    }),
  },
  {
    key: 'R12-F67',
    label: 'F67 R26 Deal-Signal Listening',
    endpoint: '/api/v2/postis/r26-deal-signal-social-listening',
    defaultBody: () => ({
      idempotencyKey: `ui-f67-${Date.now()}`,
      platform: 'linkedin',
      authorHandle: '@vp_revops',
      postUrl: 'https://linkedin.com/posts/vp-revops-evaluating-schedulers',
      postText:
        'Looking for an enterprise social platform with FINRA WORM compliance and SSO.',
      matchedKeywords: ['FINRA', 'enterprise social', 'SSO'],
      publicPostOnly: true,
      r38IntentScore: 88,
      r26IcpScore: 91,
    }),
  },
  {
    key: 'R12-F68',
    label: 'F68 Agency Multi-Brand Billing',
    endpoint: '/api/v2/postis/agency-multi-brand-billing-markup',
    defaultBody: () => ({
      idempotencyKey: `ui-f68-${Date.now()}`,
      clientBrandId: 'brand-acme-enterprise',
      billingPeriod: '2026-12',
      usageUnits: 1200,
      unitCostUsd: 0.25,
      markupPct: 35,
    }),
  },
  {
    key: 'R12-F69',
    label: 'F69 OAuth Token Health',
    endpoint: '/api/v2/postis/oauth-token-health-auto-recovery',
    defaultBody: () => ({
      idempotencyKey: `ui-f69-${Date.now()}`,
      provider: 'instagram',
      accountHandle: '@acme_global',
      rawOAuthToken: 'ig_live_token_sample_998877665544',
      expiresInHours: 48,
      uptimePct: 99.8,
      primaryOwnerEmail: 'social-admin@acme.com',
      adminOoo: true,
      backupOwnerEmail: 'backup-ops@acme.com',
    }),
  },
  {
    key: 'R12-F70',
    label: 'F70 Enterprise MCP v2 Guard',
    endpoint: '/api/v2/postis/enterprise-mcp-v2-approval-guard',
    defaultBody: () => ({
      idempotencyKey: `ui-f70-${Date.now()}`,
      agentId: 'r38-social-copilot',
      toolName: 'create_social_draft',
      r22Scope: 'draft-only',
      toolArgumentsText:
        'Draft a LinkedIn launch announcement summarizing Q4 uptime milestones.',
      humanApprovalVerified: false,
    }),
  },
];

export function PostisBatch14Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch14-workspace"
      title="Postis Production Batch 14 (R12-F66 to R12-F70 — Issue #2)"
      subtitle="WCAG Alt-Text & Caption Enforcer, R26 Deal-Signal Listening, Agency Multi-Brand Billing, OAuth Token Health & Enterprise MCP v2 Guard"
      degradedMessage="Degraded fallback (human alt-review, queued SQL routing, draft invoice, or pending MCP approval) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
