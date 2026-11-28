import { Portal } from 'solid-js/web';
import { createSignal, createUniqueId, For, onCleanup, Show } from 'solid-js';
import type {
  SwitchRowProps,
  FormFieldProps,
  ItemRowProps,
  ColorSwatchProps,
  CopyButtonProps,
  DisclosureProps,
  ArtworkPreviewProps,
  SelectionGridProps,
  ImageUploadFieldProps,
  TooltipProps,
  LocalBadgeChipProps,
  LinkPreviewCardProps,
} from '@yapmod/types';
import { Button } from './Button';
import { Switch } from './Switch';

export function SwitchRow(props: SwitchRowProps) {
  const id = createUniqueId();
  return (
    <div class="toggle-row">
      <div>
        <label class="toggle-label" for={id}>
          {props.label}
        </label>
        <Show when={props.hint}>
          <div id={id + '-hint'} class="hint">
            {props.hint}
          </div>
        </Show>
      </div>
      <Switch
        id={id}
        checked={props.checked}
        disabled={props.disabled}
        aria-describedby={props.hint ? id + '-hint' : undefined}
        onChange={props.onChange}
      />
    </div>
  );
}
export function FormField(props: FormFieldProps) {
  const id = createUniqueId();
  return (
    <div class="field">
      <label for={id}>{props.label}</label>
      {props.control({
        id,
        get 'aria-describedby'() {
          return props.error || props.hint ? id + '-help' : undefined;
        },
        get 'aria-invalid'() {
          return !!props.error;
        },
      })}
      <Show when={props.error || props.hint}>
        <div class="hint" id={id + '-help'} aria-live="polite">
          {props.error || props.hint}
        </div>
      </Show>
    </div>
  );
}
export function ItemRow(props: ItemRowProps) {
  return (
    <div class="yp-item-row">
      {props.leading}
      <div class="yp-item-name">
        {props.title}
        <Show when={props.description}>
          <div class="hint">{props.description}</div>
        </Show>
      </div>
      {props.actions}
    </div>
  );
}
export function ColorSwatch(props: ColorSwatchProps) {
  return (
    <span>
      <span class="yp-swatch" aria-hidden="true" style={{ 'background-color': props.value }} />
      {props.label}
    </span>
  );
}
export function CopyButton(props: CopyButtonProps) {
  const [status, setStatus] = createSignal('');
  async function copy() {
    try {
      await navigator.clipboard.writeText(props.value);
      setStatus('Copied');
    } catch {
      setStatus('Select and copy: ' + props.value);
    }
  }
  return (
    <>
      <Button size="small" variant="ghost" type="button" onClick={copy}>
        {props.label}
      </Button>
      <span role="status">{status()}</span>
    </>
  );
}
export function Disclosure(props: DisclosureProps) {
  return (
    <details>
      <summary>{props.summary}</summary>
      {props.children}
    </details>
  );
}
export function ArtworkPreview(props: ArtworkPreviewProps) {
  return <img class="yp-artwork-preview" src={props.src} srcset={props.srcset} alt={props.label} />;
}
export function SelectionGrid(props: SelectionGridProps) {
  const name = createUniqueId();
  return (
    <fieldset class="yp-selection-grid">
      <legend>{props.label}</legend>
      <For each={props.items}>
        {(item) => (
          <label>
            <input
              type="radio"
              name={name}
              checked={props.value === item.id}
              onChange={() => props.onChange(item.id)}
            />
            <Show when={item.artwork}>
              <img alt="" src={item.artwork} />
            </Show>
            {item.label}
          </label>
        )}
      </For>
    </fieldset>
  );
}
export function ImageUploadField(props: ImageUploadFieldProps) {
  let input!: HTMLInputElement;
  let active = true;
  onCleanup(() => {
    active = false;
  });
  const [busy, setBusy] = createSignal(false);
  async function select(file?: File) {
    if (!file || busy()) return;
    setBusy(true);
    try {
      await props.onFile(file);
    } catch (error) {
      if (active) props.onError(error);
    } finally {
      if (active) setBusy(false);
    }
  }
  return (
    <>
      <input
        hidden
        type="file"
        ref={(element) => {
          input = element;
        }}
        accept={props.accept}
        onChange={(e) => {
          const file = e.currentTarget.files?.[0];
          e.currentTarget.value = '';
          void select(file);
        }}
      />
      <Button
        type="button"
        size="small"
        disabled={props.disabled || busy()}
        aria-busy={busy()}
        onClick={() => input.click()}
      >
        {props.label}
      </Button>
    </>
  );
}
export function Tooltip(props: TooltipProps) {
  const id = createUniqueId();
  const [open, setOpen] = createSignal(false);
  let trigger: HTMLSpanElement | undefined;
  function position(tip: HTMLSpanElement) {
    const align = () => {
      if (!trigger) return;
      const bounds = trigger.getBoundingClientRect();
      const left = bounds.left + (bounds.width - tip.offsetWidth) / 2;
      tip.style.left = Math.max(6, Math.min(innerWidth - tip.offsetWidth - 6, left)) + 'px';
      tip.style.top =
        Math.max(
          6,
          Math.min(
            innerHeight - tip.offsetHeight - 6,
            bounds.top - tip.offsetHeight - 6 >= 6
              ? bounds.top - tip.offsetHeight - 6
              : bounds.bottom + 6,
          ),
        ) + 'px';
    };
    queueMicrotask(align);
    globalThis.addEventListener('resize', align);
    globalThis.addEventListener('scroll', align, true);
    onCleanup(() => {
      globalThis.removeEventListener('resize', align);
      globalThis.removeEventListener('scroll', align, true);
    });
  }
  return (
    <span
      ref={(el) => {
        trigger = el;
      }}
      aria-label={props.text}
      class="yp-tooltip-anchor"
      tabindex={0}
      aria-describedby={open() ? id : undefined}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
      onPointerEnter={() => setOpen(true)}
      onPointerLeave={() => setOpen(false)}
      onClick={() => setOpen(true)}
      onKeyDown={(e) => {
        if (e.key === 'Escape') setOpen(false);
      }}
    >
      {props.children}
      <Show when={open()}>
        <Portal>
          <span ref={position} id={id} role="tooltip" class="yp-tooltip">
            {props.text}
          </span>
        </Portal>
      </Show>
    </span>
  );
}
export function LocalBadgeChip(props: LocalBadgeChipProps) {
  return (
    <Tooltip text={[props.label, props.description, 'Local badge'].filter(Boolean).join(' · ')}>
      <span class="ubadge row yp-local-chip" style={{ color: props.color }}>
        <Show when={props.image} fallback={props.emoji}>
          <img src={props.image} alt="" />
        </Show>
      </span>
    </Tooltip>
  );
}
export function LinkPreviewCard(props: LinkPreviewCardProps) {
  return (
    <a
      class="yp-link-preview"
      data-ext=""
      href={props.href}
      target="_blank"
      rel="noopener noreferrer nofollow"
      style={{ 'border-inline-start-color': props.accent }}
    >
      <small>{props.site}</small>
      <strong>{props.title}</strong>
      <Show when={props.description}>
        <span>{props.description}</span>
      </Show>
      <Show when={props.image}>
        <img
          src={props.image}
          alt=""
          referrerpolicy="no-referrer"
          classList={{ snapshot: props.snapshot }}
          onError={(e) => {
            e.currentTarget.hidden = true;
          }}
        />
      </Show>
    </a>
  );
}
