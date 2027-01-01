import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { frontMatter } from './stats.mjs';
import { renderExports, writeExports, validateExports } from './export.mjs';

const site = 'https://testsoulja.github.io/psybase/';
const index = 'llms.txt', full = 'llms-full.txt', prompt = 'ai-prompt.txt';
const topics = 'api/topics.json', sources = 'api/sources.json';
const body = `## Наблюдения

| Группа | Результат |
|---|---|
| А | 12 % [исследование](../sources/paper.md, \`meta\`) |

\`\`\`chart
type: bar
values: 12
source: paper
\`\`\`

## Не нашёл

[Повтор](../sources/paper.md). [DOI](https://doi.org/10.1000/a(1)b)
`;
const doc = (title, text, extra = '') =>
  `---\ntitle: ${title}\nupdated: 2026-11-30\n${extra}---\n\n${text}`;
const card = `---
id: PMID 12345678
doi: 10.1000/a(1)b
title: An example
lang: en
type: meta
read: abstract
year: 2025
taken: "Доля: 12 %"
numbers:
  taken: [12]
accessed: 2026-12-01
---
Служебное пояснение
`;

function sample(convert = x => x) {
  const raw = new Map([
    ['topics/b/ru.md', doc('Б', '## Не нашёл\n\nНет данных.')],
    ['topics/a/ru.md', doc('А', body)],
    ['topics/a/en.md', doc('A', '[Source](../sources/paper.md)')],
    ['topics/hidden/ru.md', doc('Черновик', body, 'draft: true\n')],
    ['sources/paper.md', card],
    ['sources/free.md', card.replace(/^id:.*\n|^doi:.*\n/gm, '').replace('[12]', '[]')],
  ].map(([path, text]) => [path, convert(text)]));
  const entries = ['b', 'a', 'hidden'].map(slug => ({
    slug, ru: frontMatter(raw.get(`topics/${slug}/ru.md`)),
    en: slug === 'a' ? frontMatter(raw.get('topics/a/en.md')) : null,
  }));
  return {
    raw, site, topics: entries,
    cards: new Map(['paper', 'free'].map(id => [id, raw.get(`sources/${id}.md`)])),
    cardTopics: new Map([['paper', new Set(['a'])]]),
  };
}

test('export: порядок входов, BOM и CRLF не влияют на байты', () => {
  const input = sample(s => '\uFEFF' + s.replaceAll('\n', '\r\n'));
  input.topics.reverse();
  input.cards = new Map([...input.cards].reverse());
  const files = renderExports(input);
  assert.deepEqual(files, renderExports(sample()));
  assert.deepEqual(Object.keys(files).sort(), [index, full, prompt, topics, sources].sort());
  for (const text of Object.values(files)) {
    assert.doesNotMatch(text, /\r|\uFEFF|\n\n$/);
    assert.ok(text.endsWith('\n'));
  }
});

test('export: переводы, обратные ссылки, отдельные taken и numbers', () => {
  const files = renderExports(sample());
  const t = JSON.parse(files[topics]), s = JSON.parse(files[sources]);
  assert.equal(t.date, '2026-12-01');
  assert.equal(t.date, s.date);
  assert.deepEqual(t.topics.map(x => x.slug), ['a', 'b']);
  assert.deepEqual(t.topics[0].sources, ['paper']);
  assert.equal(t.topics[0].en.title, 'A');
  assert.equal(t.topics[1].en, null);
  const [free, paper] = s.sources;
  assert.deepEqual(free.topics, []);
  assert.deepEqual([free.pmid, free.doi, free.authors, free.has_numbers], [null, null, null, false]);
  assert.deepEqual(paper.topics, ['a']);
  assert.equal(paper.taken, 'Доля: 12 %');
  assert.equal(paper.has_numbers, true);
  assert.equal(paper.doi, '10.1000/a(1)b');
  assert.equal(paper.pmid, '12345678');
  assert.throws(() => renderExports(sample(s => s.replace('2026-12-01', '2026-02-30'))), /accessed/);
});

test('export: Markdown, шкала доказательности, адреса и атрибуция', () => {
  const files = renderExports(sample());
  assert.match(files[index], /^# PsyChecker\n\n> /);
  assert.ok(files[index].includes(`[A](${site}en/a/)`));
  assert.doesNotMatch(files[index], /en\/b\/|hidden/);
  assert.ok(files[full].includes(`| А | 12 % [исследование](${site}ru/istochniki/paper/) \`meta\` |`));
  assert.match(files[full], /```text\ntype: bar/);
  assert.match(files[full], /### Не нашёл/);
  assert.ok(files[full].includes('https://doi.org/10.1000/a(1)b)'));
  assert.doesNotMatch(files[full], /Черновик|\.\.\/sources|Служебное|updated:|```chart/);
  for (const term of [
    'README: https://github.com/TestSoulja/psybase#readme', 'темы', 'карточки',
    'Не добавляй факты, числа, названия, ссылки, PMID/DOI и выводы, которых нет в текстах базы',
    'CC BY 4.0', 'TestSoulja', 'CC0', site + index, site + full, site + topics, site + sources,
  ]) {
    assert.ok(files[prompt].includes(term), term);
  }
  assert.throws(() => renderExports(sample(s => s.replace('Наблюдения', 'research/private.md'))), /a.*research/);
});

test('export: публичные пути, дата перевода, DOI в id и ограждённый текст', () => {
  const input = sample();
  const a = input.topics.find(t => t.slug === 'a');
  a.en.data.updated = '2026-12-31';
  a.ru.body += '\n[Помощь](/psybase/ru/kak-chitat/)\n`docs/env.md`\n```text\n## Текст\n```';
  input.cards.set('free', card.replace(/^id:.*\ndoi:/m, 'id: DOI'));
  const files = renderExports(input);
  assert.equal(JSON.parse(files[topics]).date, a.en.data.updated);
  assert.equal(JSON.parse(files[sources]).sources[0].doi, '10.1000/a(1)b');
  assert.ok(files[full].includes(`[Помощь](${site}ru/kak-chitat/)\nжурнал доступности источников\n\`\`\`text\n## Текст`));
  assert.doesNotMatch(files[full], /docs\/env|api\/topics\.json|Мой вопрос:/);
});

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), 'psy-export-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dist = join(root, 'dist'), input = sample();
  const put = (file, text) => {
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  };
  for (const [file, text] of input.raw) put(join(root, file), text);
  const paths = ['ru/a/', 'ru/b/', 'en/a/', 'ru/istochniki/free/', 'ru/istochniki/paper/'];
  for (const path of paths) put(join(dist, path, 'index.html'), 'OK');
  put(join(dist, 'sitemap.xml'), paths.map(p => `<loc>${site}${p}</loc>`).join('\n'));
  writeExports(dist, input);
  const check = () => validateExports({ root, dist, site });
  assert.deepEqual(check().problems, []);
  return (file, breakIt, expected) => {
    const path = join(dist, file), old = readFileSync(path, 'utf8');
    if (breakIt) put(path, breakIt(old));
    else rmSync(path);
    const errors = check().problems;
    assert.ok(errors.some(e => e.includes(file) && expected.test(e)), `${file}: ${errors.join('; ')}`);
    put(path, old);
    assert.deepEqual(check().problems, [], `восстановление ${file}`);
  };
}

test('страж экспорта: отсутствие, пустота, кодировка, JSON, лицензия и дата', t => {
  const corrupt = fixture(t);
  corrupt(prompt, null, /нет файла/);
  corrupt(index, () => ' \n', /пуст/);
  corrupt(full, () => Buffer.from([255]), /UTF-8/);
  corrupt(sources, s => s.slice(0, -2), /JSON/);
  corrupt(sources, s => s.replace('CC0', 'MIT'), /license/);
  corrupt(topics, s => s.replace('2026-12-01', '2025-01-01'), /date/);
});

test('страж экспорта: подмена при прежних счётчиках, списки связей и значения полей', t => {
  const corrupt = fixture(t);
  corrupt(topics, s => s.replace('"slug":"b"', '"slug":"a"'), /slug/);
  corrupt(topics, s => s.replace('"en":null', '"en":{}'), /en/);
  corrupt(topics, s => s.replace('["paper"]', '["free"]'), /sources/);
  corrupt(sources, s => s.replace('"id":"free"', '"id":"paper"'), /id/);
  corrupt(sources, s => s.replace(/true|false/g, x => x === 'true' ? 'false' : 'true'), /has_numbers/);
  corrupt(sources, s => s.replace('Доля: 12 %', '[12]'), /taken/);
  corrupt(sources, s => s.replace('a(1)b', 'a(1'), /doi/);
  corrupt(sources, s => s.replace('"topics":[]', '"topics":["a"]'), /topics/);
});

test('страж экспорта: утрата текста, уровня, раздела и подмена ссылок', t => {
  const corrupt = fixture(t);
  for (const term of ['12 %', '`meta`', '### Не нашёл', '## А\n']) {
    corrupt(full, s => s.replace(term, ''), /a|А/);
  }
  corrupt(full, s => s.replace('Наблюдения', '../sources/private.md'), /sources|a/);
  corrupt(index, s => s.replace('/ru/a/', '/ru/b/'), /a/);
  corrupt(index, s => s.replace('/psybase/', '/'), /a/);
  corrupt(prompt, s => s.replace('api/topics.json', 'api/wrong.json'), /wrong|topics/);
  corrupt(prompt, s => s.replace('не отвечай по памяти', ''), /ai-prompt\.txt/);
  corrupt('sitemap.xml', s => s.replace('ru/a/', 'ru/x/'), /ru\/a/);
  corrupt('ru/a/index.html', null, /нет файла/);
});
