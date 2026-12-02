#!/usr/bin/env node
/**
 * Cross-platform zero-dependency installer for AGY Pilot (macOS / Windows / Linux).
 * Usage: node scripts/install.mjs
 */

import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const [major, minor] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 5)) {
  console.error(
    `Error: AGY Pilot requires Node.js >= 22.5.0 (for built-in node:sqlite). Current: ${process.versions.node}`
  );
  console.error(
    `错误：AGY Pilot 需要 Node.js >= 22.5.0（依赖内置 node:sqlite），当前版本：${process.versions.node}`
  );
  process.exit(1);
}

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_DIR = dirname(SCRIPT_DIR);
const PLUGINS_ROOT = join(homedir(), '.gemini', 'config', 'plugins');
const TARGET_DIR = join(PLUGINS_ROOT, 'agy-pilot');
const TMP_DIR = join(PLUGINS_ROOT, `agy-pilot.tmp-${process.pid}`);

const EXCLUDED_TOP = new Set([
  '.git',
  '.gitignore',
  'dist',
  'node_modules',
  'AGENTS.md',
  'HANDOFF.md',
]);

function shouldCopy(src) {
  const rel = relative(REPO_DIR, src);
  if (!rel) return true;
  const parts = rel.split(/[/\\]+/);
  if (EXCLUDED_TOP.has(parts[0])) return false;
  if (parts.some((p) => p === '.DS_Store' || p === 'Thumbs.db')) return false;
  if (parts[0] === 'assets' && /^preview-.*\.png$/i.test(basename(src))) return false;
  return true;
}

mkdirSync(PLUGINS_ROOT, { recursive: true });
rmSync(TMP_DIR, { recursive: true, force: true });

try {
  cpSync(REPO_DIR, TMP_DIR, { recursive: true, filter: shouldCopy });
  rmSync(TARGET_DIR, { recursive: true, force: true });
  renameSync(TMP_DIR, TARGET_DIR);
} catch (err) {
  rmSync(TMP_DIR, { recursive: true, force: true });
  throw err;
}

console.log(`Installed AGY Pilot to ${TARGET_DIR}`);

function findAgyBinary() {
  const isWin = process.platform === 'win32';
  const candidates = isWin
    ? [
        'agy.cmd',
        'agy.exe',
        'agy',
        join(homedir(), '.local', 'bin', 'agy.exe'),
        join(homedir(), '.local', 'bin', 'agy.cmd'),
        ...(process.env.LOCALAPPDATA
          ? [
              join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'resources', 'app', 'bin', 'agy.cmd'),
              join(process.env.LOCALAPPDATA, 'Programs', 'Antigravity', 'bin', 'agy.cmd'),
            ]
          : []),
      ]
    : ['agy', join(homedir(), '.local', 'bin', 'agy')];

  for (const bin of candidates) {
    if (bin.includes('/') || bin.includes('\\')) {
      if (existsSync(bin)) return bin;
      continue;
    }
    try {
      execFileSync(bin, ['--version'], { stdio: 'ignore', shell: isWin && bin.endsWith('.cmd') });
      return bin;
    } catch {
      // try next candidate
    }
  }
  return '';
}

const agyBin = findAgyBinary();
if (agyBin) {
  execFileSync(agyBin, ['plugin', 'validate', TARGET_DIR, '--strict', '--json'], {
    stdio: 'inherit',
    shell: process.platform === 'win32' && agyBin.endsWith('.cmd'),
  });
} else {
  console.log('Note: `agy` CLI not found in PATH; skipped `agy plugin validate --strict`.');
}

console.log('');
console.log('Next step / 下一步:');
console.log('  In Antigravity right side pane, click `+` (Cmd+T / Ctrl+T) -> select "AGY Pilot" -> right-click tab -> Pin Tab.');
console.log('  在 Antigravity 右侧辅栏点击 `+`（Cmd+T / Ctrl+T）选择「AGY Pilot」，右键标签页选择「Pin Tab」常驻固定。');
