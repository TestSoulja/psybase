import test from 'node:test';
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseTermTable, glossaryEntry, checkGlossary, checkGlossaryFiles } from './glossary.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

const style = `## Термины: одна расшифровка на базу

| Термин | Короткая расшифровка в теме |
|---|---|
| OR | во сколько раз выше шанс события |
| aHR | во сколько раз быстрее событие после поправки |
`;

const glossary = `## Метрики

- **OR, отношение шансов** — во сколько раз шанс события больше.
- **aHR, AHR, скорректированное отношение интенсивностей** — HR после поправки.
`;

test('таблица терминов разбирается: термин и расшифровка', () => {
  const { found, terms } = parseTermTable(style);
  assert.equal(found, true);
  assert.deepEqual(
    terms.map((t) => t.term),
    ['OR', 'aHR'],
  );
});

test('статья глоссария находится по точному термину', () => {
  assert.equal(glossaryEntry(glossary, 'OR'), true);
  assert.equal(glossaryEntry(glossary, 'aHR'), true);
});

test('термин без статьи в глоссарии — ошибка', () => {
  const problems = checkGlossary({ style, glossary: '- **RR** — относительный риск.' });
  assert.deepEqual(problems, [
    'pages/kak-chitat/ru.md: нет статьи для термина «OR»',
    'pages/kak-chitat/ru.md: нет статьи для термина «aHR»',
  ]);
});

test('повтор термина в списке — ошибка', () => {
  const bad = style.replace('| aHR |', '| OR |');
  const problems = checkGlossary({ style: bad, glossary });
  assert.ok(problems.some((p) => p.includes('«OR» повторяется')));
});

test('живые файлы: список терминов и глоссарий сходятся', () => {
  assert.deepEqual(checkGlossaryFiles(ROOT), []);
});
