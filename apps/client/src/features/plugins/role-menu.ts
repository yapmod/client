import { targetLifetime } from './target-lifetime';
import type { RoleMenuContext, LocationAction } from '@yapmod/types';
import { rolePermissions, type RoleGrants } from './role-permissions';
import { observeElements } from './observe';
import { locationVisible, validateLocationAction, locationError } from './locations';
import { createIcon } from '@yapmod/ui';
interface MenuRole extends RoleGrants {
  id: string;
  server_id: string;
  name: string;
  color?: string;
}
interface Fiber {
  return?: Fiber;
  alternate?: Fiber;
  memoizedProps?: { role?: unknown; anchor?: unknown; onClose?: unknown };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}
function isRole(value: unknown): value is MenuRole {
  return (
    isRecord(value) &&
    typeof value.id === 'string' &&
    typeof value.server_id === 'string' &&
    typeof value.name === 'string' &&
    typeof value.manage_server === 'boolean' &&
    typeof value.manage_messages === 'boolean' &&
    (value.perms === null ||
      (isRecord(value.perms) &&
        Object.values(value.perms).every((flag) => typeof flag === 'boolean')))
  );
}

// Read the mounted menu owner and its profile chip.
// React keeps two fiber trees; the host node's current props identify its committed side.
function selectedRole(menu: HTMLElement) {
  const keys = Object.keys(menu);
  const fiberKey = keys.find((key) => key.startsWith('__reactFiber$'));
  const propsKey = keys.find((key) => key.startsWith('__reactProps$'));
  if (!fiberKey || !propsKey) return;
  let fiber = Reflect.get(menu, fiberKey) as Fiber | undefined;
  const props = Reflect.get(menu, propsKey);
  if (fiber?.memoizedProps !== props) fiber = fiber?.alternate;
  if (!fiber || fiber.memoizedProps !== props) return;
  for (let depth = 0; fiber && depth < 8; depth++, fiber = fiber.return) {
    const { role, anchor, onClose } = fiber.memoizedProps ?? {};
    if (
      isRole(role) &&
      anchor instanceof HTMLElement &&
      anchor.isConnected &&
      anchor.closest('.pc-roles') &&
      role.name === menu.querySelector('.role-chip-menu-name')?.textContent?.trim() &&
      typeof onClose === 'function'
    )
      return { role, anchor, closeMenu: () => onClose() };
  }
}

export function registerRoleAction(plugin: string, action: LocationAction<RoleMenuContext>) {
  validateLocationAction(action);
  const lifetime = targetLifetime();
  const buttons = new Set<HTMLButtonElement>();
  const stop = observeElements('.role-chip-menu[role="menu"]', (element) => {
    if (!(element instanceof HTMLElement)) return;
    const capture = () => {
      const selected = selectedRole(element);
      if (!selected) return;
      const { role, anchor } = selected;
      const context = {
        roleId: role.id,
        serverId: role.server_id,
        name: role.name,
        color: role.color,
        permissions: rolePermissions(role),
        restoreFocus() {
          if (anchor.isConnected) anchor.focus({ preventScroll: true });
        },
      };
      return { context, anchor, close: selected.closeMenu };
    };
    const opened = capture();
    if (
      !opened ||
      !locationVisible(plugin, action, { ...opened.context, signal: new AbortController().signal })
    )
      return;
    for (const old of buttons) if (!old.isConnected) buttons.delete(old);
    const button = document.createElement('button');
    button.type = 'button';
    button.setAttribute('role', 'menuitem');
    button.textContent = action.label;
    if (action.icon) button.append(createIcon(action.icon));
    button.addEventListener('click', async (event) => {
      event.stopPropagation();
      const current = capture();
      if (
        !current ||
        current.context.roleId !== opened.context.roleId ||
        current.context.serverId !== opened.context.serverId
      )
        return;
      const context = {
        ...current.context,
        signal: lifetime.capture(() => current.anchor.isConnected),
      };
      if (context.signal.aborted || !locationVisible(plugin, action, context)) return;
      current.close();
      try {
        await action.onSelect(context);
      } catch (error) {
        locationError(plugin, action.label, error);
      }
    });
    buttons.add(button);
    element.append(button);
  });
  return () => {
    lifetime.stop();
    stop();
    for (const button of buttons) button.remove();
    buttons.clear();
  };
}
