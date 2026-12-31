(() => {
  'use strict';
  const byId = id => document.getElementById(id);
  const input = byId('query'), status = byId('status'), results = byId('results'), hint = byId('hint');
  const links = new Map(Array.from(document.querySelectorAll('a[data-key]'), a => [a.dataset.key, a]));
  const norm = s => s.toLowerCase().replaceAll('ё', 'е').trim().replace(/\s+/g, ' ');
  const sets = {}, pending = {}, errors = new Set();
  const names = { sections: 'Разделы тем', cards: 'Карточки источников' };
  let extended = false;

  function element(tag, text) {
    const node = document.createElement(tag);
    node.textContent = text;
    return node;
  }

  function button(text, action) {
    const node = element('button', text);
    node.onclick = action;
    return node;
  }

  function link(text, url) {
    const node = element('a', text);
    node.href = url;
    return node;
  }

  function prepare(data, key) {
    const string = s => typeof s === 'string' && s.trim();
    if (data.version !== 1 || !Array.isArray(data[key]) || !data[key].length) throw Error();
    const sections = key === 'sections';
    if (sections && (!Array.isArray(data.aliases) ||
      !data.aliases.every(a => Array.isArray(a) && a.length === 3 && a.every(string)))) throw Error();
    const rows = data[key].map(row => {
      if (!Array.isArray(row) || row.length !== 5 || !string(row[0]) || !/^[a-z0-9-]+$/.test(row[0])) throw Error();
      if (sections) {
        if (!Number.isInteger(row[1]) || row[1] < 0 || !row.slice(2).every(string)) throw Error();
        return { row, fields: row.slice(2).map(norm) };
      }
      const [, title, taken, pmid, doi] = row;
      if (!string(title) || !string(taken) || !row.slice(3).every(s => s === null || string(s))) throw Error();
      return { row, fields: [title, taken, pmid || '', doi || ''].map(norm) };
    });
    return { rows, aliases: data.aliases };
  }

  function load(key) {
    if (sets[key] || pending[key] || errors.has(key)) return;
    const file = key === 'sections' ? 'search-index.json' : 'search-cards.json';
    pending[key] = fetch(file, { cache: 'no-cache' })
      .then(r => { if (!r.ok) throw Error(); return r.json(); })
      .then(data => { sets[key] = prepare(data, key); })
      .catch(() => errors.add(key))
      .finally(() => { delete pending[key]; render(); });
  }

  function rank(fields, q, cards) {
    if (cards && ((fields[2] && fields[2] === q.replace(/^pmid\s*:?\s*/, '')) || fields[3] === q)) return 1;
    if (fields[0] === q || (!cards && fields[1] === q)) return 2;
    if (fields[0].includes(q) || (!cards && fields[1].includes(q))) return 3;
    return fields.some(s => s.includes(q)) ? 4 : 0;
  }

  function excerpt(text, q) {
    const s = text.trim().replace(/\s+/g, ' ');
    const pos = norm(s).indexOf(q);
    let start = Math.max(0, pos - 75);
    let end = Math.min(s.length, Math.max(start + 180, pos + q.length));
    while (start && s[start - 1] !== ' ') start--;
    while (end < s.length && s[end] !== ' ') end++;
    return (start ? '… ' : '') + s.slice(start, end) + (end < s.length ? ' …' : '');
  }

  function item(row, q, cards) {
    const article = document.createElement('article');
    const h = document.createElement('h3');
    if (cards) {
      const [id, title, text, pmid, doi] = row;
      h.append(link(title, `/psybase/ru/istochniki/${id}/`));
      article.append(h);
      const ids = [pmid && `PMID ${pmid}`, doi && `DOI ${doi}`].filter(Boolean);
      if (ids.length) article.append(element('p', ids.join(' · ')));
      article.append(element('p', excerpt(text, q)));
    } else {
      const [slug, n, title, heading, body] = row;
      const base = `/psybase/ru/${slug}/`, a = links.get(`${slug}:${n}`);
      const url = a?.getAttribute('href');
      h.append(link(title, base));
      article.append(h);
      if (a?.textContent === heading && (url === base + '#not-found' || url === base + '#s-' + (n + 1))) {
        article.append(link(heading, url));
        if (url.endsWith('#not-found')) article.append(' · Ограничения данных');
      } else article.append('Раздел изменился. Обновите страницу.');
      article.append(element('p', excerpt(body, q)));
    }
    return article;
  }

  function group(label, matches, q, cards) {
    if (!matches.length) return;
    const section = document.createElement('section');
    section.append(element('h2', `${label} (${matches.length})`));
    let offset = 0;
    const more = button('Показать ещё', () => page(true));
    function page(focus) {
      const slice = matches.slice(offset, offset + 10);
      const nodes = slice.map(m => item(m.row, q, cards));
      offset += nodes.length;
      more.remove();
      section.append(...nodes);
      if (offset < matches.length) section.append(more);
      if (focus) nodes[0].querySelector('a').focus();
    }
    page(false);
    results.append(section);
  }

  function render() {
    const query = norm(input.value);
    results.replaceChildren();
    hint.replaceChildren();
    status.textContent = '';
    if (!query) return;
    load('sections');
    load('cards');
    const alias = sets.sections?.aliases.find(a => norm(a[0]) === query);
    if (alias) {
      const toggle = button(extended ? 'Убрать подсказку' : `Искать также: ${alias[1]}`, () => {
        extended = !extended;
        render();
        hint.firstChild.focus();
      });
      hint.append(toggle, element('p', 'Это подсказка для поиска. Она не определяет диагноз.'));
    }
    let total = 0;
    const messages = [];
    for (const key of Object.keys(names)) {
      const name = names[key], cards = key === 'cards';
      if (errors.has(key)) {
        messages.push(`${name}: не удалось загрузить.`);
        results.append(button(`Повторить: ${name}`, () => { errors.delete(key); render(); input.focus(); }));
        continue;
      }
      if (!sets[key]) { messages.push(`${name}: загрузка…`); continue; }
      const exact = [], extra = [];
      const term = extended && alias && norm(alias[2]);
      for (const { row, fields } of sets[key].rows) {
        const score = rank(fields, query, cards);
        if (score) exact.push({ row, score });
        else if (term && rank(fields, term, cards)) extra.push({ row });
      }
      total += exact.length + extra.length;
      messages.push(`${name}: ${exact.length}` + (extra.length ? `, по подсказке: ${extra.length}` : ''));
      group(name, exact.sort((a,b) => a.score - b.score), query, cards);
      if (extra.length) group(`${name} · ${alias[1]}`, extra, term, cards);
    }
    status.textContent = !total && sets.cards && sets.sections
      ? 'Ничего не найдено. Уточните слово или название препарата.' : messages.join(' · ');
  }

  input.onfocus = () => load('sections');
  input.oninput = e => { if (!e.isComposing) { extended = false; render(); } };
  input.onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) render(); };
  byId('go').onclick = render;
  byId('clear').onclick = () => { input.value = ''; extended = false; render(); input.focus(); };
  byId('controls').hidden = false;
  if (input.value) render();
})();
