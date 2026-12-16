const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');

const extensionRoot = path.join(root, 'apps', 'vscode-extension');

const packageFile = path.join(extensionRoot, 'package.json');

const extensionFile = path.join(extensionRoot, 'src', 'extension.ts');

const commandsFile = path.join(extensionRoot, 'src', 'projects', 'project.commands.ts');

// Read the existing implementation.
const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));

let extension = fs.readFileSync(extensionFile, 'utf8');

let commands = fs.readFileSync(commandsFile, 'utf8');

/**
 * Updates an existing entry or adds a new one.
 */
function upsert(items, key, value) {
  const index = items.findIndex((item) => item[key] === value[key]);

  if (index === -1) {
    items.push(value);
  } else {
    items[index] = {
      ...items[index],
      ...value,
    };
  }
}

/**
 * Replaces exactly one expected source location.
 */
function replaceOnce(source, pattern, value, label) {
  const matches = source.match(new RegExp(pattern.source, 'g'));

  if (!matches || matches.length !== 1) {
    throw new Error(`Unable to safely update ${label}.`);
  }

  return source.replace(pattern, value);
}

// Configure the native Activity Bar container.
pkg.contributes ??= {};
pkg.contributes.viewsContainers ??= {};
pkg.contributes.viewsContainers.activitybar ??= [];

upsert(pkg.contributes.viewsContainers.activitybar, 'id', {
  id: 'threadbridge',
  title: 'ThreadBridge',
  icon: 'media/threadbridge.svg',
});

// Configure the sidebar views.
pkg.contributes.views ??= {};
pkg.contributes.views.threadbridge ??= [];

const views = [
  {
    id: 'threadbridge.projects',
    name: 'Projects',
    icon: 'media/threadbridge.svg',
  },
  {
    id: 'threadbridge.sessions',
    name: 'Sessions',
    icon: 'media/threadbridge.svg',
  },
  {
    id: 'threadbridge.pendingInstructions',
    name: 'Pending Instructions',
    icon: 'media/threadbridge.svg',
  },
];

for (const view of views) {
  upsert(pkg.contributes.views.threadbridge, 'id', view);
}

// Configure the refresh command.
pkg.contributes.commands ??= [];

upsert(pkg.contributes.commands, 'command', {
  command: 'threadbridge.refreshProjects',
  title: 'ThreadBridge: Refresh Projects',
  icon: '$(refresh)',
});

// Expose the existing metadata and archive handlers in the Command Palette.
for (const [command, title] of [
  ['threadbridge.updateProject', 'ThreadBridge: Update Project'],
  ['threadbridge.archiveProject', 'ThreadBridge: Archive Project'],
]) {
  upsert(pkg.contributes.commands, 'command', { command, title });
}

const createCommand = pkg.contributes.commands.find(
  (item) => item.command === 'threadbridge.createProject',
);

if (!createCommand) {
  throw new Error('Existing Create Project command was not found.');
}

createCommand.icon = '$(add)';

// Configure toolbar actions.
pkg.contributes.menus ??= {};
pkg.contributes.menus['view/title'] ??= [];

const actions = [
  {
    command: 'threadbridge.createProject',
    when: 'view == threadbridge.projects',
    group: 'navigation@1',
  },
  {
    command: 'threadbridge.refreshProjects',
    when: 'view == threadbridge.projects',
    group: 'navigation@2',
  },
];

for (const action of actions) {
  const exists = pkg.contributes.menus['view/title'].some(
    (item) => item.command === action.command && item.when === action.when,
  );

  if (!exists) {
    pkg.contributes.menus['view/title'].push(action);
  }
}

// Preserve and extend activation events.
pkg.activationEvents ??= [];

const activationEvents = [
  'onView:threadbridge.projects',
  'onView:threadbridge.sessions',
  'onView:threadbridge.pendingInstructions',
  'onCommand:threadbridge.refreshProjects',
  'onCommand:threadbridge.updateProject',
  'onCommand:threadbridge.archiveProject',
];

for (const event of activationEvents) {
  if (!pkg.activationEvents.includes(event)) {
    pkg.activationEvents.push(event);
  }
}

// Import the view registration function.
if (!extension.includes('registerThreadBridgeViews')) {
  extension =
    "import { registerThreadBridgeViews } from './views/threadbridge.views';\n" + extension;
}

// Register views during extension activation.
if (!/registerThreadBridgeViews\s*\(\s*context\s*,\s*credentialStore\s*,?\s*\)/.test(extension)) {
  extension = replaceOnce(
    extension,
    /registerProjectCommands\s*\(\s*context\s*,\s*credentialStore\s*\);/,
    `const projectViews = registerThreadBridgeViews(
      context,
      credentialStore,
    );

    registerProjectCommands(
      context,
      credentialStore,
      () => projectViews.refresh(),
    );`,
    'extension activation',
  );
}

// Add an optional refresh callback to project commands.
if (!commands.includes('onChanged?:')) {
  commands = replaceOnce(
    commands,
    /credentialStore:\s*DeviceCredentialStore\s*,?\s*\)\s*:\s*void\s*\{/,
    `credentialStore: DeviceCredentialStore,
    onChanged?: () => void,
  ): void {`,
    'project command registration',
  );
}

// Refresh the project tree after command execution.
if (!commands.includes('onChanged?.()')) {
  commands = replaceOnce(
    commands,
    /finally\s*\{\s*operationInProgress = false;/,
    `finally {
      operationInProgress = false;
      onChanged?.();`,
    'project command refresh callback',
  );
}

// Write files only after all transformations succeed.
fs.writeFileSync(packageFile, JSON.stringify(pkg, null, 2) + '\n');

fs.writeFileSync(extensionFile, extension);
fs.writeFileSync(commandsFile, commands);

console.log('ThreadBridge native views configured successfully.');
