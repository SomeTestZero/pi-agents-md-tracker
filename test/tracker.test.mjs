import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import register from '../index.ts';

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'pi-project-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return (name, marker) => {
    const cwd = join(dir, name);
    mkdirSync(cwd, { recursive: true });
    if (marker === '.git') mkdirSync(join(cwd, marker));
    else if (marker) writeFileSync(join(cwd, marker), '{}');
    return cwd;
  };
}

function start(cwd, overrides = {}) {
  const hooks = {}, notices = [];
  register({ on: (event, fn) => { hooks[event] = fn; } });
  const ctx = { cwd, mode: 'tui', hasUI: true, isProjectTrusted: () => true,
    ui: { notify: (message, level) => notices.push({ message, level }) }, ...overrides };
  hooks.session_start({ reason: 'startup' }, ctx);
  return { notices, turn(contextFiles = []) {
    const event = { systemPromptOptions: { contextFiles } };
    assert.equal(hooks.before_agent_start(event, ctx), undefined);
    return event.systemPromptOptions.contextFiles;
  } };
}

test('first session sees exactly the file; reopen never rewrites or duplicates it', t => {
  const cwd = workspace(t)('repo', '.git');
  const path = join(cwd, 'AGENTS.md');
  const first = start(cwd);
  const content = readFileSync(path, 'utf8');
  assert.match(content, /^# AGENTS.md/);
  assert.match(content, /^## 任务委派$/m);
  assert.match(content, /`subagent`/);
  assert.match(content, /^## 本文件维护规则$/m);
  assert.doesNotMatch(content, /\$@|用户补充|待补充|agents-md-tracker/i);
  const file = { path, content };
  assert.deepEqual(first.turn(), [file]);
  assert.deepEqual(first.turn(), [file]);
  assert.deepEqual(first.turn([file]), [file]);
  writeFileSync(path, 'handwritten');
  const again = start(cwd);
  assert.equal(readFileSync(path, 'utf8'), 'handwritten');
  assert.deepEqual(again.turn(), []);
  assert.deepEqual(again.notices, []);
});

test('standalone manifests and worktrees count, generic folders and nested packages do not', t => {
  const make = workspace(t);
  const root = make('code', 'package.json');
  const wt = make('worktree');
  writeFileSync(join(wt, '.git'), 'gitdir: ../repo/.git/worktrees/example');
  for (const cwd of [root, wt]) assert.equal(start(cwd).turn().length, 1);
  for (const cwd of [make('empty'), make('Desktop', 'package.json'), make('Downloads', '.git'),
    make('code/src'), make('code/packages/child', 'pyproject.toml'), make('node_modules/pkg', 'package.json')]) {
    assert.deepEqual(start(cwd).turn(), []);
    assert(!existsSync(join(cwd, 'AGENTS.md')));
  }
});

test('no alternate file shadowing, no background or untrusted writes, respect -nc', t => {
  const make = workspace(t);
  for (const [index, name] of ['CLAUDE.md', 'AGENTS.override.md', 'AGENTS.MD', 'CLAUDE.MD'].entries()) {
    const cwd = make('project-' + index, '.git');
    writeFileSync(join(cwd, name), 'manual');
    assert.deepEqual(start(cwd).notices, []);
    assert.equal(readFileSync(join(cwd, name), 'utf8'), 'manual');
    if (name !== 'AGENTS.MD') assert(!existsSync(join(cwd, 'AGENTS.md')));
  }
  const cwd = make('readonly', '.git');
  for (const opts of [{ mode: 'json' }, { mode: 'rpc' }, { hasUI: false }, { isProjectTrusted: () => false }]) start(cwd, opts);
  for (const flag of ['-nc', '--no-context-files']) {
    process.argv.push(flag);
    try { start(cwd); } finally { process.argv.pop(); }
  }
  assert(!existsSync(join(cwd, 'AGENTS.md')));
});

test('24 KiB is a per-file UTF-8 warning, not a sum or a truncation', t => {
  const cwd = workspace(t)('ordinary');
  const files = [ { path: 'AGENTS.md', content: 'x'.repeat(24575) },
    { path: 'AGENTS.override.md', content: '中'.repeat(8191) } ];
  const small = start(cwd); small.turn(files); assert.equal(small.notices.length, 0);
  files[1].content += '中';
  const expected = structuredClone(files);
  const large = start(cwd); large.turn(files); large.turn(files);
  assert.deepEqual(files, expected);
  assert.equal(large.notices.length, 1);
  assert.equal(large.notices[0].level, 'warning');
  assert.match(large.notices[0].message, /AGENTS.override.md/);
  assert.doesNotMatch(large.notices[0].message, /AGENTS\.md/);
});
