import * as vscode from 'vscode';
import { hostname } from 'node:os';

import { BackendApiError, BackendClient } from './api/backend-client';
import { DeviceCredentialStore } from './auth/device-credential.store';
import { getBackendUrl } from './config/backend.config';
import { registerProjectCommands } from './projects/project.commands';
import { registerThreadBridgeViews } from './views/threadbridge.views';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Activates the ThreadBridge extension.
 */
export function activate(context: vscode.ExtensionContext): void {
  const credentialStore = new DeviceCredentialStore(context.secrets);
  const projectViews = registerThreadBridgeViews(context, credentialStore);

  registerProjectCommands(context, credentialStore, () => projectViews.refresh());

  // Prevent concurrent credential management operations.
  let credentialOperationInProgress = false;

  /**
   * Checks backend connectivity and device authentication.
   */
  const checkStatus = vscode.commands.registerCommand('threadbridge.checkStatus', async () => {
    await vscode.window.withProgress(
      {
        location: vscode.ProgressLocation.Notification,
        title: 'ThreadBridge: Checking connection...',
        cancellable: false,
      },
      async () => {
        try {
          const backendUrl = getBackendUrl();
          const client = new BackendClient(backendUrl);

          // Verify backend and database availability.
          await client.checkHealth();

          // Retrieve the stored device credential.
          const token = await credentialStore.get(backendUrl);

          if (!token) {
            void vscode.window.showWarningMessage(
              'ThreadBridge: Backend connected. Device not registered.',
            );

            return;
          }

          // Verify the stored credential with the backend.
          await client.getAuthenticatedDevice(token);

          void vscode.window.showInformationMessage(
            'ThreadBridge: Backend connected. Device authenticated.',
          );
        } catch (error: unknown) {
          if (error instanceof BackendApiError && error.statusCode === 401) {
            void vscode.window.showWarningMessage(
              'ThreadBridge: Device credential is invalid, expired or revoked.',
            );

            return;
          }

          void vscode.window.showErrorMessage(
            'ThreadBridge: Connection or authentication check failed.',
          );
        }
      },
    );
  });

  /**
   * Registers the extension as a trusted device.
   */
  const registerDevice = vscode.commands.registerCommand(
    'threadbridge.registerDevice',
    async () => {
      // Prevent concurrent registration or disconnection.
      if (credentialOperationInProgress) {
        return;
      }

      credentialOperationInProgress = true;

      let credentialIssued = false;
      let credentialSaved = false;

      try {
        // Capture the trusted backend origin.
        const backendUrl = getBackendUrl();
        const client = new BackendClient(backendUrl);

        // Prevent accidental replacement of existing credentials.
        if (await credentialStore.has(backendUrl)) {
          void vscode.window.showInformationMessage(
            'ThreadBridge: A device credential is already stored.',
          );

          return;
        }

        // Confirm the destination before requesting credentials.
        const confirmation = await vscode.window.showWarningMessage(
          `Register this device with ${backendUrl}? Continue only if you trust this backend.`,
          { modal: true },
          'Continue',
        );

        if (confirmation !== 'Continue') {
          return;
        }

        // Verify backend availability.
        await client.checkHealth();

        // Request a human-readable device name.
        const deviceName = await vscode.window.showInputBox({
          title: 'ThreadBridge Device Name',
          value: `VS Code - ${hostname()}`.slice(0, 100),
          ignoreFocusOut: true,
          validateInput: (value) => {
            const name = value.trim();

            if (!name || name.length > 100) {
              return 'Enter a device name between 1 and 100 characters.';
            }

            return undefined;
          },
        });

        if (deviceName === undefined) {
          return;
        }

        // Accept the bootstrap token through a masked input.
        const bootstrapToken = await vscode.window.showInputBox({
          title: 'ThreadBridge Bootstrap Token',
          prompt: 'Enter the raw owner bootstrap token.',
          password: true,
          ignoreFocusOut: true,
          validateInput: (value) =>
            TOKEN_PATTERN.test(value) ? undefined : 'Enter a valid 43-character bootstrap token.',
        });

        if (bootstrapToken === undefined) {
          return;
        }

        await vscode.window.withProgress(
          {
            location: vscode.ProgressLocation.Notification,
            title: 'ThreadBridge: Registering device...',
            cancellable: false,
          },
          async () => {
            // Register the device using the owner credential.
            const registration = await client.registerDevice(bootstrapToken, deviceName);

            credentialIssued = true;

            // Persist only the issued device access token.
            await credentialStore.save(backendUrl, registration.accessToken);

            credentialSaved = true;

            // Retrieve the credential from secure storage.
            const storedToken = await credentialStore.get(backendUrl);

            if (!storedToken) {
              throw new Error('Device credential is unavailable.');
            }

            // Authenticate using the stored device credential.
            const identity = await client.getAuthenticatedDevice(storedToken);

            // Verify that the authenticated device matches registration.
            if (identity.deviceId !== registration.deviceId) {
              throw new Error('Device identity verification failed.');
            }

            void vscode.window.showInformationMessage(
              'ThreadBridge: Device registered and authenticated successfully.',
            );
          },
        );
      } catch (error: unknown) {
        // Preserve stored credentials if verification fails.
        if (credentialSaved) {
          void vscode.window.showWarningMessage(
            'ThreadBridge: Device credential saved, but authentication verification failed.',
          );
        } else if (credentialIssued) {
          void vscode.window.showErrorMessage(
            'ThreadBridge: Device registered, but secure credential storage failed.',
          );
        } else {
          const message =
            error instanceof BackendApiError
              ? `Backend request failed (HTTP ${error.statusCode}).`
              : 'Device registration failed.';

          void vscode.window.showErrorMessage(`ThreadBridge: ${message}`);
        }
      } finally {
        credentialOperationInProgress = false;
      }
    },
  );

  /**
   * Removes the locally stored device credential.
   */
  const disconnectDevice = vscode.commands.registerCommand(
    'threadbridge.disconnectDevice',
    async () => {
      // Prevent concurrent credential management operations.
      if (credentialOperationInProgress) {
        return;
      }

      credentialOperationInProgress = true;

      try {
        const backendUrl = getBackendUrl();

        // Confirm local credential removal.
        const confirmation = await vscode.window.showWarningMessage(
          `Disconnect from ${backendUrl}? This removes the local credential but does not revoke the device on the server.`,
          { modal: true },
          'Disconnect',
        );

        if (confirmation !== 'Disconnect') {
          return;
        }

        // Remove the device token from SecretStorage.
        await credentialStore.clear(backendUrl);

        void vscode.window.showInformationMessage('ThreadBridge: Local device credential removed.');
      } catch {
        // Avoid exposing sensitive credential information.
        void vscode.window.showErrorMessage('ThreadBridge: Failed to disconnect device.');
      } finally {
        credentialOperationInProgress = false;
      }
    },
  );

  // Dispose registered commands when the extension is deactivated.
  context.subscriptions.push(checkStatus, registerDevice, disconnectDevice);
}

/**
 * Deactivates the ThreadBridge extension.
 */
export function deactivate(): void {}
