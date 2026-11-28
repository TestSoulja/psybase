import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findViolations,
  spokenNumbers,
  unbackedNumbers,
  allTopics,
  compareToBaseline,
  loadBaseline,
  flattenBaseline,
  bucketCounts,
  cardNumberSet,
  cardNumberGroups,
  numberOutcomes,
  cardsWithNumbers,
  numbersByOrigin,
  exemptionReport,
  EXEMPTIONS,
  BASELINE_LIMIT,
  BASELINE_TOTAL,
  UNVERIFIABLE_LIMIT,
} from './numguard.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const topic = `---
slug: test
---

## Что это

Число 42 без карточки.

Число 42 с карточкой [a](../sources/a-2020.md).

- пункт 7 без карточки

- пункт 7 с карточкой [b](../sources/b-2020.md)

Коды МКБ-11, DSM-5, 6C40.1, 112, 403 — не нарушения.

## Не нашёл

- 403 и 200 — результат поиска, а не утверждение.
`;

test('абзац с числом без чипа — нарушение', () => {
  const v = findViolations(topic);
  assert.deepEqual(
    v.map((x) => x.line),
    [7, 11],
  );
});

test('чип в том же блоке снимает нарушение', () => {
  const v = findViolations(topic);
  assert.ok(!v.some((x) => x.text.startsWith('Число 42 с карточкой')));
  assert.ok(!v.some((x) => x.text.startsWith('пункт 7 с карточкой')));
});

test('коды, годы и номера гайдлайнов не считаются числом утверждения', () => {
  assert.deepEqual(unbackedNumbers('МКБ-11, DSM-5, 6C40.1, QE10, 112, 403, 18+'), []);
  assert.deepEqual(unbackedNumbers('NICE CG185, NG222, CG38, 403, 1980-х, глава 24'), []);
  assert.deepEqual(unbackedNumbers('смертность 12,8%'), ['12,8']);
});

test('раздел «Не нашёл» проверяется так же: число без чипа — нарушение', () => {
  const raw = `---
slug: test
---

## Не нашёл

- 403 и 200 — код ответа, а не утверждение.
- Поиск 25.11.2026 вернул 0 записей.
- 921 человек без карточки в «Не нашёл».

- 921 человек с карточкой [c](../sources/c-2020.md).
`;
  const v = findViolations(raw);
  assert.deepEqual(
    v.map((x) => x.line),
    [9],
  );
  assert.deepEqual(v[0].numbers, ['921']);
});

test('числительное словом — тот же замер: «двадцать процентов» без чипа — нарушение', () => {
  const raw = `---
slug: test
---

## Что это

Эффект был у двадцати процентов участников.

Эффект был у двадцати процентов участников [a](../sources/a-2020.md, \`meta\`).
`;
  const v = findViolations(raw);
  assert.deepEqual(
    v.map((x) => x.line),
    [7],
  );
  assert.deepEqual(v[0].numbers, ['двадцати процентов']);
});

test('«ни одной записи» — не число: нарушения нет', () => {
  const raw = `---
slug: test
---

## Не нашёл

Поиск не дал ни одной записи.
`;
  assert.deepEqual(findViolations(raw), []);
});

test('счётчик работ и исследований — не замер, а выдача поиска', () => {
  assert.deepEqual(spokenNumbers('Четыре работы, четыре разных ответа.'), []);
  assert.deepEqual(spokenNumbers('обзор 17 исследований'), []);
  assert.deepEqual(spokenNumbers('тридцать человек в группе'), ['тридцать человек']);
  assert.deepEqual(spokenNumbers('сорок шесть участников'), ['сорок шесть участников']);
  assert.deepEqual(spokenNumbers('до трёх месяцев'), ['трёх месяцев']);
  assert.deepEqual(spokenNumbers('двадцать одна работа'), []);
});

test('в живых темах нет числительных словом без чипа', () => {
  const live = [];
  for (const slug of allTopics()) {
    const raw = readFileSync(join(ROOT, 'topics', slug, 'ru.md'), 'utf8');
    for (const unit of findViolations(raw)) {
      for (const n of unit.numbers) if (/\p{L}/u.test(n)) live.push(`${slug}:${unit.line} ${n}`);
    }
  }
  assert.deepEqual(live, []);
});

test('numbers: поле карточки — необязательное и нормализованное', () => {
  const inline = cardNumberSet('---\nnumbers: [12, 4.5, 1912]\n---\n');
  assert.deepEqual([...inline].sort(), ['12', '1912', '4.5']);
  const block = cardNumberSet('---\nnumbers:\n  - 8\n  - 22\n---\n');
  assert.deepEqual([...block].sort(), ['22', '8']);
  assert.equal(cardNumberSet('---\ntaken: без чисел\n---\n'), null);
  assert.deepEqual([...cardNumberSet('---\nnumbers: []\n---\n')], []);
});

test('numbers: происхождение числа — taken, title или body', () => {
  const grouped = cardNumberGroups(
    '---\nnumbers:\n  taken: [1.5, 2]\n  title: [17]\n  body: [7, 86]\n---\n',
  );
  assert.deepEqual([...grouped.taken].sort(), ['1.5', '2']);
  assert.deepEqual([...grouped.title], ['17']);
  assert.deepEqual([...grouped.body].sort(), ['7', '86']);
  assert.deepEqual([...cardNumberSet('---\nnumbers:\n  taken: [1.5]\n  body: [7]\n---\n')].sort(), [
    '1.5',
    '7',
  ]);
  assert.deepEqual([...cardNumberGroups('---\nnumbers: [1, 2]\n---\n').unknown].sort(), ['1', '2']);
});

test('три исхода: подтверждено, нет в карточке, карточка пуста', () => {
  const raw = `---
slug: test
---

## Что это

Число 1,5 [a](../sources/a-2020.md, \`meta\`).

Число 1,6 [a](../sources/a-2020.md, \`meta\`).

Число 1,6 [b](../sources/b-2020.md, \`meta\`).
`;
  const read = (slug) => (slug === 'a-2020' ? new Set(['1.5']) : null);
  const o = numberOutcomes(raw, read);
  assert.equal(o.confirmed, 1);
  assert.equal(o.missing, 1);
  assert.equal(o.empty, 1);
  const missing = o.checks.find((c) => c.status === 'missing');
  assert.deepEqual(missing.absent, ['1.6']);
});

test('строка таблицы с чипом проверяется, без чипа — вне стража', () => {
  const raw = `---
slug: test
---

## Что это

| Что | Число | Источник |
|---|---|---|
| строка | 1,6 | [a](../sources/a-2020.md, \`meta\`) |
| без чипа | 9 | — |
`;
  const o = numberOutcomes(raw, () => new Set(['1.5']));
  assert.equal(o.missing, 1);
  const [row] = o.checks.filter((c) => c.kind === 'tr');
  assert.deepEqual(row.absent, ['1.6']);
});

test('живые темы проходят стража: чисел без карточки нет', () => {
  const baseline = loadBaseline();
  const topics = allTopics();
  assert.ok(topics.length >= 11);
  const byTopic = flattenBaseline(baseline);
  const counts = bucketCounts(baseline);
  let empty = 0;
  for (const slug of topics) {
    const raw = readFileSync(join(ROOT, 'topics', slug, 'ru.md'), 'utf8');
    const { fresh } = compareToBaseline(findViolations(raw), byTopic[slug] ?? []);
    assert.deepEqual(fresh, [], slug);
    const o = numberOutcomes(raw);
    assert.equal(o.missing, 0, slug);
    empty += o.empty;
  }
  assert.ok(empty <= UNVERIFIABLE_LIMIT, `непроверяемых ${empty} > ${UNVERIFIABLE_LIMIT}`);
  assert.equal(baseline.limit, BASELINE_LIMIT);
  assert.equal(counts.podpisat, BASELINE_LIMIT);
  assert.equal(counts.podpisat + counts.card + counts.not_number, BASELINE_TOTAL);
  assert.equal(baseline.unverifiable, UNVERIFIABLE_LIMIT);
});

test('лимит долга — только раздел «подписать»', () => {
  const baseline = loadBaseline();
  const counts = bucketCounts(baseline);
  assert.ok(counts.card > 0, 'в каталоге должен быть раздел «не подтверждено карточкой»');
  assert.equal(counts.not_number, 0, 'коды и годы больше не числятся долгом');
  assert.equal(baseline.limit, counts.podpisat);
  assert.equal(baseline.total, BASELINE_TOTAL);
  assert.ok(BASELINE_LIMIT < BASELINE_TOTAL);
});

test('карточки с numbers: считаются и их не меньше трёхсот двадцати шести', () => {
  const cards = cardsWithNumbers();
  assert.equal(cards.total, 607);
  assert.ok(cards.filled >= 326, `карточек с numbers ${cards.filled}`);
});

test('у числа в карточке есть происхождение: taken, title или body', () => {
  const o = numbersByOrigin();
  assert.equal(o.unknown, 0, 'чисел без происхождения быть не должно');
  assert.ok(o.taken > 2000, `taken ${o.taken}`);
  assert.equal(o.title, 1);
  assert.equal(o.body, 3);
});

test('каждое послабление описано в docs/exemptions.md и итог сходится', () => {
  const doc = readFileSync(join(ROOT, 'docs', 'exemptions.md'), 'utf8');
  for (const { name } of EXEMPTIONS) assert.ok(doc.includes(`| ${name} |`), `нет строки: ${name}`);
  const r = exemptionReport();
  const total = doc.match(/^\| \*\*Итого\*\* \|.*\*\*(\d+)\*\* \| \*\*(\d+)\*\* \|$/m);
  assert.ok(total, 'в docs/exemptions.md нет строки «Итого»');
  assert.equal(Number(total[1]), r.total);
  assert.equal(Number(total[2]), r.body);
});

test('подписывать больше нечего: раздел «подписать» пуст', () => {
  const baseline = loadBaseline();
  const counts = bucketCounts(baseline);
  assert.equal(BASELINE_LIMIT, 0);
  assert.equal(counts.podpisat, 0);
  assert.ok(counts.card > 0, 'остаток долга — вопросы к карточкам');
});

test('новый блок вне baseline — свежее нарушение', () => {
  const baseline = loadBaseline();
  const entries = flattenBaseline(baseline).gipomaniya;
  const added = { line: 1, kind: 'p', numbers: ['91'], text: '91 % без карточки' };
  const { fresh } = compareToBaseline([added], entries);
  assert.equal(fresh.length, 1);
  assert.equal(fresh[0].text, '91 % без карточки');
});

test('сокращение baseline не падает и считается', () => {
  const baseline = loadBaseline();
  const entries = flattenBaseline(baseline).gipomaniya;
  const { fresh, resolved } = compareToBaseline([], entries);
  assert.deepEqual(fresh, []);
  assert.equal(resolved.length, entries.length);
});

test('каждый замер в bench привязан к тексту: text_sha256', () => {
  const dir = join(ROOT, 'bench');
  const bad = [];
  for (const f of readdirSync(dir).filter((x) => x.endsWith('.json'))) {
    const j = JSON.parse(readFileSync(join(dir, f), 'utf8'));
    if (!j.measured_at) continue;
    const hashes = j.text_sha256 ? [j.text_sha256] : (j.topics ?? []).map((t) => t.text_sha256);
    if (!hashes.length || hashes.some((h) => !/^[0-9a-f]{64}$/.test(h ?? ''))) bad.push(f);
  }
  assert.deepEqual(bad, [], `замеры без text_sha256: ${bad.join(', ')}`);
});
