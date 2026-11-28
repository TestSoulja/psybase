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

import { readFileSync, readdirSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { buildChipLabels } from './chip-label.mjs';
import { parseUnits, makeVisible } from './markdown-units.mjs';
import { countNumbers, numberPlaces } from './number-places.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TOPICS = join(ROOT, 'topics');
const SOURCES = join(ROOT, 'sources');

const NUMBER_METHOD =
  'цифры с необязательной десятичной запятой/точкой; тысячи с пробелом склеиваются; ' +
  'диапазон даёт два числа; не считаются front-matter, блоки ```, inline-код, ' +
  'Markdown-ссылки и внешние URL; places — где стоит число: prose (абзацы и пункты ' +
  'до «## Источники»), tables, cards (после «## Источники»), headings; chart — блоки ' +
  '```chart, они вне total (значения дублируют прозу дословно); ' +
  'prose + tables + cards + headings = total';
const CHIP_METHOD =
  'ссылка `](../sources/<slug>.md)`; total — все вхождения, unique — различные слаги; ' +
  'before_sources — до заголовка «## Источники»';

function countChips(raw) {
  const text = raw.replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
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

let VISIBLE = null;
function visible() {
  if (!VISIBLE) {
    VISIBLE = makeVisible(
      buildChipLabels(
        readdirSync(SOURCES)
          .filter((f) => f.endsWith('.md'))
          .map((f) => f.slice(0, -3)),
      ),
    );
  }
  return VISIBLE;
}

// Знаки прозы: абзацы и пункты до «## Источники», тем же разбором и той же
// видимой подписью, что в readability.mjs. Карточки-ссылки в знаменатель не
// входят: это библиография, а не текст для чтения.
function proseChars(raw) {
  const cut = raw.indexOf('\n## Источники');
  const body = cut >= 0 ? raw.slice(0, cut) : raw;
  const shown = visible();
  return parseUnits(body).reduce((n, u) => n + shown(u.text).length, 0);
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

// Рабочее дерево отдельным полем: git_rev — только sha, иначе «sha + дерево»
// нельзя ни сравнить, ни перепроверить.
function gitDirty() {
  const res = spawnSync('git', ['status', '--porcelain'], {
    cwd: ROOT,
    encoding: 'utf8',
  });
  return res.status === 0 ? res.stdout.trim().length > 0 : null;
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
  const nums = countNumbers(raw);
  const place = numberPlaces(raw);
  const counted =
    place.prose.length + place.tables.length + place.cards.length + place.headings.length;
  if (counted !== nums.total) {
    throw new Error(
      `разбивка чисел по месту не сходится: ${counted} ≠ ${nums.total} (${slug})`,
    );
  }
  const chars = proseChars(raw);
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
    numbers: {
      total: nums.total,
      unique: nums.unique,
      places: {
        prose: place.prose.length,
        tables: place.tables.length,
        cards: place.cards.length,
        headings: place.headings.length,
        chart: place.chart.length,
      },
      chart_in_total: false,
      prose_chars: chars,
      per_1000_prose: Number(((place.prose.length / chars) * 1000).toFixed(2)),
      table_share: Number((place.tables.length / nums.total).toFixed(4)),
    },
  };
});

const payload = {
  schema: 1,
  measured_at: new Date().toISOString(),
  git_rev: gitRev(),
  dirty: gitDirty(),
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
