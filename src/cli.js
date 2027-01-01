#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { constants } from 'node:os';
import { parseArgs } from 'node:util';
import { anonymize, investigate, render } from './fir.js';
import { rules } from './rules.js';

const HELP = `
🦆 Debug Singh: files an FIR against your bugs.

Usage
  debug-singh -- <command>      run a command, investigate if it fails
  <command> 2>&1 | debug-singh  investigate its output
  debug-singh error.log         investigate a file

Options
  --card <file>   save the FIR as an image (.png or .svg)
  --private       hide file names and code names, good for sharing
  --ai            ask a local Ollama model when the case is unsolved
  --json          print the result as JSON
  --list          show every crime I know
  --no-color      plain text
  -h, --help      show this help
  -v, --version   show the version

Examples
  debug-singh -- mvn test
  docker logs my-app 2>&1 | debug-singh --card fir.png --private
`;

const KEEP = 2_000_000; // characters of output to remember

const note = (message) => process.stderr.write(`🦆 ${message}\n`);

async function readStdin() {
  let text = '';
  process.stdin.setEncoding('utf8');
  for await (const chunk of process.stdin) text = (text + chunk).slice(-KEEP);
  return text;
}

// Runs the command, shows its output as usual and keeps a copy.
function run(command) {
  return new Promise((resolve) => {
    const child = spawn(command[0], command.slice(1), { stdio: ['inherit', 'pipe', 'pipe'] });
    let text = '';
    const watch = (from, to) => {
      from.setEncoding('utf8');
      from.on('data', (chunk) => {
        to.write(chunk);
        text = (text + chunk).slice(-KEEP);
      });
    };
    watch(child.stdout, process.stdout);
    watch(child.stderr, process.stderr);

    // Let the command react to Ctrl+C first, so we can still report.
    const ignore = () => {};
    process.on('SIGINT', ignore);

    child.on('error', (error) => {
      process.off('SIGINT', ignore);
      note(error.code === 'ENOENT' ? `Command not found: ${command[0]}` : `Could not run it: ${error.message}`);
      resolve({ code: error.code === 'ENOENT' ? 127 : 126, text: '', started: false });
    });
    child.on('close', (code, signal) => {
      process.off('SIGINT', ignore);
      resolve({ code: code ?? 128 + (constants.signals[signal] ?? 0), text, started: true, signal });
    });
  });
}

async function main(argv) {
  const split = argv.indexOf('--');
  const command = split === -1 ? [] : argv.slice(split + 1);

  let parsed;
  try {
    parsed = parseArgs({
      args: split === -1 ? argv : argv.slice(0, split),
      allowPositionals: true,
      options: {
        card: { type: 'string' },
        private: { type: 'boolean' },
        ai: { type: 'boolean' },
        json: { type: 'boolean' },
        list: { type: 'boolean' },
        'no-color': { type: 'boolean' },
        help: { type: 'boolean', short: 'h' },
        version: { type: 'boolean', short: 'v' },
      },
    });
  } catch (error) {
    note(`${error.message}\n${HELP}`);
    return 2;
  }
  const { values: opt, positionals } = parsed;

  if (opt.help) return void process.stdout.write(HELP);
  if (opt.version) {
    const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    return void process.stdout.write(`${pkg.version}\n`);
  }
  if (opt.list) {
    const rows = rules.map((r) => `  ${r.area.padEnd(11)} ${r.crime}`).sort();
    return void process.stdout.write(`\n🦆 ${rules.length} known crimes\n\n${rows.join('\n')}\n\n`);
  }
  if (positionals.length > 1 || (positionals.length && command.length)) {
    note('Give me one file, or a command after --, not both.');
    return 2;
  }
  if (split !== -1 && !command.length) {
    note('Which command? For example: debug-singh -- mvn test');
    return 2;
  }

  let text;
  let exitCode = 0;
  if (command.length) {
    const result = await run(command);
    if (!result.started || result.code === 0 || result.signal === 'SIGINT' || result.code === 130) return result.code;
    exitCode = result.code;
    text = result.text;
  } else if (positionals.length) {
    try {
      text = readFileSync(positionals[0], 'utf8').slice(-KEEP);
    } catch (error) {
      note(`I cannot read ${positionals[0]}: ${error.code}`);
      return 2;
    }
  } else if (!process.stdin.isTTY) {
    text = await readStdin();
  } else {
    process.stdout.write(HELP);
    return 0;
  }

  let fir = investigate(text);
  if (command.length && fir.status === 'no-crime') {
    note(`The command failed with code ${exitCode}, but it left no clues.`);
    return exitCode;
  }

  if (opt.ai && fir.status === 'unsolved') {
    try {
      const { askLocalModel } = await import('./ai.js');
      note('Calling the informer on your laptop...');
      fir = await askLocalModel(fir);
    } catch (error) {
      note(error.message);
    }
  }
  if (opt.private && fir.status !== 'no-crime') fir = anonymize(fir);

  if (opt.json) {
    const { text: _log, ...report } = fir;
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else {
    const color = !opt['no-color'] && !process.env.NO_COLOR && Boolean(process.stdout.isTTY);
    process.stdout.write(`${render(fir, { color, width: process.stdout.columns ?? 78 })}\n`);
  }

  if (opt.card && fir.status !== 'no-crime') {
    const { saveCard } = await import('./card.js');
    try {
      const saved = await saveCard(fir, opt.card);
      if (saved.note) note(saved.note);
      note(`Saved ${saved.file}${opt.private ? '' : '. It can show names from your code, so look before you share.'}`);
    } catch (error) {
      note(`I could not save the card: ${error.message}`);
      return exitCode || 1;
    }
  }
  return exitCode;
}

process.stdout.on('error', (error) => {
  if (error.code === 'EPIPE') process.exit(0);
  throw error;
});

process.exitCode = (await main(process.argv.slice(2))) ?? 0;
