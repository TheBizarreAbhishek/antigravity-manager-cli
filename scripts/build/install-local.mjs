import assert from 'node:assert/strict';
import { cp, mkdir, rm, stat, symlink, unlink } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const project = process.cwd();
const sourceRuntime = path.join(project, 'dist', 'standalone');
assert((await stat(path.join(sourceRuntime, 'bin', 'antigravity-manager'))).isFile(), 'Run `pnpm run build:runtime` first.');

const dataHome = process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share');
const installRoot = path.join(dataHome, 'antigravity-manager');
const installedBin = path.join(installRoot, 'bin', 'antigravity-manager');

await rm(installRoot, { recursive: true, force: true });
await mkdir(path.dirname(installRoot), { recursive: true });
await cp(sourceRuntime, installRoot, { recursive: true });

const candidateBinDirs = ['/opt/homebrew/bin', path.join(os.homedir(), '.local', 'bin')];
let linkedPath = null;

for (const binDir of candidateBinDirs) {
  try {
    await mkdir(binDir, { recursive: true });
    const target = path.join(binDir, 'antigravity-manager');
    try {
      await unlink(target);
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    }
    await symlink(installedBin, target);
    linkedPath = target;
    break;
  } catch {
    // try next candidate
  }
}

assert(linkedPath, 'Could not create symlink in /opt/homebrew/bin or ~/.local/bin');
console.log(`Installed lightweight runtime to: ${installRoot}`);
console.log(`Linked CLI command at: ${linkedPath} -> ${installedBin}`);
