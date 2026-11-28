import type { RecordScope, ScopedRecords } from '@yapmod/types';

export function openRecords<T>(
  storage: Record<string, unknown>,
  owner: RecordScope,
  options: {
    name: string;
    version: number;
    decode(value: unknown): T;
    migrate?(value: unknown, version: number): unknown;
    legacyKey?: string;
  },
  commit: (key: string, value: unknown) => void = (key, value) => {
    storage[key] = value;
  },
): ScopedRecords<T> {
  const { name, version } = options;
  if (!name.trim() || !Number.isInteger(version) || version < 1)
    throw new TypeError('Invalid scoped storage name or version.');
  if (owner.serverId && !owner.accountId)
    throw new TypeError('A server scope requires an account.');
  const key = JSON.stringify(['records', name, owner.accountId, owner.serverId]);
  function load(): Record<string, unknown> {
    owner.signal.throwIfAborted();
    const raw = storage[key];
    let entries: unknown;
    if (raw === undefined) entries = options.legacyKey ? storage[options.legacyKey] : undefined;
    else if (raw && typeof raw === 'object' && 'version' in raw && 'entries' in raw) {
      if (raw.version === version) entries = raw.entries;
      else if (typeof raw.version === 'number' && raw.version < version && options.migrate)
        entries = options.migrate(raw.entries, raw.version);
      else throw new Error('Unsupported scoped storage version.');
    } else throw new Error('Invalid scoped storage record.');
    return entries && typeof entries === 'object' && !Array.isArray(entries)
      ? (entries as Record<string, unknown>)
      : {};
  }
  return {
    get(id) {
      const fields = load();
      return Object.hasOwn(fields, id) ? options.decode(fields[id]) : undefined;
    },
    update(id, change) {
      const fields = load();
      const next = { ...fields };
      const value = change(Object.hasOwn(fields, id) ? options.decode(fields[id]) : undefined);
      if (value === undefined) delete next[id];
      else
        Object.defineProperty(next, id, {
          enumerable: true,
          configurable: true,
          writable: true,
          value,
        });
      owner.signal.throwIfAborted();
      commit(key, { version, entries: next });
    },
  };
}
