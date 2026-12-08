const ALLOWED_TAGS = new Set([
  'p',
  'br',
  'strong',
  'b',
  'em',
  'i',
  'u',
  's',
  'sup',
  'sub',
  'ul',
  'ol',
  'li',
  'table',
  'thead',
  'tbody',
  'tfoot',
  'tr',
  'th',
  'td',
  'blockquote',
  'h1',
  'h2',
  'h3',
  'h4',
  'span',
  'div',
  'img',
]);

const DROP_ENTIRELY_TAGS = new Set([
  'script',
  'style',
  'iframe',
  'object',
  'embed',
  'svg',
  'math',
  'noscript',
]);

const SAFE_DATA_IMAGE_RE =
  /^data:image\/(png|jpeg|jpg|gif|webp);base64,[A-Za-z0-9+/=]+$/i;

function sanitizeElement(node: Node, outDoc: Document): Node | null {
  if (node.nodeType === Node.TEXT_NODE) {
    return outDoc.createTextNode(node.textContent || '');
  }

  if (node.nodeType !== Node.ELEMENT_NODE) {
    return null;
  }

  const el = node as HTMLElement;
  const tag = el.tagName.toLowerCase();

  if (DROP_ENTIRELY_TAGS.has(tag)) {
    return null;
  }

  if (tag === 'img') {
    const src = (el.getAttribute('src') || '').trim();
    if (!SAFE_DATA_IMAGE_RE.test(src)) {
      return null;
    }
    const safeImg = outDoc.createElement('img');
    safeImg.setAttribute('src', src);
    const alt = (el.getAttribute('alt') || 'Gambar soal').trim().slice(0, 200);
    safeImg.setAttribute('alt', alt || 'Gambar soal');
    return safeImg;
  }

  // Unwrap disallowed container tags (like <a> or <font>) while keeping safe children
  if (!ALLOWED_TAGS.has(tag)) {
    const frag = outDoc.createDocumentFragment();
    for (const child of Array.from(el.childNodes)) {
      const safeChild = sanitizeElement(child, outDoc);
      if (safeChild) frag.appendChild(safeChild);
    }
    return frag;
  }

  const safeEl = outDoc.createElement(tag);

  if (tag === 'td' || tag === 'th') {
    const colspan = Number.parseInt(el.getAttribute('colspan') || '', 10);
    if (Number.isFinite(colspan) && colspan > 1 && colspan <= 20) {
      safeEl.setAttribute('colspan', String(colspan));
    }
    const rowspan = Number.parseInt(el.getAttribute('rowspan') || '', 10);
    if (Number.isFinite(rowspan) && rowspan > 1 && rowspan <= 20) {
      safeEl.setAttribute('rowspan', String(rowspan));
    }
  }

  for (const child of Array.from(el.childNodes)) {
    const safeChild = sanitizeElement(child, outDoc);
    if (safeChild) safeEl.appendChild(safeChild);
  }

  // Drop empty non-void elements that contain no text or media
  if (
    tag !== 'br' &&
    tag !== 'td' &&
    tag !== 'th' &&
    !safeEl.textContent?.trim() &&
    !safeEl.querySelector('img, br, table')
  ) {
    return null;
  }

  return safeEl;
}

export function sanitizeHtmlFragment(rawHtml: string): string {
  if (!rawHtml.trim() || typeof DOMParser === 'undefined') {
    return '';
  }
  const parser = new DOMParser();
  const parsed = parser.parseFromString(rawHtml, 'text/html');
  const container = parsed.createElement('div');

  for (const child of Array.from(parsed.body.childNodes)) {
    const safeNode = sanitizeElement(child, parsed);
    if (safeNode) container.appendChild(safeNode);
  }

  return container.innerHTML.trim();
}

export function hasRichFormatting(html?: string): boolean {
  if (!html) return false;
  return /<(table|img|strong|b|em|i|u|s|sup|sub|ul|ol|p|br|h[1-4])\b/i.test(
    html
  );
}
