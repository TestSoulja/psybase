#!/usr/bin/env node
/**
 * Замер темы для редактуры: блоки и знаки берутся у readability.mjs, числа и
 * чипы-ссылки считает этот файл. Один и тот же код до и после правки — иначе
 * сравнение «до/после» не проверяемо.
 *
 *   node tools/text-stats.mjs alkogol
 *   node tools/text-stats.mjs alkogol --out bench/alkogol-before.json --check
 *
 * Число — последовательность цифр с необязательной десятичной запятой или
 * точкой. Тысячи с пробелом склеиваются (`1 648` → `1648`). Диапазон `5–6 %`
 * даёт два числа. Не считаются: front-matter, блоки ``` (включая `chart`),
 * inline-код, Markdown-ссылки целиком (подпись-слаг содержит год) и внешние
 * URL. Числа в таблицах считаются: таблицы не правятся, но их потеря должна
 * быть видна.
 *
 * Чип — ссылка `](../sources/<slug>.md)`. `total` — все вхождения, `unique` —
 * различные слаги; `before_sources` — только до заголовка «## Источники».
 */

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TOPICS = join(ROOT, 'topics');

const NUMBER_METHOD =
  'цифры с необязательной десятичной запятой/точкой; тысячи с пробелом склеиваются; ' +
  'диапазон даёт два числа; не считаются front-matter, блоки ```, inline-код, ' +
  'Markdown-ссылки и внешние URL';
const CHIP_METHOD =
  'ссылка `](../sources/<slug>.md)`; total — все вхождения, unique — различные слаги; ' +
  'before_sources — до заголовка «## Источники»';

function stripFrontMatter(text) {
  return text.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

function countNumbers(raw) {
  let s = stripFrontMatter(raw)
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/`[^`]*`/g, ' ')
    .replace(/\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
  let previous;
  do {
    previous = s;
    s = s.replace(/(\d)[ \u00A0\u202F](?=\d{3}(?!\d))/g, '$1');
  } while (s !== previous);
  const tokens = s.match(/\d+(?:[.,]\d+)?/g) ?? [];
  return { total: tokens.length, unique: new Set(tokens).size };
}

function countChips(raw) {
  const text = stripFrontMatter(raw);
  const re = /\]\(\.\.\/sources\/([a-z0-9-]+)\.md(?:,\s*`[^`]+`)?\)/g;
  const all = [...text.matchAll(re)].map((m) => m[1]);
  const cut = text.indexOf('\n## Источники');
  const body = cut >= 0 ? text.slice(0, cut) : text;
  const before = [...body.matchAll(re)].map((m) => m[1]);
  return {
    total: all.length,
    unique: new Set(all).size,
    before_sources_total: before.length,
    before_sources_unique: new Set(before).size,
  };
}

function readability(slugs) {
  const res = spawnSync(
    process.execPath,
    [join(ROOT, 'tools', 'readability.mjs'), ...slugs, '--json'],
    { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
  );
  if (res.status !== 0) {
    throw new Error(`readability.mjs --json: exit ${res.status}\n${res.stderr || ''}`);
  }
  return JSON.parse(res.stdout);
}

function check() {
  const isWindows = process.platform === 'win32';
  const res = spawnSync(
    isWindows ? 'cmd.exe' : 'npm',
    isWindows ? ['/c', 'npm run check'] : ['run', 'check'],
    {
      cwd: ROOT,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    },
  );
  const out = `${res.stdout || ''}${res.stderr || ''}`.trim();
  return {
    command: 'npm run check',
    exit: res.status ?? 1,
    tail: out ? out.split(/\r?\n/).slice(-12) : [],
  };
}

function gitRev() {
  const res = spawnSync('git', ['rev-parse', '--short', 'HEAD'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return res.status === 0 ? res.stdout.trim() : null;
}

const args = process.argv.slice(2);
let out = null;
let runCheck = false;
const slugs = [];
for (let i = 0; i < args.length; i++) {
  if (args[i] === '--out') {
    out = args[++i];
    if (!out) {
      console.error('--out требует путь: например, bench/alkogol-before.json');
      process.exit(2);
    }
    continue;
  }
  if (args[i] === '--check') {
    runCheck = true;
    continue;
  }
  if (args[i].startsWith('--')) {
    console.error(`неизвестный ключ «${args[i]}»`);
    process.exit(2);
  }
  slugs.push(args[i]);
}
if (!slugs.length) {
  console.error('укажите тему: node tools/text-stats.mjs alkogol [--out файл] [--check]');
  process.exit(2);
}

const measured = readability(slugs);
const bySlug = new Map(measured.topics.map((t) => [t.slug, t]));

const topics = slugs.map((slug) => {
  const file = `topics/${slug}/ru.md`;
  const raw = readFileSync(join(TOPICS, slug, 'ru.md'), 'utf8');
  const r = bySlug.get(slug);
  if (!r) throw new Error(`readability.mjs не вернул тему «${slug}»`);
  return {
    slug,
    file,
    readability: {
      blocks: r.blocks,
      paragraphs: r.paragraphs,
      items: r.items,
      words: r.words,
      chars: r.chars,
      max: r.max,
      long: r.long,
    },
    source_links: countChips(raw),
    numbers: countNumbers(raw),
  };
});

const payload = {
  schema: 1,
  measured_at: new Date().toISOString(),
  git_rev: gitRev(),
  tools: {
    readability: 'tools/readability.mjs --json',
    numbers: 'tools/text-stats.mjs',
  },
  methods: {
    numbers: NUMBER_METHOD,
    chips: CHIP_METHOD,
    readability:
      'блоки, знаки и максимум — tools/readability.mjs --json; подпись чипа в замере = подпись страницы (автор-год, tools/chip-label.mjs)',
  },
  check: runCheck ? check() : null,
  topics,
};

const text = `${JSON.stringify(payload, null, 2)}\n`;
if (out) {
  const target = resolve(ROOT, out);
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, text, 'utf8');
  console.error(`· записано: ${out}`);
} else {
  process.stdout.write(text);
}
