import assert from 'node:assert/strict';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { JSDOM } from 'jsdom';
import { build } from 'vite';
import { dimensions } from '../src/features/plugins/image-dimensions.ts';

test('image dimensions reject truncated files before decoding', () => {
  assert.throws(() => dimensions(new Uint8Array(8), 'image/png'));
  const data = new Uint8Array(24);
  const view = new DataView(data.buffer);
  view.setUint32(12, 0x49484452);
  view.setUint32(16, 4096);
  view.setUint32(20, 2048);
  assert.deepEqual(dimensions(data, 'image/png'), [4096, 2048]);
});

test('host surfaces follow their subject, scope, visibility and lifetime', async (t) => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const buildResult = await build({
    root,
    logLevel: 'silent',
    build: {
      write: false,
      sourcemap: false,
      lib: { entry: 'test/plugin-surfaces-entry.ts', name: 'pluginTest', formats: ['iife'] },
    },
  });
  const dom = new JSDOM('<body/>', {
    url: 'https://yapin.test/',
    runScripts: 'outside-only',
    pretendToBeVisual: true,
  });
  t.after(() => dom.window.close());
  const w = dom.window,
    d = w.document;
  w.IntersectionObserver = class {
    observe(target) {
      this.listener([{ isIntersecting: true, target }]);
    }
    unobserve() {}
    disconnect() {}
    constructor(listener) {
      this.listener = listener;
    }
  };
  w.eval(
    (Array.isArray(buildResult) ? buildResult[0] : buildResult).output[0].code +
      '; window.sdk=pluginTest',
  );
  const api = w.sdk;
  const tick = () => new Promise((resolve) => setTimeout(resolve, 10));
  const listeners = new Set();
  let state = { available: true, user: { id: 'me' }, server: { id: 'a' }, channel: null };
  const context = {
    async subscribe(fn) {
      listeners.add(fn);
      fn(state);
      return () => listeners.delete(fn);
    },
  };
  function change(next) {
    state = next;
    for (const fn of listeners) fn(state);
  }
  await t.test('local image indexes survive a failed migration and serialize edits', async () => {
    const images = new Map();
    let seq = 0;
    let full = true;
    const storage = { badges: [{ id: 'one', image: 'old' }] };
    const assets = {
      async save(data) {
        const id = String(++seq);
        images.set(id, data);
        return id;
      },
      async read(id) {
        return images.get(id);
      },
      async remove(id) {
        images.delete(id);
      },
    };
    const write = (key, val) => {
      if (full) throw new Error('Quota exceeded');
      storage[key] = val;
    };
    const options = {
      key: 'badges',
      imageField: 'image',
      validate: (item) => typeof item?.image === 'string',
    };
    const controller = new w.AbortController();
    const lib = await api.openArtLibrary(assets, storage, write, controller.signal, options);
    await assert.rejects(
      lib.update((items) => items),
      /Quota/,
    );
    assert.equal(images.size, 0);
    assert.equal(storage.badges[0].image, 'old');
    full = false;
    await Promise.all([
      lib.update((items) => [...items, { id: 'two', image: 'other' }]),
      lib.update((items) => items.filter((item) => item.id !== 'one')),
    ]);
    const reopened = await api.openArtLibrary(assets, storage, write, controller.signal, options);
    assert.equal(reopened.items()[0].id, 'two');
    assert.equal(reopened.items()[0].image, 'other');
    assert.equal(images.size, 1);
    controller.abort();
    await assert.rejects(lib.update(() => []));
  });
  await t.test('role actions capture the clicked grant set and outlive the menu', async () => {
    d.body.innerHTML =
      '<div class="pc-roles"><button>Role</button></div><div role="menu" class="role-chip-menu"><span class="role-chip-menu-name">Role</span></div>';
    const anchor = d.querySelector('button'),
      menu = d.querySelector('[role=menu]');
    const role = {
      id: 'role-1',
      server_id: 'a',
      name: 'Role',
      manage_server: false,
      manage_messages: false,
      perms: { speak: true },
    };
    const props = {};
    menu.__reactProps$fixture = props;
    menu.__reactFiber$fixture = {
      memoizedProps: props,
      return: { memoizedProps: { role, anchor, onClose: () => menu.remove() } },
    };
    let selected;
    const stop = api.registerRoleAction('p', {
      id: 'inspect',
      label: 'Inspect',
      onSelect: (r) => {
        selected = r;
      },
    });
    menu.querySelector('button').click();
    await tick();
    assert.equal(selected.roleId, 'role-1');
    assert.equal(selected.signal.aborted, false);
    assert.equal(selected.permissions.find((p) => p.key === 'speak').granted, true);
    anchor.remove();
    await tick();
    assert.equal(selected.signal.aborted, true);
    stop();
  });
  await t.test('recycled member rows discard scoped records and stale writers', async () => {
    d.body.innerHTML =
      '<div class="members-panel"><div data-vkey="member:u"><button class="pick-row">U</button></div></div>';
    const storage = { '["me","a"]': { u: 'old label' } };
    let handle;
    const stop = api.registerAnnotation(context, {
      id: 'label',
      render(member) {
        handle = api.openRecords(storage, member, {
          name: 'alias',
          version: 1,
          legacyKey: '["me","a"]',
          decode: String,
        });
        return handle.get(member.userId) ?? '';
      },
    });
    assert.match(d.body.textContent, /old label/);
    const stale = handle;
    handle.update('u', () => 'updated');
    handle.update('v', () => 'second');
    d.querySelector('[data-vkey]').dataset.vkey = 'member:v';
    await tick();
    assert.match(d.body.textContent, /second/);
    assert.throws(() => stale.update('u', () => 'bad'));
    change({ ...state, server: null });
    assert.equal(d.querySelector('[data-yp-surface]'), null);
    stop();
    change({ ...state, server: { id: 'a' } });
  });
  await t.test('verified profile badges and appearance actions', async () => {
    d.body.innerHTML =
      '<div class="pv2 pv-full" data-user-id="me"><div class="pv-chips"></div><div class="pv-id"></div><div class="pv-avatar"><span class="avatar-clip"><img src="/avatars/me/small"></span></div></div>';
    const stop = api.registerBadges(context, () => [
      { id: 'b', name: 'Local star', icon: '★', color: 'blue' },
    ]);
    assert.match(d.querySelector('.yp-tooltip-anchor').ariaLabel, /Local star/);
    let selected;
    const action = api.registerProfileAction(context, {
      id: 'details',
      label: 'Details',
      surfaces: ['full'],
      onSelect: (c) => {
        selected = c;
      },
    });
    d.querySelector('button').click();
    assert.equal(selected.subjectId, 'me');
    assert.equal(selected.appearance.artwork[0].kind, 'Avatar');
    d.querySelector('.pv2').dataset.userId = 'other';
    await tick();
    assert.equal(d.querySelector('.yp-tooltip-anchor'), null);
    action();
    stop();
    assert.equal(d.querySelector('[data-yp-surface]'), null);
  });
  await t.test('prompt policies dismiss only supported invitations', () => {
    d.body.innerHTML =
      '<div class="creator-ping" role="dialog"><div class="creator-ping-actions"><button class="btn ghost">Close review</button></div></div><div class="desktop-promo" role="dialog"><button class="btn ghost">Later</button></div>';
    let clicks = 0;
    for (const b of d.querySelectorAll('button')) b.onclick = () => clicks++;
    const undo = api.registerPromptPolicy(() => ['offers', 'install']);
    assert.equal(clicks, 1);
    undo();
    assert.equal(d.head.querySelector('style'), null);
  });
  await t.test('link previews respect concealment, dismissal, and original href', async () => {
    d.body.innerHTML =
      '<div class="msg" data-message-id="1"><div class="msg-text"><span class="md-spoiler"><a href="https://a.example/path#time" data-ext>example</a></span></div></div>';
    let enriched = 0;
    const stop = api.registerLinkPreview('plugin', {
      id: 'p',
      describe: () => ({ site: 'Example', title: 'Title' }),
      async enrich() {
        enriched++;
        return { description: 'Details' };
      },
    });
    assert.equal(enriched, 0);
    d.querySelector('.md-spoiler').classList.add('open');
    await tick();
    assert.equal(d.querySelector('.yp-link-preview').hash, '#time');
    assert.equal(enriched, 1);
    const x = d.createElement('button');
    x.className = 'lp-x';
    d.querySelector('.msg').append(x);
    x.click();
    await tick();
    assert.equal(d.querySelector('.yp-link-preview'), null);
    stop();
  });
  await t.test('closing one preview preserves another reader of the same lookup', async () => {
    let fulfill,
      calls = 0;
    w.fetch = (_url, options) => {
      calls++;
      assert.equal(options.credentials, 'omit');
      return new Promise((resolve) => {
        fulfill = resolve;
      });
    };
    const reader = api.createEmbedReader(),
      first = new w.AbortController(),
      second = new w.AbortController();
    const a = reader('https://example.com/p#a', first.signal),
      b = reader('https://example.com/p#b', second.signal);
    first.abort();
    await assert.rejects(a);
    assert.equal(calls, 1);
    fulfill({ ok: true, json: async () => ({ preview: { title: 'shared' } }) });
    assert.equal((await b).title, 'shared');
  });
  await t.test('decoration picker previews, applies and restores the current account', async () => {
    d.body.innerHTML =
      '<div class="user-bar"><div class="who"><span class="avatar"></span></div></div><div class="modal deco-dialog"><div class="deco-tabs"><button class="on">Included</button></div><div class="deco-left"></div><div class="deco-right"><div class="avatar"></div></div><div class="modal-foot"></div></div>';
    const [selected, setSelected] = api.createSignal(null);
    const image = 'data:image/png;base64,YQ==';
    const stop = api.registerDecorationSource(
      'p',
      context,
      { getLoaded: async () => ({ status: 'not-loaded' }) },
      {
        id: 's',
        label: 'Local',
        items: () => [{ id: 'star', name: 'Star', image }],
        applied: selected,
        apply: (account, id) => {
          assert.equal(account, 'me');
          setSelected(id);
        },
        import: async () => '',
        remove() {},
      },
    );
    const button = (text) =>
      [...d.querySelectorAll('button')].find((el) => el.textContent === text);
    button('Local').click();
    button('Star').click();
    assert.equal(selected(), null);
    button('Apply locally').click();
    assert.equal(selected(), 'star');
    assert.ok(
      d
        .querySelector('.who .avatar')
        .getAttributeNames()
        .some((name) => name.startsWith('data-yp-local-avatar')),
    );
    button('Use account decoration').click();
    assert.equal(selected(), null);
    stop();
    assert.equal(d.querySelector('.ym-local-tab'), null);
  });
});
