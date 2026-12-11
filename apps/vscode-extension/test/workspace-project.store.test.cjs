const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');

const outputDirectory = path.dirname(
  path.resolve(__dirname, '..', require('../package.json').main),
);

const { WorkspaceProjectStore } = require(
  path.join(outputDirectory, 'projects', 'workspace-project.store.js'),
);

// Simulates VS Code local storage.
function createStorage() {
  const values = new Map();

  return {
    get: (key) => values.get(key),
    update: async (key, value) => {
      values.set(key, value);
    },
  };
}

const scope = {
  backendUrl: 'http://localhost:3000',
  ownerId: 'owner-1',
  deviceId: 'device-1',
};

const folder = 'file:///D:/Projects/ThreadBridge';

test('persists project selection', async () => {
  const store = new WorkspaceProjectStore(createStorage(), createStorage());

  await store.selectProject(scope, folder, 'project-1');

  assert.equal(store.getSelectedProject(scope, folder), 'project-1');
});

test('persists workspace mappings across instances', async () => {
  const globalState = createStorage();

  const first = new WorkspaceProjectStore(createStorage(), globalState);

  await first.linkWorkspace(scope, folder, 'project-1');

  const second = new WorkspaceProjectStore(createStorage(), globalState);

  assert.equal(second.getPreferredProject(scope, folder), 'project-1');
});

test('isolates different workspace folders', async () => {
  const store = new WorkspaceProjectStore(createStorage(), createStorage());

  await store.linkWorkspace(scope, folder, 'project-1');

  assert.equal(store.getLinkedProject(scope, 'file:///D:/Projects/AnotherProject'), undefined);
});

test('isolates authenticated identities', async () => {
  const store = new WorkspaceProjectStore(createStorage(), createStorage());

  await store.linkWorkspace(scope, folder, 'project-1');

  for (const otherScope of [
    { ...scope, ownerId: 'owner-2' },
    { ...scope, deviceId: 'device-2' },
    { ...scope, backendUrl: 'https://example.com' },
  ]) {
    assert.equal(store.getLinkedProject(otherScope, folder), undefined);
  }
});

test('prefers explicit selection over persistent mapping', async () => {
  const store = new WorkspaceProjectStore(createStorage(), createStorage());

  await store.linkWorkspace(scope, folder, 'project-1');
  await store.selectProject(scope, folder, 'project-2');

  assert.equal(store.getPreferredProject(scope, folder), 'project-2');

  assert.equal(store.getLinkedProject(scope, folder), 'project-1');
});
