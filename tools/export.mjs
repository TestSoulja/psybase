import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { frontMatter, LEVELS } from './stats.mjs';
import { cardNumberSet } from './numguard.mjs';
import { BRAND } from './brand.mjs';

const REPO = 'https://github.com/TestSoulja/psybase';
const BY = 'https://creativecommons.org/licenses/by/4.0/';
const LICENSES = `${REPO}/blob/main/LICENSES/README.md`;
const INTERNAL = /(?:\.\.\/|(?:^|[\s`("])(?:topics|sources|docs|tools|legacy|research|for-app|_example)\/|[A-Za-z]:\\|\bAGENTS\.md\b)/m;
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const clean = text => text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const read = path => clean(readFileSync(path, 'utf8'));
const json = obj => JSON.stringify(obj) + '\n';

function prompt(site) {
  return `Отвечай на мой вопрос строго по базе ${BRAND} — и только по ней.

Что открыть:
- оглавление: ${site}llms.txt
- полный русский текст: ${site}llms-full.txt
- списки тем и карточек: ${site}api/topics.json и ${site}api/sources.json
- README: ${REPO}#readme

Правила:
1. Опирайся только на тексты ${BRAND}: читай подходящие темы целиком (включая ограничения и «Не нашёл») и карточки источников, на которые они ссылаются. Не используй собственные знания, память или другие сайты и не ищи информацию вне базы — даже если уверен в ответе. Если полный текст не помещается в контекст, читай нужные темы по отдельности.
2. Если в базе нет ответа или данных мало — так и скажи: «В базе ${BRAND} этого нет» или «Данных в базе недостаточно», перечисли, что есть по теме, и не заполняй пробелы догадками.
3. Не добавляй факты, числа, названия, ссылки, PMID/DOI и выводы, которых нет в текстах базы. Не пересчитывай и не округляй числа по-своему; сохраняй группу, срок, единицы и интервал. Не выдавай наблюдаемую связь за причинность.
4. Для каждого важного вывода укажи URL темы и карточки, тип исследования и PMID или DOI, если они указаны. Показывай расхождения и ограничения из базы; спорное помечай «не проверено», как в базе.
5. Не ставь диагноз, не назначай лечение и дозы, не давай личных прогнозов. Не заменяй врача: при угрозе жизни — 112.
6. Если доступа к файлам базы нет — скажи об этом и попроси нужный текст, не отвечай по памяти.

При использовании текста укажи: ${BRAND}, TestSoulja, название темы, дата обновления, URL, лицензию CC BY 4.0 ${BY} и что изменено при пересказе. Карточки — CC0. Лицензии базы не распространяются на чужие статьи.

Мой вопрос:
`;
}

function outline(site, topics) {
  const list = rows => rows.map(t => `- [${t.title}](${t.url})`).join('\n');
  return `# ${BRAND}

> Исследования психических расстройств и лечения. Русский текст основной, переводы есть не у всех тем. База не заменяет врача.

## Темы на русском

${list(topics)}

## Topics in English

${list(topics.map(t => t.en).filter(Boolean))}

## Данные и инструкции

- [Полный текст на русском](${site}llms-full.txt)
- [Темы](${site}api/topics.json)
- [Источники](${site}api/sources.json)
- [Промпт](${site}ai-prompt.txt)
- [Карта сайта](${site}sitemap.xml)
- [Лицензии: текст CC BY 4.0, карточки CC0, код MIT](${LICENSES})
`;
}

function header(site, date) {
  return `# ${BRAND}

Срез: ${date}. Русские тексты: TestSoulja, [CC BY 4.0](${BY}). [Карточки источников](${site}api/sources.json) — CC0. Ссылки и оформление адаптированы. База не заменяет врача.`;
}

function article(site, topic, body) {
  const origin = new URL(site).origin;
  let fenced = false;
  const text = clean(body).trim().split('\n').map((line, i) => {
    if (/^```/.test(line)) {
      fenced = !fenced;
      return line.replace(/^```chart$/, '```text');
    }
    if (!fenced) {
      line = line.replace(/^(#+ )/, '#$1')
        .replace(/\]\(\.\.\/sources\/([a-z0-9-]+)\.md(?:, (`\w+`))?\)/g,
          (_, id, type) => `](${site}ru/istochniki/${id}/)` + (type ? ` ${type}` : ''))
        .replace(/\]\(\/(?!\/)/g, `](${origin}/`)
        .replaceAll('`docs/env.md`', 'журнал доступности источников');
    }
    if (INTERNAL.test(line)) throw new Error(`${topic.slug}: строка тела ${i + 1}, внутренний путь: ${line}`);
    return line;
  }).join('\n');
  return `---\n\n## ${topic.title}\n\n[Страница темы](${topic.url}) · Обновлено: ${topic.updated}\n\n${text}`;
}

function calendar(value, key) {
  const time = Date.parse(value);
  if (!/^\d{4}-\d\d-\d\d$/.test(value) || !Number.isFinite(time) ||
      new Date(time).toISOString().slice(0, 10) !== value) {
    throw new Error(`${key}: неверная дата ${value}`);
  }
  return value;
}

function sourceEntry(site, id, raw, topics) {
  // У плоского frontMatter вложенный numbers.taken перекрыл бы текстовый taken.
  const text = clean(raw);
  const { data: d } = frontMatter(text.replace(/^[ \t]+.*$/gm, ''));
  if (!d.taken) throw new Error(`${id}: нет текста taken`);
  return {
    id, title: d.title, authors: null, year: Number(d.year), lang: d.lang,
    type: d.type, read: d.read, taken: d.taken,
    accessed: calendar(d.accessed, `${id}.accessed`),
    url: `${site}ru/istochniki/${id}/`,
    pmid: d.id?.match(/^PMID (\d+)$/)?.[1] ?? null,
    doi: d.doi ?? d.id?.match(/^DOI (.+)$/)?.[1] ?? null,
    source: d.id ?? null, has_numbers: !!cardNumberSet(text)?.size, topics,
  };
}

export function renderExports({ site, topics, cards, cardTopics }) {
  const published = topics.filter(t => t.slug !== '_example' && String(t.ru.data.draft) !== 'true')
    .sort((a, b) => compare(a.slug, b.slug));
  const refs = new Map(published.map(t => [t.slug, []]));
  const sources = [...cards.keys()].sort().map(id => {
    const slugs = [...(cardTopics.get(id) ?? [])].filter(s => refs.has(s)).sort();
    for (const slug of slugs) refs.get(slug).push(id);
    return sourceEntry(site, id, cards.get(id), slugs);
  });
  const dates = sources.map(s => s.accessed);
  const entries = published.map(({ slug, ru, en }) => {
    function page({ data }, lang) {
      dates.push(calendar(data.updated, `${slug}.${lang}.updated`));
      return { title: data.title, updated: data.updated, url: `${site}${lang}/${slug}/` };
    }
    return { slug, ...page(ru, 'ru'), en: en ? page(en, 'en') : null, sources: refs.get(slug) };
  });
  const date = dates.sort().at(-1);
  const articles = entries.map((t, i) => article(site, t, published[i].ru.body));
  return {
    'llms.txt': outline(site, entries),
    'llms-full.txt': [header(site, date), ...articles].join('\n\n') + '\n',
    'api/topics.json': json({ date, license: 'CC BY 4.0', topics: entries }),
    'api/sources.json': json({ date, license: 'CC0', sources }),
    'ai-prompt.txt': prompt(site),
  };
}

export function writeExports(dist, input) {
  const files = renderExports(input);
  mkdirSync(join(dist, 'api'), { recursive: true });
  for (const [name, text] of Object.entries(files)) writeFileSync(join(dist, name), text, 'utf8');
}

// Страж получает только пути и адрес. Не использует результат renderExports,
// карту ссылок сборки или список тем, прочитанный генератором.
function diskIndex(root, site) {
  const dates = [], topics = [], bodies = new Map(), reverse = new Map();
  const base = join(root, 'topics');
  for (const slug of readdirSync(base).sort()) {
    const path = lang => join(base, slug, `${lang}.md`);
    if (slug === '_example' || !existsSync(path('ru'))) continue;
    const ru = frontMatter(read(path('ru')));
    if (ru.data.draft === 'true') continue;
    const en = existsSync(path('en')) ? frontMatter(read(path('en'))) : null;
    const refs = new Set();
    for (const doc of [ru, en].filter(Boolean)) {
      dates.push(calendar(doc.data.updated, `${slug}.updated`));
      for (const [, id] of doc.body.matchAll(/\.\.\/sources\/([a-z0-9-]+)\.md/g)) refs.add(id);
    }
    for (const id of refs) {
      if (!reverse.has(id)) reverse.set(id, []);
      reverse.get(id).push(slug);
    }
    topics.push({
      slug, title: ru.data.title, updated: ru.data.updated, url: `${site}ru/${slug}/`,
      en: en && { title: en.data.title, updated: en.data.updated, url: `${site}en/${slug}/` },
      sources: [...refs].sort(),
    });
    bodies.set(slug, ru.body.trim());
  }
  const cardDir = join(root, 'sources');
  const ids = readdirSync(cardDir).filter(p => p.endsWith('.md')).map(p => p.slice(0, -3)).sort();
  const sources = ids.map(id => {
    const raw = read(join(cardDir, `${id}.md`));
    const fm = raw.split('\n---', 1)[0];
    const d = Object.fromEntries([...fm.matchAll(/^([a-z_]+):[ \t]*(.*)$/gm)]
      .map(([, key, value]) => [key, value.trim().replace(/^"(.*)"$/, '$1')]));
    dates.push(calendar(d.accessed, `${id}.accessed`));
    return {
      id, title: d.title, authors: null, year: Number(d.year), lang: d.lang,
      type: d.type, read: d.read, taken: d.taken, accessed: d.accessed,
      url: `${site}ru/istochniki/${id}/`,
      pmid: /^PMID \d+$/.test(d.id) ? d.id.slice(5) : null,
      doi: d.doi || (d.id?.startsWith('DOI ') ? d.id.slice(4) : null),
      source: d.id ?? null, has_numbers: !!cardNumberSet(raw)?.size, topics: reverse.get(id) ?? [],
    };
  });
  return { topics, sources, bodies, date: dates.sort().at(-1) };
}

function checkJson(file, text, key, rows, date, license, fail) {
  let data;
  try { data = JSON.parse(text); }
  catch (e) { return fail(file, `JSON: ${e.message}`); }
  if (!data || !Array.isArray(data[key])) return fail(file, `${key}: ожидался массив`);
  if (data.date !== date) fail(file, `date: ожидалось ${date}`);
  if (data.license !== license) fail(file, `license: ожидалось ${license}`);
  if (Object.keys(data).join() !== `date,license,${key}` || text !== json(data)) {
    fail(file, 'структура или сериализация JSON');
  }
  const id = key === 'topics' ? 'slug' : 'id';
  if (data[key].length !== rows.length) fail(file, `${key}.length: ожидалось ${rows.length}`);
  for (const [i, expected] of rows.entries()) {
    const actual = data[key][i];
    const label = `${key}[${i}] (${expected[id]})`;
    if (actual?.[id] !== expected[id]) {
      fail(file, `${label}.${id}: получено ${actual?.[id]}`);
      continue;
    }
    if (Object.keys(actual).join() !== Object.keys(expected).join()) fail(file, `${label}: набор полей`);
    if (key === 'sources') {
      if (!LEVELS.includes(actual.type)) fail(file, `${label}.type: неизвестный уровень`);
      if (!['abstract', 'full', 'page', 'unknown'].includes(actual.read)) fail(file, `${label}.read: неизвестное значение`);
      if (actual.doi !== null && !/^10\.\d{4,9}\/\S+$/.test(actual.doi)) fail(file, `${label}.doi: формат DOI`);
    }
    for (const [k, value] of Object.entries(expected)) {
      if (JSON.stringify(actual[k]) !== JSON.stringify(value) ||
          (typeof value === 'string' && !value.trim()) || (k === 'year' && !Number.isInteger(value))) {
        fail(file, `${label}.${k}: расхождение с исходником`);
      }
    }
  }
}

// Обратная нормализация: восстанавливаем исходные ссылки и заголовки,
// затем сверяем каждую строку, включая таблицы, числа и «Не нашёл».
function checkFull(text, disk, site, fail) {
  const name = 'llms-full.txt';
  const origin = new URL(site).origin;
  const [intro, ...parts] = text.trimEnd().split(/\n\n---\n\n(?=## )/);
  if (intro !== header(site, disk.date)) fail(name, 'шапка, дата или лицензия');
  if (parts.length !== disk.topics.length) fail(name, `число тем: ${parts.length}`);
  for (const [i, topic] of disk.topics.entries()) {
    const { slug, title, url, updated } = topic;
    const prefix = `## ${title}\n\n[Страница темы](${url}) · Обновлено: ${updated}\n\n`;
    if (!parts[i]?.startsWith(prefix)) {
      fail(name, `${slug}: отсутствует тема или неверная шапка`);
      continue;
    }
    const lines = parts[i].slice(prefix.length).split('\n');
    const original = disk.bodies.get(slug).split('\n');
    let fenced = false;
    for (let j = 0; j < Math.max(lines.length, original.length); j++) {
      let line = lines[j], expected = original[j];
      if (expected?.startsWith('```')) {
        fenced = !fenced;
        if (expected === '```chart') expected = '```text';
      } else if (!fenced && line !== undefined && expected !== undefined) {
        if (/^#+ /.test(expected)) line = line.replace(/^#(?=#)/, '');
        line = line.replaceAll(`](${site}ru/istochniki/`, '](../sources/')
          .replace(/\]\(\.\.\/sources\/([a-z0-9-]+)\/\)(?: (`\w+`))?/g,
            (_, id, type) => `](../sources/${id}.md${type ? ', ' + type : ''})`);
        expected = expected.replaceAll('`docs/env.md`', 'журнал доступности источников')
          .replaceAll('](/', `](${origin}/`);
      }
      if (line !== expected) {
        fail(name, `${slug}: строка тела ${j + 1} отличается от исходника`);
        break;
      }
    }
  }
}

function checkLinks(files, site, dist, disk, fail) {
  const host = new URL(site).hostname;
  const sitemap = 'sitemap.xml', path = join(dist, sitemap);
  if (!existsSync(path)) return fail(sitemap, 'нет файла');
  const urls = new Set([...read(path).matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1]));
  const pages = new Set([...disk.topics.flatMap(t => t.en ? [t.url, t.en.url] : [t.url]),
    ...disk.sources.map(s => s.url)]);
  const checked = new Set();
  function check(file, value) {
    if (checked.has(value)) return;
    checked.add(value);
    let url;
    try { url = new URL(value); }
    catch { return fail(file, `неверный URL: ${value}`); }
    if (!['http:', 'https:'].includes(url.protocol)) return fail(file, `протокол URL: ${value}`);
    if (url.hostname !== host) return;
    if (!url.href.startsWith(site) || !value.startsWith(site)) return fail(file, `вне ${site}: ${value}`);
    const local = url.href.split(/[?#]/)[0];
    const rel = local.slice(site.length);
    const target = rel.endsWith('/') ? rel + 'index.html' : rel;
    if (!existsSync(join(dist, target))) fail(target, `нет файла, ссылка из ${file}: ${value}`);
    if ((pages.has(local) || rel.endsWith('/')) && !urls.has(local)) fail(sitemap, `нет ${local}`);
  }
  for (const url of pages) check('api', url);
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('.json')) continue; // адреса записей сверены по полям в checkJson
    for (const [, target] of text.matchAll(/\]\(([^\s]*)/g)) {
      if (!/^https?:\/\//.test(target)) fail(file, `относительная ссылка: ${target}`);
    }
    for (const [raw] of text.matchAll(/https?:\/\/[^\s`<>]+/g)) {
      // В DOI возможны парные скобки. Отделяем только внешнюю Markdown-скобку.
      let value = raw.replace(/[.,;]+$/, '');
      if (value.endsWith(')') && value.split(')').length > value.split('(').length) value = value.slice(0, -1);
      check(file, value);
    }
  }
  for (const row of disk.sources) {
    if (/^https?:/.test(row.source)) check('api/sources.json', row.source);
  }
  return urls.size;
}

export function validateExports({ root, dist, site }) {
  const problems = [];
  const fail = (file, message) => problems.push(`dist/${file} — ${message}`);
  const disk = diskIndex(root, site);
  const files = {};
  for (const name of ['llms.txt', 'llms-full.txt', 'ai-prompt.txt', 'api/topics.json', 'api/sources.json']) {
    const path = join(dist, name);
    if (!existsSync(path)) { fail(name, 'нет файла'); continue; }
    let text;
    try { text = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(readFileSync(path)); }
    catch { fail(name, 'ошибка чтения UTF-8'); continue; }
    if (!text.trim()) { fail(name, 'пустой файл'); continue; }
    if (/[\r\uFEFF]/.test(text) || !/[^\n]\n$/.test(text)) fail(name, 'ожидался UTF-8 без BOM с LF');
    const leak = text.match(INTERNAL);
    if (leak) fail(name, `внутренний путь: ${leak[0]}`);
    files[name] = text;
  }
  const { topics, sources, date } = disk;
  for (const [key, rows, license] of [['topics', topics, 'CC BY 4.0'], ['sources', sources, 'CC0']]) {
    const file = `api/${key}.json`;
    if (files[file]) checkJson(file, files[file], key, rows, date, license, fail);
  }
  const ids = new Set(sources.map(s => s.id));
  for (const t of topics) {
    for (const id of t.sources) if (!ids.has(id)) fail('api/topics.json', `${t.slug}.sources: нет ${id}`);
  }
  const index = files['llms.txt'];
  if (index) {
    const list = [...index.matchAll(/^- \[.*?\]\(([^)]+)\)$/gm)].map(m => m[1]);
    const required = [...topics.map(t => t.url), ...topics.filter(t => t.en).map(t => t.en.url),
      ...['llms-full.txt', 'api/topics.json', 'api/sources.json', 'ai-prompt.txt', 'sitemap.xml'].map(p => site + p),
      LICENSES];
    if (list.length !== required.length) fail('llms.txt', 'количество ссылок в оглавлении');
    for (const [i, url] of required.entries()) {
      if (list[i] !== url) fail('llms.txt', `ссылка ${i + 1}: ожидалось ${url}`);
    }
    const expected = outline(site, topics);
    if (index !== expected) {
      const lines = index.split('\n'), want = expected.split('\n');
      const i = want.findIndex((line, j) => line !== lines[j]);
      fail('llms.txt', `оглавление, строка ${i + 1}: ожидалось ${want[i] ?? 'завершение файла'}`);
    }
  }
  if (files['llms-full.txt']) checkFull(files['llms-full.txt'], disk, site, fail);
  if (files['ai-prompt.txt'] !== prompt(site)) fail('ai-prompt.txt', 'текст или ссылки README, topics, sources');
  const urls = checkLinks(files, site, dist, disk, fail);
  const counts = {
    topics: topics.length, translations: topics.filter(t => t.en).length, sources: sources.length,
    numbers: sources.filter(s => s.has_numbers).length,
    links: topics.reduce((n, t) => n + t.sources.length, 0), urls,
  };
  return { problems, counts };
}
