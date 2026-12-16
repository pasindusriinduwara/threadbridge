import * as vscode from 'vscode';

import type { DeviceCredentialStore } from '../auth/device-credential.store';
import { WorkspaceProjectStore } from '../projects/workspace-project.store';
import { ProjectsProvider } from './projects.provider';

/**
 * Provides an empty tree until its data source is implemented.
 */
class EmptyTreeProvider implements vscode.TreeDataProvider<vscode.TreeItem> {
  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }

  getChildren(): vscode.TreeItem[] {
    return [];
  }
}

/**
 * Registers the native ThreadBridge sidebar views.
 */
export function registerThreadBridgeViews(
  context: vscode.ExtensionContext,
  credentials: DeviceCredentialStore,
): ProjectsProvider {
  const projectStore = new WorkspaceProjectStore(context.workspaceState, context.globalState);

  const projectsProvider = new ProjectsProvider(credentials, projectStore);

  // Register the cloud project view.
  const projectsView = vscode.window.createTreeView('threadbridge.projects', {
    treeDataProvider: projectsProvider,
    showCollapseAll: false,
  });

  // Register the session view.
  const sessionsView = vscode.window.createTreeView('threadbridge.sessions', {
    treeDataProvider: new EmptyTreeProvider(),
    showCollapseAll: false,
  });

  sessionsView.message = 'Session history is not connected yet.';

  // Register the pending instruction view.
  const instructionsView = vscode.window.createTreeView('threadbridge.pendingInstructions', {
    treeDataProvider: new EmptyTreeProvider(),
    showCollapseAll: false,
  });

  instructionsView.message = 'Instruction polling is not connected yet.';

  // Register the manual refresh command.
  const refreshCommand = vscode.commands.registerCommand('threadbridge.refreshProjects', () =>
    projectsProvider.refresh(),
  );

  // Refresh when the sidebar becomes visible.
  const visibilityListener = projectsView.onDidChangeVisibility((event) => {
    if (event.visible) {
      projectsProvider.refresh();
    }
  });

  // Refresh when device credentials change.
  const credentialListener = context.secrets.onDidChange(() => {
    projectsProvider.refresh();
  });

  // Refresh when the Backend configuration changes.
  const configurationListener = vscode.workspace.onDidChangeConfiguration((event) => {
    if (event.affectsConfiguration('threadbridge.backendUrl')) {
      projectsProvider.refresh();
    }
  });

  // Refresh selected project indicators.
  const workspaceListener = vscode.workspace.onDidChangeWorkspaceFolders(() => {
    projectsProvider.refresh();
  });

  const trustListener = vscode.workspace.onDidGrantWorkspaceTrust(() => {
    projectsProvider.refresh();
  });

  // Dispose all registered resources on deactivation.
  context.subscriptions.push(
    projectsProvider,
    projectsView,
    sessionsView,
    instructionsView,
    refreshCommand,
    visibilityListener,
    credentialListener,
    configurationListener,
    workspaceListener,
    trustListener,
  );

  return projectsProvider;
}
