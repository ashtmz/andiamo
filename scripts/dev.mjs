import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const serverProc = spawn(process.execPath, [path.join(rootDir, 'server/index.mjs')], {
  cwd: rootDir,
  stdio: 'inherit',
  env: { ...process.env, PORT: process.env.PORT || '4174' },
});

const viteBin = path.join(rootDir, 'node_modules', '.bin', 'vite');
const viteProc = spawn(viteBin, [], {
  cwd: rootDir,
  stdio: 'inherit',
  env: process.env,
});

function shutdown(signal) {
  if (!serverProc.killed) serverProc.kill(signal);
  if (!viteProc.killed) viteProc.kill(signal);
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));

serverProc.on('exit', (code) => {
  if (!viteProc.killed) viteProc.kill('SIGTERM');
  process.exit(code ?? 0);
});

viteProc.on('exit', (code) => {
  if (!serverProc.killed) serverProc.kill('SIGTERM');
  process.exit(code ?? 0);
});
