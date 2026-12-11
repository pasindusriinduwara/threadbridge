// Run through bootstrap-token.ps1 so the owner token arrives only over stdin.
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
require('reflect-metadata');

async function main() {
  const backend = path.resolve(__dirname, '../apps/backend');
  process.chdir(backend);
  const configuration = require('dotenv').parse(fs.readFileSync('.env'));
  if ((process.env.NODE_ENV || configuration.NODE_ENV || 'development') !== 'development') {
    throw new Error('Development environment required');
  }
  // This isolated server uses exactly the local configuration, never inherited DB overrides.
  for (const key of ['DATABASE_URL', 'DIRECT_URL', 'AUTH_OWNER_ID', 'AUTH_BOOTSTRAP_TOKEN_HASH']) {
    process.env[key] = configuration[key];
  }
  const token = fs.readFileSync(0, 'utf8').trim();
  if (
    !/^[A-Za-z0-9_-]{43}$/.test(token) ||
    createHash('sha256').update(token).digest('hex') !== configuration.AUTH_BOOTSTRAP_TOKEN_HASH
  ) {
    throw new Error('Matching bootstrap token required');
  }
  const { NestFactory } = require('@nestjs/core');
  const { AppModule } = require(path.join(backend, 'dist/src/app.module.js'));
  const { PrismaService } = require(path.join(backend, 'dist/src/prisma/prisma.service.js'));
  const app = await NestFactory.create(AppModule, { logger: false, abortOnError: false });
  const deviceIds = [];
  const results = [];
  let prisma;
  let stage = 'startup';
  try {
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const baseUrl = await app.getUrl();
    async function call(label, method, route, credential, body, expected, principalType) {
      stage = label;
      const start = Date.now();
      const response = await fetch(`${baseUrl}${route}`, {
        method,
        headers: {
          Authorization: `Bearer ${credential}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(60000),
      });
      // HTTP 204 responses do not contain a response body.
      const data = response.status === 204 ? undefined : await response.json();
      results.push({
        check: label,
        status: response.status,
        expected,
        elapsedMs: Date.now() - start,
      });
      if (response.status !== expected) throw new Error('Unexpected HTTP status');
      if (principalType && data.principalType !== principalType)
        throw new Error('Unexpected principal');
      return data;
    }
    await call('owner authentication', 'GET', '/auth/me', token, null, 200, 'owner-admin');
    const registered = await call(
      'device registration',
      'POST',
      '/devices/register',
      token,
      { name: 'TB-019 verification' },
      201,
    );
    deviceIds.push(registered.deviceId);
    if (!/^[A-Za-z0-9_-]{43}$/.test(registered.accessToken))
      throw new Error('Invalid issued token');
    const stored = await prisma.deviceCredential.findUnique({
      where: { deviceId: registered.deviceId },
    });
    if (stored.tokenHash !== createHash('sha256').update(registered.accessToken).digest('hex')) {
      throw new Error('Issued credential hash mismatch');
    }
    await call(
      'issued device authentication',
      'GET',
      '/auth/me',
      registered.accessToken,
      null,
      200,
      'device',
    );
    await call(
      'device registration forbidden',
      'POST',
      '/devices/register',
      registered.accessToken,
      { name: 'Forbidden device' },
      403,
    );
    await prisma.deviceCredential.update({
      where: { deviceId: registered.deviceId },
      data: { expiresAt: new Date(Date.now() - 1000) },
    });
    await call('expired credential rejected', 'GET', '/auth/me', registered.accessToken, null, 401);
    await prisma.deviceCredential.update({
      where: { deviceId: registered.deviceId },
      data: { expiresAt: stored.expiresAt },
    });
    await call(
      'restored credential authenticates',
      'GET',
      '/auth/me',
      registered.accessToken,
      null,
      200,
      'device',
    );
    const revokeRoute = `/devices/${registered.deviceId}/revoke`;

    // Verify that device credentials cannot revoke devices.
    await call(
      'device revocation forbidden',
      'PATCH',
      revokeRoute,
      registered.accessToken,
      null,
      403,
    );

    // Revoke the device using the owner bootstrap credential.
    await call('owner device revocation', 'PATCH', revokeRoute, token, null, 204);

    // Read the original revocation timestamp.
    const revokedDevice = await prisma.device.findUniqueOrThrow({
      where: { id: registered.deviceId },
      select: { revokedAt: true },
    });

    if (!revokedDevice.revokedAt) {
      throw new Error('Device revocation was not persisted');
    }

    // Verify that repeated revocation is idempotent.
    await call('repeat device revocation', 'PATCH', revokeRoute, token, null, 204);

    const repeatedDevice = await prisma.device.findUniqueOrThrow({
      where: { id: registered.deviceId },
      select: { revokedAt: true },
    });

    if (repeatedDevice.revokedAt?.getTime() !== revokedDevice.revokedAt.getTime()) {
      throw new Error('Revocation timestamp changed');
    }
    await call('revoked device rejected', 'GET', '/auth/me', registered.accessToken, null, 401);
    // Exercise registration again with an existing owner and a warm connection.
    const second = await call(
      'repeat registration',
      'POST',
      '/devices/register',
      token,
      { name: 'TB-019 repeat verification' },
      201,
    );
    deviceIds.push(second.deviceId);
    await call(
      'second issued device authentication',
      'GET',
      '/auth/me',
      second.accessToken,
      null,
      200,
      'device',
    );
    console.log(JSON.stringify({ results, passed: true }));
  } catch {
    console.log(JSON.stringify({ results, passed: false, failedStage: stage }));
    process.exitCode = 1;
  } finally {
    try {
      if (prisma && deviceIds.length) {
        // Delete only verification devices; credential rows cascade. Preserve the owner.
        const removed = await prisma.device.deleteMany({ where: { id: { in: deviceIds } } });
        console.log(JSON.stringify({ verificationDevicesRemoved: removed.count }));
      }
    } finally {
      await app.close();
    }
  }
}

main().catch(() => {
  console.log('Live verification failed; error details suppressed to protect credentials.');
  process.exitCode = 1;
});
