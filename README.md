# antigravity-manager-cli

Lightweight standalone CLI and headless Core service extracted from [Draculabo/AntigravityManager](https://github.com/Draculabo/AntigravityManager) — **without Electron, Chromium, or React GUI dependencies**.

Instead of bundling a ~519 MB Electron desktop app, `antigravity-manager-cli` builds a ~18 MB headless Node.js runtime (`core` + `cli` + native modules) that uses your system Node 24 runtime.

## Requirements

- **Node.js 24+** (`brew install node@24` on macOS)
- **pnpm** (`brew install pnpm`)

## Quick Start (Build & Install Globally)

```bash
git clone https://github.com/TheBizarreAbhishek/antigravity-manager-cli.git
cd antigravity-manager-cli
pnpm install
pnpm run build:runtime
pnpm run install:local
```

Verify installation:

```bash
antigravity-manager --help
```

## Commands

### Core Service

```bash
antigravity-manager service status
antigravity-manager service start
antigravity-manager service stop
```

### API Proxy Gateway

```bash
antigravity-manager gateway status
antigravity-manager gateway start [--port 8045]
antigravity-manager gateway stop
antigravity-manager gateway cache-status
```

### Accounts & Quota

```bash
antigravity-manager account login
antigravity-manager account list [--source cloud|local]
antigravity-manager account current [--target classic|ide|agy]
antigravity-manager account snapshot [--target classic|ide|agy]
antigravity-manager account switch <account-id> [--target classic|ide|agy] [--source cloud|local]
antigravity-manager account switch-status
antigravity-manager account refresh <account-id>
antigravity-manager account sync-ide [--target classic|ide|agy]
antigravity-manager account import <file-path> [--strategy merge|overwrite|skip-existing]
antigravity-manager account export <file-path> [--strip-tokens]
antigravity-manager account delete <account-id> --yes
```

### Configuration

```bash
antigravity-manager config show
antigravity-manager config set [--port <port>] [--auto-start true|false] [--lan-access true|false] [--scheduling-mode cache-first|balance|performance-first] [--account-selection balanced|account-first]
antigravity-manager config generate-api-key
antigravity-manager config auto-switch [status|on|off]
```

### Coding Tool Integrations

```bash
antigravity-manager tools status <tool> --base-url <url>
antigravity-manager tools configure <tool> --base-url <url> --model <id>
antigravity-manager tools restore <tool> --yes
antigravity-manager tools remove <tool> --yes [--base-url <url>]
antigravity-manager tools dsh --help
```

## OAuth Configuration

To keep credentials out of source control, configure Google OAuth client credentials via environment variables or `~/.antigravity_tools/oauth-client.json` before running `account login`:

```bash
export ANTIGRAVITY_OAUTH_CLIENT_ID="your-client-id.apps.googleusercontent.com"
export ANTIGRAVITY_OAUTH_CLIENT_SECRET="your-client-secret"
```

Or create `~/.antigravity_tools/oauth-client.json`:

```json
{
  "client_id": "your-client-id.apps.googleusercontent.com",
  "client_secret": "your-client-secret"
}
```

## Development

```bash
pnpm run type-check
pnpm test
pnpm run build
```

## License

CC-BY-NC-SA-4.0 (inherited from upstream [Draculabo/AntigravityManager](https://github.com/Draculabo/AntigravityManager)).
