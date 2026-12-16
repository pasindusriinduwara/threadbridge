const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const output = path.dirname(path.resolve(__dirname, '..', require('../package.json').main));
const { BackendApiError } = require(path.join(output, 'api/backend-client.js'));
const { WorkspaceProjectStore } = require(path.join(output, 'projects/workspace-project.store.js'));

function emitter() {
  const listeners = new Set();
  return {
    event: (listener) => {
      listeners.add(listener);
      return { dispose: () => listeners.delete(listener) };
    },
    fire: (value) => listeners.forEach((listener) => listener(value)),
    dispose: () => listeners.clear(),
  };
}

function harness() {
  const state = {
    token: 'device-token',
    backendUrl: 'http://localhost:3000',
    projects: [
      { id: 'one', name: 'ThreadBridge', description: '[plain](command:unsafe)', archivedAt: null },
      { id: 'two', name: 'SwiftDrop', description: null, archivedAt: null },
      { id: 'old', name: 'Archived', archivedAt: '2026-01-01' },
    ],
    requests: [],
  };
  const events = Object.fromEntries(
    ['secrets', 'configuration', 'folders', 'trust'].map((key) => [key, emitter()]),
  );
  const views = new Map();
  const commands = new Map();
  const vscode = {
    EventEmitter: class {
      constructor() {
        Object.assign(this, emitter());
      }
    },
    TreeItem: class {
      constructor(label, collapsibleState) {
        Object.assign(this, { label, collapsibleState });
      }
    },
    ThemeIcon: class {
      constructor(id) {
        this.id = id;
      }
    },
    TreeItemCollapsibleState: { None: 0 },
    workspace: {
      isTrusted: true,
      workspaceFolders: [
        { uri: { scheme: 'file', toString: () => 'file:///workspace' } },
        { uri: { scheme: 'remote', toString: () => 'remote:///ignored' } },
      ],
      onDidChangeConfiguration: events.configuration.event,
      onDidChangeWorkspaceFolders: events.folders.event,
      onDidGrantWorkspaceTrust: events.trust.event,
    },
    window: {
      createTreeView: (id, options) => {
        const visibility = emitter();
        const view = {
          ...options,
          visibility,
          onDidChangeVisibility: visibility.event,
          dispose() {},
        };
        views.set(id, view);
        return view;
      },
    },
    commands: {
      registerCommand: (id, handler) => {
        commands.set(id, handler);
        return { dispose: () => commands.delete(id) };
      },
    },
  };
  class BackendClient {
    constructor(url) {
      this.url = url;
    }
    async getAuthenticatedDevice(token) {
      state.requests.push({ route: '/auth/me', url: this.url, token });
      if (state.authenticate) await state.authenticate();
      return { ownerId: 'owner', deviceId: 'device' };
    }
    async listProjects(token) {
      state.requests.push({ route: '/projects', url: this.url, token });
      if (state.list) await state.list();
      return state.projects;
    }
  }
  function load(name) {
    const exports = {};
    vm.runInNewContext(fs.readFileSync(path.join(output, 'views', name + '.js'), 'utf8'), {
      exports,
      require: (id) => {
        if (id === 'vscode') return vscode;
        if (id.endsWith('/backend-client')) return { BackendClient, BackendApiError };
        if (id.endsWith('/backend.config')) return { getBackendUrl: () => state.backendUrl };
        if (id.endsWith('/workspace-project.store')) return { WorkspaceProjectStore };
        if (id === './projects.provider') return { ProjectsProvider };
        throw new Error('Unexpected import: ' + id);
      },
    });
    return exports;
  }
  const { ProjectsProvider } = load('projects.provider');
  const credentials = { get: async () => state.token };
  const selections = [];
  const provider = new ProjectsProvider(credentials, {
    getPreferredProject: (scope, folder) => {
      selections.push({ scope, folder });
      return 'one';
    },
  });
  return { state, vscode, provider, selections, events, views, commands, credentials, load };
}

test('lists active projects with local selection and plain text tooltips', async () => {
  const h = harness();
  const items = await h.provider.getChildren();
  assert.deepEqual(
    Array.from(items, (item) => item.label),
    ['ThreadBridge', 'SwiftDrop'],
  );
  assert.equal(items[0].description, 'Selected');
  assert.equal(items[1].description, undefined);
  assert.equal(typeof items[0].tooltip, 'string');
  assert.match(items[0].tooltip, /\[plain\]\(command:unsafe\)/);
  assert.equal(h.selections.length, 1);
  assert.equal(h.selections[0].scope.deviceId, 'device');
  assert.equal(h.state.requests.length, 2);
  assert.equal(JSON.stringify(h.state.requests).includes('workspace'), false);
  assert.equal((await h.provider.getChildren(items[0])).length, 0);
});

test('untrusted workspaces and missing credentials never request project data', async () => {
  const h = harness();
  h.vscode.workspace.isTrusted = false;
  assert.equal((await h.provider.getChildren())[0].label, 'Workspace trust is required.');
  h.vscode.workspace.isTrusted = true;
  h.state.token = undefined;
  assert.equal((await h.provider.getChildren())[0].label, 'Register your device first.');
  assert.equal(h.state.requests.length, 0);
});

test('empty active project list displays a noninteractive status', async () => {
  const h = harness();
  h.state.projects = [];
  const [item] = await h.provider.getChildren();
  assert.equal(item.label, 'No active projects.');
  assert.equal(item.command, undefined);
});

for (const [status, message] of [
  [401, 'Device authentication required.'],
  [403, 'Project access denied.'],
  [500, 'Backend unavailable. Retry refresh.'],
]) {
  test(`handles HTTP ${status} without exposing server error details`, async () => {
    const h = harness();
    h.state.authenticate = () => {
      throw new BackendApiError(status, 'private details');
    };
    assert.equal((await h.provider.getChildren())[0].label, message);
    assert.equal(h.state.requests.length, 1);
  });
}

for (const change of ['refresh', 'token', 'backendUrl', 'dispose']) {
  test(`discards project response after ${change}`, async () => {
    const h = harness();
    let complete;
    let started;
    const listStarted = new Promise((resolve) => {
      started = resolve;
    });
    h.state.list = () =>
      new Promise((resolve) => {
        complete = resolve;
        started();
      });
    const pending = h.provider.getChildren();
    await listStarted;
    if (change === 'refresh') h.provider.refresh();
    if (change === 'dispose') h.provider.dispose();
    if (change === 'token') h.state.token = undefined;
    if (change === 'backendUrl') h.state.backendUrl = 'https://other.example';
    complete();
    assert.equal((await pending).length, 0);
  });
}

test('does not request projects if credentials change during authentication', async () => {
  const h = harness();
  h.state.authenticate = () => {
    h.state.token = undefined;
  };
  assert.equal((await h.provider.getChildren()).length, 0);
  assert.equal(h.state.requests.length, 1);
});

test('registers three native views, refresh events and disposable resources', () => {
  const h = harness();
  const context = {
    workspaceState: { get() {} },
    globalState: { get() {} },
    secrets: { onDidChange: h.events.secrets.event },
    subscriptions: [],
  };
  const { registerThreadBridgeViews } = h.load('threadbridge.views');
  const provider = registerThreadBridgeViews(context, h.credentials);
  let changes = 0;
  provider.onDidChangeTreeData(() => {
    changes++;
  });
  assert.equal(h.views.size, 3);
  assert.equal(
    h.views.get('threadbridge.sessions').message,
    'Session history is not connected yet.',
  );
  const instructions = h.views.get('threadbridge.pendingInstructions');
  assert.equal(instructions.message, 'Instruction polling is not connected yet.');
  assert.equal(instructions.treeDataProvider.getChildren().length, 0);
  h.commands.get('threadbridge.refreshProjects')();
  h.views.get('threadbridge.projects').visibility.fire({ visible: true });
  h.events.secrets.fire();
  h.events.configuration.fire({ affectsConfiguration: () => true });
  h.events.folders.fire();
  h.events.trust.fire();
  assert.equal(changes, 6);
  for (const resource of context.subscriptions) resource.dispose();
  h.events.secrets.fire();
  assert.equal(changes, 6);
  assert.equal(h.commands.size, 0);
});
