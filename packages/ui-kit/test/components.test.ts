import { raw } from 'hono/html';
import { describe, expect, it } from 'vitest';
import { Badge, Button, Field, Table, TrafficLight, checkHtml } from '../src/index.ts';

const render = (el: unknown) => String(el);
const page = (body: string) =>
  `<!doctype html><html lang="en"><head><title>t</title></head><body>${body}</body></html>`;

describe('components', () => {
  it('Button is a native button with a type and the variant class', () => {
    const html = render(Button({ variant: 'approve', name: 'verdict', value: 'approve', children: 'Approve' }));
    expect(html).toBe(
      '<button class="ui-button ui-button-approve" type="submit" name="verdict" value="approve">Approve</button>',
    );
  });

  it('TrafficLight prints the status word next to the dot', () => {
    const html = render(TrafficLight({ status: 'red' }));
    expect(html).toContain('data-light="red"');
    expect(html).toContain('<span class="dot" aria-hidden="true"></span>');
    expect(html).toContain('<span class="word">red</span>');
  });

  it('Badge, Table and Field render accessible markup', () => {
    const html = page(
      render(Badge({ tone: 'warn', children: 'pending' })) +
        render(Table({ caption: 'Rows', columns: ['A', 'B'], children: raw('<tr><td>1</td><td>2</td></tr>') })) +
        render(Field({ id: 'p', label: 'Price', name: 'price', value: '1 & 2', hint: 'Decimal point' })) +
        render(Field({ id: 'r', label: 'Reason', name: 'reason', multiline: true })),
    );
    expect(html).toContain('<caption>Rows</caption>');
    expect(html).toContain('<th scope="col">A</th>');
    expect(html).toContain('value="1 &amp; 2"');
    expect(html).toContain('aria-describedby="p-hint"');
    expect(checkHtml(html)).toEqual([]);
  });
});
