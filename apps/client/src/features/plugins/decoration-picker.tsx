import { showToast } from '../../lib/toast';
import { createEffect, createRoot, untrack, createSignal, For, onCleanup, Show } from 'solid-js';
import { Button, Icon, ImageUploadField, Select } from '@yapmod/ui';
import type { DecorationSource, PluginContext, PluginMessages } from '@yapmod/types';
import { observeElements } from './observe';
import { appendStyle } from '@yapmod/ui';

function overlayCss(selector: string, image: string) {
  return `
    ${selector} > .avatar-deco, ${selector}::before { display:none !important }
    ${selector}::after {
      content:""; position:absolute; inset:-25%; width:auto; height:auto; border:0; border-radius:0;
      background:${image} center / contain no-repeat; animation:none; transform:none;
      filter:none; box-shadow:none; opacity:1; pointer-events:none; z-index:1;
    }`;
}

const dialogSelector = '.modal.deco-dialog';
const css = `
.deco-dialog .ym-local-only[hidden],
.deco-dialog:not(.ym-local-active) .ym-local-only,
.ym-local-active .deco-scroll:not(.ym-local-only),
.ym-local-active .deco-meta:not(.ym-local-only),
.ym-local-active .modal-foot > button:not(.ghost,.ym-local-only) { display:none !important }
${overlayCss('.ym-local-active .deco-right .avatar', 'var(--ym-local-image,none)')}
.deco-dialog .ym-local-art { width:40px; height:40px; object-fit:contain }
.deco-dialog .ym-local-actions { display:flex; flex-wrap:wrap; justify-content:center; gap:6px }
.deco-dialog .ym-local-tile { overflow-wrap:anywhere }
`;

function attach(
  dialog: Element,
  dispose: () => void,
  appearance: {
    applied: () => string;
    apply: (id: string) => void;
    account: () => string | undefined;
  },
  source: DecorationSource,
  libraries: () => readonly { id: string; label: string }[],
  selectLibrary: (key: string) => void,
) {
  const designs = source.items;
  const owner = appearance.account();
  if (!owner) return;
  const tabs = dialog.querySelector('.deco-tabs');
  const left = dialog.querySelector('.deco-left');
  const right = dialog.querySelector<HTMLElement>('.deco-right');
  const footer = dialog.querySelector('.modal-foot');
  if (!tabs || !left || !right || !footer) return;

  const [active, setActive] = createSignal(false);
  const [id, setId] = createSignal(appearance.applied());

  const selected = () => designs().find((item) => item.id === id());
  let previousTab: Element | null = null;
  let alive = true;

  function enter() {
    if (disposedPicker.has(dialog)) disposedPicker.delete(dialog);
    if (!active()) {
      previousTab = tabs!.querySelector('button.on');
      previousTab?.classList.remove('on');
    }
    setActive(true);
  }

  function leave() {
    if (!active()) return;
    previousTab?.classList.add('on');
    previousTab = null;
    setActive(false);
  }

  function onNativeClick(event: Event) {
    const button = event.target instanceof Element ? event.target.closest('button') : null;
    if (
      button &&
      !button.classList.contains('ym-local-tab') &&
      (tabs!.contains(button) || button.matches('.deco-make-btn'))
    )
      leave();
  }

  async function upload(file?: File) {
    if (!file || !alive) return;
    try {
      const imported = await source.import(file);
      if (alive && appearance.account() === owner) setId(imported);
    } catch (error) {
      if (alive)
        showToast(error instanceof Error ? error.message : 'Could not import that image.', 'error');
    }
  }

  const save = (
    <Button
      class="ym-local-only"
      disabled={!selected() || id() === appearance.applied()}
      onClick={() => {
        if (owner === appearance.account()) appearance.apply(id());
      }}
    >
      {selected() && id() === appearance.applied() ? 'Applied locally' : 'Apply locally'}
    </Button>
  ) as HTMLButtonElement;
  const reset = (
    <Button
      class="ym-local-only"
      variant="ghost"
      hidden={!appearance.applied()}
      onClick={() => {
        if (owner !== appearance.account()) return;
        appearance.apply('');
        setId('');
      }}
    >
      Use account decoration
    </Button>
  ) as HTMLButtonElement;
  const tab = (
    <button
      type="button"
      class="ym-local-tab"
      classList={{ on: active() }}
      aria-pressed={active()}
      onClick={enter}
    >
      {source.label}
    </button>
  ) as HTMLButtonElement;
  const shortcut = (
    <button type="button" class="fx-pick-opt ym-local-tile" onClick={enter}>
      <Icon name="upload" size={32} />
      {source.label}
    </button>
  ) as HTMLButtonElement;
  const library = (
    <div class="deco-scroll ym-local-only">
      <div class="fx-pick">
        <button
          type="button"
          class="fx-pick-opt"
          classList={{ on: !selected() }}
          aria-pressed={!selected()}
          onClick={() => setId('')}
        >
          <Icon name="upload" size={32} />
          {source.label} design
        </button>
        <For each={designs()}>
          {(item) => (
            <button
              type="button"
              class="fx-pick-opt ym-local-tile"
              classList={{ on: id() === item.id }}
              aria-pressed={id() === item.id}
              onClick={() => setId(item.id)}
            >
              <img class="ym-local-art" src={item.image} alt="" />
              {item.name}
            </button>
          )}
        </For>
      </div>
    </div>
  ) as HTMLElement;
  const meta = (
    <div class="deco-meta ym-local-only">
      <Show when={libraries().length > 1}>
        <Select
          aria-label="Local library"
          value={source.id}
          options={libraries().map((lib) => ({ value: lib.id, label: lib.label }))}
          onChange={(id) => {
            disposedPicker.add(dialog);
            selectLibrary(id);
          }}
        />
      </Show>
      <span class="deco-meta-kicker">{source.label}</span>
      <b>{selected()?.name ?? 'Local design'}</b>
      <div class="ym-local-actions">
        <ImageUploadField
          label="Upload local design"
          accept="image/png,image/webp,image/jpeg"
          onFile={upload}
          onError={() => showToast('Image import failed.', 'error')}
        />
        <Show when={selected()}>
          {(item) => (
            <Button
              size="small"
              variant="ghost"
              onClick={async () => {
                const removed = item().id;
                try {
                  await source.remove(removed);
                  if (alive && appearance.account() === owner) {
                    if (removed === appearance.applied()) appearance.apply('');
                    setId('');
                  }
                } catch {
                  if (alive) showToast('Could not remove the design.', 'error');
                }
              }}
            >
              Remove
            </Button>
          )}
        </Show>
      </div>
    </div>
  ) as HTMLElement;

  function placeShortcut() {
    const none = dialog.querySelector(
      '.deco-scroll:not(.ym-local-only) .fx-pick > button:first-child',
    );
    if (none?.textContent?.trim() === 'None' && none.nextElementSibling !== shortcut)
      none.after(shortcut);
    else if (none?.textContent?.trim() !== 'None') shortcut.remove();
  }

  tabs.append(tab);
  left.append(library);
  right.append(meta);
  footer.append(reset, save);
  placeShortcut();
  if (disposedPicker.has(dialog)) enter();
  const gridChanges = new MutationObserver(placeShortcut);
  gridChanges.observe(left, { childList: true, subtree: true, characterData: true });
  // The host removes the entire modal on Cancel, Escape or navigation.
  const removal = new MutationObserver(() => {
    if (!dialog.isConnected) dispose();
  });
  removal.observe(document.body, { childList: true, subtree: true });
  dialog.addEventListener('click', onNativeClick, true);
  createEffect(() => {
    dialog.classList.toggle('ym-local-active', active());
    const image = selected()?.image;
    if (active() && image) right.style.setProperty('--ym-local-image', 'url("' + image + '")');
    else right.style.removeProperty('--ym-local-image');
  });
  onCleanup(() => {
    alive = false;
    gridChanges.disconnect();
    removal.disconnect();
    dialog.removeEventListener('click', onNativeClick, true);
    previousTab?.classList.add('on');
    dialog.classList.remove('ym-local-active');
    right.style.removeProperty('--ym-local-image');
    for (const node of [tab, shortcut, library, meta, reset, save]) node.remove();
  });
}

// The host picker has one active local provider tab. Additional sources are rendered by the same tab.
function mountDecorationSource(
  context: PluginContext,
  messages: Pick<PluginMessages, 'getLoaded'>,
  source: DecorationSource,
  libraries: () => readonly { id: string; label: string }[],
  selectLibrary: (key: string) => void,
  selectedSource: (account: string) => boolean,
  choose: (account: string) => void,
) {
  return createRoot<() => void>((dispose) => {
    const [account, setAccount] = createSignal<string>();
    let active = true;
    let unsubscribe: (() => void) | undefined;
    void context
      .subscribe((state) => setAccount(state.available ? state.user?.id : undefined))
      .then((fn) => {
        if (active) unsubscribe = fn;
        else fn();
      })
      .catch(() => {});
    onCleanup(() => {
      active = false;
      unsubscribe?.();
    });
    const sheet = appendStyle(css);
    onCleanup(() => sheet.remove());
    const appearance = {
      account,
      applied: () => {
        const user = account();
        return user && selectedSource(user) ? (source.applied(user) ?? '') : '';
      },
      apply(id: string) {
        const user = account();
        if (user) {
          source.apply(user, id || null);
          choose(user);
        }
      },
    };
    createEffect(() => {
      const user = account();
      if (!user) return;
      const selected = source.items().find((item) => item.id === source.applied(user));
      if (
        !selectedSource(user) ||
        !selected ||
        !/^data:image\/(?:png|webp);base64,[A-Za-z0-9+/]+=*$/.test(selected.image)
      )
        return;
      const marked = new Set<Element>();
      const attr = 'data-yp-local-avatar-' + crypto.randomUUID();
      const selector = '.avatar:not(:where(.deco-dialog *, .cpk-dialog *))';
      const resolved = new Map<string, string | null>();
      let alive = true;
      function refresh() {
        const visibleMessages = new Set<string>();
        for (const old of marked)
          if (!old.isConnected) {
            old.removeAttribute(attr);
            marked.delete(old);
          }
        for (const avatar of document.querySelectorAll(selector)) {
          const row = avatar.closest('[data-vkey^="member:"]');
          const message = avatar
            .closest('.msg-gutter')
            ?.closest<HTMLElement>('.msg[data-message-id]')?.dataset.messageId;
          if (message) visibleMessages.add(message);
          const photo = avatar.querySelector<HTMLImageElement>(':scope > .avatar-clip > img');
          const photoOwner =
            photo &&
            new URL(photo.src, location.href).pathname.match(/^\/avatars\/([\w-]+)\//)?.[1];
          const self =
            !!avatar.closest('.user-bar .who, .profile-editor .pv-preview') ||
            row?.getAttribute('data-vkey')?.slice(7) === user ||
            photoOwner === user ||
            (message && resolved.get(message) === user);
          if (self) {
            avatar.setAttribute(attr, '');
            marked.add(avatar);
          } else {
            avatar.removeAttribute(attr);
            marked.delete(avatar);
          }
          if (message && !resolved.has(message)) {
            resolved.set(message, null);
            void messages
              .getLoaded(message)
              .then((result) => {
                if (alive && result.status === 'found' && result.message.authorId) {
                  resolved.set(message, result.message.authorId);
                  refresh();
                }
              })
              .catch(() => {});
          }
        }
        for (const id of resolved.keys()) if (!visibleMessages.has(id)) resolved.delete(id);
      }
      const rule = appendStyle(overlayCss('[' + attr + ']', 'url("' + selected.image + '")'));
      const observer = new MutationObserver(refresh);
      observer.observe(document.documentElement, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['class', 'src', 'data-message-id', 'data-vkey'],
      });
      refresh();
      onCleanup(() => {
        alive = false;
        observer.disconnect();
        rule.remove();
        for (const node of marked) node.removeAttribute(attr);
      });
    });
    createEffect(() => {
      if (!account() || source.id !== activeLibrary()) return;
      let close: (() => void) | undefined;
      const stop = observeElements(dialogSelector, (dialog) => {
        close?.();
        close = createRoot((end) => {
          untrack(() => attach(dialog, end, appearance, source, libraries, selectLibrary));
          return end;
        });
      });
      onCleanup(() => {
        stop();
        close?.();
      });
    });
    return dispose;
  });
}

const disposedPicker = new WeakSet<Element>();
const [libraryList, setLibraryList] = createSignal<readonly { id: string; label: string }[]>([]);
const [activeLibrary, setActiveLibrary] = createSignal('');
const key = 'yapmod.appearance.providers.v1';
function readAssignments(): Record<string, string> {
  try {
    const value = JSON.parse(localStorage.getItem(key) ?? '{}');
    return value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value).filter(
            (entry): entry is [string, string] => typeof entry[1] === 'string',
          ),
        )
      : {};
  } catch {
    return {};
  }
}
const [assignments, setAssignments] = createSignal(readAssignments());
export function registerDecorationSource(
  plugin: string,
  context: PluginContext,
  messages: Pick<PluginMessages, 'getLoaded'>,
  source: DecorationSource,
) {
  const id = JSON.stringify([plugin, source.id]);
  if (libraryList().some((lib) => lib.id === id)) throw new Error('Duplicate decoration source.');
  setLibraryList([...libraryList(), { id, label: source.label }]);
  if (!activeLibrary()) setActiveLibrary(id);
  const stop = mountDecorationSource(
    context,
    messages,
    { ...source, id },
    libraryList,
    setActiveLibrary,
    (account) => {
      const explicit = assignments()[account];
      return explicit ? explicit === id : libraryList()[0]?.id === id;
    },
    (account) => {
      const next = { ...readAssignments(), [account]: id };
      localStorage.setItem(key, JSON.stringify(next));
      setAssignments(next);
    },
  );
  let active = true;
  return () => {
    if (!active) return;
    active = false;
    stop();
    setLibraryList(libraryList().filter((lib) => lib.id !== id));
    if (activeLibrary() === id) setActiveLibrary(libraryList()[0]?.id ?? '');
  };
}
