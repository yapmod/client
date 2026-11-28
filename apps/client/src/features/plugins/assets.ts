import { openArtLibrary } from './art-library';
import { dimensions } from './image-dimensions';
import type { ImageImportOptions, PluginAssets } from '@yapmod/types';
import type { PluginScope } from './scope';

export async function importImage(file: File, options: ImageImportOptions): Promise<string> {
  const { signal } = options;
  signal?.throwIfAborted();
  if (
    !Number.isInteger(options.maxEdge) ||
    options.maxEdge < 1 ||
    options.maxEdge > 2048 ||
    !Number.isSafeInteger(options.maxOutputBytes) ||
    options.maxOutputBytes < 1
  )
    throw new TypeError('Invalid image bounds.');
  if (file.size > 16 * 1024 * 1024) throw new Error('Choose an image under 16 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  signal?.throwIfAborted();
  const matches = (offset: number, signature: readonly number[]) =>
    signature.every((byte, i) => bytes[offset + i] === byte);
  const mime = matches(0, [137, 80, 78, 71, 13, 10, 26, 10])
    ? 'image/png'
    : matches(0, [255, 216, 255])
      ? 'image/jpeg'
      : matches(0, [82, 73, 70, 70]) && matches(8, [87, 69, 66, 80])
        ? 'image/webp'
        : undefined;
  if (!mime || !options.accept.includes(mime)) throw new Error('Unsupported image format.');
  const [width, height] = dimensions(bytes, mime);
  if (!width || !height || width * height > 16777216)
    throw new Error('Choose an image under 16 megapixels.');
  const src = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = src;
    await image.decode();
    signal?.throwIfAborted();
    if (
      !image.naturalWidth ||
      !image.naturalHeight ||
      image.naturalWidth * image.naturalHeight > 16777216
    )
      throw new Error('Choose an image under 16 megapixels.');
    const scale = Math.min(1, options.maxEdge / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Image preview unavailable.');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const data = canvas.toDataURL(options.format, 0.72);
    if (
      !data.startsWith('data:' + options.format + ';base64,') ||
      data.length > options.maxOutputBytes
    )
      throw new Error('Image exceeds the storage limit.');
    return data;
  } finally {
    URL.revokeObjectURL(src);
  }
}

/** Store only resized, raster data in the plugin's IndexedDB namespace. */
export function createAssets(
  plugin: string,
  scope: PluginScope,
  storage: Record<string, unknown>,
  commit: (key: string, value: unknown) => void,
): PluginAssets {
  let db: Promise<IDBDatabase> | undefined;
  const lifetime = new AbortController();
  scope.onDispose(() => {
    lifetime.abort();
    void db?.then(
      (value) => value.close(),
      () => {},
    );
  });
  function connect() {
    if (!db)
      db = new Promise<IDBDatabase>((resolve, reject) => {
        const open = indexedDB.open('yapmod.plugin-assets.v1', 1);
        open.onupgradeneeded = () => open.result.createObjectStore('assets');
        open.onsuccess = () => resolve(open.result);
        open.onerror = () => reject(open.error);
      }).catch((error) => {
        db = undefined;
        throw error;
      });
    return db;
  }
  async function operation<T>(
    mode: IDBTransactionMode,
    run: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> {
    lifetime.signal.throwIfAborted();
    const database = await connect();
    lifetime.signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const tx = database.transaction('assets', mode);
      const request = run(tx.objectStore('assets'));
      const abort = () => tx.abort();
      lifetime.signal.addEventListener('abort', abort, { once: true });
      const finish = () => lifetime.signal.removeEventListener('abort', abort);
      tx.oncomplete = () => {
        finish();
        resolve(request.result);
      };
      tx.onabort = () => {
        finish();
        reject(tx.error || new Error('Asset transaction aborted.'));
      };
    });
  }
  return {
    openLibrary(options) {
      return openArtLibrary(this, storage, commit, lifetime.signal, options);
    },
    importImage(file, options) {
      return importImage(file, {
        ...options,
        signal: options.signal
          ? AbortSignal.any([options.signal, lifetime.signal])
          : lifetime.signal,
      });
    },
    async save(data) {
      if (data.length > 2000000 || !/^data:image\/(png|webp);base64,[A-Za-z0-9+/]+=*$/.test(data))
        throw new Error('Invalid local image.');
      const id = crypto.randomUUID();
      await operation('readwrite', (store) => store.add(data, [plugin, id]));
      return id;
    },
    async read(id) {
      const result: unknown = await operation('readonly', (store) => store.get([plugin, id]));
      return typeof result === 'string' ? result : undefined;
    },
    async remove(id) {
      await operation('readwrite', (store) => store.delete([plugin, id]));
    },
  };
}
