#!/usr/bin/env node
/**
 * Разбор темы на видимые единицы — один код для всех стражей.
 *
 * Единица (`parseUnits`) — абзац `<p>` или пункт списка `<li>` в `topics/<тема>/ru.md`.
 * Заголовки, таблицы, блоки ``` и front-matter не входят. Строки одного абзаца
 * склеиваются пробелом, пробелы схлопываются.
 *
 * `makeVisible(labels)` возвращает функцию, которая заменяет ссылки на то, что
 * видит читатель: чип источника — подписью страницы (`автор-год`,
 * `tools/chip-label.mjs`), остальные ссылки — своей подписью. `**` и обратные
 * кавычки остаются: это договорённость замера, записанная в `STATUS.md`.
 *
 * Модуль общий для `readability.mjs` (блоки и знаки), `text-stats.mjs` (числа по
 * месту) и `numguard.mjs` (число без карточки). Три копии одного разбора
 * разошлись бы молча — поэтому одна.
 */

/** Абзацы и пункты списка в порядке появления: {kind, line, text}. */
export function parseUnits(text) {
  const lines = text.replace(/^\uFEFF/, '').split(/\r?\n/);
  let i = 0;
  if (lines[0] === '---') {
    i = 1;
    while (i < lines.length && lines[i] !== '---') i++;
    i++;
  }
  const units = [];
  let fence = false;
  while (i < lines.length) {
    const line = lines[i];
    if (/^```/.test(line)) {
      fence = !fence;
      i++;
      continue;
    }
    if (fence) {
      i++;
      continue;
    }
    if (/^#{1,6}\s/.test(line) || !line.trim() || /^\|/.test(line)) {
      i++;
      continue;
    }
    if (/^- /.test(line)) {
      const start = i + 1;
      const buf = [line.slice(2)];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^- /.test(lines[i]) &&
        !/^#{1,6}\s/.test(lines[i]) &&
        !/^```/.test(lines[i]) &&
        !/^\|/.test(lines[i])
      ) {
        buf.push(lines[i]);
        i++;
      }
      units.push({ kind: 'li', line: start, text: buf.join(' ').replace(/\s+/g, ' ').trim() });
      continue;
    }
    const start = i + 1;
    const buf = [line];
    i++;
    while (
      i < lines.length &&
      lines[i].trim() &&
      !/^- /.test(lines[i]) &&
      !/^#{1,6}\s/.test(lines[i]) &&
      !/^```/.test(lines[i]) &&
      !/^\|/.test(lines[i])
    ) {
      buf.push(lines[i]);
      i++;
    }
    units.push({ kind: 'p', line: start, text: buf.join(' ').replace(/\s+/g, ' ').trim() });
  }
  return units;
}

/** Слаги карточек, на которые ссылается текст единицы. */
export function chipSlugs(text) {
  const re = /\]\(\.\.\/sources\/([a-z0-9-]+)\.md(?:,\s*`[^`]+`)?\)/g;
  return [...String(text).matchAll(re)].map((m) => m[1]);
}

/** Функция «текст → то, что видит читатель»; `labels` — карта слаг → подпись. */
export function makeVisible(labels) {
  return function visible(text) {
    return String(text)
      .replace(
        /\[([^\]]*)\]\(\.\.\/sources\/([a-z0-9-]+)\.md(?:,\s*`[a-z]+`)?\)/g,
        (m, label, id) => labels.get(id) ?? label,
      )
      .replace(/\[([^\]]*)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
      .replace(/\s+/g, ' ')
      .trim();
  };
}
