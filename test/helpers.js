import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.QUANTSHELL_PRAXIS_HOME = mkdtempSync(join(tmpdir(), 'qsb-test-'));
process.env.PRACTICE_SPEED = '0.02';
process.env.QUANTSHELL_PRAXIS_WAITS = '0.02,0.02,0.02';

export function project(files = { 'old.txt': 'old\n' }) {
  const folder = mkdtempSync(join(tmpdir(), 'qsb-project-'));
  for (const [name, content] of Object.entries(files)) {
    mkdirSync(join(folder, name, '..'), { recursive: true });
    writeFileSync(join(folder, name), content);
  }
  git(folder, 'init', '-q', '-b', 'main');
  git(folder, 'add', '-A');
  git(folder, '-c', 'user.name=T', '-c', 'user.email=t@localhost', 'commit', '-qm', 'first');
  return folder;
}
export const git = (folder, ...args) => execFileSync('git', args, { cwd: folder, encoding: 'utf8' }).trim();

/** Answer each question with answers[kind](ask). */
export function answering(app, answers, wait = 0) {
  app.on('ask', (ask) => setTimeout(() => app.run.answer(ask.id, answers[ask.kind](ask)), wait));
}
