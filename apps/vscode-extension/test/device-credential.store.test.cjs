const { test } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const extensionPackage = require('../package.json');
const outputDirectory = path.dirname(path.resolve(__dirname, '..', extensionPackage.main));

const { DeviceCredentialStore } = require(
  path.join(outputDirectory, 'auth/device-credential.store.js'),
);

const BACKEND_URL = 'http://localhost:3000';
const SECOND_BACKEND_URL = 'https://backend.example.com';

// Generate a fictional device credential.
const TOKEN = Buffer.alloc(32, 1).toString('base64url');

/**
 * Simulates the VS Code SecretStorage API.
 */
function createSecretStorage() {
  const values = new Map();

  return {
    get: async (key) => values.get(key),

    store: async (key, value) => {
      values.set(key, value);
    },

    delete: async (key) => {
      values.delete(key);
    },
  };
}

test('stores and retrieves a valid device token', async () => {
  const store = new DeviceCredentialStore(createSecretStorage());

  await store.save(BACKEND_URL, TOKEN);

  assert.equal(await store.get(BACKEND_URL), TOKEN);
  assert.equal(await store.has(BACKEND_URL), true);
});

test('rejects invalid device tokens', async () => {
  const store = new DeviceCredentialStore(createSecretStorage());

  await assert.rejects(store.save(BACKEND_URL, 'invalid-token'), /Invalid device token format/);

  assert.equal(await store.has(BACKEND_URL), false);
});

test('isolates credentials by backend origin', async () => {
  const store = new DeviceCredentialStore(createSecretStorage());

  await store.save(BACKEND_URL, TOKEN);

  assert.equal(await store.get(SECOND_BACKEND_URL), undefined);
});

test('restores credentials through a new store instance', async () => {
  const secrets = createSecretStorage();

  const firstStore = new DeviceCredentialStore(secrets);

  await firstStore.save(BACKEND_URL, TOKEN);

  const secondStore = new DeviceCredentialStore(secrets);

  assert.equal(await secondStore.get(BACKEND_URL), TOKEN);
});

test('removes the local device credential', async () => {
  const store = new DeviceCredentialStore(createSecretStorage());

  await store.save(BACKEND_URL, TOKEN);
  await store.clear(BACKEND_URL);

  assert.equal(await store.get(BACKEND_URL), undefined);
  assert.equal(await store.has(BACKEND_URL), false);
});

test('rejects corrupted stored credentials', async () => {
  const secrets = createSecretStorage();

  await secrets.store(`threadbridge.device-token:${BACKEND_URL}`, 'corrupted-token');

  const store = new DeviceCredentialStore(secrets);

  await assert.rejects(store.get(BACKEND_URL), /Invalid stored device credential/);
});
