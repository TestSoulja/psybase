/**
 * Короткая подпись чипа-ссылки: «автор-год» из слага карточки.
 *
 * Решение владельца 28.11.2026 (п. 2.6 задания): вместо полного технического
 * слага в тексте — компактная библиографическая подпись (`wang-2026`), полный
 * слаг остаётся в `title` и на странице карточки. Ссылка и проверяемость не
 * меняются: чип по-прежнему ведёт на карточку источника.
 *
 * Одинаковые «автор-год» (16 групп в корпусе на 28.11.2026) получают буквенный
 * суффикс в порядке сортировки слагов: `judd-2003a`, `judd-2003b`. Суффикс
 * считается по всему корпусу, а не по странице, поэтому один и тот же источник
 * подписан одинаково везде.
 *
 * Слаги без года (`dailymed-clozapine-interactions`) остаются как есть: год
 * у них не выдумывается.
 */

const YEAR = /^(.+?)-(\d{4})(?:-|$)/;

export function buildChipLabels(ids) {
  const groups = new Map();
  for (const id of ids) {
    const m = YEAR.exec(id);
    if (!m) continue;
    const key = `${m[1]}-${m[2]}`;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(id);
  }
  const labels = new Map();
  for (const [key, members] of groups) {
    if (members.length === 1) {
      labels.set(members[0], key);
      continue;
    }
    members
      .slice()
      .sort()
      .forEach((id, i) => labels.set(id, `${key}${String.fromCharCode(97 + i)}`));
  }
  return labels;
}
