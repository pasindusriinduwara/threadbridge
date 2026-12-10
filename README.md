# ThreadBridge

Privacy-first AI development context sharing platform for ChatGPT and VS Code Codex.

## Overview

ThreadBridge enables developers to selectively share project context between ChatGPT and Codex, import existing development conversations, and execute approved instructions through managed Codex sessions.

## Architecture

ThreadBridge uses a hybrid architecture with local-first context storage and selective cloud synchronization.

## Technology Stack

- NestJS and TypeScript
- PostgreSQL and SQLite
- VS Code Extension API
- Model Context Protocol (MCP)
- Codex App Server
- npm Workspaces

## Project Structure

- `apps/backend` — NestJS cloud backend
- `apps/vscode-extension` — Local VS Code extension
- `packages/shared` — Shared TypeScript contracts
- `docs` — Project documentation

## Project Status

- [x] Technical feasibility and proof of concept
- [ ] Project foundation
- [ ] Backend implementation
- [ ] VS Code extension
- [ ] Secure MCP integration
- [ ] MVP release v0.1.0

Currently under development.
