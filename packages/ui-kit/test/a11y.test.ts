import { describe, expect, it } from 'vitest';
import { checkHtml, focusOrder, parseHtml, textContent } from '../src/index.ts';

const page = (body: string, head = '<title>Test page</title>') =>
  `<!doctype html><html lang="en"><head><meta charset="utf-8" />${head}</head><body>${body}</body></html>`;

const rules = (html: string) => checkHtml(html).map((f) => f.rule);

describe('static a11y checker', () => {
  it('accepts a clean page', () => {
    expect(
      checkHtml(
        page(
          '<main><h1>Hi</h1><label for="a">Name</label><input id="a" type="text" name="a" />' +
            '<button type="submit">Save</button><a href="/x">Go</a><img src="/i.png" alt="" />' +
            '<table><thead><tr><th scope="col">A</th></tr></thead><tbody><tr><td>1</td></tr></tbody></table>' +
            '<ul><li>one</li></ul><input type="hidden" name="csrf" value="x" /></main>',
        ),
      ),
    ).toEqual([]);
  });

  it.each([
    ['html-has-lang', '<!doctype html><html><head><title>t</title></head><body></body></html>'],
    ['html-lang-valid', '<html lang="english!"><head><title>t</title></head></html>'],
    ['document-title', page('', '<title> </title>')],
    ['label', page('<input type="text" name="x" />')],
    ['select-name', page('<select name="x"><option>a</option></select>')],
    ['button-name', page('<button type="submit"><span aria-hidden="true"></span></button>')],
    ['link-name', page('<a href="/x"></a>')],
    ['image-alt', page('<img src="/x.png" />')],
    ['duplicate-id', page('<p id="a">1</p><p id="a">2</p>')],
    ['aria-valid-attr', page('<p aria-lable="x">1</p>')],
    ['aria-valid-attr-value', page('<p aria-hidden="yes">1</p>')],
    ['aria-valid-attr-value', page('<input type="text" aria-labelledby="nope" />')],
    ['aria-roles', page('<div role="buton">x</div>')],
    ['td-has-header', page('<table><tr><td>1</td></tr></table>')],
    ['tabindex', page('<a href="/x" tabindex="3">x</a>')],
    ['list', page('<ul><div>x</div></ul>')],
    [
      'meta-viewport',
      page('', '<title>t</title><meta name="viewport" content="width=device-width, user-scalable=no" />'),
    ],
  ])('reports %s', (rule, html) => {
    expect(rules(html)).toContain(rule);
  });

  it('accepts implicit labels, aria-label and aria-labelledby', () => {
    expect(
      checkHtml(
        page(
          '<label>Name <input type="text" /></label><input type="text" aria-label="Search" />' +
            '<h2 id="h">Reason</h2><textarea aria-labelledby="h"></textarea>',
        ),
      ),
    ).toEqual([]);
  });

  it('ignores hidden controls', () => {
    expect(
      checkHtml(page('<div hidden><input type="text" /></div><button hidden disabled type="submit"></button>')),
    ).toEqual([]);
  });

  it('parses entities and raw text elements', () => {
    const root = parseHtml('<p>a &amp; b &lt;c&gt; &#39;d&#39;</p><script>if (a < b) {}</script>');
    expect(textContent(root)).toBe("a & b <c> 'd'");
  });

  it('lists focusable elements in DOM order and skips hidden or disabled ones', () => {
    const order = focusOrder(
      page(
        '<a href="/a">A</a><input type="hidden" name="h" /><button disabled>X</button>' +
          '<label for="r">Reason</label><textarea id="r"></textarea><button type="submit">Go</button>',
      ),
    );
    expect(order.map((f) => `${f.tag}:${f.name}`)).toEqual(['a:A', 'textarea:Reason', 'button:Go']);
  });
});
