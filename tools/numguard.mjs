#!/usr/bin/env node
/**
 * Страж: число в абзаце или пункте списка без карточки в том же блоке.
 *
 * Правило базы: пункт без источника — не пункт. Число — тоже пункт. Если в
 * блоке есть цифра, но нет чипа `](../sources/<slug>.md)`, читатель не может
 * проверить, откуда она, и `npm run check` падает.
 *
 * Проверяются все темы. Долг тем, которые ещё не проходили редактуру, заморожен
 * в `docs/plans/numguard-baseline.json` в трёх разделах:
 *   - `podpisat` — карточка есть и число в ней есть: лечится чипом;
 *   - `card` — источник назван, но карточка числа не содержит: лечится карточкой;
 *   - `not_number` — не измерение: код, номер гайдлайна, год, HTTP.
 * Лимит `limit` считается только по `podpisat`; общий счёт тоже не растёт,
 * чтобы новое нарушение нельзя было спрятать в другой раздел.
 *
 * Послабления — только там, где цифра не является измерением:
 *   - раздел «Не нашёл»: числа описывают сам поиск (коды ответов, PMID,
 *     сколько записей просмотрено), карточек у него нет по устройству;
 *   - имена и коды: МКБ-11, DSM-5, DSM-IV, ICD-11, 6C40.1, QE10;
 *   - номер экстренной помощи 112 и возрастной порог 18+;
 *   - коды HTTP (200, 302, 403, 404, 429, 500): доступность источника,
 *     а не результат исследования;
 *   - inline-код и ссылки: подпись чипа содержит год, это не число текста.
 *
 *   node tools/numguard.mjs            — проверить все темы
 *   node tools/numguard.mjs --list     — те же проверки, но списком блоков
 */

import { readFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnits, chipSlugs } from './markdown-units.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TOPICS = join(ROOT, 'topics');

/** Файл замороженного долга. */
export const BASELINE_PATH = join(ROOT, 'docs', 'plans', 'numguard-baseline.json');

/**
 * Предел долга: 23 блока в разделе «подписать». Число в коде, а не только в
 * файле, чтобы дописать новое нарушение в JSON было недостаточно — проверка
 * упадёт. Уменьшать можно: предел опускается вместе с baseline в одной правке.
 */
export const BASELINE_LIMIT = 23;

/** Общий счёт трёх разделов: 42. Тоже не растёт, но лимитом долга не является. */
export const BASELINE_TOTAL = 42;

/** Разделы baseline в порядке отчёта. */
export const BASELINE_BUCKETS = ['podpisat', 'card', 'not_number'];

/** Разделы, где числа не являются утверждением о мире. */
const EXEMPT_SECTIONS = new Set(['Не нашёл', 'Источники']);

const EXEMPT = [
  /`[^`]*`/g, // inline-код
  /\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, // ссылки: в подписи чипа год
  /https?:\/\/\S+/g,
  /МКБ-\d+/gi, // без \b: кириллица для \b — не слово
  /\bDSM-(?:5-TR|5|IV|III-R|III)\b/g,
  /\bICD-\d+\b/g,
  /\b6C40(?:\.\d+)?\b/g,
  /\bQE10\b/g,
  /\b112\b/g,
  /\b18\+/g,
  /\b(?:200|301|302|403|404|429|500|502|503)\b/g, // коды HTTP
];

function sectionAt(lines, line) {
  let title = null;
  for (let i = 0; i < line - 1 && i < lines.length; i++) {
    const m = lines[i].match(/^##\s+(.+?)\s*$/);
    if (m) title = m[1];
  }
  return title;
}

/** Числа блока, которые не объяснены послаблениями. */
export function unbackedNumbers(text) {
  let s = String(text);
  for (const re of EXEMPT) s = s.replace(re, ' ');
  let previous;
  do {
    previous = s;
    s = s.replace(/(\d)[ \u00A0\u202F](?=\d{3}(?!\d))/g, '$1');
  } while (s !== previous);
  return s.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

/** Нарушения в одной теме: [{line, kind, numbers, text}]. */
export function findViolations(raw) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const violations = [];
  for (const unit of parseUnits(text)) {
    const section = sectionAt(lines, unit.line);
    if (section && EXEMPT_SECTIONS.has(section)) continue;
    const numbers = unbackedNumbers(unit.text);
    if (!numbers.length) continue;
    if (chipSlugs(unit.text).length) continue;
    violations.push({
      line: unit.line,
      kind: unit.kind,
      numbers,
      text: unit.text.replace(/\s+/g, ' ').slice(0, 120),
    });
  }
  return violations;
}

function isDraft(raw) {
  const m = String(raw).replace(/^\uFEFF/, '').match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return Boolean(m && /^draft:\s*true\s*$/m.test(m[1]));
}

/** Все темы, которые считает readability: без `_example` и черновиков. */
export function allTopics() {
  return readdirSync(TOPICS)
    .filter((d) => d !== '_example' && statSync(join(TOPICS, d)).isDirectory())
    .filter((d) => existsSync(join(TOPICS, d, 'ru.md')))
    .filter((d) => !isDraft(readFileSync(join(TOPICS, d, 'ru.md'), 'utf8')))
    .sort();
}

/**
 * Замороженный долг: {schema, limit, total, counts, buckets: {podpisat, card,
 * not_number}, где каждый раздел — {slug: [{line, text, why?}]}}.
 *
 * `flattenBaseline` сводит три раздела в один список записей с меткой `bucket`:
 * сверка нарушений не зависит от того, в каком разделе долг записан.
 */
export function loadBaseline(path = BASELINE_PATH) {
  const data = JSON.parse(readFileSync(path, 'utf8'));
  if (!data.buckets || typeof data.buckets !== 'object') {
    throw new Error(`baseline без поля buckets: ${path}`);
  }
  for (const b of BASELINE_BUCKETS) {
    if (!data.buckets[b] || typeof data.buckets[b] !== 'object') {
      throw new Error(`baseline без раздела ${b}: ${path}`);
    }
  }
  return data;
}

/** Плоский список записей baseline: тема → [{line, text, bucket}]. */
export function flattenBaseline(baseline) {
  const byTopic = {};
  for (const bucket of BASELINE_BUCKETS) {
    for (const [slug, entries] of Object.entries(baseline.buckets[bucket])) {
      byTopic[slug] = byTopic[slug] ?? [];
      for (const e of entries) byTopic[slug].push({ ...e, bucket });
    }
  }
  return byTopic;
}

/** Счёт по разделу: {podpisat, card, not_number}. */
export function bucketCounts(baseline) {
  const counts = {};
  for (const bucket of BASELINE_BUCKETS) {
    counts[bucket] = Object.values(baseline.buckets[bucket]).reduce((n, a) => n + a.length, 0);
  }
  return counts;
}

/**
 * Сверка текущих нарушений с baseline. Совпадение — по тексту блока, не по
 * номеру строки: правка выше не должна рождать «новое» нарушение. Номер в
 * baseline остаётся адресом для человека.
 *
 * Возвращает {known, fresh, resolved}: что было в baseline, что появилось и
 * какие записи baseline больше не нарушают (их можно сократить).
 */
export function compareToBaseline(violations, entries) {
  const pool = new Map();
  for (const e of entries) pool.set(e.text, (pool.get(e.text) ?? 0) + 1);
  const fresh = [];
  const known = [];
  for (const v of violations) {
    const n = pool.get(v.text) ?? 0;
    if (n > 0) {
      pool.set(v.text, n - 1);
      known.push(v);
    } else {
      fresh.push(v);
    }
  }
  const resolved = [];
  for (const e of entries) {
    const n = pool.get(e.text) ?? 0;
    if (n > 0) {
      resolved.push(e);
      pool.set(e.text, n - 1);
    }
  }
  return { known, fresh, resolved };
}

function checkTopic(slug) {
  const raw = readFileSync(join(TOPICS, slug, 'ru.md'), 'utf8');
  return findViolations(raw);
}

function main() {
  const list = process.argv.includes('--list');
  const baseline = loadBaseline();
  const baseTopics = flattenBaseline(baseline);
  const counts = bucketCounts(baseline);
  const baseCount = BASELINE_BUCKETS.reduce((n, b) => n + counts[b], 0);

  if (baseline.limit !== BASELINE_LIMIT) {
    console.log(`✖ baseline: limit ${baseline.limit} ≠ пределу в коде ${BASELINE_LIMIT}`);
    process.exit(1);
  }
  if (counts.podpisat !== baseline.limit) {
    console.log(`✖ baseline: в «подписать» ${counts.podpisat}, а лимит ${baseline.limit}`);
    process.exit(1);
  }
  if (baseCount !== baseline.total || baseline.total !== BASELINE_TOTAL) {
    console.log(`✖ baseline: total ${baseline.total} ≠ записей ${baseCount} ≠ пределу ${BASELINE_TOTAL}`);
    process.exit(1);
  }
  if (counts.podpisat > BASELINE_LIMIT) {
    console.log(`✖ baseline вырос: «подписать» ${counts.podpisat} > ${BASELINE_LIMIT}; в baseline нельзя добавлять нарушения`);
    process.exit(1);
  }

  const topics = allTopics();
  let freshTotal = 0;
  let knownTotal = 0;
  let resolvedTotal = 0;
  for (const slug of topics) {
    const violations = checkTopic(slug);
    const { known, fresh, resolved } = compareToBaseline(violations, baseTopics[slug] ?? []);
    knownTotal += known.length;
    freshTotal += fresh.length;
    resolvedTotal += resolved.length;
    if (list) {
      const byText = new Map((baseTopics[slug] ?? []).map((e) => [e.text, e.bucket]));
      for (const v of known) {
        const bucket = byText.get(v.text) ?? '?';
        console.log(
          `· ${slug}:${v.line} (${v.kind}) [${bucket}] — baseline: ${v.numbers.slice(0, 6).join(', ')}`,
        );
      }
    }
    for (const v of fresh) {
      const nums = v.numbers.slice(0, 6).join(', ');
      console.log(`✖ ${slug}:${v.line} (${v.kind}) — ${nums}: ${v.text}`);
    }
    if (resolved.length) {
      const lines = resolved.map((e) => `${e.line}[${e.bucket}]`).join(', ');
      console.log(`· ${slug}: baseline можно сократить на ${resolved.length} (${lines})`);
    }
  }

  if (freshTotal) {
    console.log(`\n✖ новые числа без карточки: ${freshTotal} (baseline ${baseCount})`);
    process.exit(1);
  }
  console.log(
    `✔ темы под стражем: ${topics.length}; новых нарушений 0; ` +
      `baseline ${counts.podpisat} подписать + ${counts.card} не подтверждено + ` +
      `${counts.not_number} не число = ${baseCount}` +
      `${resolvedTotal ? `, можно сократить на ${resolvedTotal}` : ''}` +
      `${knownTotal ? `; известный долг ${knownTotal}` : ''}`,
  );
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) main();
