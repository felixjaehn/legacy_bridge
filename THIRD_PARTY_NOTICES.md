# Third-party notices

Legacy Bridge is licensed under Apache-2.0. Parts of it are derived from the third-party works listed here.

## Lucide icons

`packages/ui-kit/src/icons.tsx` contains SVG path data transcribed from [Lucide](https://lucide.dev). No Lucide
package is installed; the shapes are rendered as inline SVG by the ui-kit `Icon` component.

```
ISC License

Copyright (c) for portions of Lucide are held by Cole Bemis 2013-2022 as part of Feather (MIT). All other copyright
(c) for Lucide are held by Lucide Contributors 2022.

Permission to use, copy, modify, and/or distribute this software for any purpose with or without fee is hereby
granted, provided that the above copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES WITH REGARD TO THIS SOFTWARE INCLUDING ALL
IMPLIED WARRANTIES OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR ANY SPECIAL, DIRECT,
INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF
THIS SOFTWARE.
```

Portions derived from Feather:

```
The MIT License (MIT)

Copyright (c) 2013-2022 Cole Bemis

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit
persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## Homepage photos

The photos in `packages/web/assets/homepage/` (landing and sign-in pages) were generated with the image generation of
the OpenAI Codex CLI, a third-party tool, and then converted to optimised JPEGs (see
`packages/web/src/server/images.ts`). They contain no logos, text, product names or customer data; the person in `review-*.jpg` is generated and seen
from behind.

<!-- TODO(user): check the terms of use of the OpenAI image generation you used for these photos and add any required attribution here. -->

## Runtime dependencies

The following runtime libraries are used by Legacy Bridge. Full licence texts are in `node_modules/<package>/LICENSE`
after `pnpm install`.

| Package                        | Version range | Licence    |
| ------------------------------ | ------------- | ---------- |
| `@cedar-policy/cedar-wasm`     | ^4            | Apache-2.0 |
| `@modelcontextprotocol/server` | ^2            | MIT        |
| `@modelcontextprotocol/client` | ^2            | MIT        |
| `@hono/node-server`            | ^2            | MIT        |
| `hono`                         | ^4            | MIT        |
| `better-sqlite3`               | ^11           | MIT        |
| `fast-check`                   | ^4            | MIT        |
| `vitest`                       | ^5            | MIT        |
| `zod`                          | ^3            | MIT        |
| `tsx`                          | ^4            | MIT        |

Concept for `packages/pii-guard` inspired by
[watt-mind/pii-guard](https://github.com/watt-mind/pii-guard) (Apache-2.0). No code was copied.
