/**
 * Глоссарий и фиксированный список терминов: один список на базу.
 *
 * Решение владельца 28.11.2026: короткая расшифровка при первом употреблении —
 * одна на тему; полное определение — в `/ru/kak-chitat/`; список терминов
 * общий и лежит в `docs/style.md`. Страж проверяет, что список и глоссарий не
 * разошлись: у каждого термина из таблицы есть статья, дублей нет, расшифровка
 * не пустая.
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const TERMS_HEADING = /^##\s+Термины: одна расшифровка на базу\s*$/m;

export function parseTermTable(styleText) {
  const text = String(styleText).replace(/^\uFEFF/, '');
  const at = text.search(TERMS_HEADING);
  if (at < 0) return { found: false, terms: [] };
  const after = text.slice(at).split(/\r?\n/);
  const block = [];
  for (let i = 0; i < after.length; i++) {
    if (i > 0 && /^##\s/.test(after[i])) break;
    block.push(after[i]);
  }
  const terms = [];
  for (const line of block) {
    const m = line.match(/^\|\s*([^|]+?)\s*\|\s*([^|]+?)\s*\|\s*$/);
    if (!m) continue;
    const term = m[1].trim();
    if (term === 'Термин' || /^-+$/.test(term)) continue;
    terms.push({ term, short: m[2].trim() });
  }
  return { found: true, terms };
}

export function glossaryEntry(glossaryText, term) {
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`^-\\s+\\*\\*${escaped}(?:[,;]|\\s|\\*|$)`, 'm');
  return re.test(String(glossaryText).replace(/^\uFEFF/, ''));
}

export function checkGlossary({ style, glossary }) {
  const problems = [];
  const { found, terms } = parseTermTable(style);
  if (!found) return ['docs/style.md: нет раздела «Термины: одна расшифровка на базу»'];
  if (!terms.length) problems.push('docs/style.md: таблица терминов пуста');
  const seen = new Set();
  for (const { term, short } of terms) {
    if (seen.has(term)) problems.push(`docs/style.md: термин «${term}» повторяется`);
    seen.add(term);
    if (!short) problems.push(`docs/style.md: у термина «${term}» пустая расшифровка`);
    if (!glossaryEntry(glossary, term)) {
      problems.push(`pages/kak-chitat/ru.md: нет статьи для термина «${term}»`);
    }
  }
  return problems;
}

export function checkGlossaryFiles(root) {
  return checkGlossary({
    style: readFileSync(join(root, 'docs', 'style.md'), 'utf8'),
    glossary: readFileSync(join(root, 'pages', 'kak-chitat', 'ru.md'), 'utf8'),
  });
}
