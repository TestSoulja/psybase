import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { findViolations, unbackedNumbers, EDITED } from './numguard.mjs';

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

test('живые отредактированные темы проходят стража', () => {
  assert.ok(EDITED.length > 0);
  for (const slug of EDITED) {
    const raw = readFileSync(join(ROOT, 'topics', slug, 'ru.md'), 'utf8');
    assert.deepEqual(findViolations(raw), [], slug);
  }
});
