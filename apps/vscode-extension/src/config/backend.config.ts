import * as vscode from 'vscode';

/**
 * Reads and validates the configured backend URL.
 */
export function getBackendUrl(): string {
  const configuration = vscode.workspace.getConfiguration('threadbridge');

  const value = configuration.get<string>('backendUrl', 'http://localhost:3000').trim();

  let url: URL;

  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid ThreadBridge backend URL.');
  }

  // Allow unencrypted HTTP only for local development.
  const isLoopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

  const isSecure = url.protocol === 'https:';
  const isLocalHttp = url.protocol === 'http:' && isLoopback;

  if (!isSecure && !isLocalHttp) {
    throw new Error('Remote backend connections require HTTPS.');
  }

  // Require a base URL without credentials or additional components.
  if (url.username || url.password || url.search || url.hash || url.pathname !== '/') {
    throw new Error('Backend URL must contain only the server origin.');
  }

  return url.origin;
}
