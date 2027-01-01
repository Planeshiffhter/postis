'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch15FeatureKey =
  | 'R12-F71'
  | 'R12-F72'
  | 'R12-F73'
  | 'R12-F74'
  | 'R12-F75';

const FEATURE_TABS: Array<{
  key: Batch15FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F71',
    label: 'F71 UTM Taxonomy Enforcer',
    endpoint: '/api/v2/postis/utm-taxonomy-governance-enforcer',
    defaultBody: () => ({
      idempotencyKey: `ui-f71-${Date.now()}`,
      baseUrl: 'https://postis.app/pricing',
      utmSource: 'linkedin',
      utmMedium: 'organic_social',
      utmCampaign: 'q4_enterprise_launch',
      autoNormalizeLegacy: true,
    }),
  },
  {
    key: 'R12-F72',
    label: 'F72 Media Semantic Search',
    endpoint: '/api/v2/postis/hybrid-media-library-semantic-search',
    defaultBody: () => ({
      idempotencyKey: `ui-f72-${Date.now()}`,
      r22BrandBucketId: 'brand-acme',
      assetKey: 'brand-acme/clips/q4-demo-reel.mp4',
      r38VisualTags: ['dashboard', 'analytics', 'dark-ui', 'demo'],
      queryText: 'dark dashboard analytics demo',
    }),
  },
  {
    key: 'R12-F73',
    label: 'F73 Launch War-Room Mode',
    endpoint: '/api/v2/postis/live-event-launch-war-room-mode',
    defaultBody: () => ({
      idempotencyKey: `ui-f73-${Date.now()}`,
      eventName: 'Postis v2.0 Global Launch',
      scheduledLaunchIso: '2026-12-20T16:00:00.000Z',
      channelCount: 8,
      clockSkewMs: 320,
      ntpResyncEnabled: true,
      armedForLaunch: true,
      launchKeyVerified: true,
    }),
  },
  {
    key: 'R12-F74',
    label: 'F74 Sovereign EU/US/IN Pods',
    endpoint: '/api/v2/postis/sovereign-multi-region-eu-us-in-pods',
    defaultBody: () => ({
      idempotencyKey: `ui-f74-${Date.now()}`,
      regionPod: 'IN',
      targetWriteRegion: 'IN',
      complianceRegime: 'DPDP_INDIA',
      edgeReadProxyEnabled: true,
    }),
  },
  {
    key: 'R12-F75',
    label: 'F75 DM Lead-Magnet Funnels',
    endpoint: '/api/v2/postis/automated-dm-lead-magnet-funnels',
    defaultBody: () => ({
      idempotencyKey: `ui-f75-${Date.now()}`,
      platform: 'instagram',
      triggerKeyword: 'PLAYBOOK',
      r29LeadMagnetUrl: 'https://postis.app/guides/social-growth-2026',
      r26CrmCampaignId: 'r26-camp-dm-q4',
      hourlyDmCap: 150,
      igRateLimitNearCap: false,
    }),
  },
];

export function PostisBatch15Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch15-workspace"
      title="Postis Production Batch 15 (R12-F71 to R12-F75 — Issue #2)"
      subtitle="UTM Taxonomy Enforcer, Hybrid Media Semantic Search, Launch War-Room Mode, Sovereign EU/US/IN Pods & DM Lead-Magnet Funnels"
      degradedMessage="Degraded fallback (lexical-only media search, NTP resync queue, or paced DM queue) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
