import { targetLifetime } from './target-lifetime';
import type {
  AppContextState,
  PluginContext,
  ProfileAction,
  ProfileSurface,
  ProfileAppearance,
  LocalProfileBadge,
  MemberAnnotation,
} from '@yapmod/types';
import { Button, LocalBadgeChip } from '@yapmod/ui';
import { For } from 'solid-js';
import { mountSlots } from './surface-slots';
const profileSelector = '.pv2:is(.pv-full, .pv-pop, .pv-preview)';
function imageSource(image: HTMLImageElement | null) {
  return image?.currentSrc || image?.getAttribute('src') || undefined;
}

function decorationRow(profile: Element) {
  if (!profile.matches('.pv-preview')) return;
  const rows = profile
    .closest('.profile-editor')
    ?.querySelectorAll<HTMLButtonElement>('button.pe-row[aria-haspopup="dialog"]');
  const native = profile
    .closest('.profile-editor')
    ?.querySelector<HTMLButtonElement>(
      'button[aria-controls="avatar-decoration-picker"], button[data-decoration-picker]',
    );
  if (native) return native;
  return Array.from(rows ?? []).find(
    (row) => row.querySelector('.pe-row-main > span')?.textContent?.trim() === 'Avatar decoration',
  );
}

function readRole(button: Element) {
  const icon = button.querySelector('.role-icon');
  const svg = icon?.querySelector('svg');
  // An image document keeps native gradient IDs and artwork isolated from the page.
  const iconSrc =
    imageSource(icon?.querySelector('img') ?? button.querySelector('img.role-icon')) ??
    (svg &&
      'data:image/svg+xml;charset=utf-8,' +
        encodeURIComponent(new XMLSerializer().serializeToString(svg)));
  const name =
    Array.from(button.childNodes)
      .filter((node) => node.nodeType === Node.TEXT_NODE)
      .map((node) => node.textContent)
      .join('')
      .trim() ||
    button.getAttribute('aria-label') ||
    'Role';
  const dot = button.querySelector('.pc-role-dot, .role-dot');
  const color = dot && getComputedStyle(dot).backgroundColor;
  const channels = color?.match(/^rgb\((\d+), (\d+), (\d+)\)$/);
  const value = channels
    ? '#' +
      channels
        .slice(1)
        .map((n) => Number(n).toString(16).padStart(2, '0'))
        .join('')
    : color && color !== 'rgba(0, 0, 0, 0)'
      ? color
      : undefined;
  return { name, iconSrc: iconSrc ?? undefined, iconText: icon?.textContent?.trim(), color: value };
}

// Animated banners can expose only a painted canvas. Copy its current frame
// while the profile is open, without reading pixels or moving the host canvas.
function bannerPreview(profile: Element) {
  const banner = profile.querySelector<HTMLElement>('.pv-banner .banner');
  if (!banner) return;
  const canvas = banner.querySelector('canvas');
  const style = getComputedStyle(banner);
  if (canvas?.width && canvas.height) {
    const frame = document.createElement('canvas');
    frame.width = canvas.width;
    frame.height = canvas.height;
    frame.setAttribute('role', 'img');
    frame.setAttribute('aria-label', 'Banner');
    const context = frame.getContext('2d');
    if (context) {
      context.drawImage(canvas, 0, 0);
      return frame;
    }
  }
  if (style.backgroundImage === 'none' && style.backgroundColor === 'rgba(0, 0, 0, 0)') return;
  const backdrop = document.createElement('div');
  backdrop.setAttribute('role', 'img');
  backdrop.setAttribute('aria-label', 'Banner');
  backdrop.style.background = style.background;
  backdrop.style.width = '100%';
  backdrop.style.aspectRatio = (banner.clientWidth || 3) + ' / ' + (banner.clientHeight || 1);
  backdrop.style.maxHeight = '100%';
  return backdrop;
}

function readAppearance(profile: Element): ProfileAppearance {
  const picker = decorationRow(profile);
  const artwork = [
    {
      kind: 'Avatar',
      selector: '.pv-avatar .avatar-clip img, .pv-avatar .avatar > img:not(.avatar-deco)',
    },
    { kind: 'Banner', selector: '.pv-banner .banner img' },
    { kind: 'Decoration', selector: '.pv-avatar img.avatar-deco' },
  ]
    .map((item) => {
      const image = profile.querySelector<HTMLImageElement>(item.selector);
      const label =
        image?.alt.trim() ||
        image?.title.trim() ||
        (item.kind === 'Decoration' && picker?.querySelector('.pe-row-sub')?.textContent?.trim());
      const src = imageSource(image);
      const preview = item.kind === 'Banner' && !src ? bannerPreview(profile) : undefined;
      return { kind: item.kind, src, srcset: image?.srcset, label: label || undefined, preview };
    })
    .filter((item) => item.src || item.preview || item.label);
  const roles = Array.from(profile.querySelectorAll('.pc-roles .pc-role-open'), readRole);

  return {
    artwork: artwork.map(({ preview, ...item }) => ({
      ...item,
      renderPreview: preview ? () => preview : undefined,
    })),
    roles,
  };
}
function profileIdentity(profile: Element, account?: string) {
  if (profile.matches('.pv-preview') && profile.closest('.profile-editor')) return account;
  // A mounted profile component carries its subject even when the avatar is initials.
  const propsKey = Object.keys(profile).find((key) => key.startsWith('__reactProps$'));
  const fiberKey = Object.keys(profile).find((key) => key.startsWith('__reactFiber$'));
  if (propsKey && fiberKey) {
    interface ProfileFiber {
      memoizedProps?: Record<string, unknown>;
      return?: ProfileFiber;
      alternate?: ProfileFiber;
    }
    let fiber = Reflect.get(profile, fiberKey) as ProfileFiber | undefined;
    if (fiber?.memoizedProps !== Reflect.get(profile, propsKey)) fiber = fiber?.alternate;
    if (fiber?.memoizedProps === Reflect.get(profile, propsKey)) {
      for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
        const subject = fiber.memoizedProps?.profile;
        if (
          subject &&
          typeof subject === 'object' &&
          'id' in subject &&
          typeof subject.id === 'string'
        )
          return subject.id;
      }
    }
  }
  const image = profile.querySelector<HTMLImageElement>('.pv-avatar .avatar-clip img');
  const path = image && new URL(image.src, location.href).pathname;
  return (
    profile.getAttribute('data-user-id') || path?.match(/^\/avatars\/([\w-]+)\//)?.[1] || undefined
  );
}
function surface(profile: Element): ProfileSurface {
  return profile.matches('.pv-preview')
    ? 'editor-preview'
    : profile.matches('.pv-pop')
      ? 'popover'
      : 'full';
}
function withContext(
  context: PluginContext,
  setup: (read: () => AppContextState) => { refresh(): void; stop(): void },
) {
  let current: AppContextState = { available: false };
  let active = true;
  const slots = setup(() => current);
  let unsubscribe: (() => void) | undefined;
  void context
    .subscribe((next) => {
      if (active) {
        current = next;
        slots.refresh();
      }
    })
    .then((stop) => {
      if (active) unsubscribe = stop;
      else stop();
    })
    .catch(() => {});
  return () => {
    active = false;
    unsubscribe?.();
    slots.stop();
  };
}
export function registerBadges(
  context: PluginContext,
  getBadges: () => readonly LocalProfileBadge[],
) {
  return withContext(context, (read) =>
    mountSlots(
      profileSelector,
      (profile) => {
        const state = read();
        const viewer = state.available && state.user?.id;
        if (
          !viewer ||
          profileIdentity(profile, viewer) !== viewer ||
          surface(profile) === 'popover'
        )
          return;
        const parent =
          profile.querySelector('.pv-chips .badge-row:not([data-yp-surface] *)') ??
          profile.querySelector('.pv-chips');
        if (parent) return { parent, key: viewer, context: viewer };
      },
      () => (
        <For each={getBadges()}>
          {(badge) => (
            <LocalBadgeChip
              label={badge.name}
              description={badge.description}
              color={badge.color}
              emoji={badge.icon}
              image={badge.png}
            />
          )}
        </For>
      ),
    ),
  );
}
export function registerAnnotation(context: PluginContext, annotation: MemberAnnotation) {
  return withContext(context, (read) =>
    mountSlots(
      '.members-panel [data-vkey^="member:"]',
      (row) => {
        const state = read();
        const parent = row.querySelector(':scope > button.pick-row');
        const userId = row.getAttribute('data-vkey')?.slice(7);
        if (!parent || !state.available || !state.user || !state.server || !userId) return;
        const member = { userId, accountId: state.user.id, serverId: state.server.id };
        return { parent, key: JSON.stringify(member), context: member };
      },
      (member, signal) => annotation.render({ ...member, signal }),
    ),
  );
}
export function registerProfileAction(context: PluginContext, action: ProfileAction) {
  const lifetime = targetLifetime();
  const menuSelector = '.pv-pop .mini-menu[role="menu"], .pc-menu-float[role="menu"]';
  const stop = withContext(context, (read) => {
    const slots = mountSlots(
      profileSelector + ', ' + menuSelector,
      (element) => {
        let profile = element.closest(profileSelector);
        let trigger: HTMLElement | null = null;
        const menu = element.matches(menuSelector);
        if (menu) {
          const openers = profile
            ? profile.querySelectorAll<HTMLElement>(
                '.pv-corner button[aria-haspopup="menu"][aria-expanded="true"]',
              )
            : document.querySelectorAll<HTMLElement>(
                '.pv-full button[data-pc-more][aria-expanded="true"]',
              );
          if (openers.length !== 1 || !openers[0]) return;
          trigger = openers[0];
          profile = trigger.closest(profileSelector);
        } else if (
          profile?.querySelector('button[data-pc-more], .pv-corner button[aria-haspopup="menu"]')
        )
          return;
        if (!profile || !action.surfaces.includes(surface(profile))) return;
        const parent = menu ? element : profile.querySelector('.pv-id');
        if (!parent) return;
        const state = read();
        const viewer = state.available ? state.user?.id : undefined;
        const subjectId = profileIdentity(profile, viewer);
        return {
          parent,
          key: JSON.stringify([viewer, subjectId, surface(profile)]),
          context: { profile, trigger, viewer, subjectId, menu, read },
        };
      },
      (target, signal) => (
        <Button
          type="button"
          size="small"
          variant="ghost"
          role={target.menu ? 'menuitem' : undefined}
          onClick={(event) => {
            event.stopPropagation();
            const { profile, trigger, viewer, subjectId } = target;
            if (
              signal.aborted ||
              !profile.isConnected ||
              profileIdentity(profile, viewer) !== subjectId
            )
              return;
            const opener = trigger ?? event.currentTarget;
            const appearance = readAppearance(profile);
            const picker = decorationRow(profile);
            const owner = lifetime.capture(() => {
              const state = target.read();
              return (
                profile.isConnected &&
                (state.available ? state.user?.id : undefined) === viewer &&
                profileIdentity(profile, viewer) === subjectId
              );
            });
            if (trigger) trigger.click();
            action.onSelect({
              signal: owner,
              surface: surface(profile),
              viewerId: viewer,
              subjectId,
              appearance,
              restoreFocus() {
                if (opener.isConnected) opener.focus({ preventScroll: true });
              },
              openDecorationPicker: picker
                ? () => {
                    if (!profile.isConnected || profileIdentity(profile, viewer) !== subjectId)
                      return false;
                    const current = decorationRow(profile);
                    current?.click();
                    return !!current;
                  }
                : undefined,
            });
          }}
        >
          {action.label}
        </Button>
      ),
    );
    return {
      refresh() {
        lifetime.refresh();
        slots.refresh();
      },
      stop: slots.stop,
    };
  });
  return () => {
    stop();
    lifetime.stop();
  };
}
