#!/usr/bin/env node
/**
 * Страж: число в блоке против карточки источника.
 *
 * Правило базы: пункт без источника — не пункт. Число — тоже пункт. Если в
 * блоке есть цифра, но нет чипа `](../sources/<slug>.md)`, читатель не может
 * проверить, откуда она, и `npm run check` падает.
 *
 * Второе правило: если чип есть, число должно быть в карточке. Карточка хранит
 * подтверждённые числа в необязательном поле `numbers:` — нормализованный
 * список (пробелы разрядов убраны, десятичная запятая → точка, диапазон двумя
 * значениями). Старые карточки без поля валидны: блок с таким чипом попадает
 * в счётчик «непроверяемых», а не в ошибку. Счётчик заморожен и может только
 * сокращаться.
 *
 * Три исхода для блока с числом и чипом:
 *   - `confirmed` — каждое число блока есть в числах хотя бы одной карточки;
 *   - `missing` — карточки заполнены, но числа в них нет: ошибка exit 1;
 *   - `empty` — у карточки поле не заполнено: счётчик «непроверяемых».
 *
 * Долг тем, которые ещё не проходили редактуру, заморожен в
 * `docs/plans/numguard-baseline.json` в трёх разделах:
 *   - `podpisat` — карточка есть и число в ней есть: лечится чипом;
 *   - `card` — источник назван, но карточка числа не содержит: лечится карточкой;
 *   - `not_number` — не измерение: код, номер гайдлайна, год, HTTP.
 * Лимит `limit` считается только по `podpisat`; общий счёт тоже не растёт,
 * чтобы новое нарушение нельзя было спрятать в другой раздел.
 *
 * Послабления — только там, где цифра не является измерением:
 *   - раздел «Не нашёл»: числа описывают сам поиск (коды ответов, PMID,
 *     сколько записей просмотрено), карточек у него нет по устройству;
 *   - имена и коды: МКБ-11, DSM-5, DSM-IV, ICD-11, 6C40.1, 6C41.1, QE10,
 *     QE11.1, NICE CG185 / NG222, гайдлайн CG38;
 *   - номер экстренной помощи 112 и возрастной порог 18+;
 *   - коды HTTP (200, 302, 403, 404, 429, 500): доступность источника,
 *     а не результат исследования;
 *   - годы (1980-х, 2001–2002, 2023) — дата, а не замер;
 *   - «глава 24» — номер главы МКБ, а не число;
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
const SOURCES = join(ROOT, 'sources');

/** Файл замороженного долга. */
export const BASELINE_PATH = join(ROOT, 'docs', 'plans', 'numguard-baseline.json');

/**
 * Предел долга: 0 блоков в разделе «подписать». Число в коде, а не только в
 * файле, чтобы дописать новое нарушение в JSON было недостаточно — проверка
 * упадёт. Подписывать больше нечего: всё, что осталось, — вопросы к карточкам.
 * Уменьшать можно: предел опускается вместе с baseline в одной правке.
 */
export const BASELINE_LIMIT = 0;

/** Общий счёт трёх разделов: 13. Тоже не растёт, но лимитом долга не является. */
export const BASELINE_TOTAL = 12;

/**
 * Предел «непроверяемых» блоков: чип есть, у карточки поле `numbers:` не
 * заполнено. Счётчик может только сокращаться — заполнение карточки переводит
 * блок в `confirmed` или, если числа в карточке нет, в ошибку.
 */
export const UNVERIFIABLE_LIMIT = 209;

/** Разделы baseline в порядке отчёта. */
export const BASELINE_BUCKETS = ['podpisat', 'card', 'not_number'];

/**
 * Разделы «Не нашёл» и «Источники» страж проверяет с 28.11.2026 наравне с телом:
 * блок без чипа — нарушение. Чип здесь ставится на работу, а не на число;
 * сверки числа с карточкой в этих разделах нет — `numberOutcomes` их пропускает.
 */
const EXEMPT_SECTIONS = new Set(['Не нашёл', 'Источники']);

/**
 * Послабления списком: имя нужно отчёту `docs/exemptions.md`, регэксп — стражу.
 * Порядок = порядок применения: чем раньше шаблон, тем раньше цифра вырезана.
 * Идентификатор источника или счётчик выдачи — не замер, карточка ему не нужна.
 */
export const EXEMPTIONS = [
  { name: 'hitCount', re: /`?hitCount`?\s+\d+/g, sectionsOnly: true }, // `hitCount` 1 — счётчик совпадений
  { name: 'inline-код', re: /`[^`]*`/g },
  { name: 'ссылки', re: /\[[^\]]*\]\((?:[^()]|\([^()]*\))*\)/g }, // в подписи чипа год
  { name: 'URL', re: /https?:\/\/\S+/g },
  { name: 'дата', re: /\b\d{1,2}\.\d{1,2}\.\d{4}\b/g, sectionsOnly: true }, // 25.11.2026
  { name: 'байты', re: /\b\d{1,3}(?:[ \u00A0\u202F]\d{3})*\s*(?:байт|КБ|МБ|ГБ)/g, sectionsOnly: true }, // 755 байт, 8 279 465 байт
  { name: 'МКБ', re: /МКБ-\d+/gi }, // без \b: кириллица для \b — не слово
  { name: 'DSM', re: /\bDSM-(?:5-TR|5|IV|III-R|III)\b/g },
  { name: 'ICD', re: /\bICD-\d+\b/g },
  { name: '6A-6C', re: /\b6[A-C]\d(?:[A-Z0-9](?:\.[A-Z0-9]+)?)?\b/g }, // МКБ-11: 6C40.1, 6C41.20, 6A6Y
  { name: 'QE', re: /\bQE\d+(?:\.\d+)?\b/g }, // МКБ-11: QE10, QE11.1
  { name: 'CG/NG', re: /\b(?:CG|NG)\d+\b/g }, // гайдлайны NICE: CG185, NG222, CG38
  { name: 'PMID', re: /\b\d{7,8}\b/g, sectionsOnly: true }, // 39309048
  { name: 'DOI', re: /\b10\.\d{4,9}\/[^\s,;)]+/g, sectionsOnly: true },
  { name: 'CD', re: /\bCD\d{5,6}\b/g, sectionsOnly: true }, // Кокрейн: CD013305
  { name: 'шкалы', re: /\b(?:HCL|MDQ|BSDS|MADRS|YMRS|AUDIT|PHQ|GAD)-?\d+\b/g, sectionsOnly: true }, // HCL-32
  { name: 'пересмотр', re: /\b\d{1,2}-го пересмотра/g, sectionsOnly: true }, // 11-го пересмотра МКБ
  {
    // Определение классификации, а не замер: «4-дневный пункт» DSM,
    // «порог в четыре дня», «хотя бы один эпизод» в определении. Карточки у DSM
    // нет (403), поэтому срок и счёт эпизодов снимаются явно и с причиной
    // в docs/exemptions.md.
    name: 'срок критерия',
    re: /(?<!\p{L})(?:\d{1,2}-|(?:одно|двух|трёх|четырёх|пяти|шести|семи|восьми|девяти|десяти|одиннадцати|двенадцати)-?)(?:дневн|недельн|месячн)\w*|(?<!\p{L})порог(?:а|у|ом|е)?\s+в\s+четыре\s+дня|(?<!\p{L})один(?:ого)?\s+(?:или более\s+)?(?:гипоманиакальн|депрессивн|маниакальн)\w*\s+эпизод\w*|(?<!\p{L})был ли в жизни хотя бы один эпизод\w*/giu,
  },
  { name: '112', re: /\b112\b/g },
  { name: '18+', re: /\b18\+/g },
  { name: 'HTTP', re: /\b(?:200|203|301|302|403|404|429|500|502|503)\b/g },
  { name: 'responseCode', re: /\bresponseCode\s+\d+/g, sectionsOnly: true }, // ответ Crossref: responseCode 100
  { name: 'годы', re: /\b(?:19|20)\d{2}\b/g }, // 1980-х, 2001–2002, 2023
  {
    // «дал 22 записи», «86 русскоязычных записей», «обзор 17 исследований»,
    // «просмотрено 10», «первые 10» — выдача поиска, а не замер. Только в
    // «Не нашёл»/«Источники»: в теле «17 исследований» — утверждение с карточкой.
    name: 'счётчик выдачи',
    sectionsOnly: true,
    re: /\b\d+(?:[.,]\d+)?(?:\s*(?:,|и)\s*\d+(?:[.,]\d+)?)*\s+(?:[^\s\d]+\s+){0,2}(?:запис(?:ей|и|ь|ями|ях)|работ(?:а|ы|ами)|исследовани(?:й|е|я|ям|ями)|студент(?:ов|а|ы))(?=[\s.,;:)—]|$)|(?:просмотрено|просмотрены первые|первые)\s+\d+|по prevalence\s+\d+/g,
  },
  { name: 'глава N', re: /глав[аеуы]\s+\d+/gi }, // «глава 24» — номер главы, не замер
];

function sectionAt(lines, line) {
  let title = null;
  for (let i = 0; i < line - 1 && i < lines.length; i++) {
    const m = lines[i].match(/^##\s+(.+?)\s*$/);
    if (m) title = m[1];
  }
  return title;
}

/** Текст блока без послаблений: `section` включает шаблоны, действующие
 *  только в «Не нашёл» и «Источники». */
function stripExemptions(text, section = null) {
  let s = String(text);
  const inSection = section !== null && EXEMPT_SECTIONS.has(section);
  for (const e of EXEMPTIONS) {
    if (e.sectionsOnly && !inSection) continue;
    s = s.replace(e.re, ' ');
  }
  return s;
}

/** Числа блока, которые не объяснены послаблениями. */
export function unbackedNumbers(text, section = null) {
  let s = stripExemptions(text, section);
  let previous;
  do {
    previous = s;
    s = s.replace(/(\d)[ \u00A0\u202F](?=\d{3}(?!\d))/g, '$1');
  } while (s !== previous);
  return s.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

/**
 * Числительные словом рядом с единицей замера: «тридцать человек», «два
 * процента», «сорок шесть». Это тот же замер, что и цифрой, и карточка ему
 * нужна та же. «Работ»/«исследований» рядом с числительным — счётчик выдачи,
 * не замер: снимается отдельно (см. docs/exemptions.md).
 */
const SPOKEN_NUMERALS = [
  'один','одна','одно','одного','одной','одному','одним','одном','одну',
  'два','две','двух','двум','двумя',
  'три','трёх','трех','трём','трем','тремя',
  'четыре','четырёх','четырех','четырём','четырем','четырьмя',
  'пять','пяти','пятью','шесть','шести','шестью','семь','семи','семью',
  'восемь','восьми','восемью','девять','девяти','девятью',
  'десять','десяти','десятью','одиннадцать','одиннадцати','одиннадцатью',
  'двенадцать','двенадцати','двенадцатью','тринадцать','тринадцати','тринадцатью',
  'четырнадцать','четырнадцати','четырнадцатью','пятнадцать','пятнадцати','пятнадцатью',
  'шестнадцать','шестнадцати','шестнадцатью','семнадцать','семнадцати','семнадцатью',
  'восемнадцать','восемнадцати','восемнадцатью','девятнадцать','девятнадцати','девятнадцатью',
  'двадцать','двадцати','двадцатью','тридцать','тридцати','тридцатью',
  'сорок','сорока','пятьдесят','пятидесяти','пятьюдесятью','шестьдесят','шестидесяти','шестьюдесятью',
  'семьдесят','семидесяти','семьюдесятью','восемьдесят','восьмидесяти','восемьюдесятью',
  'девяносто','девяноста','сто','ста','двести','двухсот','двумстам','двумястами','двухстах',
  'триста','трёхсот','трёхстам','тремястами','трёхстах','четыреста','четырёхсот','четырёмстам','четырьмястами','четырёхстах',
  'пятьсот','пятисот','пятистам','пятьюстами','пятистах','шестьсот','шестисот','шестистам','шестьюстами','шестистах',
  'семьсот','семисот','семистам','семьюстами','семистах','восемьсот','восьмисот','восьмистам','восемьюстами','восьмистах',
  'девятьсот','девятисот','девятистам','девятьюстами','девятистах',
  'тысяча','тысячи','тысяче','тысячу','тысячей','тысяч','тысячам','тысячами','тысячах',
  'полтора','полторы','полутора',
].join('|');
const SPOKEN_UNITS =
  'человек|человека|людей|пациент(?:ов|а|ы|ам|ами|ах)?|участник(?:ов|а|и|ам|ами|ах)?|процент(?:ов|а|ы|ам|ами|ах)?|недел(?:ь|и|ю|ей|ям|ями|ях)|месяц(?:ев|а|ы|ам|ами|ах)?|лет|год(?:а|у|ом|ы|ов|ам|ами|ах)?|дн(?:я|ей|ю|ям|ями|ях)|день|балл(?:ов|а|ы|ам|ами|ах)?|эпизод(?:ов|а|ы|ам|ами|ах)?|случа(?:й|я|ев|ям|ями|ях)';
const SPOKEN_TENS =
  'двадцать|тридцать|сорок|пятьдесят|шестьдесят|семьдесят|восемьдесят|девяносто|сто|двести|триста|четыреста|пятьсот|шестьсот|семьсот|восемьсот|девятьсот';
const SPOKEN_RE = new RegExp(
  `(?<!\\p{L})(?:${SPOKEN_NUMERALS})(?:\\s+(?:\\p{L}+)){0,2}?\\s*(?:${SPOKEN_UNITS})(?!\\p{L})`,
  'giu',
);
const SPOKEN_PAIR_RE = new RegExp(
  `(?<!\\p{L})(?:${SPOKEN_TENS})\\s+(?:один|одна|одно|два|две|три|четыре|пять|шесть|семь|восемь|девять)(?!\\p{L})`,
  'giu',
);
const COUNTER_AFTER = /^\s+(?:\p{L}+\s+){0,2}(?:работ|исследовани|запис)/iu;

/** Числительные словом без карточки: [{phrase, index}] в одном блоке. */
export function spokenNumbers(text, section = null) {
  const s = stripExemptions(text, section);
  const main = [...s.matchAll(SPOKEN_RE)].map((m) => ({
    phrase: m[0].replace(/\s+/g, ' ').trim(),
    start: m.index,
    end: m.index + m[0].length,
  }));
  const out = [];
  for (const m of main) {
    // «двадцать одна работа», «сорок шесть исследований» — счётчик выдачи.
    if (COUNTER_AFTER.test(s.slice(m.end))) continue;
    out.push(m.phrase);
  }
  for (const m of s.matchAll(SPOKEN_PAIR_RE)) {
    const start = m.index;
    const end = start + m[0].length;
    // «сорок шесть участников»: составное числительное уже покрыто основным
    // шаблоном вместе с единицей, второй раз его не считаем.
    if (main.some((x) => start >= x.start && end <= x.end)) continue;
    if (COUNTER_AFTER.test(s.slice(end))) continue;
    out.push(m[0].replace(/\s+/g, ' ').trim());
  }
  return [...new Set(out)];
}

/** Числа блока в нормализованном виде: `12,8` → `12.8`, `1 912` → `1912`. */
export function canonicalNumbers(text, section = null) {
  return unbackedNumbers(text, section).map((x) => String(Number(x.replace(',', '.'))));
}

/** Front-matter карточки без ограничителей `---`. */
function frontMatter(text) {
  const m = String(text)
    .replace(/^\uFEFF/, '')
    .match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return m ? m[1] : null;
}

/** Список чисел из строки: `[1, 2.5]`, `1, 2.5` или блок `- 1`. */
export function parseNumberList(value) {
  const out = new Set();
  for (const item of String(value).split(',')) {
    const s = item
      .trim()
      .replace(/^["']|["']$/g, '')
      .replace(/[\s\u00A0\u202F]/g, '')
      .replace(',', '.');
    if (!s) continue;
    const n = Number(s);
    if (Number.isFinite(n)) out.add(String(n));
  }
  return out;
}

/**
 * Числа карточки по происхождению: `{taken, title, body, unknown}`. `null` —
 * поля `numbers:` нет (старая карточка). Откуда число взято, видно в самой
 * карточке: `taken` — из строки `taken:`, `title` — из заголовка, `body` — из
 * тела. Плоский список без ключей читается как `unknown` (старый формат).
 */
export function cardNumberGroups(text) {
  const fm = frontMatter(text);
  if (!fm) return null;
  const lines = fm.split(/\r?\n/);
  const i = lines.findIndex((line) => /^numbers:\s*(.*)$/.test(line));
  if (i < 0) return null;
  const groups = { taken: new Set(), title: new Set(), body: new Set(), unknown: new Set() };
  const rest = lines[i].match(/^numbers:\s*(.*)$/)[1].trim();
  if (rest) {
    for (const n of parseNumberList(rest.replace(/^\[/, '').replace(/\]$/, ''))) groups.unknown.add(n);
    return groups;
  }
  let key = null;
  for (let j = i + 1; j < lines.length; j++) {
    const line = lines[j];
    const m = line.match(/^\s+(taken|title|body):\s*(.*)$/);
    if (m) {
      key = m[1];
      const inline = m[2].trim();
      if (inline) {
        for (const n of parseNumberList(inline.replace(/^\[/, '').replace(/\]$/, ''))) groups[key].add(n);
      }
      continue;
    }
    const item = line.match(/^\s+-\s*(.+)$/);
    if (item) {
      for (const n of parseNumberList(item[1])) (key ? groups[key] : groups.unknown).add(n);
      continue;
    }
    if (/^\s*$/.test(line)) continue;
    break;
  }
  return groups;
}

/**
 * Числа из поля `numbers:` карточки, объединение по происхождению. `null` —
 * поля нет; пустое множество — поле есть, но чисел в нём нет.
 */
export function cardNumberSet(text) {
  const groups = cardNumberGroups(text);
  if (!groups) return null;
  const out = new Set();
  for (const set of Object.values(groups)) for (const n of set) out.add(n);
  return out;
}

/** Числа карточки по слагу: `null`, если поля `numbers:` нет. */
export function readCardNumbers(slug) {
  const path = join(SOURCES, slug + '.md');
  if (!existsSync(path)) return null;
  return cardNumberSet(readFileSync(path, 'utf8'));
}

/** Строки таблиц с чипом: остальные строки этим стражем не проверяются. */
export function tableUnits(text) {
  const lines = String(text)
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/);
  const out = [];
  let fence = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (/^\s*```/.test(line)) {
      fence = !fence;
      continue;
    }
    if (fence) continue;
    if (!/^\s*\|/.test(line)) continue;
    if (/^\s*\|[\s:|-]+\|\s*$/.test(line)) continue;
    const next = lines[i + 1] ?? '';
    if (/^\s*\|[\s:|-]+\|\s*$/.test(next)) continue; // шапка
    if (!chipSlugs(line).length) continue; // чип не в строке — вне этого стража
    out.push({ kind: 'tr', line: i + 1, text: line.replace(/\s+/g, ' ').trim() });
  }
  return out;
}

/** Нарушения в одной теме: [{line, kind, numbers, text}] — блок без чипа. */
export function findViolations(raw) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const violations = [];
  for (const unit of parseUnits(text)) {
    const section = sectionAt(lines, unit.line);
    const numbers = [...unbackedNumbers(unit.text, section), ...spokenNumbers(unit.text, section)];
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

/**
 * Сверка чисел с карточками: строки с чипом (абзацы, пункты, строки таблиц).
 * `readCard` подменяется в тестах.
 */
export function numberOutcomes(raw, readCard = readCardNumbers) {
  const text = String(raw).replace(/^\uFEFF/, '');
  const lines = text.split(/\r?\n/);
  const checks = [];
  let confirmed = 0;
  let missing = 0;
  let empty = 0;
  for (const unit of [...parseUnits(text), ...tableUnits(text)]) {
    const section = sectionAt(lines, unit.line);
    if (section && EXEMPT_SECTIONS.has(section)) continue;
    const numbers = canonicalNumbers(unit.text);
    if (!numbers.length) continue;
    const chips = chipSlugs(unit.text);
    if (!chips.length) continue;
    let hasEmpty = false;
    const found = new Set();
    for (const slug of chips) {
      const set = readCard(slug);
      if (!set || set.size === 0) {
        hasEmpty = true;
        continue;
      }
      for (const n of set) found.add(n);
    }
    const absent = [...new Set(numbers)].filter((n) => !found.has(n));
    let status;
    if (!absent.length) {
      status = 'confirmed';
      confirmed++;
    } else if (hasEmpty) {
      status = 'empty';
      empty++;
    } else {
      status = 'missing';
      missing++;
    }
    checks.push({
      line: unit.line,
      kind: unit.kind,
      chips,
      numbers: [...new Set(numbers)],
      absent,
      status,
    });
  }
  return { checks, confirmed, missing, empty };
}

/** Сколько карточек имеют непустое поле `numbers:`. */
export function cardsWithNumbers() {
  const files = readdirSync(SOURCES).filter((f) => f.endsWith('.md'));
  let filled = 0;
  for (const f of files) {
    const set = cardNumberSet(readFileSync(join(SOURCES, f), 'utf8'));
    if (set && set.size) filled++;
  }
  return { total: files.length, filled };
}

/** Сколько чисел в карточках по происхождению: taken / title / body / unknown. */
export function numbersByOrigin() {
  const files = readdirSync(SOURCES).filter((f) => f.endsWith('.md'));
  const out = { taken: 0, title: 0, body: 0, unknown: 0, cards: 0 };
  for (const f of files) {
    const groups = cardNumberGroups(readFileSync(join(SOURCES, f), 'utf8'));
    if (!groups) continue;
    const size = Object.values(groups).reduce((n, s) => n + s.size, 0);
    if (!size) continue;
    out.cards++;
    for (const [k, s] of Object.entries(groups)) out[k] += s.size;
  }
  return out;
}

/** Числа блока до послаблений: `1 912` → `1912`, `12,8` остаётся строкой. */
function blockNumbers(text) {
  let s = String(text);
  let previous;
  do {
    previous = s;
    s = s.replace(/(\d)[ \u00A0\u202F](?=\d{3}(?!\d))/g, '$1');
  } while (s !== previous);
  return s.match(/\d+(?:[.,]\d+)?/g) ?? [];
}

/**
 * Отчёт по послаблениям: в скольких блоках каждый шаблон сработал. Блок —
 * абзац или пункт с числом и без чипа; считается один раз, по первому шаблону
 * в порядке `EXEMPTIONS`, поэтому сумма по шаблонам равна числу блоков.
 * `body` — то же без разделов «Не нашёл» и «Источники»; `numbers` — сколько
 * цифр снято первым шаблоном. Шаблоны с `sectionsOnly` считаются только там.
 */
export function exemptionReport() {
  const per = new Map(EXEMPTIONS.map((e) => [e.name, { all: 0, body: 0, numbers: 0 }]));
  let total = 0;
  let body = 0;
  let section = 0;
  let multiple = 0;
  let fully = 0;
  let bodyFully = 0;
  const examples = new Map();
  for (const slug of allTopics()) {
    const raw = readFileSync(join(TOPICS, slug, 'ru.md'), 'utf8').replace(/^\uFEFF/, '');
    const lines = raw.split(/\r?\n/);
    for (const unit of parseUnits(raw)) {
      if (!blockNumbers(unit.text).length) continue;
      if (chipSlugs(unit.text).length) continue;
      const sec = sectionAt(lines, unit.line);
      const inSection = sec !== null && EXEMPT_SECTIONS.has(sec);
      const hits = EXEMPTIONS.filter(
        (e) =>
          (!e.sectionsOnly || inSection) &&
          (unit.text.match(new RegExp(e.re.source, e.re.flags)) ?? []).some((x) => /\d/.test(x)),
      );
      if (!hits.length) continue;
      const first = hits[0].name;
      const cell = per.get(first);
      cell.all++;
      cell.numbers += (
        unit.text.match(new RegExp(hits[0].re.source, hits[0].re.flags)) ?? []
      ).filter((x) => /\d/.test(x)).length;
      if (inSection) section++;
      else {
        body++;
        cell.body++;
      }
      if (hits.length > 1) multiple++;
      if (!unbackedNumbers(unit.text, sec).length) {
        fully++;
        if (!inSection) bodyFully++;
      }
      if (!examples.has(first)) examples.set(first, `${slug}:${unit.line}`);
    }
  }
  total = [...per.values()].reduce((n, v) => n + v.all, 0);
  return {
    per,
    total,
    body,
    section,
    multiple,
    fully,
    partial: total - fully,
    bodyFully,
    bodyPartial: body - bodyFully,
    examples,
    names: EXEMPTIONS.map((e) => e.name),
  };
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
 * Замороженный долг: {schema, limit, total, unverifiable, counts, buckets:
 * {podpisat, card, not_number}, где каждый раздел — {slug: [{line, text, why?}]}}.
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
  if (process.argv.includes('--exemptions')) {
    const r = exemptionReport();
    console.log('шаблон\tблоков\tв теле\tцифр\tпример');
    for (const e of EXEMPTIONS) {
      const v = r.per.get(e.name);
      console.log(`${e.name}\t${v.all}\t${v.body}\t${v.numbers}\t${r.examples.get(e.name) ?? '—'}`);
    }
    console.log(
      `итого\t${r.total}\t${r.body}\t\tодним шаблоном ${r.total - r.multiple}, ` +
        `несколькими ${r.multiple}; снято целиком ${r.fully} (в теле ${r.bodyFully}), ` +
        `остались нарушениями ${r.partial} (в теле ${r.bodyPartial}), ` +
        `в теле ${r.body} = ${r.bodyFully} + ${r.bodyPartial}; ` +
        `в «Не нашёл»/«Источники» ${r.section}`,
    );
    return;
  }
  if (process.argv.includes('--spoken')) {
    let total = 0;
    let withChip = 0;
    const rows = [];
    for (const slug of allTopics()) {
      const raw = readFileSync(join(TOPICS, slug, 'ru.md'), 'utf8');
      const lines = raw.split(/\r?\n/);
      for (const unit of parseUnits(raw)) {
        const hits = spokenNumbers(unit.text, sectionAt(lines, unit.line));
        if (!hits.length) continue;
        total++;
        if (chipSlugs(unit.text).length) withChip++;
        else rows.push(`✖ ${slug}:${unit.line} — ${hits.join(', ')}`);
      }
    }
    for (const r of rows) console.log(r);
    console.log(
      `чисел словом: блоков ${total}; с чипом ${withChip}; без чипа ${total - withChip}`,
    );
    return;
  }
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
  if (baseline.unverifiable !== UNVERIFIABLE_LIMIT) {
    console.log(
      `✖ baseline: «непроверяемых» ${baseline.unverifiable} ≠ пределу в коде ${UNVERIFIABLE_LIMIT}`,
    );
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
  let confirmedTotal = 0;
  let missingTotal = 0;
  let emptyTotal = 0;
  for (const slug of topics) {
    const raw = readFileSync(join(TOPICS, slug, 'ru.md'), 'utf8');
    const violations = findViolations(raw);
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

    const outcomes = numberOutcomes(raw);
    confirmedTotal += outcomes.confirmed;
    missingTotal += outcomes.missing;
    emptyTotal += outcomes.empty;
    for (const c of outcomes.checks) {
      if (c.status === 'missing') {
        console.log(
          `✖ ${slug}:${c.line} (${c.kind}) — нет в карточке: ${c.absent.join(', ')} ` +
            `[${c.chips.join(', ')}]`,
        );
      }
    }
  }

  const cards = cardsWithNumbers();

  if (freshTotal) {
    console.log(`\n✖ новые числа без карточки: ${freshTotal} (baseline ${baseCount})`);
    process.exit(1);
  }
  if (missingTotal) {
    console.log(`\n✖ числа без подтверждения карточкой: ${missingTotal} блоков`);
    process.exit(1);
  }
  if (emptyTotal > UNVERIFIABLE_LIMIT) {
    console.log(
      `\n✖ «непроверяемых» стало больше: ${emptyTotal} > ${UNVERIFIABLE_LIMIT}; ` +
        `счётчик можно только сокращать`,
    );
    process.exit(1);
  }
  console.log(
    `✔ темы под стражем: ${topics.length}; новых нарушений 0; ` +
      `baseline ${counts.podpisat} подписать + ${counts.card} не подтверждено + ` +
      `${counts.not_number} не число = ${baseCount}` +
      `${resolvedTotal ? `, можно сократить на ${resolvedTotal}` : ''}` +
      `${knownTotal ? `; известный долг ${knownTotal}` : ''}`,
  );
  console.log(
    `✔ числа: подтверждено ${confirmedTotal} блоков; нет в карточке ${missingTotal}; ` +
      `карточка без чисел ${emptyTotal} (предел ${UNVERIFIABLE_LIMIT}); ` +
      `карточек с numbers ${cards.filled} из ${cards.total}`,
  );
}

const isMain =
  process.argv[1] &&
  resolve(process.argv[1]).toLowerCase() === fileURLToPath(import.meta.url).toLowerCase();
if (isMain) main();
