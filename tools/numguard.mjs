#!/usr/bin/env node
/**
 * Страж: число в абзаце или пункте списка без карточки в том же блоке.
 *
 * Правило базы: пункт без источника — не пункт. Число — тоже пункт. Если в
 * блоке есть цифра, но нет чипа `](../sources/<slug>.md)`, читатель не может
 * проверить, откуда она, и `npm run check` падает.
 *
 * Проверяются только темы, прошедшие редактуру (`EDITED`): остальные ещё не
 * правились, и страж валил бы проверку на тексте, который никто не смотрел.
 * Тема попадает в список вместе с правкой, а не заранее.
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
 *   node tools/numguard.mjs            — проверить отредактированные темы
 *   node tools/numguard.mjs --list     — те же проверки, но списком блоков
 */

import { readFileSync } from 'node:fs';
import { join, dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseUnits, chipSlugs } from './markdown-units.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

/** Темы, в которых редактура уже прошла. Новую добавлять вместе с правкой. */
export const EDITED = ['alkogol'];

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

function checkTopic(slug) {
  const raw = readFileSync(join(ROOT, 'topics', slug, 'ru.md'), 'utf8');
  return findViolations(raw);
}

function main() {
  const list = process.argv.includes('--list');
  let total = 0;
  for (const slug of EDITED) {
    const violations = checkTopic(slug);
    total += violations.length;
    for (const v of violations) {
      const nums = v.numbers.slice(0, 6).join(', ');
      console.log(`✖ ${slug}:${v.line} (${v.kind}) — ${nums}: ${v.text}`);
    }
    if (!violations.length && !list) {
      console.log(`· ${slug}: блоков без карточки нет`);
    }
  }
  if (total) {
    console.log(`\n✖ число без карточки в блоке: ${total}`);
    process.exit(1);
  }
  console.log(`✔ все числа в отредактированных темах (${EDITED.join(', ')}) стоят с карточкой`);
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) main();
