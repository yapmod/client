import type { LinkPreviewProvider, EmbedPreview } from '@yapmod/types';
import { LinkPreviewCard } from '@yapmod/ui';
import { createEffect, createRoot, createSignal, onCleanup } from 'solid-js';
import { render } from 'solid-js/web';

function webUrl(value: unknown) {
  if (typeof value !== 'string') return;
  try {
    const url = new URL(value);
    if (/^https?:$/.test(url.protocol) && !url.username && !url.password) return url;
  } catch {
    /* Invalid links can't be previewed. */
  }
}

async function fetchEmbedPreview(value: string, signal: AbortSignal): Promise<EmbedPreview> {
  const url = webUrl(value);
  if (!url) throw new TypeError('Invalid preview URL.');
  url.hash = '';
  const response = await fetch('/api/embed?url=' + encodeURIComponent(url.href), {
    signal,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
  });
  if (!response.ok) throw new Error('Preview unavailable.');
  const data: unknown = (await response.json()).preview;
  if (!data || typeof data !== 'object') return {};
  const entry = data as Record<string, unknown>;
  const image = webUrl(entry.thumbnail);
  return {
    title: typeof entry.title === 'string' ? entry.title : undefined,
    description: typeof entry.description === 'string' ? entry.description : undefined,
    image: image?.protocol === 'https:' ? image.href : undefined,
  };
}

interface EmbedJob {
  controller: AbortController;
  promise: Promise<EmbedPreview>;
  readers: number;
  expires: number;
  settled: boolean;
}
export function createEmbedReader() {
  const jobs = new Map<string, EmbedJob>();
  async function getPreview(value: string, signal: AbortSignal) {
    signal.throwIfAborted();
    const url = webUrl(value);
    if (!url) throw new TypeError('Invalid preview URL.');
    url.hash = '';
    const key = url.href;
    let job = jobs.get(key);
    if (!job || job.expires <= Date.now()) {
      const controller = new AbortController();
      const current: EmbedJob = {
        controller,
        readers: 0,
        settled: false,
        expires: Date.now() + 300000,
        promise: Promise.resolve({}),
      };
      const timeout = globalThis.setTimeout(() => controller.abort(), 8000);
      current.promise = fetchEmbedPreview(key, controller.signal)
        .catch((error) => {
          if (jobs.get(key) === current) jobs.delete(key);
          throw error;
        })
        .finally(() => {
          current.settled = true;
          clearTimeout(timeout);
        });
      if (jobs.size >= 200) {
        const first = jobs.keys().next().value;
        if (first !== undefined) jobs.delete(first);
      }
      jobs.set(key, current);
      job = current;
    }
    const target = job;
    target.readers++;
    return new Promise<EmbedPreview>((resolve, reject) => {
      let active = true;
      function done() {
        if (!active) return false;
        active = false;
        signal.removeEventListener('abort', abort);
        target.readers--;
        if (!target.readers && !target.settled) {
          target.controller.abort();
          if (jobs.get(key) === target) jobs.delete(key);
        }
        return true;
      }
      function abort() {
        if (done()) reject(signal.reason);
      }
      signal.addEventListener('abort', abort, { once: true });
      target.promise.then(
        (v) => {
          if (done()) resolve({ ...v });
        },
        (err) => {
          if (done()) reject(err);
        },
      );
    });
  }
  return getPreview;
}

const providers = new Map<string, LinkPreviewProvider>();
let teardown: (() => void) | undefined;
let refreshAll: (() => void) | undefined;
function mount() {
  const mounted = new Map<Element, { key: string; host: Element; dispose: () => void }>();
  const dismissed = new WeakMap<Element, string>();
  const jobs = new Map<Element, () => void>();
  const visible = new IntersectionObserver((entries) => {
    for (const entry of entries)
      if (entry.isIntersecting) {
        visible.unobserve(entry.target);
        jobs.get(entry.target)?.();
        jobs.delete(entry.target);
      }
  });
  function remove(row: Element) {
    mounted.get(row)?.dispose();
    mounted.delete(row);
  }
  function refresh(row: Element) {
    const body = row.querySelector('.msg-text');
    const native = new Set(
      [...row.querySelectorAll<HTMLAnchorElement>('.lp a[href]')].map((a) => a.href),
    );
    for (const image of row.querySelectorAll<HTMLImageElement>('.msg-linkimgs img'))
      native.add(image.src);
    const urls = new Map<string, { provider: LinkPreviewProvider; id: string }>();
    const revision = JSON.stringify([row.getAttribute('data-message-id'), body?.textContent]);
    if (body && !row.querySelector('.lp[aria-hidden="true"]') && dismissed.get(row) !== revision) {
      for (const anchor of body.querySelectorAll<HTMLAnchorElement>('a[data-ext][href]')) {
        if (anchor.closest('.md-spoiler:not(.open),.msg-long[data-tall]:not(.open)')) continue;
        const url = webUrl(anchor.href);
        if (!url || native.has(url.href) || urls.has(url.href)) continue;
        for (const [id, provider] of providers) {
          try {
            if (!provider.match || provider.match(url)) {
              urls.set(url.href, { provider, id });
              break;
            }
          } catch (e) {
            console.error('[yapmod] preview match failed', e);
          }
        }
        if (urls.size === 4) break;
      }
    }
    const key = JSON.stringify([revision, ...[...urls].map(([href, p]) => [href, p.id])]);
    if (mounted.get(row)?.key === key && mounted.get(row)?.host.isConnected) return;
    remove(row);
    if (!urls.size || !body) return;
    const host = document.createElement('div');
    host.dataset.ypPreviews = '';
    body.after(host);
    const owners: (() => void)[] = [];
    for (const [href, { provider }] of urls) {
      const item = document.createElement('div');
      host.append(item);
      const url = new URL(href);
      try {
        const card = provider.describe(new URL(href));
        const controller = new AbortController();
        const [details, setDetails] = createSignal<EmbedPreview>({});
        const dispose = render(
          () => (
            <LinkPreviewCard
              href={href}
              site={card.site}
              title={details().title || card.title}
              accent={card.accent}
              image={details().image || card.image}
              description={details().description}
              snapshot={details().snapshot}
            />
          ),
          item,
        );
        jobs.set(item, () => {
          if (provider.enrich)
            void Promise.resolve()
              .then(() => provider.enrich!(url, controller.signal))
              .then((value) => {
                if (!controller.signal.aborted) {
                  const permitted = !value.snapshot || provider.externalSnapshots?.enabled();
                  const image = permitted && webUrl(value.image);
                  setDetails({
                    ...value,
                    image: image && image.protocol === 'https:' ? image.href : undefined,
                  });
                }
              })
              .catch((error) => {
                if (!controller.signal.aborted)
                  console.debug('[yapmod] link enrichment unavailable', error);
              });
        });
        visible.observe(item);
        owners.push(() => {
          controller.abort();
          visible.unobserve(item);
          jobs.delete(item);
          dispose();
        });
      } catch (e) {
        console.error('[yapmod] preview card failed', e);
        item.remove();
      }
    }
    mounted.set(row, {
      key,
      host,
      dispose: () => {
        owners.forEach((stop) => stop());
        host.remove();
      },
    });
  }
  function all() {
    for (const row of document.querySelectorAll('.msg')) refresh(row);
  }
  refreshAll = () => {
    for (const row of mounted.keys()) remove(row);
    all();
  };
  function click(event: Event) {
    const row = event.target instanceof Element && event.target.closest('.lp-x')?.closest('.msg');
    if (row) {
      dismissed.set(
        row,
        JSON.stringify([
          row.getAttribute('data-message-id'),
          row.querySelector('.msg-text')?.textContent,
        ]),
      );
      remove(row);
    }
  }
  document.addEventListener('click', click, true);
  const observer = new MutationObserver((records) => {
    const rows = new Set<Element>();
    for (const record of records) {
      const target = record.target instanceof Element ? record.target : record.target.parentElement;
      if (target?.closest('[data-yp-previews]')) continue;
      const row = target?.closest('.msg');
      if (row) rows.add(row);
      for (const node of record.addedNodes)
        if (node instanceof Element && !row) {
          if (node.matches('.msg')) rows.add(node);
          for (const child of node.querySelectorAll('.msg')) rows.add(child);
        }
    }
    for (const row of mounted.keys()) if (!row.isConnected) remove(row);
    for (const row of rows) if (row.isConnected) refresh(row);
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    characterData: true,
    attributes: true,
    attributeFilter: ['href', 'class', 'data-tall', 'aria-hidden', 'src', 'data-message-id'],
  });
  all();
  return () => {
    observer.disconnect();
    visible.disconnect();
    document.removeEventListener('click', click, true);
    for (const row of mounted.keys()) remove(row);
    refreshAll = undefined;
  };
}
export function registerLinkPreview(plugin: string, provider: LinkPreviewProvider) {
  const key = JSON.stringify([plugin, provider.id]);
  if (providers.has(key)) throw new Error('Duplicate preview provider.');
  return createRoot<() => void>((dispose) => {
    providers.set(key, provider);
    createEffect(() => {
      provider.preferences?.();
      provider.externalSnapshots?.enabled();
      if (teardown) refreshAll?.();
      else teardown = mount();
    });
    onCleanup(() => {
      providers.delete(key);
      if (providers.size) refreshAll?.();
      else {
        teardown?.();
        teardown = undefined;
      }
    });
    return dispose;
  });
}
