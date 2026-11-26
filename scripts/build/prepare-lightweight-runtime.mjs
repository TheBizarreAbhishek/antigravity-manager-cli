import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  chmod,
  cp,
  mkdir,
  readFile,
  readdir,
  realpath,
  rm,
  stat,
  writeFile,
} from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { nodeFileTrace } from '@vercel/nft';

const project = process.cwd();
const outRoot = path.join(project, 'dist', 'standalone');
const platform = process.platform;
const arch = process.arch;

const entries = [
  'core/main.cjs',
  'cli/main.cjs',
  'core/traffic-audit.worker.js',
  'core/thought-store.worker.js',
  'core/error-window.worker.js',
];

const optionalFrameworkImports = new Set([
  '@fastify/static',
  '@fastify/view',
  '@nestjs/websockets/socket-module',
  'amqp-connection-manager',
  'amqplib',
  'ioredis',
  'kafkajs',
  'mqtt',
  'nats',
  'bufferutil',
  'utf-8-validate',
  'supports-color',
]);

const viteBin = path.join(project, 'node_modules', 'vite', 'bin', 'vite.js');

console.log('1/4 Building headless Core and CLI bundles...');
execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.core.config.mts'], {
  cwd: project,
  stdio: 'inherit',
});
execFileSync(process.execPath, [viteBin, 'build', '--config', 'vite.cli.config.mts'], {
  cwd: project,
  stdio: 'inherit',
});

console.log('2/4 Staging lightweight standalone bundle...');
await rm(outRoot, { recursive: true, force: true });
await mkdir(path.join(outRoot, 'bin'), { recursive: true });

const copyNoMaps = {
  recursive: true,
  filter: (file) => !file.endsWith('.map'),
};
await cp(path.join(project, 'dist', 'core'), path.join(outRoot, 'core'), copyNoMaps);
await cp(path.join(project, 'dist', 'cli'), path.join(outRoot, 'cli'), copyNoMaps);
await cp(
  path.join(project, 'bin', 'antigravity-manager'),
  path.join(outRoot, 'bin', 'antigravity-manager'),
);
await chmod(path.join(outRoot, 'bin', 'antigravity-manager'), 0o755);
await cp(path.join(project, 'LICENSE'), path.join(outRoot, 'LICENSE'));

const rootPkg = JSON.parse(await readFile(path.join(project, 'package.json'), 'utf8'));
const runtimePkg = {
  name: rootPkg.name,
  version: rootPkg.version,
  private: true,
  description: rootPkg.description,
  license: rootPkg.license,
  bin: {
    'antigravity-manager': './bin/antigravity-manager',
  },
  engines: rootPkg.engines,
};
await writeFile(path.join(outRoot, 'package.json'), `${JSON.stringify(runtimePkg, null, 2)}\n`);

console.log('3/4 Tracing minimal production dependencies (system Node 24 runtime)...');
const require = createRequire(path.join(project, 'package.json'));
const sqliteRoot = path.dirname(require.resolve('better-sqlite3/package.json'));
const sqlitePrebuilds = path.join(sqliteRoot, 'prebuilds');
const sqlitePrebuild = path.join(sqlitePrebuilds, `${platform}-${arch}.node`);
const sqliteRelease = path.join(sqliteRoot, 'build', 'Release', 'better_sqlite3.node');

let sqliteBinary = null;
for (const candidate of [sqlitePrebuild, sqliteRelease]) {
  try {
    if ((await stat(candidate)).isFile()) {
      sqliteBinary = candidate;
      break;
    }
  } catch {
    // probe next
  }
}
assert(sqliteBinary, 'better-sqlite3 native binary is missing');

const keyringTarget = `@napi-rs/keyring-${platform}-${arch}${platform === 'win32' ? '-msvc' : platform === 'linux' ? '-gnu' : ''}`;
const koffiTarget = `@koromix/koffi-${platform}-${arch}`;
const sysinfoTarget = `@draculabo/sysinfo-process-enhanced-${platform}-${arch}${platform === 'win32' ? '-msvc' : platform === 'linux' ? '-gnu' : ''}`;

const nativeLoaders = [
  'better-sqlite3',
  'keytar',
  'koffi',
  '@napi-rs/keyring',
  '@draculabo/sysinfo-process-enhanced',
].map((name) => require.resolve(name));

const nativeBinaries = [
  sqliteBinary,
  path.join(project, 'node_modules/keytar/build/Release/keytar.node'),
  require.resolve(keyringTarget),
  require.resolve(sysinfoTarget),
  path.join(project, `node_modules/${koffiTarget}/${platform}_${arch}/koffi.node`),
];

for (const binary of nativeBinaries) {
  assert((await stat(binary)).isFile(), `Missing native binary: ${binary}`);
}

const trace = await nodeFileTrace(
  [...entries.map((entry) => path.join(outRoot, entry)), ...nativeLoaders, ...nativeBinaries],
  {
    base: project,
    processCwd: project,
    fileIOConcurrency: 64,
    ignore: (file) => {
      const target = path.resolve(project, file);
      if (path.dirname(target) === sqlitePrebuilds && target !== sqliteBinary) {
        return true;
      }
      return false;
    },
  },
);

for (const warning of trace.warnings) {
  const msg = warning.message;
  const missing = /^Failed to resolve dependency "([^"]+)":/.exec(msg)?.[1];
  if (missing && optionalFrameworkImports.has(missing)) continue;
  if (missing === 'original-fs') continue;
  if (missing && /prebuilds|Release|Debug|keyring|sysinfo|koffi/.test(missing)) continue;
  if (/Failed to parse .*LICENSE/.test(msg)) continue;
}

const tracedFiles = new Set();
for (const rel of trace.fileList) {
  if (!rel.startsWith('node_modules/')) continue;
  tracedFiles.add(rel);
  if (path.basename(rel) === 'package.json') {
    const dir = path.dirname(rel);
    try {
      for (const entry of await readdir(path.join(project, dir), { withFileTypes: true })) {
        if (entry.isFile() && /^(licen[sc]e|copying|copyright)(\..+)?$/i.test(entry.name)) {
          tracedFiles.add(path.join(dir, entry.name));
        }
      }
    } catch {
      // ignore
    }
  }
}

const realProject = await realpath(project);
let copiedBytes = 0;
for (const rel of tracedFiles) {
  const srcFile = await realpath(path.join(project, rel));
  assert(srcFile.startsWith(`${realProject}${path.sep}`), `Refusing path outside project: ${rel}`);
  const dstFile = path.join(outRoot, rel);
  await mkdir(path.dirname(dstFile), { recursive: true });
  await cp(srcFile, dstFile);
  copiedBytes += (await stat(dstFile)).size;
}

console.log('4/4 Validating lightweight standalone runtime...');
execFileSync(
  process.execPath,
  [
    '-e',
    "const assert=require('node:assert/strict'); const D=require('better-sqlite3'); const db=new D(':memory:'); assert.equal(db.prepare('SELECT 7 AS v').get().v, 7); db.close(); require('keytar'); require('koffi'); require('@napi-rs/keyring'); require('@draculabo/sysinfo-process-enhanced');",
  ],
  { cwd: outRoot, stdio: 'inherit' },
);
execFileSync(path.join(outRoot, 'bin', 'antigravity-manager'), ['--help'], {
  cwd: outRoot,
  stdio: 'inherit',
});
execFileSync(process.execPath, [path.join(outRoot, 'core', 'main.cjs'), '--help'], {
  cwd: outRoot,
  stdio: 'inherit',
});

const totalMb = (copiedBytes / (1024 * 1024)).toFixed(2);
console.log(
  `Lightweight standalone runtime ready at ${outRoot} (${tracedFiles.size} traced node_modules files, ${totalMb} MiB deps).`,
);
