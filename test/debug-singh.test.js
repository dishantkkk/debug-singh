import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { askLocalModel, endpoint } from '../src/ai.js';
import { toSvg } from '../src/card.js';
import { anonymize, investigate, render } from '../src/fir.js';
import { redact } from '../src/redact.js';
import { rules } from '../src/rules.js';
import { samples } from './samples.js';

const CLI = fileURLToPath(new URL('../src/cli.js', import.meta.url));
const fixture = (name) => readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8');
const cli = (args, input) => spawnSync(process.execPath, [CLI, ...args], { input: input ?? '', encoding: 'utf8' });

for (const [id, log, mention] of samples) {
  test(`solves ${id}: ${log.slice(0, 50)}`, () => {
    const fir = investigate(log);
    assert.equal(fir.id, id);
    const report = render(fir, { width: 400 });
    assert.ok(`${fir.suspect} ${fir.verdict}`.includes(mention) || report.includes(mention), report);
    assert.doesNotMatch(report, /undefined|\bNaN\b|\[object/);
  });
}

test('every rule is complete, unique and has a sample', () => {
  assert.equal(new Set(rules.map((r) => r.id)).size, rules.length);
  const tested = new Set(samples.map(([id]) => id));
  for (const rule of rules) {
    for (const key of ['id', 'area', 'crime', 'match', 'suspect', 'motive', 'verdict', 'fix', 'sentence']) {
      assert.ok(rule[key], `${rule.id} has no ${key}`);
    }
    assert.ok(rule.fix.length >= 2, `${rule.id} needs at least two steps`);
    assert.ok(!rule.match.global, `${rule.id} must not use the g flag`);
    assert.ok(tested.has(rule.id), `${rule.id} has no sample`);
  }
});

test('finds the root cause and your own line, not the framework', () => {
  const fir = investigate(fixture('spring-npe.log'));
  assert.equal(fir.id, 'npe-known-suspect');
  assert.equal(fir.scene, 'OrderService.java, line 42');
  assert.equal(fir.suspect, 'Customer.getAddress()');
});

test('the root cause wins over the wrapper exception', () => {
  const fir = investigate(fixture('spring-db-down.log'));
  assert.equal(fir.id, 'connection-refused');
  assert.equal(fir.suspect, 'localhost:5432');
});

test('the same error always gets the same FIR', () => {
  const log = fixture('spring-npe.log');
  assert.deepEqual(investigate(log), investigate(log));
});

test('an unknown error stays unsolved and never invents a cause', () => {
  const fir = investigate('com.shop.TeaNotReadyException: chai is cold\n\tat com.shop.Kitchen.serve(Kitchen.java:7)');
  assert.equal(fir.status, 'unsolved');
  assert.equal(fir.crime, 'TeaNotReadyException');
  assert.equal(fir.scene, 'Kitchen.java, line 7');
});

test('clean output is not a crime', () => {
  assert.equal(investigate('BUILD SUCCESS\n').status, 'no-crime');
  assert.match(cli([], 'BUILD SUCCESS').stdout, /No crime found/);
});

test('hides secrets', () => {
  const log = [
    'password=hunter2',
    '"apiKey": "abc 123"',
    'jdbc:postgresql://shop:hunter2@db:5432/shop',
    'Authorization: Bearer abcdefgh12345678',
    `AKIA${'A'.repeat(16)}`,
    `ghp_${'a'.repeat(36)}`,
    `eyJ${'a'.repeat(20)}.${'b'.repeat(20)}.${'c'.repeat(20)}`,
    '-----BEGIN PRIVATE KEY-----\nMIIsecret\n-----END PRIVATE KEY-----',
  ].join('\n');
  const out = redact(log);
  for (const secret of ['hunter2', 'abc 123', 'abcdefgh12345678', 'AKIA', 'ghp_', 'eyJ', 'MIIsecret']) {
    assert.ok(!out.includes(secret), `leaked ${secret}\n${out}`);
  }
});

test('secrets never reach the report, the JSON or the card', () => {
  const log = 'com.shop.LoginException: failed with password=hunter2\n\tat com.shop.A.b(A.java:1)';
  const json = cli(['--json'], log).stdout;
  assert.ok(!json.includes('hunter2'));
  assert.ok(!toSvg(investigate(log)).includes('hunter2'));
});

test('terminal control codes in a log are removed', () => {
  const out = cli(['--no-color'], 'java.lang.IllegalStateException: \x1b]0;evil\x07bad \x1b[2Jerror').stdout;
  assert.ok(!out.includes('\x1b'));
});

test('--private hides names from your code', () => {
  for (const [, log] of samples) {
    const fir = anonymize(investigate(`${log}\n\tat com.acme.SecretService.run(SecretService.java:9)`));
    const all = JSON.stringify(fir) + toSvg(fir);
    for (const name of ['SecretService', 'com.shop', 'PaymentClient', 'getAddress', 'cardPay', 'users_email_key', 'localhost:5432']) {
      assert.ok(!all.includes(name), `${fir.id} leaked ${name}`);
    }
  }
});

test('the card is valid even with strange names', () => {
  const svg = toSvg(investigate('com.shop.X$Exception: <script>&"\n\tat com.shop.A.b(A.java:1)\njava.lang.NullPointerException: Cannot read field "a<b>" because "<local1>.x&y" is null'));
  assert.ok(!svg.includes('<script>'));
  assert.ok(!/&(?!amp;|lt;|gt;|quot;|#39;)/.test(svg));
});

test('runs a command and keeps its exit code', () => {
  const bad = cli(['--', process.execPath, '-e', 'console.error("Port 8080 was already in use"); process.exit(3)']);
  assert.equal(bad.status, 3);
  assert.match(bad.stdout, /Port already taken/);

  const good = cli(['--', process.execPath, '-e', 'console.log("error handling works")']);
  assert.equal(good.status, 0);
  assert.doesNotMatch(good.stdout, /FIR/);

  const missing = cli(['--', 'no-such-command-here']);
  assert.equal(missing.status, 127);
});

test('saves a card', () => {
  const dir = mkdtempSync(join(tmpdir(), 'debug-singh-'));
  try {
    const file = join(dir, 'fir.svg');
    const result = cli(['--card', file], 'java.lang.StackOverflowError');
    assert.equal(result.status, 0, result.stderr);
    assert.match(readFileSync(file, 'utf8'), /^<svg/);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('wrong usage gives a clear message', () => {
  assert.equal(cli(['--nope']).status, 2);
  assert.equal(cli(['missing.log']).status, 2);
  assert.equal(cli(['--']).status, 2);
});

test('a huge line does not slow it down', () => {
  const start = Date.now();
  investigate(`${'a.'.repeat(500_000)}Exception: x\n${'at a/'.repeat(100_000)}`);
  assert.ok(Date.now() - start < 3000);
});

test('AI only talks to this computer', () => {
  assert.equal(endpoint({}).href, 'http://127.0.0.1:11434/api/generate');
  assert.throws(() => endpoint({ DEBUG_SINGH_OLLAMA_URL: 'https://example.com' }), /local address/);
});

test('an AI answer is marked as a guess, a bad one is refused', async () => {
  const fir = investigate('com.shop.TeaNotReadyException: chai is cold');
  const reply = (body) => async () => ({ ok: true, json: async () => ({ response: body }) });
  const good = await askLocalModel(fir, {}, reply('{"verdict":"The tea was served too early.","fix":["Wait"],"suspect":"Kettle","motive":"Impatience"}'));
  assert.match(render(good), /guess by a local AI model/);
  await assert.rejects(askLocalModel(fir, {}, reply('not json')), /could not read/);
  await assert.rejects(askLocalModel(fir, {}, reply('{}')), /no useful answer/);
});

test('an unknown Python error is kept as evidence', () => {
  const fir = investigate("Traceback (most recent call last):\n  File \"a.py\", line 1, in <module>\nKeyError: 'x'");
  assert.equal(fir.status, 'unsolved');
  assert.match(fir.evidence, /KeyError: 'x'/);
});

test('a web page that is not found is not a missing command', () => {
  for (const line of ['HTTP 404: not found', 'Error: not found', 'GET /cart 404: page not found']) {
    assert.notEqual(investigate(line).id, 'command-not-found');
  }
});
