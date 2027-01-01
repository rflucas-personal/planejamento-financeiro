#!/usr/bin/env node
// Verificação sintática barata de todos os arquivos JS do projeto.
import { readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { spawnSync } from 'node:child_process';

const ROOTS = ['app', 'cloud', 'tests', 'scripts', 'playwright.config.js'].filter((p) => {
  try { statSync(p); return true; } catch { return false; }
});
const IGNORED = new Set(['node_modules', 'test-results', 'playwright-report', '.git']);
const files = [];

function walk(path) {
  const st = statSync(path);
  if (st.isDirectory()) {
    if (IGNORED.has(path.split('/').pop())) return;
    for (const entry of readdirSync(path)) walk(join(path, entry));
  } else if (path.endsWith('.js') || path.endsWith('.mjs')) {
    files.push(path);
  }
}
for (const root of ROOTS) walk(root);

let failed = 0;
for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { encoding: 'utf8' });
  if (res.status !== 0) {
    failed++;
    console.error(`✗ ${relative('.', file)}\n${res.stderr}`);
  }
}
if (failed) {
  console.error(`\n${failed} arquivo(s) com erro de sintaxe.`);
  process.exit(1);
}
console.log(`Sintaxe OK em ${files.length} arquivo(s).`);
