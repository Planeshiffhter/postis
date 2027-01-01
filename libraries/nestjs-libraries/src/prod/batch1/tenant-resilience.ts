import { randomUUID } from 'node:crypto';
import { Redis } from 'ioredis';
import { ProdDomainError } from './batch1.repository';

function positive(...values: number[]) {
  if (!values.every((v) => Number.isSafeInteger(v) && v > 0))
    throw new RangeError('Expected positive integers');
}
function key(scope: string, tenantId: string) {
  if (!tenantId.trim()) throw new Error('Tenant required');
  return 'postis:' + scope + ':' + encodeURIComponent(tenantId);
}
const time = `local t=redis.call('TIME')
local now=t[1]*1000+math.floor(t[2]/1000)
`;
const bucket =
  time +
  `
local cap,rate,cost=tonumber(ARGV[1]),tonumber(ARGV[2]),tonumber(ARGV[3])
local data=redis.call('HMGET',KEYS[1],'balance','at')
local balance=math.min(cap,(tonumber(data[1]) or cap)+math.max(0,now-(tonumber(data[2]) or now))*rate/1000)
if balance<cost then return 0 end
redis.call('HSET',KEYS[1],'balance',balance-cost,'at',now)
redis.call('PEXPIRE',KEYS[1],math.ceil(cap*1000/rate))
return 1`;
const windowScript =
  time +
  `
local span=tonumber(ARGV[1])
redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now-span)
if ARGV[2]~='' then
  redis.call('ZADD',KEYS[1],now,ARGV[2])
  redis.call('ZREMRANGEBYRANK',KEYS[1],0,-tonumber(ARGV[3])-1)
  redis.call('PEXPIRE',KEYS[1],span)
end
return redis.call('ZCARD',KEYS[1])`;

export class TenantRateLimiter {
  constructor(
    private readonly redis: Redis,
    private readonly capacity = 120,
    private readonly perSecond = 2
  ) {
    positive(capacity, perSecond);
  }
  async consumeOrThrow(tenantId: string, tokens = 1) {
    positive(tokens);
    const allowed = await this.redis.eval(
      bucket,
      1,
      key('rate', tenantId),
      this.capacity,
      this.perSecond,
      tokens
    );
    if (allowed !== 1)
      throw new ProdDomainError(
        429,
        'RATE_LIMIT_EXCEEDED',
        'Tenant rate exhausted',
        { retryable: true }
      );
  }
}
export class TenantCircuitBreaker {
  constructor(
    private readonly redis: Redis,
    private readonly threshold = 5,
    private readonly windowMs = 30000
  ) {
    positive(threshold, windowMs);
  }
  private async check(tenantId: string, failure: string) {
    return (
      Number(
        await this.redis.eval(
          windowScript,
          1,
          key('failures', tenantId),
          this.windowMs,
          failure,
          this.threshold
        )
      ) >= this.threshold
    );
  }
  recordFailure(tenantId: string) {
    return this.check(tenantId, randomUUID());
  }
  isOpen(tenantId: string) {
    return this.check(tenantId, '');
  }
  async reset(tenantId: string) {
    await this.redis.del(key('failures', tenantId));
  }
}

export class TenantResilience {
  readonly breaker: TenantCircuitBreaker;
  readonly limiter: TenantRateLimiter;
  constructor(private readonly redis: Redis) {
    this.breaker = new TenantCircuitBreaker(redis);
    this.limiter = new TenantRateLimiter(redis);
  }
  async setDegraded(tenantId: string, degraded: boolean, ttlSeconds = 60) {
    positive(ttlSeconds);
    const name = key('degraded', tenantId);
    if (degraded) await this.redis.set(name, '1', 'EX', ttlSeconds);
    else await this.redis.del(name);
  }
  async isDegraded(tenantId: string) {
    return (
      (await this.redis.exists(key('degraded', tenantId))) === 1 ||
      this.breaker.isOpen(tenantId)
    );
  }
  async admit(tenantId: string) {
    try {
      await this.limiter.consumeOrThrow(tenantId);
      if (await this.isDegraded(tenantId))
        throw new ProdDomainError(
          503,
          'TENANT_DEGRADED',
          'Temporarily unavailable'
        );
    } catch (err) {
      if (err instanceof ProdDomainError) throw err;
      throw new ProdDomainError(
        503,
        'RESILIENCE_UNAVAILABLE',
        'Cannot check service capacity'
      );
    }
  }
}
