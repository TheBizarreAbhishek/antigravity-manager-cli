import { Command, Option } from 'commander';
import { z } from 'zod';
import type { CoreRpcClient } from '@/core/rpc/client';
import type { ServiceConfigUpdate } from '@/modules/config/service-config.schema';
import type { CliOutput } from './app';

export type ConfigCommandClient = Pick<
  CoreRpcClient,
  | 'readServiceConfig'
  | 'updateServiceConfig'
  | 'generateServiceApiKey'
  | 'getAutoSwitchEnabled'
  | 'setAutoSwitchEnabled'
>;

const PortSchema = z.coerce.number().int().min(1024).max(65535);
const BooleanOptionSchema = z
  .enum(['true', 'false'])
  .transform((value) => value === 'true');
const SchedulingModeSchema = z.enum(['cache-first', 'balance', 'performance-first']);
const SelectionStrategySchema = z.enum(['balanced', 'account-first']);
const AutoSwitchStateSchema = z.enum(['status', 'on', 'off']);

/** Register service and proxy configuration commands on the CLI root. */
export function registerConfigCommands(
  command: Command,
  start: () => Promise<unknown>,
  output: CliOutput,
  client?: ConfigCommandClient,
): void {
  function requireClient(): ConfigCommandClient {
    if (!client) {
      throw new Error('Configuration commands are unavailable.');
    }
    return client;
  }

  const config = command.command('config').description('Inspect and update service settings');

  config
    .command('show')
    .description('Show current service and proxy configuration')
    .action(async () => {
      const owner = requireClient();
      await start();
      const snapshot = await owner.readServiceConfig();
      output.stdout(`${JSON.stringify(snapshot)}\n`);
    });

  config
    .command('set')
    .description('Update proxy configuration fields')
    .option('--port <port>', 'Proxy gateway port (1024-65535)')
    .addOption(
      new Option('--auto-start <boolean>', 'Automatically start gateway with core').choices([
        'true',
        'false',
      ]),
    )
    .addOption(
      new Option('--lan-access <boolean>', 'Allow LAN access to the gateway').choices([
        'true',
        'false',
      ]),
    )
    .addOption(
      new Option('--scheduling-mode <mode>', 'Proxy scheduling mode').choices([
        'cache-first',
        'balance',
        'performance-first',
      ]),
    )
    .addOption(
      new Option('--account-selection <strategy>', 'Proxy account selection strategy').choices([
        'balanced',
        'account-first',
      ]),
    )
    .action(
      async (options: {
        port?: string;
        autoStart?: string;
        lanAccess?: string;
        schedulingMode?: string;
        accountSelection?: string;
      }) => {
        const proxyPatch: NonNullable<ServiceConfigUpdate['proxy']> = {};
        if (options.port !== undefined) {
          proxyPatch.port = PortSchema.parse(options.port);
        }
        if (options.autoStart !== undefined) {
          proxyPatch.auto_start = BooleanOptionSchema.parse(options.autoStart);
        }
        if (options.lanAccess !== undefined) {
          proxyPatch.network = { lan_access: BooleanOptionSchema.parse(options.lanAccess) };
        }
        if (options.schedulingMode !== undefined) {
          proxyPatch.scheduling_mode = SchedulingModeSchema.parse(options.schedulingMode);
        }
        if (options.accountSelection !== undefined) {
          proxyPatch.account_selection_strategy = SelectionStrategySchema.parse(
            options.accountSelection,
          );
        }
        if (Object.keys(proxyPatch).length === 0) {
          throw new Error('Provide at least one configuration option to update.');
        }

        const owner = requireClient();
        await start();
        const current = await owner.readServiceConfig();
        const result = await owner.updateServiceConfig({
          proxy: proxyPatch,
          ...(current.auditRevision ? { expectedAuditRevision: current.auditRevision } : {}),
        });
        output.stdout(`${JSON.stringify({ state: result.state, proxy: result.snapshot.proxy })}\n`);
      },
    );

  config
    .command('generate-api-key')
    .description('Generate and store a new gateway API key')
    .action(async () => {
      const owner = requireClient();
      await start();
      const result = await owner.generateServiceApiKey();
      output.stdout(
        `${JSON.stringify({ state: result.state, api_key_configured: result.snapshot.proxy.api_key_configured })}\n`,
      );
    });

  config
    .command('auto-switch [state]')
    .description('Get or set automatic account switching (status, on, off)')
    .action(async (state = 'status') => {
      const mode = AutoSwitchStateSchema.parse(state);
      const owner = requireClient();
      await start();
      if (mode === 'status') {
        const enabled = await owner.getAutoSwitchEnabled();
        output.stdout(`${JSON.stringify({ enabled })}\n`);
        return;
      }
      const enabled = mode === 'on';
      await owner.setAutoSwitchEnabled(enabled);
      output.stdout(`${JSON.stringify({ enabled })}\n`);
    });
}
