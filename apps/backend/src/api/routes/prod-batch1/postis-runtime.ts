import {
  Injectable,
  Logger,
  OnModuleDestroy,
  OnModuleInit,
  MessageEvent,
} from '@nestjs/common';
import { PrismaService } from '@gitroom/nestjs-libraries/database/prisma/prisma.service';
import {
  TenantResilience,
  ProdDomainError,
} from '@gitroom/nestjs-libraries/prod/batch1/batch1.repository';
import {
  getValidatedAuditSecret,
  getValidatedSigningSecret,
} from '@gitroom/nestjs-libraries/security/postis-env';
import { Observable } from 'rxjs';
import { Redis } from 'ioredis';

export function enabledFeatures() {
  const features = (process.env.POSTIS_ENABLED_FEATURES ?? '')
    .split(',')
    .map((v) => v.trim())
    .filter(Boolean);
  if (features.some((f) => !/^R12-F(0[1-9]|[1-7][0-9]|80)$/.test(f)))
    throw new Error('Invalid POSTIS_ENABLED_FEATURES');
  return [...new Set(features)];
}

function topic(tenant: string, id: string) {
  return (
    'postis:events:' + encodeURIComponent(tenant) + ':' + encodeURIComponent(id)
  );
}

@Injectable()
export class PostisRuntime implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PostisRuntime.name);
  private client?: Redis;
  private timer?: NodeJS.Timeout;
  private publishing = false;
  private readonly subscriptions = new Set<Redis>();
  private capacity?: TenantResilience;
  constructor(private readonly db: PrismaService) {}
  async onModuleInit() {
    if (!enabledFeatures().length) return;
    getValidatedSigningSecret();
    getValidatedAuditSecret();
    if (!process.env.REDIS_URL) throw new Error('Postis requires REDIS_URL');
    this.client = new Redis(process.env.REDIS_URL, {
      lazyConnect: true,
      maxRetriesPerRequest: 1,
      commandTimeout: 3000,
      connectTimeout: 3000,
      enableOfflineQueue: false,
    });
    this.client.on('error', () =>
      this.logger.error('Postis Redis unavailable')
    );
    await this.client.connect();
    this.capacity = new TenantResilience(this.client);
    this.timer = setInterval(() => {
      void this.publishPending().catch(() =>
        this.logger.error(
          'Postis event delivery failed. Will retry committed revisions.'
        )
      );
    }, 1000);
    this.timer.unref();
  }
  onModuleDestroy() {
    clearInterval(this.timer);
    for (const sub of this.subscriptions) sub.disconnect();
    this.subscriptions.clear();
    this.client?.disconnect();
  }

  async freezeRemaining(tenant: string) {
    if (!this.client)
      throw new ProdDomainError(
        503,
        'RUNTIME_UNAVAILABLE',
        'Redis unavailable'
      );
    const ttl = await this.client.pttl(
      'postis:freeze:' + encodeURIComponent(tenant)
    );
    return ttl === -1 ? 30000 : Math.max(0, ttl);
  }
  async cooldown(tenant: string, network: string, duration?: number) {
    if (!this.client)
      throw new ProdDomainError(
        503,
        'RUNTIME_UNAVAILABLE',
        'Redis unavailable'
      );
    const key = 'postis:cooldown:' + encodeURIComponent(tenant) + ':' + network;
    if (duration !== undefined) {
      if (!Number.isSafeInteger(duration) || duration < 0)
        throw new ProdDomainError(400, 'INVALID_DURATION', 'Invalid cooldown');
      if (duration === 0) await this.client.del(key);
      else await this.client.set(key, '1', 'PX', duration);
    }
    return Math.max(0, await this.client.pttl(key));
  }
  async admit(tenant: string) {
    if (!this.capacity)
      throw new ProdDomainError(
        503,
        'RUNTIME_UNAVAILABLE',
        'Postis is disabled'
      );
    await this.capacity.admit(tenant);
  }

  private readonly consumers = new Map<
    string,
    (tenant: string, id: string, version: number) => Promise<void>
  >();
  registerConsumer(
    feature: string,
    consumer: (tenant: string, id: string, version: number) => Promise<void>
  ) {
    if (this.consumers.has(feature))
      throw new Error('Duplicate Postis consumer');
    this.consumers.set(feature, consumer);
    return () => this.consumers.delete(feature);
  }
  async publishPending() {
    if (!this.client || this.publishing) return;
    this.publishing = true;
    try {
      const rows = await this.db.postisRevision.findMany({
        where: { published_at: null, feature_id: { in: enabledFeatures() } },
        orderBy: [{ created_at: 'asc' }, { version: 'asc' }],
        take: 100,
      });
      for (const row of rows) {
        const { tenant_id, feature_id, entity_id, version } = row;
        await this.consumers.get(feature_id)?.(tenant_id, entity_id, version);
        // Redis is a wake-up signal only. Read the authorized state from PostgreSQL.
        await this.client.publish(topic(tenant_id, entity_id), feature_id);
        await this.db.postisRevision.updateMany({
          where: {
            tenant_id,
            feature_id,
            entity_id,
            version,
            published_at: null,
          },
          data: { published_at: new Date() },
        });
      }
    } finally {
      this.publishing = false;
    }
  }

  async list(tenant_id: string) {
    const rows = await this.db.postisRevision.findMany({
      where: { tenant_id, feature_id: { in: enabledFeatures() } },
      orderBy: [{ created_at: 'desc' }, { version: 'desc' }],
      take: 50,
      select: {
        feature_id: true,
        entity_id: true,
        status: true,
        version: true,
        created_at: true,
      },
    });
    return rows;
  }

  async current(tenant_id: string, feature_id: string, entity_id: string) {
    if (!enabledFeatures().includes(feature_id)) return null;
    return this.db.postisRevision.findFirst({
      where: { tenant_id, feature_id, entity_id },
      orderBy: { version: 'desc' },
      select: { version: true, status: true },
    });
  }

  watch(
    tenant: string,
    feature: string,
    id: string,
    authorize: () => Promise<void>
  ): Observable<MessageEvent> {
    return new Observable<MessageEvent>((observer) => {
      if (!this.client) {
        observer.error(new Error('No event transport'));
        return;
      }
      const sub = this.client.duplicate({
        lazyConnect: true,
        retryStrategy: () => null,
      });
      this.subscriptions.add(sub);
      let last = 0,
        refreshing = false,
        dirty = false;
      const fail = () => observer.error(new Error('Subscription interrupted'));
      const refresh = async () => {
        if (refreshing) {
          dirty = true;
          return;
        }
        refreshing = true;
        try {
          do {
            dirty = false;
            await authorize();
            const row = await this.current(tenant, feature, id);
            if (!row) {
              observer.complete();
              return;
            }
            if (row.version > last) {
              last = row.version;
              observer.next({ id: String(last), type: 'revision', data: row });
              if (row.status === 'DELETED') observer.complete();
            } else
              observer.next({ type: 'heartbeat', data: { version: last } });
          } while (dirty && !observer.closed);
        } catch {
          fail();
        } finally {
          refreshing = false;
        }
      };
      const heartbeat = setInterval(() => void refresh(), 15000);
      sub.on('message', (_, message) => {
        if (message === feature) void refresh();
      });
      sub.on('error', fail);
      sub.on('end', fail);
      void sub
        .connect()
        .then(async () => {
          if (observer.closed) return;
          await sub.subscribe(topic(tenant, id));
          if (!observer.closed) await refresh();
        })
        .catch(fail);
      return () => {
        clearInterval(heartbeat);
        this.subscriptions.delete(sub);
        sub.disconnect();
      };
    });
  }
}
