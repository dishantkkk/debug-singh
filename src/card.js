// Draws the FIR as a 1080 x 1350 image, the right size for LinkedIn and Instagram.

import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const duck = (name) =>
  readFileSync(fileURLToPath(new URL(`../assets/${name}.png`, import.meta.url))).toString('base64');

// Simple wrapping by character count. Long names are cut, never allowed to overflow.
function lines(text, perLine, max) {
  const out = [];
  let line = '';
  for (let word of String(text).split(/\s+/)) {
    while (word.length > perLine) {
      if (line) out.push(line);
      out.push(word.slice(0, perLine));
      word = word.slice(perLine);
      line = '';
    }
    if (line && line.length + word.length + 1 > perLine) {
      out.push(line);
      line = word;
    } else {
      line = line && word ? `${line} ${word}` : line || word;
    }
  }
  if (line) out.push(line);
  if (out.length > max) {
    out.length = max;
    out[max - 1] = `${out[max - 1].slice(0, perLine - 1)}…`;
  }
  return out;
}

export function toSvg(fir) {
  const SANS = "'Helvetica Neue', Helvetica, Arial, 'Liberation Sans', sans-serif";
  const SERIF = "Georgia, 'Gelasio', 'Times New Roman', serif";
  const parts = [];
  const text = (x, y, size, fill, weight, family, value) =>
    parts.push(
      `<text x="${x}" y="${y}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}">${esc(value)}</text>`,
    );

  text(72, 112, 30, '#08744B', 700, SANS, `FIR No. ${fir.number}`);
  text(836, 112, 30, '#08744B', 700, SANS, 'debug-singh');
  let y = 196;
  // Long exception names get smaller type instead of breaking in the middle.
  const longest = Math.min(40, Math.max(...fir.crime.split(/\s+/).map((w) => w.length)));
  const size = Math.min(74, Math.floor((74 * 22) / longest));
  for (const l of lines(fir.crime, Math.floor((74 * 22) / size), 2)) {
    text(72, y, size, '#052E23', 700, SERIF, l);
    y += size + 8;
  }

  y += 2;
  const rows = [
    ['Crime scene', fir.scene, 1],
    ['Main suspect', fir.suspect, 2],
    ['Motive', fir.motive, 2],
    ['Victim', fir.victim, 1],
  ].filter(([, value]) => value);
  for (const [label, value, max] of rows) {
    text(72, y, 28, '#08744B', 700, SANS, label);
    y += 44;
    for (const l of lines(value, 50, max)) {
      text(72, y, 38, '#052E23', 400, SANS, l);
      y += 48;
    }
    y += 22;
  }

  // The verdict sits beside the duck, so it gets a narrower column.
  const top = Math.max(y + 4, 820);
  let v = top + 62;
  const verdict = lines(fir.verdict, 26, 6);
  text(108, v, 28, '#08744B', 700, SANS, fir.ai ? 'AI guess' : 'Verdict');
  v += 50;
  for (const l of verdict) {
    text(108, v, 34, '#052E23', 700, SANS, l);
    v += 43;
  }
  const box = `<rect x="72" y="${top}" width="540" height="${v - top}" rx="28" fill="#FFFFFF" stroke="#052E23" stroke-width="5"/>`;

  let s = v + 56;
  text(108, s, 28, '#08744B', 700, SANS, 'Sentence');
  s += 44;
  for (const l of lines(fir.sentence, 30, 2)) {
    text(108, s, 34, '#052E23', 400, SANS, l);
    s += 42;
  }

  const art = duck(fir.status === 'solved' ? 'duck-pointing' : 'duck-shocked');

  return `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="1080" height="1350" viewBox="0 0 1080 1350">
<rect width="1080" height="1350" fill="#FFF5D7"/>
${box}
${parts.join('\n')}
<image x="622" y="868" width="430" height="430" xlink:href="data:image/png;base64,${art}"/>
</svg>
`;
}

// Saves .svg always works. For .png we use resvg if it is installed.
export async function saveCard(fir, path) {
  const svg = toSvg(fir);
  if (!/\.png$/i.test(path)) {
    const file = /\.svg$/i.test(path) ? path : `${path}.svg`;
    writeFileSync(file, svg);
    return { file };
  }
  let Resvg;
  try {
    ({ Resvg } = await import('@resvg/resvg-js'));
  } catch {
    const file = path.replace(/\.png$/i, '.svg');
    writeFileSync(file, svg);
    return { file, note: 'PNG needs the optional package @resvg/resvg-js, so I saved an SVG.' };
  }
  writeFileSync(path, new Resvg(svg, { font: { loadSystemFonts: true } }).render().asPng());
  return { file: path };
}
