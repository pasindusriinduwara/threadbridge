import * as vscode from 'vscode';

export function activate(context: vscode.ExtensionContext): void {
  const outputChannel = vscode.window.createOutputChannel('ThreadBridge');

  outputChannel.appendLine('[ThreadBridge] Extension activated.');

  const statusCommand = vscode.commands.registerCommand('threadbridge.checkStatus', async () => {
    outputChannel.appendLine('[ThreadBridge] Status command executed.');

    await vscode.window.showInformationMessage('ThreadBridge initialized. Backend not connected.');
  });

  context.subscriptions.push(outputChannel, statusCommand);
}

export function deactivate(): void {}
