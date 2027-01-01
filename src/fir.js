// Builds the FIR: takes an error, finds the crime, writes the report.

import { createHash } from 'node:crypto';
import { clean, redact } from './redact.js';
import { parse } from './parse.js';
import { rules } from './rules.js';

const VICTIMS = [
  'Your Friday evening',
  'Your lunch break',
  'The person on call',
  'Your weekend plan',
  'The demo in ten minutes',
  'Your "two minute fix"',
  'Everyone in the standup',
];

const use = (value, match) => (typeof value === 'function' ? value(match) : value);

const trim = (text, max) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);

const details = (match) => match.slice(1).filter(Boolean).length;

function findRule(chain, text) {
  // The root cause speaks first. The rest of the log is only a witness.
  for (const source of [chain.at(-1), text]) {
    if (!source) continue;
    for (const rule of rules) {
      let match = rule.match.exec(source);
      if (!match) continue;
      // A wrapper exception sometimes names the suspect better than the root cause.
      for (const other of chain) {
        const better = rule.match.exec(other);
        if (better && details(better) > details(match)) match = better;
      }
      return { rule, match };
    }
  }
  return null;
}

// Plain build and command errors without a Java stack trace.
function firstErrorLine(text) {
  return (
    text
      .split('\n')
      .map((l) => l.trim())
      .find((l) => /\b(?:error|exception|failed|fatal|panic|denied)\b|^[\w.]+(?:Error|Exception)(?::|$)/i.test(l)) ?? null
  );
}

// Giant lines (minified code, base64) hold no clues and make matching slow.
const MAX_LINE = 2000;
const shorten = (text) =>
  text
    .split('\n')
    .map((l) => l.slice(0, MAX_LINE))
    .join('\n');

export function investigate(rawText) {
  const text = redact(shorten(clean(rawText)));
  const { root, chain, scene } = parse(text);
  const rootLine = root ? `${root.type}: ${root.message}` : '';
  const found = findRule(chain, text);
  const evidence = trim(rootLine.replace(/: $/, '') || firstErrorLine(text) || found?.match[0].trim() || '', 300);

  if (!found && !evidence) return { status: 'no-crime', text };

  const number = createHash('sha256')
    .update(`${found?.rule.id}|${evidence}|${scene?.file}|${scene?.line}`)
    .digest()
    .readUInt16BE(0);

  const common = {
    number: 1000 + (number % 9000),
    scene: scene ? `${scene.file}, line ${scene.line}` : null,
    method: scene ? scene.method : null,
    victim: VICTIMS[number % VICTIMS.length],
    evidence,
    text,
  };

  if (!found) {
    return {
      ...common,
      status: 'unsolved',
      id: null,
      area: null,
      crime: root ? root.type.split('.').pop() : 'Unknown crime',
      suspect: 'Not identified yet',
      motive: 'The suspect is not talking.',
      verdict: 'I have not seen this crime before.',
      fix: [
        'Read the evidence line above. It is often more honest than it looks.',
        'Try again with --ai if you have Ollama on your laptop.',
        'Report this crime on GitHub, so I can solve it next time.',
      ],
      sentence: 'Case stays open.',
    };
  }

  const { rule, match } = found;
  return {
    ...common,
    status: 'solved',
    id: rule.id,
    area: rule.area,
    crime: rule.crime,
    suspect: trim(use(rule.suspect, match), 120),
    motive: use(rule.motive, match),
    verdict: trim(use(rule.verdict, match), 300),
    fix: rule.fix.map((step) => use(step, match)),
    sentence: rule.sentence,
  };
}

// --private: keep the joke, hide names from your code.
export function anonymize(fir) {
  const known = rules.find((r) => r.id === fir.id);
  return {
    ...fir,
    scene: fir.scene ? 'Location hidden by the police' : null,
    method: null,
    evidence: '',
    suspect: known && typeof known.suspect === 'string' ? known.suspect : 'Identity protected',
    verdict: known && typeof known.verdict === 'string' ? known.verdict : 'Details are with the investigating duck.',
    crime: fir.status === 'unsolved' ? 'Unknown crime' : fir.crime,
    fix: known ? known.fix.filter((step) => typeof step === 'string') : fir.fix,
    text: '',
  };
}

function wrap(text, width) {
  const lines = [];
  let line = '';
  for (const word of text.split(/\s+/)) {
    if (line && line.length + word.length + 1 > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function render(fir, { color = false, width = 78 } = {}) {
  const paint = (code) => (s) => (color ? `\x1b[${code}m${s}\x1b[0m` : s);
  const bold = paint(1);
  const dim = paint(2);
  const yellow = paint(33);
  const green = paint(32);
  const red = paint(31);

  if (fir.status === 'no-crime') {
    return `\n🦆 ${bold('No crime found.')} Suspicious, but I will allow it.\n`;
  }

  const LABEL = 15;
  const body = Math.max(24, Math.min(width, 90) - LABEL - 2);
  const row = (label, text, style = (s) => s) =>
    text
      ? wrap(text, body)
          .map((l, i) => `  ${dim((i ? '' : label).padEnd(LABEL))}${style(l)}`)
          .join('\n')
      : null;

  const steps = fir.fix.flatMap((step, n) =>
    wrap(step, body + LABEL - 5).map((l, i) => `  ${i ? '   ' : green(`${n + 1}. `)}${l}`),
  );

  return [
    '',
    `🦆 ${yellow(bold(`FIR No. ${fir.number}`))}  ${dim('filed by Detective Debug Singh')}`,
    '',
    row('Crime', fir.crime, (s) => red(bold(s))),
    row('Crime scene', fir.scene),
    row('Victim', fir.victim),
    row('Main suspect', fir.suspect, bold),
    row('Motive', fir.motive),
    row('Evidence', fir.evidence, dim),
    '',
    row('Verdict', fir.verdict),
    fir.ai ? row('', 'This is a guess by a local AI model. Check it before you trust it.', yellow) : null,
    '',
    `  ${bold('How to fix it')}`,
    ...steps,
    '',
    row('Sentence', fir.sentence, yellow),
    '',
  ]
    .filter((l) => l !== null)
    .join('\n');
}
