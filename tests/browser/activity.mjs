import '../../scripts/ci/check-test-services.mjs';
import { createRequire } from 'node:module';
import { randomBytes, randomUUID } from 'node:crypto';
import assert from 'node:assert/strict';
import { build } from 'esbuild';
import { chromium } from 'playwright';
import 'reflect-metadata';

// The application uses TypeScript path aliases and Nest decorator metadata.
const loadModule = createRequire(import.meta.url);
process.env.TS_NODE_PROJECT = 'tsconfig.foundation.json';
loadModule('ts-node/register/transpile-only');
loadModule('tsconfig-paths/register');
const { Module } = loadModule('@nestjs/common');
const { NestFactory } = loadModule('@nestjs/core');
const { PrismaService } = loadModule(
  '@gitroom/nestjs-libraries/database/prisma/prisma.service'
);
const { PostisPrismaEntityRepository } = loadModule(
  '@gitroom/nestjs-libraries/prod/batch1/batch1.repository'
);
const { PostisAuthGuard, signPostisToken } = loadModule(
  '@gitroom/nestjs-libraries/security/postis-auth-guard'
);
const { PostisAccessController, PostisActivityController, ActivityGuard } =
  loadModule(
    '@gitroom/backend/api/routes/prod-batch1/postis-activity.controller'
  );
const { PostisRuntime } = loadModule(
  '@gitroom/backend/api/routes/prod-batch1/postis-runtime'
);
const featureId = 'R12-F01';
const tenantId = randomUUID(),
  secondTenant = randomUUID(),
  actorId = randomUUID();
const secret = () => randomBytes(32).toString('hex');
Object.assign(process.env, {
  POSTIS_ENABLED_FEATURES: featureId,
  POSTIS_AUTH_SIGNING_SECRET: secret(),
  POSTIS_AUDIT_HMAC_SECRET: secret(),
});
const { R12F09RebacTenantIsolationService } = loadModule(
  '@gitroom/nestjs-libraries/prod/batch2/r12_f09_rebac_tenant_isolation.service'
);
const { R12F09RebacTenantIsolationController } = loadModule(
  '@gitroom/backend/api/routes/prod-batch2/r12-f09.controller'
);
process.env.POSTIS_ENABLED_FEATURES = Array.from(
  new Set([featureId, 'R12-F09'])
).join(',');
const { AuthzedGrpc } = loadModule(
  '@gitroom/nestjs-libraries/prod/batch2/authzed-grpc'
);
const { permissionServer } = loadModule('../integration/authzed-fixture.ts');
process.env.POSTIS_AUTHZED_TOKEN = secret();
const endpoint = await permissionServer(process.env.POSTIS_AUTHZED_TOKEN);
endpoint.state.unavailable = true;
class BrowserModule {}
Module({
  controllers: [
    R12F09RebacTenantIsolationController,
    PostisActivityController,
    PostisAccessController,
  ],
  providers: [
    { provide: AuthzedGrpc, useValue: endpoint.client },
    R12F09RebacTenantIsolationService,
    PrismaService,
    PostisRuntime,
    ActivityGuard,
    {
      provide: PostisAuthGuard,
      useFactory: (db) => new PostisAuthGuard(db),
      inject: [PrismaService],
    },
  ],
})(BrowserModule);
async function smoke() {
  const { outputFiles } = await build({
    stdin: {
      contents: `
      import {createRoot} from 'react-dom/client';
      import {PostisActivity} from './apps/frontend/src/components/postis-prod/PostisActivity';
      import {RebacWorkspace} from './apps/frontend/src/components/postis-prod/RebacWorkspace';
      import {UserContext} from './apps/frontend/src/components/layout/user.context';

      const root = createRoot(document.getElementById('root'));
      window.showWorkspace = (orgId) => root.render(
        <UserContext.Provider value={{orgId}}>
          <PostisActivity/>
        </UserContext.Provider>
      );
      window.openFeature=(orgId,id)=>root.render(<UserContext.Provider value={{orgId,id,role:'ADMIN'}}><RebacWorkspace/></UserContext.Provider>);
      window.showWorkspace('initial');
    `,
      loader: 'tsx',
      resolveDir: process.cwd(),
    },
    platform: 'browser',
    jsx: 'automatic',
    tsconfig: 'tsconfig.foundation.json',
    define: { 'process.env.NODE_ENV': '"production"' },
    bundle: true,
    write: false,
  });
  const app = await NestFactory.create(BrowserModule, {
    abortOnError: false,
    logger: ['error'],
  });
  let browser, page;
  const db = app.get(PrismaService);
  try {
    const guard = app.get(PostisAuthGuard);
    app.use(async (req, res, next) => {
      if (req.path === '/') {
        res
          .type('html')
          .send(
            '<!doctype html><meta charset="utf-8"><main id="root"></main><script src="/postis.js"></script>'
          );
        return;
      }
      if (req.path === '/postis.js') {
        res.type('js').send(outputFiles[0].text);
        return;
      }
      // Scope the fixture session to the exchange route. Activity must use a bearer token.
      if (req.path.startsWith('/api/v2/postis/access/')) {
        try {
          const p = await guard.authorizeAsync(req, 'viewer');
          req.user = { id: p.actorId };
          req.org = { id: p.tenantId };
        } catch (e) {
          res.status(401).end();
          return;
        }
      }
      next();
    });
    await app.listen(0, '127.0.0.1');
    const origin = await app.getUrl();
    process.env.FRONTEND_URL = origin;
    await db.organization.create({
      data: {
        id: tenantId,
        name: 'browser',
        users: {
          create: {
            role: 'ADMIN',
            user: {
              create: {
                id: actorId,
                email: actorId + '@example.invalid',
                providerName: 'LOCAL',
                timezone: 0,
              },
            },
          },
        },
      },
    });
    await db.organization.create({
      data: {
        id: secondTenant,
        name: 'second',
        users: {
          create: { role: 'ADMIN', user: { connect: { id: actorId } } },
        },
      },
    });
    const repo = new PostisPrismaEntityRepository(
      featureId,
      'postis.test.v1',
      () => db.postisCoreF01SocialSchedule,
      () => db.postisTenantQuotaLedger
    );
    browser = await chromium.launch({
      headless: true,
      executablePath: process.env.POSTIS_TEST_CHROMIUM,
    });
    page = await browser.newPage();
    page.setDefaultTimeout(13000);
    const pageErrors = [];
    page.on('pageerror', (e) => pageErrors.push(e.message));
    await page.goto(origin);
    await page.getByText('Sign in again', { exact: false }).waitFor();
    console.log('PASS unauthorized');
    const switchTo = async (tenantId) => {
      const session = signPostisToken(
        { tenantId, actorId, roles: ['admin'], authMethod: 'session' },
        process.env.POSTIS_AUTH_SIGNING_SECRET
      );
      await page.context().addCookies([
        {
          name: 'postis_session',
          value: session,
          domain: '127.0.0.1',
          path: '/api/v2/postis/access',
          httpOnly: true,
          sameSite: 'Strict',
        },
      ]);
      const [list] = await Promise.all([
        page.waitForResponse(
          (r) =>
            r.url() === origin + '/api/v2/postis/activity' &&
            r.request().method() === 'GET'
        ),
        page.evaluate((id) => window.showWorkspace(id), tenantId),
      ]);
      assert.equal(list.status(), 200);
      await list.finished();
    };
    await switchTo(tenantId);
    await page.getByText('No changes yet', { exact: false }).waitFor();
    console.log('PASS authenticated empty');
    const { record } = await repo.createIdempotent({
      tenantId,
      idempotencyKey: randomUUID(),
      status: 'SCHEDULED',
      payload: { caption: 'not included' },
      latencyMs: 1,
      degradedFallback: false,
      quotaLimit: 100,
    });
    await page.getByRole('button', { name: 'Refresh' }).click();
    await page.getByRole('button', { name: /SCHEDULED/ }).click();
    await page
      .getByRole('status')
      .filter({ hasText: /SCHEDULED · v1/ })
      .waitFor();
    console.log('PASS live subscription');
    await repo.updateOptimistic({
      id: record.id,
      tenantId,
      expectedVersion: 1,
      status: 'PAUSED',
      payload: { caption: 'changed' },
      latencyMs: 1,
      degradedFallback: false,
    });
    await page
      .getByRole('status')
      .filter({ hasText: /PAUSED · v2/ })
      .waitFor();
    console.log('PASS live update');
    await repo.deleteEntity(tenantId, record.id);
    await page
      .getByRole('status')
      .filter({ hasText: /DELETED · v3/ })
      .waitFor();
    console.log('PASS live delete');
    await switchTo(secondTenant);
    await page.getByText('No changes yet', { exact: false }).waitFor();
    assert.equal(await page.getByText(record.id, { exact: false }).count(), 0);
    await switchTo(tenantId);
    await page.getByRole('button', { name: /DELETED/ }).waitFor();
    assert.equal(
      await page.getByRole('button', { name: 'Stop updates' }).count(),
      0
    );
    console.log('PASS workspace switch and selection reset');

    await page.evaluate(
      ([org, id]) => window.openFeature(org, id),
      [tenantId, actorId]
    );
    await page.getByText('No records yet.').waitFor();
    await page.getByLabel('Object ID', { exact: true }).fill('Example');
    await page.getByLabel('Resource type').fill('document');
    await page.getByRole('button', { name: 'Check permission' }).click();
    await page
      .getByRole('alert')
      .filter({ hasText: 'temporarily unavailable' })
      .waitFor();
    endpoint.state.unavailable = false;
    await page.getByRole('button', { name: 'Check permission' }).click();
    await page.getByText('VERIFIED · v1', { exact: true }).waitFor();
    await page.getByRole('button', { name: 'Revoke record' }).click();
    await page.getByText('REVOKED · v2', { exact: true }).waitFor();

    await switchTo(secondTenant);
    await page.getByText('No changes yet', { exact: false }).waitFor();
    await page.evaluate(
      ([org, id]) => window.openFeature(org, id),
      [secondTenant, actorId]
    );
    await page.getByText('No records yet.').waitFor();
    assert.equal(await page.getByText('Example', { exact: false }).count(), 0);
    await switchTo(tenantId);
    await page.getByRole('button', { name: /DELETED/ }).waitFor();
    console.log('PASS R12-F09 browser workflow and tenant isolation');
    await db.userOrganization.updateMany({
      where: { userId: actorId },
      data: { disabled: true },
    });
    await page.getByRole('button', { name: 'Refresh' }).click();
    await page.getByRole('alert').waitFor();
    assert.equal(await page.getByText(/DELETED/).count(), 0);
    assert.deepEqual(pageErrors, []);
    console.log('PASS membership revocation and clear');
  } finally {
    try {
      await browser?.close();
      const where = { tenant_id: { in: [tenantId, secondTenant] } };
      await db.$transaction([
        db.postisRevision.deleteMany({ where }),
        db.postisTenantQuotaLedger.deleteMany({ where }),
        db.postisCoreF01SocialSchedule.deleteMany({ where }),
        db.postisReliabilityIncidentsF09.deleteMany({ where }),
        db.userOrganization.deleteMany({ where: { userId: actorId } }),
        db.user.deleteMany({ where: { id: actorId } }),
        db.organization.deleteMany({
          where: { id: { in: [tenantId, secondTenant] } },
        }),
      ]);
    } finally {
      await app.close();
    }
  }
}
try {
  await smoke();
} finally {
  endpoint.close();
}
