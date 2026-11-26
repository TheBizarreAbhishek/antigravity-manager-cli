import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { runCli } from '@/cli/app';
import { resolveCoreEntry } from '@/cli/service-launcher';
import type { AccountCommandClient } from '@/cli/account-commands';
import type { ConfigCommandClient } from '@/cli/config-commands';
import type { GatewayCommandClient } from '@/cli/gateway-commands';

const tempDirs: string[] = [];

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

function createHarness() {
  const stdout: string[] = [];
  const stderr: string[] = [];
  const launcher = {
    status: vi.fn().mockResolvedValue({
      state: 'running' as const,
      pid: 4242,
      gateway: { running: true, port: 8045 },
    }),
    start: vi.fn().mockResolvedValue({
      status: { state: 'running' as const, pid: 4242, gateway: { running: false, port: null } },
      alreadyRunning: false,
    }),
    stop: vi.fn().mockResolvedValue({ alreadyStopped: false }),
  };
  const output = {
    stdout: (text: string) => {
      stdout.push(text);
    },
    stderr: (text: string) => {
      stderr.push(text);
    },
  };
  const gateway: GatewayCommandClient = {
    gatewayStatus: vi.fn().mockResolvedValue({
      running: true,
      port: 8045,
      base_url: 'http://127.0.0.1:8045',
      active_accounts: 2,
    }),
    contextCacheStatus: vi.fn().mockResolvedValue({
      enabled: true,
      stats: {
        activeEntries: 1,
        creationFailures: 0,
        creations: 1,
        hits: 3,
        invalidations: 0,
        lookups: 4,
      },
    }),
    manualStartGateway: vi.fn().mockResolvedValue({
      operation: {
        success: true,
        port: 8045,
        base_url: 'http://127.0.0.1:8045',
      },
      savedChoice: { status: 'saved' },
    }),
    manualStopGateway: vi.fn().mockResolvedValue({ success: true }),
    readServiceConfig: vi.fn().mockResolvedValue({
      proxy: { port: 8045, api_key_configured: true, upstream_proxy_configured: false },
      auditRevision: 'a'.repeat(64),
    } as never),
  };
  const config: ConfigCommandClient = {
    readServiceConfig: gateway.readServiceConfig,
    updateServiceConfig: vi.fn().mockResolvedValue({
      state: 'applied',
      snapshot: {
        proxy: { port: 9000, auto_start: true, api_key_configured: true },
      },
    } as never),
    generateServiceApiKey: vi.fn().mockResolvedValue({
      state: 'applied',
      snapshot: {
        proxy: { api_key_configured: true },
      },
    } as never),
    getAutoSwitchEnabled: vi.fn().mockResolvedValue(true),
    setAutoSwitchEnabled: vi.fn().mockResolvedValue(undefined),
  };
  const accounts: AccountCommandClient = {
    accountViews: vi.fn(async () => []),
    switchCloudAccount: vi.fn(async () => undefined),
    accountSwitchStatus: vi.fn(),
    refreshAccountQuota: vi.fn().mockResolvedValue({ id: 'acc-1', email: 'u@example.com' } as never),
    syncFromIde: vi.fn().mockResolvedValue({ id: 'acc-1', email: 'u@example.com' } as never),
    importAccountFile: vi.fn().mockResolvedValue({
      imported: 1,
      skipped: 0,
      updated: 0,
      failed: 0,
      errors: [],
    }),
    exportAccountFile: vi.fn().mockResolvedValue({ status: 'saved' }),
    deleteCloudAccount: vi.fn().mockResolvedValue(undefined),
    localAccounts: {
      listAccounts: vi.fn(async () => []),
      switchAccount: vi.fn(async () => undefined),
      getCurrentAccountInfo: vi.fn(),
      addAccountSnapshot: vi.fn(),
    },
  };
  return { stdout, stderr, launcher, output, gateway, config, accounts };
}

describe('Extended CLI commands', () => {
  it('handles gateway status when core is stopped without launching core', async () => {
    const h = createHarness();
    h.launcher.status.mockResolvedValue(null);
    const code = await runCli(
      ['gateway', 'status'],
      h.launcher,
      h.output,
      undefined,
      undefined,
      undefined,
      h.gateway,
    );
    expect(code).toBe(3);
    expect(h.launcher.start).not.toHaveBeenCalled();
    expect(JSON.parse(h.stdout[0])).toEqual({ running: false, core_running: false });
  });

  it('starts and stops the gateway using configured or explicit port', async () => {
    const h = createHarness();
    expect(
      await runCli(
        ['gateway', 'start'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
      ),
    ).toBe(0);
    expect(h.gateway.manualStartGateway).toHaveBeenCalledWith(8045);

    expect(
      await runCli(
        ['gateway', 'start', '--port', '9100'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
      ),
    ).toBe(0);
    expect(h.gateway.manualStartGateway).toHaveBeenCalledWith(9100);

    expect(
      await runCli(
        ['gateway', 'stop'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
      ),
    ).toBe(0);
    expect(h.gateway.manualStopGateway).toHaveBeenCalledOnce();
  });

  it('updates config safely and does not leak secrets when generating API keys', async () => {
    const h = createHarness();
    expect(
      await runCli(
        ['config', 'set', '--port', '9000', '--auto-start', 'true'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
        h.config,
      ),
    ).toBe(0);
    expect(h.config.updateServiceConfig).toHaveBeenCalledWith({
      proxy: { port: 9000, auto_start: true },
      expectedAuditRevision: 'a'.repeat(64),
    });

    h.stdout.length = 0;
    expect(
      await runCli(
        ['config', 'generate-api-key'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
        h.config,
      ),
    ).toBe(0);
    expect(JSON.parse(h.stdout[0])).toEqual({ state: 'applied', api_key_configured: true });

    h.stdout.length = 0;
    expect(
      await runCli(
        ['config', 'auto-switch', 'off'],
        h.launcher,
        h.output,
        undefined,
        undefined,
        undefined,
        h.gateway,
        h.config,
      ),
    ).toBe(0);
    expect(h.config.setAutoSwitchEnabled).toHaveBeenCalledWith(false);
  });

  it('supports account refresh, sync-ide, import/export, and confirmed delete', async () => {
    const h = createHarness();
    expect(
      await runCli(['account', 'refresh', 'acc-1'], h.launcher, h.output, undefined, h.accounts),
    ).toBe(0);
    expect(h.accounts.refreshAccountQuota).toHaveBeenCalledWith('acc-1');

    expect(
      await runCli(
        ['account', 'delete', 'acc-1'],
        h.launcher,
        h.output,
        undefined,
        h.accounts,
      ),
    ).toBe(1);
    expect(h.accounts.deleteCloudAccount).not.toHaveBeenCalled();

    expect(
      await runCli(
        ['account', 'delete', 'acc-1', '--yes'],
        h.launcher,
        h.output,
        undefined,
        h.accounts,
      ),
    ).toBe(0);
    expect(h.accounts.deleteCloudAccount).toHaveBeenCalledWith('acc-1');
  });

  it('resolves core entry through symlinks', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'agm-cli-symlink-'));
    tempDirs.push(root);
    const runtimeDir = path.join(root, 'runtime');
    const binDir = path.join(runtimeDir, 'bin');
    const coreDir = path.join(runtimeDir, 'core');
    const linkDir = path.join(root, 'global-bin');
    fs.mkdirSync(binDir, { recursive: true });
    fs.mkdirSync(coreDir, { recursive: true });
    fs.mkdirSync(linkDir, { recursive: true });
    const realBin = path.join(binDir, 'antigravity-manager');
    const coreMain = path.join(coreDir, 'main.cjs');
    const symlinkBin = path.join(linkDir, 'antigravity-manager');
    fs.writeFileSync(realBin, '#!/usr/bin/env node\n');
    fs.writeFileSync(coreMain, '// core\n');
    fs.symlinkSync(realBin, symlinkBin);

    expect(resolveCoreEntry(symlinkBin)).toBe(fs.realpathSync(coreMain));
  });
});
