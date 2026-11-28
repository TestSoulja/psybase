import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findViolations, unbackedNumbers, allTopics, compareToBaseline, loadBaseline, flattenBaseline, bucketCounts, BASELINE_LIMIT, BASELINE_TOTAL } from './numguard.mjs';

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

test('коды, 112 и HTTP-коды не считаются числом утверждения', () => {
  assert.deepEqual(unbackedNumbers('МКБ-11, DSM-5, 6C40.1, QE10, 112, 403, 18+'), []);
  assert.deepEqual(unbackedNumbers('смертность 12,8%'), ['12,8']);
});

test('раздел «Не нашёл» не проверяется', () => {
  const v = findViolations(topic);
  assert.ok(!v.some((x) => x.text.includes('результат поиска')));
});

test('живые темы проходят стража: новых нарушений нет', () => {
  const baseline = loadBaseline();
  const topics = allTopics();
  assert.ok(topics.length >= 11);
  const byTopic = flattenBaseline(baseline);
  const counts = bucketCounts(baseline);
  for (const [slug, entries] of Object.entries(byTopic)) {
    const raw = readFileSync(join(ROOT, 'topics', slug, 'ru.md'), 'utf8');
    const { fresh } = compareToBaseline(findViolations(raw), entries);
    assert.deepEqual(fresh, [], slug);
  }
  assert.equal(baseline.limit, BASELINE_LIMIT);
  assert.equal(counts.podpisat, BASELINE_LIMIT);
  assert.equal(counts.podpisat + counts.card + counts.not_number, BASELINE_TOTAL);
});

test('лимит долга — только раздел «подписать»', () => {
  const baseline = loadBaseline();
  const counts = bucketCounts(baseline);
  assert.ok(counts.card > 0, 'в каталоге должен быть раздел «не подтверждено карточкой»');
  assert.ok(counts.not_number > 0, 'в каталоге должен быть раздел «не число»');
  assert.equal(baseline.limit, counts.podpisat);
  assert.equal(baseline.total, BASELINE_TOTAL);
  assert.ok(BASELINE_LIMIT < BASELINE_TOTAL);
});

test('запись из «не число» гасит нарушение так же, как из «подписать»', () => {
  const baseline = loadBaseline();
  const entries = flattenBaseline(baseline).bipolar;
  const entry = entries.find((e) => e.bucket === 'not_number');
  assert.ok(entry, 'у bipolar должна быть запись «не число»');
  const raw = readFileSync(join(ROOT, 'topics', 'bipolar', 'ru.md'), 'utf8');
  const violation = findViolations(raw).find((v) => v.text === entry.text);
  assert.ok(violation, 'блок из baseline должен всё ещё нарушать');
  const { known, fresh } = compareToBaseline([violation], [entry]);
  assert.equal(known.length, 1);
  assert.deepEqual(fresh, []);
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

