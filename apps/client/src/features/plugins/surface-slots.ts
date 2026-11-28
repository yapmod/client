import type { JSX } from 'solid-js';
import { render } from 'solid-js/web';

/** Keep a Solid owner per logical subject, including rows reused by the host virtualizer. */
export function mountSlots<C>(
  selector: string,
  resolve: (element: Element) => { parent: Element; key: string; context: C } | undefined,
  view: (context: C, signal: AbortSignal) => JSX.Element,
) {
  const mounted = new Map<
    Element,
    { parent: Element; host: HTMLElement; key: string; stop(): void }
  >();
  function refresh() {
    const seen = new Set<Element>();
    for (const el of document.querySelectorAll(selector)) {
      const descriptor = resolve(el);
      if (!descriptor) continue;
      const { parent, key, context } = descriptor;
      seen.add(el);
      const existing = mounted.get(el);
      if (existing?.key === key && existing.host.parentElement === parent) continue;
      existing?.stop();
      mounted.delete(el);
      const host = document.createElement('span');
      host.dataset.ypSurface = '';
      const controller = new AbortController();
      parent.append(host);
      try {
        const dispose = render(() => view(context, controller.signal), host);
        mounted.set(el, {
          parent,
          host,
          key,
          stop() {
            controller.abort();
            dispose();
            host.remove();
          },
        });
      } catch (error) {
        controller.abort();
        host.replaceChildren();
        mounted.set(el, { parent, host, key, stop: () => host.remove() });
        console.error('[yapmod] surface render failed', error);
      }
    }
    for (const [el, record] of mounted)
      if (!seen.has(el)) {
        record.stop();
        mounted.delete(el);
      }
  }
  const observer = new MutationObserver((records) => {
    if (
      records.some((r) => !(r.target instanceof Element && r.target.closest('[data-yp-surface]')))
    )
      refresh();
  });
  observer.observe(document.documentElement, {
    subtree: true,
    childList: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['class', 'src', 'srcset', 'data-vkey', 'data-user-id', 'aria-expanded'],
  });
  refresh();
  return {
    refresh,
    stop() {
      observer.disconnect();
      for (const record of mounted.values()) record.stop();
      mounted.clear();
    },
  };
}
