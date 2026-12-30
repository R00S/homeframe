/**
 * The admin's primitives, as React — thin wrappers over the `ad-*` vocabulary
 * in `styles/primitives.css` (design.md § Component voice).
 *
 * They exist so forty screens do not each spell the class names and the state
 * attributes slightly differently. A `Button` carries its eight states through
 * `state` and `disabled`; a `Field` stacks its label, control, hint and error
 * the same way every time; a `Status` is the one place feedback lands. None of
 * them own behavior — the screens keep their own state and API calls — and
 * none of them use a class the runtime styles.
 */
import { cloneElement, forwardRef, isValidElement, useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { t } from '../../../src/core/i18n.js';
import { scrollBehavior } from '../../../src/core/motion.js';
import { writes } from '../../api/http';
import { fadeIn, flashOnce, settingOf } from '../../lib/motion';
// The words it says itself (Saved, Undo, Loading…) are the admin's bundled ones.
import '../../lib/adminEnglishWords';

type ButtonState = 'idle' | 'loading' | 'error' | 'success';

export interface ButtonProps extends Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> {
  /** `primary` is the accent fill — one per screen, usually. */
  variant?: 'default' | 'primary' | 'quiet' | 'danger';
  size?: 'default' | 'sm' | 'tiny';
  /** `loading` dims and disables; the label should already say what is happening ("Saving…"). */
  state?: ButtonState;
  /** A danger button mid-confirmation fills solid. */
  confirming?: boolean;
  icon?: boolean;
  /**
   * Disabled, but still in the Tab order: announced as unavailable
   * (`aria-disabled`) and refusing the press, instead of `disabled`. For the
   * button that waits on a field before it ("Find the screen" until a code is
   * typed, "Create" until a name is): `disabled` took it out of the order, so
   * the Tab after the field left the page and a screen reader never heard the
   * button was there; and a button that turns disabled under the focus while
   * it works drops the focus to the page.
   */
  findable?: boolean;
  children?: ReactNode;
}

/** How long "Saved" stays on a button after the save it waited on (#373). */
const SAVED_MS = 1400;

/**
 * Saved, on the button itself (#373): a button that was busy (`state`
 * 'loading', its label already "Saving…") and goes back to idle draws a check
 * over its label for a moment — but only when a write it waited on came back
 * 2xx and none failed meanwhile (api/http.ts `writes`), so a failed save, or a
 * Test that only reads, never claims to have saved. The label keeps its place
 * underneath, so the button keeps its width.
 */
function useSavedOnButton(state: ButtonState): boolean {
  const [saved, setSaved] = useState(false);
  const from = useRef<{ ok: number; failed: number } | null>(null);
  const timer = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (state === 'loading') {
      from.current = { ...writes };
      setSaved(false);
      return;
    }
    const start = from.current;
    from.current = null;
    if (!start || state !== 'idle' || writes.failed !== start.failed || writes.ok === start.ok) return;
    setSaved(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setSaved(false), SAVED_MS);
  }, [state]);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  return saved;
}

function SavedMark({ word }: { word: boolean }) {
  const mark = useRef<HTMLSpanElement>(null);
  // The word only where it fits: on an icon button, or a short label, the check says it alone.
  useLayoutEffect(() => {
    const node = mark.current;
    const words = node?.querySelector('span');
    const button = node?.parentElement;
    if (words && button && node!.scrollWidth > button.clientWidth) words.hidden = true;
  }, []);
  return (
    <span ref={mark} className="hda-btn__saved" aria-hidden="true">
      <svg viewBox="0 0 16 16"><path d="M3 8.5l3.2 3.1L13 4.6" /></svg>
      {word ? <span>{t('admin.table.saved')}</span> : null}
    </span>
  );
}

export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button(
  { variant = 'default', size = 'default', state = 'idle', confirming = false, icon = false, findable = false, className, type = 'button', children, ...rest },
  ref,
) {
  const saved = useSavedOnButton(state);
  // Findable and disabled: no `disabled`, so it keeps its place in the Tab
  // order; refused, so a press or Enter in a form never acts while it waits.
  const waiting = findable && Boolean(rest.disabled);
  const held: React.ButtonHTMLAttributes<HTMLButtonElement> = waiting
    ? { disabled: undefined, 'aria-disabled': true, onClick: (event) => event.preventDefault() }
    : {};
  const classes = [
    'hda-btn',
    variant !== 'default' ? `hda-btn--${variant}` : '',
    size !== 'default' ? `hda-btn--${size}` : '',
    icon ? 'hda-btn--icon' : '',
    confirming ? 'is-confirming' : '',
    className ?? '',
  ].filter(Boolean).join(' ');
  return (
    <button
      ref={ref}
      type={type}
      className={classes}
      data-state={state === 'idle' ? undefined : state}
      data-saved={saved ? '' : undefined}
      aria-busy={state === 'loading' || undefined}
      {...rest}
      {...held}
    >
      {children}
      {saved ? <SavedMark word={!icon && size !== 'tiny'} /> : null}
    </button>
  );
});

export interface FieldProps {
  label: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  /** Label beside the control rather than above — for a checkbox or a short toggle. */
  inline?: boolean;
  className?: string;
  children: ReactNode;
  /** Forwarded to the wrapping `<label>` so a click anywhere focuses the control. */
  htmlFor?: string;
  /**
   * `label` (default) wraps the control so a click on the words focuses it.
   * Use `div` when the control is a *group* — a `Segmented`, a chip list, a
   * picker — because a `<label>`'s click lands on its first labelable
   * descendant, which for a group is its first button: clicking "Severity"
   * would select Info. A `div` field carries the label as plain text.
   */
  as?: 'label' | 'div';
}

/** Label above, control, then hint and error (a label field: error, then hint). */
export function Field({ label, hint, error, inline = false, className, children, htmlFor, as }: FieldProps) {
  const classes = ['hda-field', inline ? 'hda-field--inline' : '', error ? 'is-error' : '', className ?? ''].filter(Boolean).join(' ');
  const Tag: 'label' | 'div' = as ?? (htmlFor || !inline ? 'label' : 'div');
  const hintId = useId();
  if (Tag === 'label') {
    // The hint sits beside the label, not in it, so the control's name stays its
    // label ("Name", not "NameShown on…"); it is the control's description
    // instead. The label is `display: contents`, so the layout is unchanged. The
    // same tree with or without a hint: a hint that comes and goes as you type
    // must not remount the control under your fingers.
    const control = hint && isValidElement<{ 'aria-describedby'?: string }>(children) && !children.props['aria-describedby']
      ? cloneElement(children, { 'aria-describedby': hintId }) : children;
    return (
      <div className={classes}>
        <label className="hda-field__wrap" htmlFor={htmlFor}>
          <span className="hda-field__label">{label}</span>
          {control}
          {error ? <span className="hda-field__error" role="alert">{error}</span> : null}
        </label>
        {hint ? <span className="hda-field__hint" id={hintId}>{hint}</span> : null}
      </div>
    );
  }
  return (
    <div className={classes}>
      <span className="hda-field__label">{label}</span>
      {children}
      {hint ? <span className="hda-field__hint">{hint}</span> : null}
      {error ? <span className="hda-field__error" role="alert">{error}</span> : null}
    </div>
  );
}

/** A named group of fields — a fieldset with the wall's cap label as its legend. */
export function FieldGroup({ legend, hint, children, className }: { legend: ReactNode; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <fieldset className={['hda-fieldset', className ?? ''].filter(Boolean).join(' ')}>
      <legend className="hda-fieldset__legend">{legend}</legend>
      {hint ? <p className="hda-fieldset__hint">{hint}</p> : null}
      <div className="hda-fieldset__body">{children}</div>
    </fieldset>
  );
}

export const Input = forwardRef<HTMLInputElement, Omit<React.InputHTMLAttributes<HTMLInputElement>, 'size'> & { mono?: boolean; /** `sm` is the 34px row-density control; the native `size` attribute is not exposed. */ size?: 'default' | 'sm' }>(
  function Input({ className, mono = false, size = 'default', ...rest }, ref) {
    const classes = ['hda-input', mono ? 'hda-input--mono' : '', size === 'sm' ? 'hda-input--sm' : '', className ?? ''].filter(Boolean).join(' ');
    return <input ref={ref} className={classes} {...rest} />;
  },
);

export const Select = forwardRef<HTMLSelectElement, React.SelectHTMLAttributes<HTMLSelectElement>>(
  function Select({ className, ...rest }, ref) {
    return <select ref={ref} className={['hda-select', className ?? ''].filter(Boolean).join(' ')} {...rest} />;
  },
);

export const Textarea = forwardRef<HTMLTextAreaElement, React.TextareaHTMLAttributes<HTMLTextAreaElement> & { mono?: boolean }>(
  function Textarea({ className, mono = false, ...rest }, ref) {
    return <textarea ref={ref} className={['hda-textarea', mono ? 'hda-textarea--mono' : '', className ?? ''].filter(Boolean).join(' ')} {...rest} />;
  },
);

export function Check({ label, className, ...rest }: React.InputHTMLAttributes<HTMLInputElement> & { label: ReactNode }) {
  return (
    <label className={['hda-check', className ?? ''].filter(Boolean).join(' ')}>
      <input type="checkbox" {...rest} />
      <span>{label}</span>
    </label>
  );
}

/** On or off, saved as it flips: a real switch (`role="switch"`), with its
 *  label for a screen reader when the row's text is the visible one. */
export function Switch({ checked, onChange, label, disabled, className }: {
  checked: boolean;
  onChange: (next: boolean) => void;
  label: string;
  disabled?: boolean;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      className={['hda-switch', className ?? ''].filter(Boolean).join(' ')}
      onClick={() => onChange(!checked)}
    />
  );
}

export type ChipTone = 'idle' | 'ok' | 'live' | 'warn' | 'alert' | 'accent' | 'plain';

/** A pill with a state dot — the wall's member-row grammar. */
export function Chip({
  tone = 'idle',
  mono = false,
  className,
  children,
  ...rest
}: React.HTMLAttributes<HTMLSpanElement> & { tone?: ChipTone; mono?: boolean }) {
  const classes = ['hda-chip', tone !== 'idle' ? `hda-chip--${tone}` : '', mono ? 'hda-chip--mono' : '', className ?? ''].filter(Boolean).join(' ');
  return <span className={classes} {...rest}>{children}</span>;
}

/** A chip you can press — a filter, a member toggle. `pressed` fills it with the accent. */
export function ChipButton({
  tone = 'idle',
  pressed,
  className,
  children,
  ...rest
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { tone?: ChipTone; pressed?: boolean }) {
  const classes = ['hda-chip', tone !== 'idle' ? `hda-chip--${tone}` : '', className ?? ''].filter(Boolean).join(' ');
  return <button type="button" className={classes} aria-pressed={pressed} {...rest}>{children}</button>;
}

/**
 * A form a button opened, brought to where somebody is looking (#331, #356):
 * scrolled into view and its first field focused when it opens, so the press
 * visibly did something. RowForm's `reveal`; a form drawn some other way
 * passes its own box. Wear `hda-surface--reveal` (or its scroll margin) so it
 * stops clear of the phone's top bar.
 */
export function useReveal(box: React.RefObject<HTMLElement | null>, on = true): void {
  useEffect(() => {
    if (!on) return;
    const form = box.current;
    if (!form) return;
    form.scrollIntoView?.({ block: 'start', behavior: scrollBehavior() });
    const first = form.querySelector<HTMLElement>('input:not([type=hidden]):not(:disabled), select:not(:disabled), textarea:not(:disabled)');
    first?.focus({ preventScroll: true });
  }, [box, on]);
}

/**
 * A form that opens under the row it edits (a screen's settings, an install, a
 * profile): the one box, a heading and a hint, then its fields.
 */
export function RowForm({ title, hint, inset = false, reveal = false, children, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  inset?: boolean;
  /** Opened by a button somewhere else on the page (Add a chore, Edit): brought
   *  into view and its first field focused when it opens, so the press visibly
   *  did something (#331). */
  reveal?: boolean;
  children: ReactNode;
} & Omit<React.HTMLAttributes<HTMLDivElement>, 'title'>) {
  const box = useRef<HTMLDivElement>(null);
  useReveal(box, reveal);
  return (
    <div ref={box} className={`hda-surface${inset ? ' hda-surface--inset' : ''}${reveal ? ' hda-surface--reveal' : ''} grid grid-cols-1 gap-lg`} {...rest}>
      <div className="grid gap-2xs">
        <h3 className="hda-h3">{title}</h3>
        {hint ? <p className="hda-section__hint max-w-(--measure)">{hint}</p> : null}
      </div>
      {children}
    </div>
  );
}

/**
 * Fields that flow rather than sit in equal columns: a segmented control with
 * four choices is wider than a select, and a choice that wraps inside its pill
 * reads as two choices — so a field holding one keeps its natural width.
 */
export const FIELD_FLOW =
  'flex flex-wrap items-start gap-x-lg gap-y-md [&>.hda-field]:max-w-[22rem] [&>.hda-field]:flex-[1_1_14rem] [&>.hda-field:has(.hda-segmented)]:max-w-none [&>.hda-field:has(.hda-segmented)]:flex-[0_1_auto]';

/**
 * A button that picks a file. The label is the visible control and the real
 * input sits inside it, screen-reader-only rather than `display: none`, so the
 * keyboard reaches it and its focus ring lands on the button.
 */
export function FileButton({ children, accept, disabled, size = 'default', label, onFile }: {
  children: ReactNode;
  accept: string;
  disabled?: boolean;
  size?: ButtonProps['size'];
  /** The input's own name, when the button's words need context ("Upload icon" → for which app). */
  label?: string;
  onFile: (file: File) => void;
}) {
  const classes = ['hda-btn', size !== 'default' ? `hda-btn--${size}` : '',
    'relative focus-within:[box-shadow:var(--ring-offset)] aria-disabled:cursor-default'].filter(Boolean).join(' ');
  return (
    <label className={classes} aria-disabled={disabled || undefined}>
      {children}
      {/* Over the whole button, unseen: the tap target is the button's own
          size (a 1px screen-reader-only input was a target nobody can hit). */}
      <input
        type="file"
        className="absolute inset-0 m-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
        accept={accept}
        disabled={disabled}
        aria-label={label}
        onChange={(event) => {
          const file = event.target.files?.[0];
          // Reset so choosing the same file again fires the change again.
          event.target.value = '';
          if (file) onFile(file);
        }}
      />
    </label>
  );
}

/**
 * A small round action inside a chip — remove, move earlier. Its own target,
 * 28px on a mouse and 36px under a finger, rather than a glyph-sized one.
 */
export function ChipAction({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      className="-my-1 inline-grid size-7 shrink-0 cursor-pointer place-items-center rounded-full border-0 bg-transparent p-0 text-base leading-none text-ink-2 hover:bg-paper-3 hover:text-ink focus-visible:[box-shadow:var(--ring)] focus-visible:outline-none active:scale-95 pointer-coarse:size-9"
    >
      {children}
    </button>
  );
}

export interface StatusProps {
  /** `busy` and `ok` read as dim ink; `error` as alert. Silence is the default. */
  status?: { tone: 'busy' | 'ok' | 'error'; message: string } | null;
  /** An undo, shown beside the message while it applies. */
  undo?: { label?: string; onUndo: () => void } | null;
  className?: string;
  role?: 'status' | 'alert';
}

/** The one place feedback lands. Reserves its line so the layout never jumps. */
export function Status({ status, undo, className, role }: StatusProps) {
  const classes = ['hda-status', status?.tone === 'error' ? 'is-error' : '', className ?? ''].filter(Boolean).join(' ');
  return (
    <p className={classes} role={role ?? (status?.tone === 'error' ? 'alert' : 'status')} aria-live="polite">
      {status?.message ?? ''}
      {status && undo ? (
        <>
          {' '}
          <button type="button" onClick={undo.onUndo}>{undo.label ?? t('admin.table.undo')}</button>
        </>
      ) : null}
    </p>
  );
}

/** A one-line notice inside a section: what is wrong, what to do. Not a banner. */
export function Note({ tone = 'default', children, className }: { tone?: 'default' | 'alert' | 'ok' | 'accent'; children: ReactNode; className?: string }) {
  const classes = ['hda-note', tone !== 'default' ? `hda-note--${tone}` : '', className ?? ''].filter(Boolean).join(' ');
  return <div className={classes} role={tone === 'alert' ? 'alert' : undefined}><p>{children}</p></div>;
}

/**
 * Skeleton rows while a page or a list loads (#373): the shape of what is
 * coming instead of a blank or a spinner. The words ("Loading…", or the
 * page's own) are kept for a screen reader, as a status. The rows show only
 * past a short wait, so a list that comes back at once never flashes them:
 * shown at once, every page's first draw blinked rows on and off as you moved
 * around the admin. `wait={false}` shows them at once.
 */
export function Skeleton({ rows = 3, label, wait = true }: { rows?: number; label?: ReactNode; /** Shown only past a short wait (180 ms). */ wait?: boolean }) {
  return (
    <div className="hda-skeleton-wrap" role="status" aria-live="polite" data-wait={wait ? '' : undefined}>
      <span className="hda-sr-only">{label ?? t('admin.table.loading')}</span>
      <ul className="hda-skeleton" aria-hidden="true" data-motion-own="">
        {Array.from({ length: rows }, (_, index) => <li key={index} className="hda-skeleton__row" />)}
      </ul>
    </div>
  );
}

/**
 * One dim sentence. For a list somebody could fill, use EmptyState (with its
 * action) instead; `nothingToDo` marks a sentence that only reports
 * ("Nothing needs attention"), which the admin crawl then accepts.
 */
export function Empty({ children, nothingToDo = false }: { children: ReactNode; nothingToDo?: boolean }) {
  return <p className="hda-empty" data-nothing-to-do={nothingToDo ? '' : undefined}>{children}</p>;
}

/**
 * An empty list that acts (ADMIN-UX-PLAN P0-8): what goes here, why it
 * matters, and the one thing to do next. Every list's empty state is one of
 * these; the admin crawl checks it has its action.
 */
export function EmptyState({
  title,
  children,
  action,
  className,
}: {
  title: ReactNode;
  /** One line: why somebody would want one. */
  children?: ReactNode;
  /** The primary action: a Button, or a link styled as one. */
  action?: ReactNode;
  className?: string;
}) {
  return (
    <div className={['hda-empty-state', className ?? ''].filter(Boolean).join(' ')} data-empty-state="">
      <p className="hda-empty-state__title">{title}</p>
      {children ? <p className="hda-empty-state__why">{children}</p> : null}
      {action ? <div className="hda-empty-state__action">{action}</div> : null}
    </div>
  );
}

/**
 * The save model's quiet success (ADMIN-UX-PLAN §9.3): a "Saved" tick beside
 * a field that saves itself, shown only after a 2xx, gone after a few
 * seconds. `useSavedTick` gives the flag and the `saved()` to call.
 */
export function SavedTick({ show }: { show: boolean }) {
  const tick = useRef<HTMLSpanElement>(null);
  // The setting it belongs to flashes once, so you see what changed (#373).
  useEffect(() => { if (show) flashOnce(settingOf(tick.current)); }, [show]);
  return (
    <span ref={tick} className="hda-saved" role="status" aria-live="polite">
      {show ? t('admin.table.saved') : ''}
    </span>
  );
}

export function useSavedTick(ms = 2500): [boolean, () => void] {
  const [show, setShow] = useState(false);
  const timer = useRef<number | null>(null);
  useEffect(() => () => { if (timer.current !== null) window.clearTimeout(timer.current); }, []);
  const saved = useCallback(() => {
    setShow(true);
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setShow(false), ms);
  }, [ms]);
  return [show, saved];
}

/** A status as a word with a dot (§10.3): color never stands alone. */
export function StatusWord({
  tone,
  children,
  title,
}: {
  tone: 'ok' | 'idle' | 'warn' | 'alert';
  children: ReactNode;
  title?: string;
}) {
  const word = useRef<HTMLSpanElement>(null);
  const was = useRef(tone);
  // A live status that changes (Online → Offline) fades into its new word
  // and color rather than jumping (#373); the first paint is just drawn.
  useLayoutEffect(() => {
    if (was.current === tone) return;
    was.current = tone;
    fadeIn(word.current);
  }, [tone]);
  return <span ref={word} className={`hda-status-word hda-status-word--${tone}`} title={title}>{children}</span>;
}

/** One choice from a few, laid flat. */
export function Segmented<T extends string>({
  value,
  options,
  onChange,
  label,
  className,
}: {
  value: T;
  options: Array<{ value: T; label: ReactNode; disabled?: boolean }>;
  onChange: (value: T) => void;
  label: string;
  className?: string;
}) {
  return (
    <div className={['hda-segmented', className ?? ''].filter(Boolean).join(' ')} role="group" aria-label={label}>
      {options.map((option) => (
        <button
          key={option.value}
          type="button"
          aria-pressed={option.value === value}
          disabled={option.disabled}
          onClick={() => onChange(option.value)}
        >
          {option.label}
        </button>
      ))}
    </div>
  );
}

/** A big number that means something. */
export function Stat({ value, label, className }: { value: ReactNode; label: ReactNode; className?: string }) {
  return (
    <div className={['hda-stat', className ?? ''].filter(Boolean).join(' ')}>
      <span className="hda-stat__value">{value}</span>
      <span className="hda-stat__label">{label}</span>
    </div>
  );
}

/**
 * Advanced ▸, closed (ADMIN-UX-PLAN §9.1): what a household does not need to
 * read — ids, the Home Assistant names a feature publishes, protocol knobs.
 * The one place internals may show outside Diagnostics; `data-advanced` tells
 * the admin crawl so.
 */
export function Advanced({ children, summary = 'Advanced', className }: { children: ReactNode; summary?: string; className?: string }) {
  return (
    <details className={['hda-advanced', className ?? ''].filter(Boolean).join(' ')} data-advanced="">
      <summary>{summary}</summary>
      <div className="hda-advanced__body">{children}</div>
    </details>
  );
}

/** Identifier text — entity ids, screen ids, addresses. Code, not prose. Only
 *  inside Advanced or Diagnostics. */
export function Id({ children, className }: { children: ReactNode; className?: string }) {
  return <code className={['hda-id', className ?? ''].filter(Boolean).join(' ')}>{children}</code>;
}

/** A table with the house's heads and rows. Wrap long ones for horizontal scroll. */
/**
 * Each body cell's column name, as `data-label`, so the table can become
 * labeled cards on a phone (primitives.css) without every page writing the
 * labels by hand. A cell that sets its own label keeps it; a column whose head
 * is only for screen readers (Actions) gets none.
 *
 * The labels follow the heads: a head says nothing until its page's words
 * arrive (core/i18n.js registerEnglishParts), so a label written once stayed
 * empty on a page opened directly (#357). `ownLabels` tells a label written
 * here from one the page set.
 */
const ownLabels = new WeakMap<Element, string>();

function labelCells(table: HTMLTableElement) {
  const heads = [...table.querySelectorAll(':scope > thead > tr > th')].map((th) => {
    const hidden = th.querySelector('.hda-sr-only');
    return hidden && hidden.textContent === th.textContent ? '' : (th.textContent ?? '').trim();
  });
  for (const row of table.querySelectorAll(':scope > tbody > tr')) {
    let column = 0;
    for (const cell of row.children) {
      const span = (cell as HTMLTableCellElement).colSpan || 1;
      const mine = ownLabels.get(cell);
      const set = cell.getAttribute('data-label');
      if (span === 1 && (set === null || set === mine)) {
        const label = heads[column] ?? '';
        if (set !== label) cell.setAttribute('data-label', label);
        ownLabels.set(cell, label);
      }
      column += span;
    }
  }
}

/**
 * Table or cards: a table while its columns fit, labeled cards when they do
 * not (or on a phone-width column). Measured, not guessed from a breakpoint,
 * so a wide table (Screens) turns into cards on a laptop and a narrow one
 * stays a table on a tablet. Set as `data-cards`, which React does not own,
 * so a re-render never undoes it; measured synchronously, so nothing flickers.
 */
function fitTable(table: HTMLTableElement, wrap: HTMLElement) {
  table.removeAttribute('data-cards');
  const cards = wrap.clientWidth < 640 || table.scrollWidth > wrap.clientWidth + 1;
  if (cards) table.setAttribute('data-cards', '');
  // A table still wider than its box scrolls sideways: a keyboard has to be
  // able to scroll it too, so the box takes the focus (WCAG 2.1.1), and what
  // takes the focus is named for a screen reader (WCAG 4.1.2): a region, by
  // the table's own name when it has one.
  if (wrap.scrollWidth > wrap.clientWidth + 1) {
    wrap.tabIndex = 0;
    wrap.setAttribute('role', 'region');
    const name = tableName(table);
    wrap.setAttribute('aria-label', name ? t('admin.table.scrollsNamed', { name }) : t('admin.table.scrolls'));
  } else {
    wrap.removeAttribute('tabindex');
    wrap.removeAttribute('role');
    wrap.removeAttribute('aria-label');
  }
}

/** A table's own name: its aria-label, what its aria-labelledby points at, or its caption. */
function tableName(table: HTMLTableElement): string {
  const own = table.getAttribute('aria-label')?.trim();
  if (own) return own;
  const ids = table.getAttribute('aria-labelledby')?.split(/\s+/).filter(Boolean) ?? [];
  const by = ids.map((id) => table.ownerDocument.getElementById(id)?.textContent?.trim() ?? '').filter(Boolean).join(' ');
  if (by) return by;
  return table.caption?.textContent?.trim() ?? '';
}

export function Table({ children, className, clickable = false, ...rest }: React.TableHTMLAttributes<HTMLTableElement> & { clickable?: boolean }) {
  const ref = useRef<HTMLTableElement>(null);
  useLayoutEffect(() => {
    const table = ref.current;
    const wrap = table?.parentElement;
    if (!table || !wrap) return undefined;
    const update = () => {
      labelCells(table);
      fitTable(table, wrap);
    };
    update();
    // Rows come and go (polling, filters); label and fit them as they arrive.
    // A head's words change in place (its text node) when they arrive.
    const rows = new MutationObserver(update);
    rows.observe(table, { childList: true, subtree: true, characterData: true });
    const size = new ResizeObserver(() => fitTable(table, wrap));
    size.observe(wrap);
    return () => {
      rows.disconnect();
      size.disconnect();
    };
  }, []);
  return (
    <div className="hda-table-wrap">
      <table ref={ref} className={['hda-table', clickable ? 'hda-table--clickable' : '', className ?? ''].filter(Boolean).join(' ')} {...rest}>
        {children}
      </table>
    </div>
  );
}
