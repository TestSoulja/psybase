import test from 'node:test';
import assert from 'node:assert/strict';
import { buildChipLabels } from './chip-label.mjs';

test('подпись чипа — автор и год из слага', () => {
  const labels = buildChipLabels(['wang-2026-causal-interplay-depression-alcohol-adolescence']);
  assert.equal(labels.get('wang-2026-causal-interplay-depression-alcohol-adolescence'), 'wang-2026');
});

test('двойная фамилия сохраняется целиком', () => {
  const labels = buildChipLabels(['ramos-suarez-2026-prevalence']);
  assert.equal(labels.get('ramos-suarez-2026-prevalence'), 'ramos-suarez-2026');
});

test('одинаковые автор-год получают буквенный суффикс по сортировке слагов', () => {
  const ids = ['judd-2003-symptomatic-status-bipolar', 'judd-2003-eca-spectrum', 'judd-2003-prospective-investigation-natural'];
  const labels = buildChipLabels(ids);
  assert.equal(labels.get('judd-2003-eca-spectrum'), 'judd-2003a');
  assert.equal(labels.get('judd-2003-prospective-investigation-natural'), 'judd-2003b');
  assert.equal(labels.get('judd-2003-symptomatic-status-bipolar'), 'judd-2003c');
});

test('суффикс не зависит от порядка, в котором пришли слаги', () => {
  const ids = ['judd-2003-symptomatic-status-bipolar', 'judd-2003-eca-spectrum'];
  const forward = buildChipLabels(ids);
  const backward = buildChipLabels([...ids].reverse());
  assert.equal(forward.get('judd-2003-eca-spectrum'), backward.get('judd-2003-eca-spectrum'));
  assert.equal(forward.get('judd-2003-symptomatic-status-bipolar'), backward.get('judd-2003-symptomatic-status-bipolar'));
});

test('слаг без года остаётся полным: год не выдумывается', () => {
  const labels = buildChipLabels(['dailymed-clozapine-interactions', 'ema-selincro-epar']);
  assert.equal(labels.get('dailymed-clozapine-interactions'), undefined);
  assert.equal(labels.get('ema-selincro-epar'), undefined);
});

test('год в середине слага не путается с годом в конце', () => {
  const labels = buildChipLabels(['dailymed-acamprosate-alcohol-2026-09']);
  assert.equal(labels.get('dailymed-acamprosate-alcohol-2026-09'), 'dailymed-acamprosate-alcohol-2026');
});
