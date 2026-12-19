import { spawn } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(fileURLToPath(new URL('..', import.meta.url)));
const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = [];
let stopping = false;

function start(name, command, args, color) {
  const child = spawn(command, args, {
    cwd: root,
    shell: false,
    env: process.env,
    stdio: ['ignore', 'pipe', 'pipe']
  });
  children.push(child);
  const prefix = `[${name}]`;
  child.stdout.on('data', (chunk) => process.stdout.write(`${prefix} ${chunk}`));
  child.stderr.on('data', (chunk) => process.stderr.write(`${prefix} ${chunk}`));
  child.on('exit', (code) => {
    if (!stopping) {
      console.error(`${prefix} processus terminé (${code ?? 'inconnu'}), arrêt du second processus.`);
      stopAll(code ?? 1);
    }
  });
  return child;
}

function stopAll(code = 0) {
  if (stopping) return;
  stopping = true;
  for (const child of children) {
    if (!child.killed) child.kill();
  }
  setTimeout(() => process.exit(code), 250).unref();
}

process.on('SIGINT', () => stopAll(0));
process.on('SIGTERM', () => stopAll(0));

start('api', process.execPath, [path.join(root, 'server', 'rage-bridge.mjs')]);
start('web', npmCommand, ['run', 'dev']);
