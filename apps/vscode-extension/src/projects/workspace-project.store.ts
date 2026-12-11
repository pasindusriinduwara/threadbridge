import { createHash } from 'node:crypto';
import type { Memento } from 'vscode';

import type { ProjectScope } from './project.types';

/**
 * Stores project selections and workspace mappings locally.
 */
export class WorkspaceProjectStore {
  constructor(
    private readonly workspaceState: Memento,
    private readonly globalState: Memento,
  ) {}

  /**
   * Retrieves the selected project for a workspace folder.
   */
  getSelectedProject(scope: ProjectScope, folderUri: string): string | undefined {
    return this.workspaceState.get<string>(this.buildKey('selection', scope, folderUri));
  }

  /**
   * Persists the selected project within the current workspace.
   */
  async selectProject(scope: ProjectScope, folderUri: string, projectId: string): Promise<void> {
    await this.workspaceState.update(this.buildKey('selection', scope, folderUri), projectId);
  }

  /**
   * Retrieves the persistent mapping for a local folder.
   */
  getLinkedProject(scope: ProjectScope, folderUri: string): string | undefined {
    return this.globalState.get<string>(this.buildKey('mapping', scope, folderUri));
  }

  /**
   * Associates a local folder with a cloud project.
   */
  async linkWorkspace(scope: ProjectScope, folderUri: string, projectId: string): Promise<void> {
    await this.globalState.update(this.buildKey('mapping', scope, folderUri), projectId);

    await this.selectProject(scope, folderUri, projectId);
  }

  /**
   * Prefers the current selection over the persistent mapping.
   */
  getPreferredProject(scope: ProjectScope, folderUri: string): string | undefined {
    return this.getSelectedProject(scope, folderUri) ?? this.getLinkedProject(scope, folderUri);
  }

  /**
   * Creates an identity-scoped local storage key.
   */
  private buildKey(
    category: 'selection' | 'mapping',
    scope: ProjectScope,
    folderUri: string,
  ): string {
    const identity = JSON.stringify([scope.backendUrl, scope.ownerId, scope.deviceId, folderUri]);

    const hash = createHash('sha256').update(identity).digest('hex');

    return `threadbridge.project.${category}.v1.${hash}`;
  }
}
