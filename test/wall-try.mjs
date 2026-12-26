// For a Mac: does a module's program start behind the wall? If not, this finds the smallest set of
// extra rules with which it does. It runs only its own empty program and changes nothing.
// Use: node test/wall-try.mjs

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { release, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { macModuleProfile } from '../src/sandbox.js';

if (process.platform !== 'darwin') { console.log('This is only for a Mac.'); process.exit(); }

const base = realpathSync(mkdtempSync(join(tmpdir(), 'praxis-wall-')));
const [home, temp, copy] = ['module', 'temp', 'copy'].map((name) => { mkdirSync(join(base, name)); return join(base, name); });
writeFileSync(join(home, 'package.json'), '{}');
writeFileSync(join(home, 'main.js'), "require('node:readline'); require('node:crypto').randomBytes(8); setTimeout(() => { require('node:fs').readFileSync('a.txt'); console.log('started'); }, 50);");
writeFileSync(join(copy, 'a.txt'), 'x');
const node = realpathSync(process.execPath);
const profile = macModuleProfile({ home, node, runner: dirname(dirname(node)), temp, copy, write: false });

const run = (rules) => {
  const { status, signal, stdout, stderr } = spawnSync('/usr/bin/sandbox-exec', ['-p', `${profile}\n${rules.join('\n')}`, node, join(home, 'main.js')], { cwd: copy, encoding: 'utf8', timeout: 20_000, env: { PATH: '/usr/bin:/bin', HOME: temp, TMPDIR: temp, OPENSSL_CONF: '/dev/null' } });
  return { ok: stdout?.trim() === 'started', why: signal ? `ended with ${signal}` : `code ${status}. ${String(stderr).trim().slice(0, 600)}` };
};
const known = (rule) => spawnSync('/usr/bin/sandbox-exec', ['-p', `(version 1)(allow default)${rule}`, '/usr/bin/true']).status === 0;
const lookup = (name) => `(allow mach-lookup (global-name "${name}"))`;
const CANDIDATES = [
  `(allow file-map-executable (subpath "/usr/lib") (subpath "/System/Library") (subpath "/System/Volumes/Preboot/Cryptexes") (subpath "/System/Cryptexes") (subpath "${dirname(dirname(node))}") (subpath "/opt/homebrew") (subpath "/usr/local"))`,
  '(allow dynamic-code-generation)', '(allow file-read-xattr (literal "/"))', '(allow file-test-existence)', '(allow file-read* (literal "/dev/autofs_nowait"))',
  '(allow file-read* file-write-data file-ioctl (literal "/dev/dtracehelper"))', '(allow system-mac-syscall)', '(allow system-fcntl)', '(allow system-fsctl)',
  '(allow ipc-posix-shm-read-data (ipc-posix-name "apple.shm.notification_center"))', '(allow user-preference-read (preference-domain "kCFPreferencesAnyApplication"))',
  lookup('com.apple.system.opendirectoryd.libinfo'), lookup('com.apple.system.notification_center'), lookup('com.apple.system.logger'), lookup('com.apple.logd'),
];

try {
  console.log(`macOS ${execFileSync('/usr/bin/sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()}, Darwin ${release()}, ${process.arch}, Node ${process.version}`);
  const first = run([]);
  if (first.ok) console.log('OK: a module starts behind the wall. No other rule is needed.');
  else {
    console.log(`A module does NOT start: ${first.why}`);
    let rules = CANDIDATES.filter(known);
    const all = run(rules);
    if (!all.ok) console.log(`It does not start with all ${rules.length} extra rules either: ${all.why}\nThe cause is something else. The system log names what was refused.`);
    else {
      for (const rule of [...rules]) { const fewer = rules.filter((item) => item !== rule); if (run(fewer).ok) rules = fewer; }
      console.log(`It starts with only these extra rules:\n${rules.join('\n')}`);
    }
    process.exitCode = 1;
  }
} finally { rmSync(base, { recursive: true, force: true }); }
