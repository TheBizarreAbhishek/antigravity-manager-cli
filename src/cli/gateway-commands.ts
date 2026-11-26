import type { Command } from 'commander';
import { z } from 'zod';
import type { CoreRpcClient } from '@/core/rpc/client';
import type { CliOutput } from './app';
import type { ServiceLauncher } from './service-launcher';

export type GatewayCommandClient = Pick<
  CoreRpcClient,
  | 'gatewayStatus'
  | 'contextCacheStatus'
  | 'manualStartGateway'
  | 'manualStopGateway'
  | 'readServiceConfig'
>;

const PortSchema = z.coerce.number().int().min(1024).max(65535);

/** Register headless API gateway management commands on the CLI root. */
export function registerGatewayCommands(
  command: Command,
  launcher: Pick<ServiceLauncher, 'status' | 'start'>,
  output: CliOutput,
  client?: GatewayCommandClient,
  setExitCode?: (code: number) => void,
): void {
  function requireClient(): GatewayCommandClient {
    if (!client) {
      throw new Error('Gateway control is unavailable.');
    }
    return client;
  }

  const gateway = command.command('gateway').description('Control the local API proxy gateway');

  gateway
    .command('status')
    .description('Show API gateway status')
    .action(async () => {
      const owner = requireClient();
      const serviceStatus = await launcher.status();
      if (!serviceStatus) {
        output.stdout(`${JSON.stringify({ running: false, core_running: false })}\n`);
        setExitCode?.(3);
        return;
      }
      const status = await owner.gatewayStatus();
      output.stdout(`${JSON.stringify({ ...status, core_running: true })}\n`);
    });

  gateway
    .command('start')
    .description('Start the local API proxy gateway')
    .option('--port <port>', 'Port to listen on (1024-65535)')
    .action(async (options: { port?: string }) => {
      const owner = requireClient();
      const explicitPort = options.port !== undefined ? PortSchema.parse(options.port) : undefined;
      await launcher.start();
      const targetPort = explicitPort ?? (await owner.readServiceConfig()).proxy.port;
      const result = await owner.manualStartGateway(targetPort);
      if (!result.operation.success) {
        throw new Error(result.operation.message);
      }
      output.stdout(`${JSON.stringify(result.operation)}\n`);
    });

  gateway
    .command('stop')
    .description('Stop the local API proxy gateway')
    .action(async () => {
      const owner = requireClient();
      const serviceStatus = await launcher.status();
      if (!serviceStatus) {
        output.stdout(`${JSON.stringify({ success: true, already_stopped: true })}\n`);
        return;
      }
      const result = await owner.manualStopGateway();
      output.stdout(`${JSON.stringify(result)}\n`);
    });

  gateway
    .command('cache-status')
    .description('Show context cache status and statistics')
    .action(async () => {
      const owner = requireClient();
      await launcher.start();
      const status = await owner.contextCacheStatus();
      output.stdout(`${JSON.stringify(status)}\n`);
    });
}
