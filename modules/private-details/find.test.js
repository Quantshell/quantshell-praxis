import assert from 'node:assert/strict';
import { test } from 'node:test';
import { privateDetails } from './find.js';

const titles = (text, name = 'src/a.js') => privateDetails(name, text).map((item) => item.title);
const join = (...parts) => parts.join(''); // so that this file holds nothing that looks real

test('finds each kind, with its line and without the detail', () => {
  const key = join('gh', 'p_', 'a1B2'.repeat(9));
  const found = privateDetails('src/a.js', `ok();\nconst t = "${key}";`);
  assert.deepEqual(found, [{ title: 'Key of a service', level: 'high', where: 'src/a.js:2' }]);
  assert.ok(!JSON.stringify(found).includes(key));
  assert.deepEqual(titles(join('-----BEGIN RSA PRIV', 'ATE KEY-----')), ['Private key']);
  assert.deepEqual(titles(join('postgres://admin:', 'hunter22', '@db.internal/x')), ['Password in an address']);
  assert.deepEqual(titles(join('const db_password', ' = "hunter2hunter2";')), ['Password or key written in the code']);
  assert.deepEqual(titles(join('open("/Us', 'ers/maria/notes.txt")')), ['Home folder of a person']);
  assert.deepEqual(titles(join('ask maria.k', '@', 'company.org')), ['Email address']);
  assert.deepEqual(titles(join('http://192.', '168.1.20:3000')), ['Private network address']);
  assert.deepEqual(titles('', '.env.local'), ['File that usually holds a secret']);
});

test('leaves examples and ordinary lines alone', () => {
  for (const line of ['me@example.com', 'icon@2x.png', 'git@github.com:a/b.git', 'noreply@company.org', '/Users/you/project', 'password = process.env.PASSWORD', 'password: "your-password-here"', 'const key = "name";', 'version 1.2.3.4', 'https://host/a:b@c', 'token: string']) assert.deepEqual(titles(line), [], line);
  assert.deepEqual(titles('', '.env.example'), []);
});
