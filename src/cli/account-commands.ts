import path from 'node:path';
import { Command, Option } from 'commander';
import type { CoreRpcClient } from '@/core/rpc/client';
import { CloudAccountImportStrategySchema } from '@/modules/cloud-account/services/cloud-account-file.schema';
import { AntigravityAppTargetSchema } from '@/shared/platform/antigravityAppTarget';
import { z } from 'zod';
import type { CliOutput } from './app';

export type AccountCommandClient = Pick<
  CoreRpcClient,
  'accountViews' | 'switchCloudAccount' | 'accountSwitchStatus'
> &
  Partial<
    Pick<
      CoreRpcClient,
      | 'refreshAccountQuota'
      | 'syncFromIde'
      | 'importAccountFile'
      | 'exportAccountFile'
      | 'deleteCloudAccount'
    >
  > & {
    localAccounts: Pick<
      CoreRpcClient['localAccounts'],
      'listAccounts' | 'switchAccount' | 'getCurrentAccountInfo' | 'addAccountSnapshot'
    >;
  };

const sourceSchema = z.enum(['cloud', 'local']);
const targetOption = () =>
  new Option('--target <target>', 'Choose the client to switch')
    .choices(['classic', 'ide', 'agy'])
    .default('classic');
const sourceOption = () =>
  new Option('--source <source>', 'Choose saved Google accounts or local snapshots')
    .choices(['cloud', 'local'])
    .default('cloud');

/** Command parsing stays in the CLI; the selected core owns account credentials and switching. */
export function registerAccountCommands(
  account: Command,
  start: () => Promise<unknown>,
  output: CliOutput,
  client?: AccountCommandClient,
): void {
  function requireClient(): AccountCommandClient {
    if (!client) {
      throw new Error(
        'Account actions are unavailable. Restart Antigravity Manager and try again.',
      );
    }
    return client;
  }

  function requireCapability<K extends keyof AccountCommandClient>(
    owner: AccountCommandClient,
    method: K,
  ): NonNullable<AccountCommandClient[K]> {
    const fn = owner[method];
    if (!fn) {
      throw new Error(
        'Account actions are unavailable. Restart Antigravity Manager and try again.',
      );
    }
    return fn as NonNullable<AccountCommandClient[K]>;
  }

  account
    .command('list')
    .description('List saved accounts')
    .addOption(sourceOption())
    .action(async (options: { source: string }) => {
      const source = sourceSchema.parse(options.source);
      const owner = requireClient();
      await start();
      const accounts =
        source === 'cloud' ? await owner.accountViews() : await owner.localAccounts.listAccounts();
      output.stdout(`${JSON.stringify(accounts)}\n`);
    });
  account
    .command('current')
    .description('Show the account saved in the selected client')
    .addOption(targetOption())
    .action(async (options: { target: string }) => {
      const target = AntigravityAppTargetSchema.parse(options.target);
      const owner = requireClient();
      await start();
      output.stdout(`${JSON.stringify(await owner.localAccounts.getCurrentAccountInfo(target))}\n`);
    });
  account
    .command('snapshot')
    .description('Save the selected client account for later switching')
    .addOption(targetOption())
    .action(async (options: { target: string }) => {
      const target = AntigravityAppTargetSchema.parse(options.target);
      const owner = requireClient();
      await start();
      output.stdout(`${JSON.stringify(await owner.localAccounts.addAccountSnapshot(target))}\n`);
    });
  account
    .command('switch <account-id>')
    .description('Switch a client to a saved account')
    .addOption(targetOption())
    .addOption(sourceOption())
    .action(async (id: string, options: { target: string; source: string }) => {
      const target = AntigravityAppTargetSchema.parse(options.target);
      const source = sourceSchema.parse(options.source);
      const owner = requireClient();
      await start();
      if (source === 'cloud') {
        await owner.switchCloudAccount(id, target);
      } else {
        await owner.localAccounts.switchAccount(id, target);
      }
      output.stdout(`Account switched successfully: ${target}\n`);
    });
  account
    .command('switch-status')
    .description('Show account switching results')
    .action(async () => {
      const owner = requireClient();
      await start();
      output.stdout(`${JSON.stringify(await owner.accountSwitchStatus())}\n`);
    });
  account
    .command('refresh <account-id>')
    .description('Refresh model quota for a saved cloud account')
    .action(async (id: string) => {
      const owner = requireClient();
      const refresh = requireCapability(owner, 'refreshAccountQuota').bind(owner);
      await start();
      output.stdout(`${JSON.stringify(await refresh(id))}\n`);
    });
  account
    .command('sync-ide')
    .description('Import or sync the active account from a local client')
    .addOption(targetOption())
    .action(async (options: { target: string }) => {
      const target = AntigravityAppTargetSchema.parse(options.target);
      const owner = requireClient();
      const syncFromIde = requireCapability(owner, 'syncFromIde').bind(owner);
      await start();
      output.stdout(`${JSON.stringify(await syncFromIde(target))}\n`);
    });
  account
    .command('import <file-path>')
    .description('Import cloud accounts from a JSON export file')
    .addOption(
      new Option('--strategy <strategy>', 'Conflict handling strategy')
        .choices(['merge', 'overwrite', 'skip-existing'])
        .default('merge'),
    )
    .action(async (filePath: string, options: { strategy: string }) => {
      const strategy = CloudAccountImportStrategySchema.parse(options.strategy);
      const owner = requireClient();
      const importFile = requireCapability(owner, 'importAccountFile').bind(owner);
      await start();
      output.stdout(`${JSON.stringify(await importFile(path.resolve(filePath), strategy))}\n`);
    });
  account
    .command('export <file-path>')
    .description('Export cloud accounts to a JSON file')
    .option('--strip-tokens', 'Exclude refresh/access tokens from the export')
    .action(async (filePath: string, options: { stripTokens?: boolean }) => {
      const owner = requireClient();
      const exportFile = requireCapability(owner, 'exportAccountFile').bind(owner);
      await start();
      output.stdout(
        `${JSON.stringify(await exportFile(path.resolve(filePath), Boolean(options.stripTokens)))}\n`,
      );
    });
  account
    .command('delete <account-id>')
    .description('Delete a saved cloud account')
    .option('--yes', 'Confirm account deletion')
    .action(async (id: string, options: { yes?: boolean }) => {
      if (!options.yes) {
        throw new Error('Pass --yes to confirm deleting the saved cloud account.');
      }
      const owner = requireClient();
      const deleteAccount = requireCapability(owner, 'deleteCloudAccount').bind(owner);
      await start();
      await deleteAccount(id);
      output.stdout(`Account deleted: ${id}\n`);
    });
}
