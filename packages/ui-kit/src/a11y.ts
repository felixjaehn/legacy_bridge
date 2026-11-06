/**
 * Static accessibility checker for server-rendered HTML. It covers the axe-core rules that can be decided without a
 * browser (Playwright + axe are not available offline; the real axe specs live in packages/web/e2e).
 * Rule ids follow axe-core so findings can be compared.
 */

export interface HtmlNode {
  tag: string;
  attrs: Record<string, string>;
  children: Array<HtmlNode | string>;
  parent?: HtmlNode;
}

const VOID = new Set([
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'link',
  'meta',
  'source',
  'track',
  'wbr',
]);
const RAW_TEXT = new Set(['script', 'style']);

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
export const decodeEntities = (s: string) =>
  s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === '#') {
      const code = e[1] === 'x' || e[1] === 'X' ? Number.parseInt(e.slice(2), 16) : Number(e.slice(1));
      return Number.isFinite(code) ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });

const ATTR_RE = /([^\s"'=<>`/]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

function parseAttrs(src: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of src.matchAll(ATTR_RE)) {
    const name = m[1]!.toLowerCase();
    if (!(name in out)) out[name] = decodeEntities(m[2] ?? m[3] ?? m[4] ?? '');
  }
  return out;
}

/** Small tolerant HTML parser (enough for our own server-rendered markup). */
export function parseHtml(html: string): HtmlNode {
  const root: HtmlNode = { tag: '#root', attrs: {}, children: [] };
  let cur = root;
  const re =
    /<!--[\s\S]*?-->|<!doctype[^>]*>|<\/([a-zA-Z][\w-]*)\s*>|<([a-zA-Z][\w-]*)((?:[^>"']|"[^"]*"|'[^']*')*)>/gi;
  let last = 0;
  let m: RegExpExecArray | null;
  const text = (s: string) => {
    if (s) cur.children.push(decodeEntities(s));
  };
  while ((m = re.exec(html))) {
    text(html.slice(last, m.index));
    last = re.lastIndex;
    if (m[1]) {
      const tag = m[1].toLowerCase();
      let n: HtmlNode | undefined = cur;
      while (n && n.tag !== tag) n = n.parent;
      if (n?.parent) cur = n.parent;
    } else if (m[2]) {
      const tag = m[2].toLowerCase();
      const rawAttrs = (m[3] ?? '').replace(/\/\s*$/, '');
      const node: HtmlNode = { tag, attrs: parseAttrs(rawAttrs), children: [], parent: cur };
      cur.children.push(node);
      if (RAW_TEXT.has(tag)) {
        const end = html.toLowerCase().indexOf(`</${tag}`, last);
        const stop = end < 0 ? html.length : end;
        node.children.push(html.slice(last, stop));
        const close = html.indexOf('>', stop);
        re.lastIndex = last = close < 0 ? html.length : close + 1;
      } else if (!VOID.has(tag) && !/\/\s*$/.test(m[3] ?? '')) {
        cur = node;
      }
    }
  }
  text(html.slice(last));
  return root;
}

export function walk(n: HtmlNode, fn: (el: HtmlNode) => void): void {
  for (const c of n.children) {
    if (typeof c !== 'string') {
      fn(c);
      walk(c, fn);
    }
  }
}

export function all(n: HtmlNode, pred: (el: HtmlNode) => boolean = () => true): HtmlNode[] {
  const out: HtmlNode[] = [];
  walk(n, (el) => {
    if (pred(el)) out.push(el);
  });
  return out;
}

export function textContent(n: HtmlNode): string {
  return n.children
    .map((c) => (typeof c === 'string' ? c : RAW_TEXT.has(c.tag) ? '' : textContent(c)))
    .join('')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Hidden from assistive technology (hidden attribute, aria-hidden, type=hidden) itself or through an ancestor. */
export function isHidden(n: HtmlNode): boolean {
  for (let x: HtmlNode | undefined = n; x && x.tag !== '#root'; x = x.parent) {
    if ('hidden' in x.attrs || x.attrs['aria-hidden'] === 'true') return true;
    if (x.tag === 'input' && x.attrs.type === 'hidden') return true;
  }
  return false;
}

export type Impact = 'critical' | 'serious';

export interface A11yFinding {
  rule: string;
  impact: Impact;
  message: string;
  element: string;
}

const describe = (n: HtmlNode) =>
  `<${n.tag}${Object.entries(n.attrs)
    .slice(0, 4)
    .map(([k, v]) => ` ${k}="${v.slice(0, 40)}"`)
    .join('')}>`;

const ARIA_ATTRS = new Set([
  'aria-activedescendant',
  'aria-atomic',
  'aria-autocomplete',
  'aria-busy',
  'aria-checked',
  'aria-colcount',
  'aria-colindex',
  'aria-colspan',
  'aria-controls',
  'aria-current',
  'aria-describedby',
  'aria-description',
  'aria-details',
  'aria-disabled',
  'aria-errormessage',
  'aria-expanded',
  'aria-flowto',
  'aria-haspopup',
  'aria-hidden',
  'aria-invalid',
  'aria-keyshortcuts',
  'aria-label',
  'aria-labelledby',
  'aria-level',
  'aria-live',
  'aria-modal',
  'aria-multiline',
  'aria-multiselectable',
  'aria-orientation',
  'aria-owns',
  'aria-placeholder',
  'aria-posinset',
  'aria-pressed',
  'aria-readonly',
  'aria-relevant',
  'aria-required',
  'aria-roledescription',
  'aria-rowcount',
  'aria-rowindex',
  'aria-rowspan',
  'aria-selected',
  'aria-setsize',
  'aria-sort',
  'aria-valuemax',
  'aria-valuemin',
  'aria-valuenow',
  'aria-valuetext',
]);
const BOOLEAN_ARIA = new Set([
  'aria-atomic',
  'aria-busy',
  'aria-disabled',
  'aria-hidden',
  'aria-modal',
  'aria-multiline',
  'aria-multiselectable',
  'aria-readonly',
  'aria-required',
]);
const IDREF_ARIA = new Set([
  'aria-labelledby',
  'aria-describedby',
  'aria-controls',
  'aria-owns',
  'aria-flowto',
  'aria-activedescendant',
  'aria-errormessage',
  'aria-details',
]);
const ARIA_ENUMS: Record<string, string[]> = {
  'aria-live': ['off', 'polite', 'assertive'],
  'aria-current': ['page', 'step', 'location', 'date', 'time', 'true', 'false'],
  'aria-invalid': ['grammar', 'false', 'spelling', 'true'],
  'aria-sort': ['ascending', 'descending', 'none', 'other'],
};
const ROLES = new Set(
  (
    'alert alertdialog application article banner blockquote button caption cell checkbox code columnheader combobox ' +
    'complementary contentinfo definition deletion dialog directory document emphasis feed figure form generic grid ' +
    'gridcell group heading img insertion link list listbox listitem log main marquee math menu menubar menuitem ' +
    'menuitemcheckbox menuitemradio meter navigation none note option paragraph presentation progressbar radio ' +
    'radiogroup region row rowgroup rowheader scrollbar search searchbox separator slider spinbutton status strong ' +
    'subscript superscript switch tab table tablist tabpanel term textbox time timer toolbar tooltip tree treegrid treeitem'
  ).split(' '),
);
const LANG_RE = /^[a-z]{2,3}(-[a-z0-9]{2,8})*$/i;
const LABELLABLE = new Set(['input', 'select', 'textarea']);
const NO_LABEL_INPUT_TYPES = new Set(['hidden', 'submit', 'button', 'reset', 'image']);

/** Accessible name from aria-labelledby, aria-label, text content or title (simplified accname). */
export function accessibleName(n: HtmlNode, byId: Map<string, HtmlNode>): string {
  const ref = n.attrs['aria-labelledby'];
  if (ref) {
    const t = ref
      .split(/\s+/)
      .map((id) => byId.get(id))
      .filter((x): x is HtmlNode => !!x)
      .map(textContent)
      .join(' ')
      .trim();
    if (t) return t;
  }
  const label = n.attrs['aria-label']?.trim();
  if (label) return label;
  if (n.tag === 'input' && ['submit', 'button', 'reset'].includes(n.attrs.type ?? '')) return n.attrs.value ?? '';
  if (n.tag === 'img') return n.attrs.alt ?? '';
  const t = textContent(n);
  return t || (n.attrs.title ?? '').trim();
}

/** Runs all static rules. An empty array means no finding. */
export function checkHtml(html: string): A11yFinding[] {
  const root = parseHtml(html);
  const out: A11yFinding[] = [];
  const add = (rule: string, impact: Impact, n: HtmlNode | undefined, message: string) =>
    out.push({ rule, impact, message, element: n ? describe(n) : '(document)' });
  const els = all(root);
  const byId = new Map<string, HtmlNode>();
  const seen = new Set<string>();
  for (const el of els) {
    const id = el.attrs.id;
    if (id === undefined) continue;
    if (seen.has(id)) add('duplicate-id', 'serious', el, `The id "${id}" is used more than once.`);
    seen.add(id);
    if (!byId.has(id)) byId.set(id, el);
  }

  const html_ = els.find((e) => e.tag === 'html');
  const lang = html_?.attrs.lang?.trim();
  if (!lang) add('html-has-lang', 'serious', html_, 'The <html> element needs a lang attribute, e.g. lang="en".');
  else if (!LANG_RE.test(lang)) add('html-lang-valid', 'serious', html_, `lang="${lang}" is not a valid language tag.`);

  const title = els.find((e) => e.tag === 'title');
  if (!title || !textContent(title)) add('document-title', 'serious', title, 'The page needs a non-empty <title>.');

  for (const el of els) {
    const hidden = isHidden(el);

    // Form labels
    if (LABELLABLE.has(el.tag) && !hidden && !NO_LABEL_INPUT_TYPES.has(el.attrs.type ?? 'text')) {
      const id = el.attrs.id;
      const explicit =
        id !== undefined &&
        els.some((l) => l.tag === 'label' && l.attrs.for === id && (textContent(l) || l.attrs['aria-label']));
      let implicit = false;
      for (let p = el.parent; p; p = p.parent) if (p.tag === 'label' && textContent(p)) implicit = true;
      const aria = accessibleName({ ...el, children: [] }, byId);
      if (!explicit && !implicit && !aria)
        add(
          el.tag === 'select' ? 'select-name' : 'label',
          'critical',
          el,
          'This form control has no label. Add <label for="id">, aria-label or aria-labelledby.',
        );
    }

    // Buttons and links
    const isButton =
      el.tag === 'button' || (el.tag === 'input' && ['submit', 'button', 'reset'].includes(el.attrs.type ?? ''));
    if (isButton && !hidden && !accessibleName(el, byId))
      add('button-name', 'critical', el, 'This button has no accessible name. Give it text or aria-label.');
    if (el.tag === 'a' && 'href' in el.attrs && !hidden && !accessibleName(el, byId))
      add('link-name', 'serious', el, 'This link has no accessible name. Give it text or aria-label.');

    // Images
    if (el.tag === 'img' && !('alt' in el.attrs) && el.attrs.role !== 'presentation' && el.attrs.role !== 'none')
      add('image-alt', 'critical', el, 'Images need an alt attribute (alt="" for decorative images).');
    if (el.attrs.role === 'img' && !hidden && !accessibleName(el, byId))
      add('role-img-alt', 'serious', el, 'Elements with role="img" need aria-label.');

    // Tabindex
    const tab = el.attrs.tabindex;
    if (tab !== undefined && Number(tab) > 0)
      add('tabindex', 'serious', el, `tabindex="${tab}" breaks the natural tab order. Use 0 or -1.`);

    // ARIA
    for (const [k, v] of Object.entries(el.attrs)) {
      if (!k.startsWith('aria-')) continue;
      if (!ARIA_ATTRS.has(k)) {
        add('aria-valid-attr', 'critical', el, `${k} is not a valid ARIA attribute.`);
        continue;
      }
      if (BOOLEAN_ARIA.has(k) && v !== 'true' && v !== 'false')
        add('aria-valid-attr-value', 'critical', el, `${k} must be "true" or "false".`);
      if (ARIA_ENUMS[k] && !ARIA_ENUMS[k]!.includes(v))
        add('aria-valid-attr-value', 'critical', el, `${k}="${v}" is not an allowed value.`);
      if (IDREF_ARIA.has(k)) {
        const missing = v.split(/\s+/).filter((id) => id && !byId.has(id));
        if (!v.trim() || missing.length)
          add(
            'aria-valid-attr-value',
            'critical',
            el,
            `${k} points to missing id(s): ${missing.join(', ') || '(empty)'}.`,
          );
      }
    }
    const role = el.attrs.role;
    if (role !== undefined && !role.split(/\s+/).some((r) => ROLES.has(r)))
      add('aria-roles', 'critical', el, `role="${role}" is not a valid ARIA role.`);

    // Tables
    if (el.tag === 'table' && el.attrs.role !== 'presentation') {
      const cells = all(el, (x) => x.tag === 'td');
      const headers = all(el, (x) => x.tag === 'th');
      if (cells.length && !headers.length)
        add('td-has-header', 'critical', el, 'Data tables need header cells (<th scope="col">).');
      for (const th of headers)
        if (!textContent(th) && !th.attrs['aria-label'])
          add('empty-table-header', 'serious', th, 'Table header cells need text.');
    }

    // Lists
    if ((el.tag === 'ul' || el.tag === 'ol') && !el.attrs.role) {
      const bad = el.children.find(
        (c) =>
          (typeof c === 'string' && c.trim()) ||
          (typeof c !== 'string' && !['li', 'script', 'template'].includes(c.tag)),
      );
      if (bad) add('list', 'serious', el, 'Lists may only contain <li> elements directly.');
    }

    // Zoom
    if (el.tag === 'meta' && el.attrs.name === 'viewport') {
      const c = el.attrs.content ?? '';
      const max = /maximum-scale\s*=\s*([\d.]+)/.exec(c);
      if (/user-scalable\s*=\s*(no|0)/.test(c) || (max && Number(max[1]) < 2))
        add('meta-viewport', 'critical', el, 'Do not disable zooming in the viewport meta tag.');
    }
  }
  return out;
}

export interface Focusable {
  tag: string;
  name: string;
  type?: string;
  tabindex?: number;
}

/** Keyboard-reachable elements in tab order (DOM order, as no positive tabindex is allowed). */
export function focusOrder(html: string): Focusable[] {
  const root = parseHtml(html);
  const byId = new Map(all(root, (e) => e.attrs.id !== undefined).map((e) => [e.attrs.id!, e] as const));
  return all(root, (el) => {
    if (isHidden(el) || 'disabled' in el.attrs) return false;
    if (el.attrs.tabindex !== undefined && Number(el.attrs.tabindex) < 0) return false;
    if (el.tag === 'a') return 'href' in el.attrs;
    return ['button', 'input', 'select', 'textarea', 'summary'].includes(el.tag) || el.attrs.tabindex !== undefined;
  }).map((el) => {
    let name = accessibleName(el, byId);
    if (!name && el.attrs.id)
      name = all(root, (l) => l.tag === 'label' && l.attrs.for === el.attrs.id).map(textContent)[0] ?? '';
    return {
      tag: el.tag,
      name,
      ...(el.attrs.type ? { type: el.attrs.type } : {}),
      ...(el.attrs.tabindex !== undefined ? { tabindex: Number(el.attrs.tabindex) } : {}),
    };
  });
}
