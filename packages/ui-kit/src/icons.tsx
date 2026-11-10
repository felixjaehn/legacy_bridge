/** @jsxImportSource hono/jsx */
/**
 * Inline SVG icons. The path data is transcribed from Lucide (https://lucide.dev, ISC license, see
 * THIRD_PARTY_NOTICES.md at the repository root). Icons are decorative: they are hidden from assistive technology
 * and every icon sits next to a visible word or an aria-label on its control. No icon font, no image request, so the
 * strict CSP (img-src 'self', no inline styles) is untouched.
 */

/** A shape: a path `d` string, or a circle/rect/ellipse with its geometry. */
type Shape =
  | string
  | readonly ['circle', cx: number, cy: number, r: number]
  | readonly ['rect', x: number, y: number, width: number, height: number, rx: number]
  | readonly ['ellipse', cx: number, cy: number, rx: number, ry: number];

const CIRCLE_10 = ['circle', 12, 12, 10] as const;

const ICONS = {
  'alert-triangle': [
    'm21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3',
    'M12 9v4',
    'M12 17h.01',
  ],
  'arrow-down-right': ['m7 7 10 10', 'M17 7v10H7'],
  'arrow-right': ['M5 12h14', 'm12 5 7 7-7 7'],
  'arrow-up-right': ['M7 7h10v10', 'M7 17 17 7'],
  ban: [CIRCLE_10, 'm4.9 4.9 14.2 14.2'],
  'check-circle': [CIRCLE_10, 'm9 12 2 2 4-4'],
  'chevron-right': ['m9 18 6-6-6-6'],
  clock: [CIRCLE_10, 'M12 6v6l4 2'],
  copy: [['rect', 8, 8, 14, 14, 2], 'M4 16c-1.1 0-2-.9-2-2V4c0-1.1.9-2 2-2h10c1.1 0 2 .9 2 2'],
  database: [['ellipse', 12, 5, 9, 3], 'M3 5V19A9 3 0 0 0 21 19V5', 'M3 12A9 3 0 0 0 21 12'],
  download: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm7 10 5 5 5-5', 'M12 15V3'],
  'external-link': ['M15 3h6v6', 'M10 14 21 3', 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6'],
  eye: [
    'M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0',
    ['circle', 12, 12, 3],
  ],
  'eye-off': [
    'M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49',
    'M14.084 14.158a3 3 0 0 1-4.242-4.242',
    'M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143',
    'm2 2 20 20',
  ],
  'file-text': [
    'M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z',
    'M14 2v4a2 2 0 0 0 2 2h4',
    'M10 9H8',
    'M16 13H8',
    'M16 17H8',
  ],
  'folder-kanban': [
    'M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.93a2 2 0 0 1-1.66-.9l-.82-1.2A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13c0 1.1.9 2 2 2Z',
    'M8 10v4',
    'M12 10v2',
    'M16 10v6',
  ],
  'git-branch': ['M6 3v12', ['circle', 18, 6, 3], ['circle', 6, 18, 3], 'M18 9a9 9 0 0 1-9 9'],
  hash: ['M4 9h16', 'M4 15h16', 'M10 3 8 21', 'M16 3l-2 18'],
  info: [CIRCLE_10, 'M12 16v-4', 'M12 8h.01'],
  'key-round': [
    'M2.586 17.414A2 2 0 0 0 2 18.828V21a1 1 0 0 0 1 1h3a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h1a1 1 0 0 0 1-1v-1a1 1 0 0 1 1-1h.172a2 2 0 0 0 1.414-.586l.814-.814a6.5 6.5 0 1 0-4-4z',
    ['circle', 16.5, 7.5, 0.5],
  ],
  'layout-dashboard': [
    ['rect', 3, 3, 7, 9, 1],
    ['rect', 14, 3, 7, 5, 1],
    ['rect', 14, 12, 7, 9, 1],
    ['rect', 3, 16, 7, 5, 1],
  ],
  link: [
    'M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71',
    'M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71',
  ],
  'list-checks': ['m3 17 2 2 4-4', 'm3 7 2 2 4-4', 'M13 6h8', 'M13 12h8', 'M13 18h8'],
  lock: [['rect', 3, 11, 18, 11, 2], 'M7 11V7a5 5 0 0 1 10 0v4'],
  'log-out': ['M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4', 'm16 17 5-5-5-5', 'M21 12H9'],
  menu: ['M4 12h16', 'M4 6h16', 'M4 18h16'],
  minus: ['M5 12h14'],
  play: ['M6 3 20 12 6 21Z'],
  'scroll-text': [
    'M15 12h-5',
    'M15 8h-5',
    'M19 17V5a2 2 0 0 0-2-2H4',
    'M8 21h12a2 2 0 0 0 2-2v-1a1 1 0 0 0-1-1H11a1 1 0 0 0-1 1v1a2 2 0 1 1-4 0V5a2 2 0 1 0-4 0v2a1 1 0 0 0 1 1h3',
  ],
  search: [['circle', 11, 11, 8], 'm21 21-4.3-4.3'],
  server: [['rect', 2, 2, 20, 8, 2], ['rect', 2, 14, 20, 8, 2], 'M6 6h.01', 'M6 18h.01'],
  'shield-check': [
    'M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z',
    'm9 12 2 2 4-4',
  ],
  sparkles: [
    'M9.937 15.5A2 2 0 0 0 8.5 14.063l-6.135-1.582a.5.5 0 0 1 0-.962L8.5 9.936A2 2 0 0 0 9.937 8.5l1.582-6.135a.5.5 0 0 1 .963 0L14.063 8.5A2 2 0 0 0 15.5 9.937l6.135 1.581a.5.5 0 0 1 0 .964L15.5 14.063a2 2 0 0 0-1.437 1.437l-1.582 6.135a.5.5 0 0 1-.963 0z',
    'M20 3v4',
    'M22 5h-4',
    'M4 17v2',
    'M5 18H3',
  ],
  square: [['rect', 3, 3, 18, 18, 2]],
  upload: ['M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4', 'm17 8-5-5-5 5', 'M12 3v12'],
  'user-check': ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', ['circle', 9, 7, 4], 'm16 11 2 2 4-4'],
  users: [
    'M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2',
    ['circle', 9, 7, 4],
    'M22 21v-2a4 4 0 0 0-3-3.87',
    'M16 3.13a4 4 0 0 1 0 7.75',
  ],
  workflow: [['rect', 3, 3, 8, 8, 2], 'M7 11v4a2 2 0 0 0 2 2h4', ['rect', 13, 13, 8, 8, 2]],
  x: ['M18 6 6 18', 'm6 6 12 12'],
  'x-circle': [CIRCLE_10, 'm15 9-6 6', 'm9 9 6 6'],
} as const satisfies Record<string, readonly Shape[]>;

/** Every icon name. A typo in `<Icon name=... />` fails the typecheck. */
export type IconName = keyof typeof ICONS;

export const ICON_NAMES = Object.keys(ICONS).sort() as IconName[];

function shape(s: Shape) {
  if (typeof s === 'string') return <path d={s} />;
  if (s[0] === 'circle') return <circle cx={s[1]} cy={s[2]} r={s[3]} />;
  if (s[0] === 'rect') return <rect x={s[1]} y={s[2]} width={s[3]} height={s[4]} rx={s[5]} />;
  return <ellipse cx={s[1]} cy={s[2]} rx={s[3]} ry={s[4]} />;
}

/** Decorative inline SVG icon (24 by 24 grid, drawn in `currentColor`). */
export function Icon(props: { name: IconName; size?: number; class?: string }) {
  const size = props.size ?? 16;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
      focusable="false"
      class={props.class ? `ui-icon ${props.class}` : 'ui-icon'}
      data-icon={props.name}
    >
      {(ICONS[props.name] as readonly Shape[]).map(shape)}
    </svg>
  );
}
