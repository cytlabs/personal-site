import english from './locale-en.json' with { type: 'json' };

export function translate(value, doc = document) {
  if (doc.documentElement.lang !== 'en') return value;
  const key = value.trim();
  const counts = key.match(/^找到 (\d+) 篇文章（全部 (\d+) 篇）$/u);
  const excerpt = key.match(/^(.*?) \/ 摘读$/u);
  const translated = english[key] ?? (counts ? `${counts[1]} articles found (${counts[2]} total)`
    : excerpt ? `${excerpt[1]} / Excerpt` : key);
  return value.slice(0, value.indexOf(key)) + translated + value.slice(value.indexOf(key) + key.length);
}

export function translateElement(element) {
  const doc = element.ownerDocument;
  if (doc.documentElement.lang !== 'en') return;
  const walker = doc.createTreeWalker(element, 4);
  let node;
  while ((node = walker.nextNode())) node.textContent = translate(node.textContent, doc);
  for (const item of [element, ...element.querySelectorAll('*')]) {
    for (const attr of ['aria-label', 'title', 'alt']) if (item.hasAttribute(attr)) item.setAttribute(attr, translate(item.getAttribute(attr), doc));
  }
}

const switcher = typeof document !== 'undefined' && document.querySelector('[data-language-switch]');
if (switcher) {
  const preserveAnchor = () => { switcher.hash = location.hash; };
  preserveAnchor();
  addEventListener('hashchange', preserveAnchor);
}
