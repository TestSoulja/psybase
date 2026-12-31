export const BRAND = 'PsyChecker';
export const TAGLINE = {
  ru: 'База доказательных знаний о психическом здоровье',
  en: 'An evidence-based mental health knowledge base',
};
export const VIEWPORT = '<meta name="viewport" content="width=device-width,initial-scale=1">';

export function withContents(html) {
  const links = [...html.matchAll(/<h2 id="([^"]+)">([\s\S]*?)<\/h2>/g)]
    .map(([, id, title]) => `<a href="#${id}">${title.replace(/<[^>]+>/g, '')}</a>`).join('');
  if (!links) throw new Error('Нет разделов для оглавления');
  return html.replace('<main>', () => `<div class="layout"><aside class="toc"><p class="eyebrow">В этой теме</p>${links}</aside><details class="compact toc"><summary>В этой теме</summary>${links}</details><main>`)
    .replace('</main>', '</main></div>');
}

export function masthead(base, lang, nav, home = false) {
  const wordmark = home ? `<h1>${BRAND}</h1>` : `<a href="${base}${lang}/">${BRAND}</a>`;
  return `<a class="skip" href="#content">${lang === 'ru' ? 'К содержанию' : 'Skip to content'}</a>
<div class="bar"><div class="brand">${wordmark}<span>${TAGLINE[lang]}</span></div><nav class="langs">${nav}</nav></div>`;
}

export function footer(base, lang, card = false) {
  const ru = lang === 'ru';
  const sources = card ? `<a href="${base}ru/istochniki/">Все источники</a> · ` : '';
  return `<footer><p>${sources}<a href="${base}${lang}/">${ru ? 'Все темы' : 'All topics'}</a> · <a href="${base}ru/kak-my-rabotaem/" lang="ru">Как мы работаем</a> · <a href="${base}">${BRAND}</a> · <a href="https://github.com/TestSoulja/psybase" target="_blank" rel="noopener">${ru ? 'Исходники и техническая часть — GitHub' : 'Source code and technical details — GitHub'}</a></p></footer>`;
}
