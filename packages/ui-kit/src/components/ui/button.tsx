/** @jsxImportSource hono/jsx */
import type { Child } from 'hono/jsx';
import { Icon, type IconName } from '../../icons.tsx';

/**
 * Buttons. `Button` is a native <button>; `ButtonLink` is an <a> with the same classes (this replaces the
 * `asChild` slot of the template and Next.js `Link`). Variants:
 * - default, secondary, outline, ghost, link: neutral actions
 * - primary: the one main action of a page
 * - approve, reject: the two verdicts on the approval screen (always with their word, never colour alone)
 * - gradient: the call to action of the landing page
 */
export type ButtonVariant =
  'default' | 'primary' | 'secondary' | 'outline' | 'ghost' | 'approve' | 'reject' | 'link' | 'gradient';

export type ButtonSize = 'sm' | 'default' | 'lg' | 'icon';

/** Class list shared by `Button` and `ButtonLink`. */
export function buttonClass(variant: ButtonVariant = 'default', size: ButtonSize = 'default', extra?: string): string {
  return [`ui-button ui-button-${variant}`, size === 'default' ? '' : `ui-button-${size}`, extra ?? '']
    .filter(Boolean)
    .join(' ');
}

const dataAttrs = (data?: Record<string, string>) =>
  Object.fromEntries(Object.entries(data ?? {}).map(([k, v]) => [`data-${k}`, v]));

function content(props: { icon?: IconName; iconRight?: IconName; children?: Child }) {
  return (
    <>
      {props.icon ? <Icon name={props.icon} /> : ''}
      {props.children}
      {props.iconRight ? <Icon name={props.iconRight} /> : ''}
    </>
  );
}

export interface ButtonProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  type?: 'submit' | 'button' | 'reset';
  name?: string;
  value?: string;
  id?: string;
  class?: string;
  disabled?: boolean;
  /** Accessible name. Required for icon-only buttons (`size="icon"`). */
  label?: string;
  icon?: IconName;
  iconRight?: IconName;
  /** `data-*` attributes, e.g. `{ reveal: 'r1' }` gives `data-reveal="r1"`. */
  data?: Record<string, string>;
  children?: Child;
}

export function Button(props: ButtonProps) {
  return (
    <button
      class={buttonClass(props.variant, props.size, props.class)}
      type={props.type ?? 'submit'}
      {...(props.name ? { name: props.name } : {})}
      {...(props.value ? { value: props.value } : {})}
      {...(props.id ? { id: props.id } : {})}
      {...(props.label ? { 'aria-label': props.label } : {})}
      {...(props.disabled ? { disabled: true } : {})}
      {...dataAttrs(props.data)}
    >
      {content(props)}
    </button>
  );
}

export interface ButtonLinkProps {
  href: string;
  variant?: ButtonVariant;
  size?: ButtonSize;
  id?: string;
  class?: string;
  label?: string;
  icon?: IconName;
  iconRight?: IconName;
  /** Marks the link as the current page (`aria-current="page"`). */
  current?: boolean;
  /** Offer the target as a download. */
  download?: boolean;
  data?: Record<string, string>;
  children?: Child;
}

export function ButtonLink(props: ButtonLinkProps) {
  return (
    <a
      class={buttonClass(props.variant, props.size, props.class)}
      href={props.href}
      {...(props.id ? { id: props.id } : {})}
      {...(props.label ? { 'aria-label': props.label } : {})}
      {...(props.current ? { 'aria-current': 'page' } : {})}
      {...(props.download ? { download: true } : {})}
      {...dataAttrs(props.data)}
    >
      {content(props)}
    </a>
  );
}

/** Per-row download link of a table (Settings64 "Download" column). The accessible name says what is downloaded. */
export function DownloadLink(props: { href: string; label: string; text?: string }) {
  return (
    <ButtonLink href={props.href} variant="ghost" size="sm" icon="download" download label={`Download ${props.label}`}>
      {props.text ?? 'Download'}
    </ButtonLink>
  );
}
