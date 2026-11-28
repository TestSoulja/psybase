#!/usr/bin/env node
/**
 * Числа темы по месту: где именно стоит цифра — в прозе, таблице, карточке,
 * заголовке или блоке `chart`.
 *
 * Нужно, чтобы редактура была измеримой: «перенесли числа в таблицы» — это не
 * ощущение, а разница между двумя замерами одним кодом.
 *
 * Место определяется по строке:
 *   - front-matter, блоки ``` не считаются (кроме `chart`);
 *   - строка таблицы (`| …`) — `tables`;
 *   - заголовок (`# …`) — `headings` (это имена вроде `DSM-5`, не статистика);
 *   - после заголовка «## Источники» — `cards`;
 *   - остальное до «## Источники» — `prose`;
 *   - блок ```chart — `chart`. Он исключён из общего счётчика: значения графика
 *     дублируют прозу дословно (это проверяет build.mjs), и второй раз они в
 *     набор не входят.
 *
 * Внутри строки действует тот же счёт, что в `text-stats.mjs`: цифры с
 * необязательной десятичной запятой/точкой, тысячи с пробелом склеиваются,
 * inline-код, Markdown-ссылки и внешние URL не считаются.
 */

export function stripFrontMatter(text) {
  return String(text).replace(/^\uFEFF/, '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
}

/** Числа в одной строке/фрагменте — тем же способом, что общий счётчик. */
export function numbersIn(text) {
  let s = String(text)
    .replace(/`[^`]*`/g, ' ')
    .replace(/\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ');
  let previous;
  do {
    previous = s;
    s = s.replace(/(\d)[ \u00A0\u202F](?=\d{3}(?!\d))/g, '$1');
  } while (s !== previous);
  return s.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

/** Все числа темы одним набором: total и unique. Блоки ``` исключены целиком. */
export function countNumbers(raw) {
  const s = stripFrontMatter(raw).replace(/```[\s\S]*?```/g, ' ');
  const tokens = numbersIn(s);
  return { total: tokens.length, unique: new Set(tokens).size };
}

/**
 * Числа по месту. `chart` возвращается отдельно от общего набора:
 * `prose + tables + cards + headings === total`.
 */
export function numberPlaces(raw) {
  const text = stripFrontMatter(raw).replace(/\r\n/g, '\n');
  const lines = text.split('\n');
  const places = { prose: [], tables: [], cards: [], headings: [], chart: [] };
  let fence = null;
  let place = 'prose';
  for (const line of lines) {
    const open = line.match(/^```(\w*)/);
    if (open) {
      if (fence) {
        fence = null;
        continue;
      }
      fence = open[1] === 'chart' ? 'chart' : 'other';
      continue;
    }
    if (fence === 'chart') {
      places.chart.push(...numbersIn(line));
      continue;
    }
    if (fence) continue;
    if (/^##\s+Источники\s*$/.test(line)) {
      place = 'cards';
      continue;
    }
    if (/^\|/.test(line)) {
      places.tables.push(...numbersIn(line));
      continue;
    }
    if (/^#{1,6}\s/.test(line)) {
      places.headings.push(...numbersIn(line));
      continue;
    }
    places[place].push(...numbersIn(line));
  }
  return places;
}
