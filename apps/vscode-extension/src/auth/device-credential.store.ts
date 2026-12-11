import type * as vscode from 'vscode';

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Manages device credentials using VS Code SecretStorage.
 */
export class DeviceCredentialStore {
  constructor(private readonly secrets: vscode.SecretStorage) {}

  /**
   * Creates a backend-specific credential key.
   */
  private getKey(backendUrl: string): string {
    return `threadbridge.device-token:${new URL(backendUrl).origin}`;
  }

  /**
   * Securely stores a registered device token.
   */
  async save(backendUrl: string, token: string): Promise<void> {
    if (!TOKEN_PATTERN.test(token)) {
      throw new Error('Invalid device token format.');
    }

    await this.secrets.store(this.getKey(backendUrl), token);
  }

  /**
   * Retrieves the device token for the configured backend.
   */
  async get(backendUrl: string): Promise<string | undefined> {
    const token = await this.secrets.get(this.getKey(backendUrl));

    if (token !== undefined && !TOKEN_PATTERN.test(token)) {
      throw new Error('Invalid stored device credential.');
    }

    return token;
  }

  /**
   * Removes the locally stored device credential.
   */
  async clear(backendUrl: string): Promise<void> {
    await this.secrets.delete(this.getKey(backendUrl));
  }

  /**
   * Checks whether a device credential is available.
   */
  async has(backendUrl: string): Promise<boolean> {
    return (await this.get(backendUrl)) !== undefined;
  }
}
