import * as vscode from 'vscode';

import { BackendApiError, BackendClient } from '../api/backend-client';
import type { DeviceCredentialStore } from '../auth/device-credential.store';
import { getBackendUrl } from '../config/backend.config';
import type { ProjectScope } from '../projects/project.types';
import { WorkspaceProjectStore } from '../projects/workspace-project.store';

/**
 * Displays authenticated cloud projects in the native sidebar.
 */
export class ProjectsProvider
  implements vscode.TreeDataProvider<vscode.TreeItem>, vscode.Disposable
{
  private readonly changeEmitter = new vscode.EventEmitter<void>();

  readonly onDidChangeTreeData = this.changeEmitter.event;

  private revision = 0;
  private disposed = false;

  constructor(
    private readonly credentials: DeviceCredentialStore,
    private readonly projectStore: WorkspaceProjectStore,
  ) {}

  /**
   * Invalidates existing results and refreshes the project tree.
   */
  refresh(): void {
    if (this.disposed) {
      return;
    }

    this.revision++;
    this.changeEmitter.fire();
  }

  getTreeItem(item: vscode.TreeItem): vscode.TreeItem {
    return item;
  }

  /**
   * Loads active projects for the authenticated device.
   */
  async getChildren(element?: vscode.TreeItem): Promise<vscode.TreeItem[]> {
    if (element || this.disposed) {
      return [];
    }

    const revision = this.revision;

    try {
      if (!vscode.workspace.isTrusted) {
        return [this.statusItem('Workspace trust is required.', 'shield')];
      }

      const backendUrl = getBackendUrl();
      const token = await this.credentials.get(backendUrl);

      if (revision !== this.revision || backendUrl !== getBackendUrl()) {
        return [];
      }

      if (!token) {
        return [this.statusItem('Register your device first.', 'key')];
      }

      const client = new BackendClient(backendUrl);

      // Verify the device before retrieving cloud projects.
      const identity = await client.getAuthenticatedDevice(token);

      // Do not start another request after a connection or credential change.
      const authenticatedToken = await this.credentials.get(backendUrl);

      if (
        revision !== this.revision ||
        backendUrl !== getBackendUrl() ||
        token !== authenticatedToken
      ) {
        return [];
      }

      const projects = (await client.listProjects(token)).filter(
        (project) => project.archivedAt === null,
      );

      // Discard responses from outdated authentication sessions.
      const currentToken = await this.credentials.get(backendUrl);

      if (
        revision !== this.revision ||
        !vscode.workspace.isTrusted ||
        backendUrl !== getBackendUrl() ||
        token !== currentToken
      ) {
        return [];
      }

      if (projects.length === 0) {
        return [this.statusItem('No active projects.', 'info')];
      }

      const scope: ProjectScope = {
        backendUrl,
        ownerId: identity.ownerId,
        deviceId: identity.deviceId,
      };

      // Read workspace associations locally.
      const selectedIds = new Set<string>();

      for (const folder of vscode.workspace.workspaceFolders ?? []) {
        if (folder.uri.scheme !== 'file') {
          continue;
        }

        const selectedId = this.projectStore.getPreferredProject(scope, folder.uri.toString());

        if (selectedId) {
          selectedIds.add(selectedId);
        }
      }

      return projects.map((project) => {
        const item = new vscode.TreeItem(project.name, vscode.TreeItemCollapsibleState.None);

        item.id = `threadbridge.project.${project.id}`;
        item.contextValue = 'threadbridgeProject';
        item.iconPath = new vscode.ThemeIcon('folder');

        if (selectedIds.has(project.id)) {
          item.description = 'Selected';
        }

        // Use plain text rather than executable Markdown.
        item.tooltip = [project.name, project.description ?? '', `Project ID: ${project.id}`]
          .filter(Boolean)
          .join('\n');

        return item;
      });
    } catch (error) {
      if (revision !== this.revision) {
        return [];
      }

      if (error instanceof BackendApiError && error.statusCode === 401) {
        return [this.statusItem('Device authentication required.', 'warning')];
      }

      if (error instanceof BackendApiError && error.statusCode === 403) {
        return [this.statusItem('Project access denied.', 'lock')];
      }

      return [this.statusItem('Backend unavailable. Retry refresh.', 'error')];
    }
  }

  /**
   * Creates a non-interactive status item.
   */
  private statusItem(message: string, icon: string): vscode.TreeItem {
    const item = new vscode.TreeItem(message, vscode.TreeItemCollapsibleState.None);

    item.iconPath = new vscode.ThemeIcon(icon);

    return item;
  }

  dispose(): void {
    this.disposed = true;
    this.revision++;
    this.changeEmitter.dispose();
  }
}
