'use client';

import React from 'react';
import {
  PostisBatchCrudPanel,
  PostisBatchFeatureTab,
} from './PostisBatchCrudPanel';

export type Batch16FeatureKey =
  | 'R12-F76'
  | 'R12-F77'
  | 'R12-F78'
  | 'R12-F79'
  | 'R12-F80';

const FEATURE_TABS: Array<{
  key: Batch16FeatureKey;
  label: string;
  endpoint: string;
  defaultBody: () => Record<string, unknown>;
}> = [
  {
    key: 'R12-F76',
    label: 'F76 Best-Time-to-Post ML',
    endpoint: '/api/v2/postis/predictive-best-time-to-post-ml-model',
    defaultBody: () => ({
      idempotencyKey: `ui-f76-${Date.now()}`,
      accountHandle: '@postis_app',
      platform: 'linkedin',
      modelEngine: 'LightGBM',
      trainingTenantScope: 'tenant-local',
      historicalPostCount: 140,
      predictedSlotAccuracy: 0.87,
    }),
  },
  {
    key: 'R12-F77',
    label: 'F77 Tauri Offline Studio',
    endpoint: '/api/v2/postis/native-tauri-desktop-studio-offline',
    defaultBody: () => ({
      idempotencyKey: `ui-f77-${Date.now()}`,
      deviceId: 'macbook-pro-m4-01',
      draftTitle: 'In-flight launch thread draft',
      draftBody: 'Drafted offline with AES-256-GCM encrypted SQLite cache.',
      lamportClock: 12,
      remoteClock: 10,
      offlineMode: false,
      osTrayReady: true,
    }),
  },
  {
    key: 'R12-F78',
    label: 'F78 Meridian RevOS Blueprint',
    endpoint: '/api/v2/postis/p1-meridian-revenue-os-full-blueprint',
    defaultBody: () => ({
      idempotencyKey: `ui-f78-${Date.now()}`,
      eventType: 'r12.social.revenue_attributed.v1',
      r22SsoVerified: true,
      connectedPartners: ['R20', 'R21', 'R22', 'R26', 'R29'],
      offlinePartners: [],
    }),
  },
  {
    key: 'R12-F79',
    label: 'F79 Open-Weight Model Registry',
    endpoint: '/api/v2/postis/open-weight-ai-model-research-unit-economics',
    defaultBody: () => ({
      idempotencyKey: `ui-f79-${Date.now()}`,
      modelName: 'Qwen3-30B-A3B',
      weightLicense: 'Apache-2.0',
      modality: 'Campaign Copy MoE',
      vramGb: 20,
      monthlyRequests: 250000,
      costPer1kReqUsd: 0.12,
    }),
  },
  {
    key: 'R12-F80',
    label: 'F80 Autonomous NL Execution',
    endpoint: '/api/v2/postis/autonomous-natural-language-ai-execution',
    defaultBody: () => ({
      idempotencyKey: `ui-f80-${Date.now()}`,
      postSlotId: 'slot-2026-12-20-q4',
      naturalLanguageBrief:
        'Cut 6 vertical 9:16 hooks from webinar, attach tracked links, and queue for 2 weeks.',
      mcpTools: [
        'clip_video_ffmpeg',
        'generate_channel_variants',
        'bind_attribution_links',
        'schedule_publish_queue',
      ],
      maxPostsPerDay: 10,
      requestedPostCount: 6,
      brandPolicyLintPassed: true,
      hitlApproved: false,
    }),
  },
];

export function PostisBatch16Workspace({ authToken }: { authToken?: string }) {
  return (
    <PostisBatchCrudPanel
      testId="postis-batch16-workspace"
      title="Postis Production Batch 16 (R12-F76 to R12-F80 — Issue #2 FINAL)"
      subtitle="Predictive Best-Time ML, Tauri Offline Studio Sync, Meridian RevOS Blueprint, Open-Weight Model Registry & Autonomous NL Execution"
      degradedMessage="Degraded fallback (cold-start prior, encrypted offline queue, partner local queue, or HITL preview gate) active for"
      tabs={FEATURE_TABS as PostisBatchFeatureTab[]}
      authToken={authToken}
    />
  );
}
