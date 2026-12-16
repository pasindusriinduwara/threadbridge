import * as vscode from 'vscode';

import { BackendApiError, BackendClient } from '../api/backend-client';
import type { DeviceCredentialStore } from '../auth/device-credential.store';
import { getBackendUrl } from '../config/backend.config';
import type { Project, ProjectScope } from './project.types';
import { WorkspaceProjectStore } from './workspace-project.store';

interface ProjectSession {
  client: BackendClient;
  token: string;
  scope: ProjectScope;
}

class ProjectSessionChangedError extends Error {}

/**
 * Registers native VS Code project management commands.
 */
export function registerProjectCommands(
  context: vscode.ExtensionContext,
  credentialStore: DeviceCredentialStore,
  onChanged?: () => void,
): void {
  const store = new WorkspaceProjectStore(context.workspaceState, context.globalState);

  let operationInProgress = false;

  /**
   * Retrieves and verifies the current device identity.
   */
  async function getSession(): Promise<ProjectSession | undefined> {
    const backendUrl = getBackendUrl();
    const token = await credentialStore.get(backendUrl);

    if (!token) {
      void vscode.window.showWarningMessage('ThreadBridge: Register your device first.');

      return undefined;
    }

    const client = new BackendClient(backendUrl);
    const identity = await client.getAuthenticatedDevice(token);

    return {
      client,
      token,
      scope: {
        backendUrl,
        ownerId: identity.ownerId,
        deviceId: identity.deviceId,
      },
    };
  }

  /**
   * Prevents operations from using an outdated local session.
   */
  async function assertCurrentSession(session: ProjectSession): Promise<void> {
    const backendUrl = getBackendUrl();

    if (backendUrl !== session.scope.backendUrl) {
      throw new ProjectSessionChangedError();
    }

    const token = await credentialStore.get(backendUrl);

    if (token !== session.token) {
      throw new ProjectSessionChangedError();
    }
  }

  /**
   * Selects an explicitly identified local workspace folder.
   */
  async function pickFolder(): Promise<vscode.WorkspaceFolder | undefined> {
    const folders = (vscode.workspace.workspaceFolders ?? []).filter(
      (folder) => folder.uri.scheme === 'file',
    );

    if (folders.length === 0) {
      void vscode.window.showWarningMessage('ThreadBridge: Open a local workspace folder first.');

      return undefined;
    }

    if (folders.length === 1) {
      return folders[0];
    }

    // Require explicit folder selection in multi-root workspaces.
    const selected = await vscode.window.showQuickPick(
      folders.map((folder) => ({
        label: folder.name,
        description: folder.uri.fsPath,
        folder,
      })),
      {
        placeHolder: 'Select a local workspace folder',
      },
    );

    return selected?.folder;
  }

  /**
   * Displays active cloud projects using native Quick Pick.
   */
  async function pickProject(
    session: ProjectSession,
    folderUri: string,
  ): Promise<Project | undefined> {
    await assertCurrentSession(session);

    const projects = (await session.client.listProjects(session.token)).filter(
      (project) => project.archivedAt === null,
    );

    if (projects.length === 0) {
      void vscode.window.showInformationMessage(
        'ThreadBridge: No active projects. Create a project first.',
      );

      return undefined;
    }

    const preferredId = store.getPreferredProject(session.scope, folderUri);

    const selected = await vscode.window.showQuickPick(
      projects.map((project) => ({
        label: project.name,
        description: project.id === preferredId ? `Current project · ${project.id}` : project.id,
        detail: project.description ?? undefined,
        project,
      })),
      {
        placeHolder: 'Select a ThreadBridge project',
        matchOnDescription: true,
        matchOnDetail: true,
      },
    );

    return selected?.project;
  }

  /**
   * Revalidates the project before saving a local association.
   */
  async function verifyProject(
    session: ProjectSession,
    projectId: string,
  ): Promise<Project | undefined> {
    await assertCurrentSession(session);

    const projects = await session.client.listProjects(session.token);

    const project = projects.find((item) => item.id === projectId && item.archivedAt === null);

    await assertCurrentSession(session);

    if (!project) {
      void vscode.window.showWarningMessage('ThreadBridge: This project is no longer available.');
    }

    return project;
  }

  /**
   * Displays safe errors without exposing credentials.
   */
  function reportError(error: unknown): void {
    if (error instanceof ProjectSessionChangedError) {
      void vscode.window.showWarningMessage(
        'ThreadBridge: Connection changed. Run the command again.',
      );

      return;
    }

    if (error instanceof BackendApiError) {
      if (error.statusCode === 401) {
        void vscode.window.showWarningMessage(
          'ThreadBridge: Device credentials are invalid or expired.',
        );

        return;
      }

      if (error.statusCode === 403) {
        void vscode.window.showWarningMessage('ThreadBridge: Project permission denied.');

        return;
      }
    }

    void vscode.window.showErrorMessage(
      'ThreadBridge: Project operation failed. Check the Backend connection.',
    );
  }

  /**
   * Registers a command with shared authentication and error handling.
   */
  function register(command: string, handler: (session: ProjectSession) => Promise<void>): void {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        if (operationInProgress) {
          void vscode.window.showWarningMessage(
            'ThreadBridge: Another project operation is in progress.',
          );

          return;
        }

        operationInProgress = true;

        try {
          const session = await getSession();

          if (session) {
            await handler(session);
          }
        } catch (error) {
          reportError(error);
        } finally {
          operationInProgress = false;
          onChanged?.();
        }
      }),
    );
  }

  /**
   * Creates a project without uploading local workspace information.
   */
  register('threadbridge.createProject', async (session) => {
    const name = await vscode.window.showInputBox({
      title: 'Create ThreadBridge Project',
      prompt: 'Enter the project name',
      validateInput: (value) => {
        if (!value.trim()) {
          return 'Project name is required.';
        }

        if (value.trim().length > 150) {
          return 'Project name must not exceed 150 characters.';
        }

        return undefined;
      },
    });

    if (name === undefined) {
      return;
    }

    const description = await vscode.window.showInputBox({
      prompt: 'Enter a description or leave it empty',
      validateInput: (value) =>
        value.trim().length > 1000 ? 'Description must not exceed 1000 characters.' : undefined,
    });

    if (description === undefined) {
      return;
    }

    // Require explicit approval before sending project metadata.
    const confirmation = await vscode.window.showInformationMessage(
      `Create "${name.trim()}" on ${session.scope.backendUrl}?`,
      {
        modal: true,
        detail:
          'The project name and description will be stored in the cloud. Local workspace paths will not be uploaded.',
      },
      'Create',
    );

    if (confirmation !== 'Create') {
      return;
    }

    await assertCurrentSession(session);

    const project = await session.client.createProject(session.token, {
      name: name.trim(),
      description: description.trim() || undefined,
    });

    void vscode.window.showInformationMessage(
      `ThreadBridge: Project "${project.name}" created successfully.`,
    );
  });

  /**
   * Saves the selected project for the current workspace folder.
   */
  register('threadbridge.selectProject', async (session) => {
    const folder = await pickFolder();

    if (!folder) {
      return;
    }

    const folderUri = folder.uri.toString();
    const selected = await pickProject(session, folderUri);

    if (!selected) {
      return;
    }

    const project = await verifyProject(session, selected.id);

    if (!project) {
      return;
    }

    await store.selectProject(session.scope, folderUri, project.id);

    void vscode.window.showInformationMessage(`ThreadBridge: Selected project "${project.name}".`);
  });

  /**
   * Creates a persistent local folder-to-project association.
   */
  register('threadbridge.linkWorkspace', async (session) => {
    const folder = await pickFolder();

    if (!folder) {
      return;
    }

    const folderUri = folder.uri.toString();
    const selected = await pickProject(session, folderUri);

    if (!selected) {
      return;
    }

    const confirmation = await vscode.window.showInformationMessage(
      `Link "${folder.name}" to "${selected.name}"?`,
      {
        modal: true,
        detail:
          'This replaces any existing ThreadBridge mapping for this folder and device. The mapping remains local.',
      },
      'Link',
    );

    if (confirmation !== 'Link') {
      return;
    }

    const project = await verifyProject(session, selected.id);

    if (!project) {
      return;
    }

    await store.linkWorkspace(session.scope, folderUri, project.id);

    void vscode.window.showInformationMessage(
      `ThreadBridge: Workspace linked to "${project.name}".`,
    );
  });

  /**
   * Restores and verifies the saved project selection on demand.
   */
  register('threadbridge.showSelectedProject', async (session) => {
    const folder = await pickFolder();

    if (!folder) {
      return;
    }

    const projectId = store.getPreferredProject(session.scope, folder.uri.toString());

    if (!projectId) {
      void vscode.window.showInformationMessage(
        'ThreadBridge: No project selected for this workspace.',
      );

      return;
    }

    const project = await verifyProject(session, projectId);

    if (!project) {
      return;
    }

    void vscode.window.showInformationMessage(
      `ThreadBridge: Current project is "${project.name}".`,
    );
  });

  /**
   * Updates the metadata of an active project.
   */
  register('threadbridge.updateProject', async (session) => {
    const folder = await pickFolder();

    if (!folder) {
      return;
    }

    const selected = await pickProject(session, folder.uri.toString());

    if (!selected) {
      return;
    }

    const name = await vscode.window.showInputBox({
      title: 'Update ThreadBridge Project',
      prompt: 'Enter the project name',
      value: selected.name,
      validateInput: (value) => {
        if (!value.trim()) {
          return 'Project name is required.';
        }

        if (value.trim().length > 150) {
          return 'Project name must not exceed 150 characters.';
        }

        return undefined;
      },
    });

    if (name === undefined) {
      return;
    }

    const description = await vscode.window.showInputBox({
      prompt: 'Enter the project description',
      value: selected.description ?? '',
      validateInput: (value) =>
        value.trim().length > 1000 ? 'Description must not exceed 1000 characters.' : undefined,
    });

    if (description === undefined) {
      return;
    }

    const confirmation = await vscode.window.showInformationMessage(
      `Update project "${selected.name}"?`,
      {
        modal: true,
        detail: 'The updated project metadata will be saved to the cloud.',
      },
      'Update',
    );

    if (confirmation !== 'Update') {
      return;
    }

    await assertCurrentSession(session);

    const project = await session.client.updateProject(session.token, selected.id, {
      name: name.trim(),
      description: description.trim() || null,
    });

    void vscode.window.showInformationMessage(
      `ThreadBridge: Project "${project.name}" updated successfully.`,
    );
  });

  /**
   * Archives an active project after explicit confirmation.
   */
  register('threadbridge.archiveProject', async (session) => {
    const folder = await pickFolder();

    if (!folder) {
      return;
    }

    const selected = await pickProject(session, folder.uri.toString());

    if (!selected) {
      return;
    }

    const confirmation = await vscode.window.showWarningMessage(
      `Archive project "${selected.name}"?`,
      {
        modal: true,
        detail:
          'The project will be removed from active project listings. Its stored data will not be deleted.',
      },
      'Archive',
    );

    if (confirmation !== 'Archive') {
      return;
    }

    await assertCurrentSession(session);

    const project = await session.client.archiveProject(session.token, selected.id);

    void vscode.window.showInformationMessage(
      `ThreadBridge: Project "${project.name}" archived successfully.`,
    );
  });
}
