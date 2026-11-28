import { createSignal } from 'solid-js';
import type { PluginAssets } from '@yapmod/types';

/** Atomically commit the index after new assets have been written. Legacy inline art stays readable. */
export async function openArtLibrary<T extends { id: string }>(
  assets: PluginAssets,
  storage: Record<string, unknown>,
  commit: (key: string, value: unknown) => void,
  signal: AbortSignal,
  options: { key: string; imageField: keyof T & string; validate(value: unknown): value is T },
) {
  const { key, imageField, validate } = options;
  const saved = storage[key];
  const refs = new Map<string, string>();
  const initial: T[] = [];
  if (saved !== undefined && !Array.isArray(saved)) throw new Error('Invalid artwork library.');
  for (const row of saved ?? []) {
    if (!row || typeof row !== 'object') continue;
    const copy = { ...row };
    const ref = copy[imageField];
    if (ref && typeof ref === 'object' && typeof ref.localAsset === 'string') {
      const image = await assets.read(ref.localAsset);
      if (!image) throw new Error('A saved image is unavailable.');
      copy[imageField] = image;
      refs.set(copy.id, ref.localAsset);
    }
    if (validate(copy)) initial.push(copy);
  }
  signal.throwIfAborted();
  const [items, setItems] = createSignal<readonly T[]>(initial);
  let queue = Promise.resolve();
  function update(change: (current: readonly T[]) => readonly T[]) {
    const work = queue.then(async () => {
      signal.throwIfAborted();
      const previous = new Map(items().map((item) => [item.id, item]));
      const next = change(items());
      if (
        next.some((item) => !validate(item)) ||
        new Set(next.map((item) => item.id)).size !== next.length
      )
        throw new Error('Invalid artwork entry.');
      const created: string[] = [];
      const nextRefs = new Map<string, string>();
      try {
        const index = [];
        for (const item of next) {
          const data = item[imageField];
          if (typeof data !== 'string' || !data) {
            index.push(item);
            continue;
          }
          let ref = previous.get(item.id)?.[imageField] === data ? refs.get(item.id) : undefined;
          if (!ref) {
            ref = await assets.save(data);
            created.push(ref);
          }
          nextRefs.set(item.id, ref);
          index.push({ ...item, [imageField]: { localAsset: ref } });
        }
        signal.throwIfAborted();
        commit(key, index);
      } catch (error) {
        await Promise.allSettled(created.map((ref) => assets.remove(ref)));
        throw error;
      }
      const old = new Set(refs.values());
      refs.clear();
      for (const [id, ref] of nextRefs) {
        refs.set(id, ref);
        old.delete(ref);
      }
      setItems(() => next);
      await Promise.allSettled([...old].map((ref) => assets.remove(ref)));
    });
    queue = work.catch(() => {});
    return work;
  }
  return { items, update };
}
