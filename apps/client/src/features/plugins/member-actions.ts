import type { LocationAction, MemberContext, PluginContext } from '@yapmod/types';
import { registerLocationMenu } from './location-menus';

export function registerMemberAction(
  plugin: string,
  context: PluginContext,
  action: LocationAction<MemberContext>,
) {
  let active = true;
  let session: { key: string; end(): void } | undefined;
  let unsubscribe: (() => void) | undefined;
  void context
    .subscribe((state) => {
      if (!active) return;
      const accountId = state.available ? state.user?.id : undefined;
      const serverId = state.available ? state.server?.id : undefined;
      const key = JSON.stringify([accountId, serverId]);
      if (session?.key === key) return;
      session?.end();
      session = undefined;
      if (!accountId || !serverId) return;
      const controller = new AbortController();
      const capture = (userId: string): MemberContext => ({
        userId,
        serverId,
        accountId,
        signal: controller.signal,
      });
      const remove = registerLocationMenu(plugin, 'user', {
        ...action,
        visible: ({ userId }) => action.visible?.(capture(userId)) ?? true,
        async onSelect({ userId }) {
          const current = await context.getCurrent();
          if (
            controller.signal.aborted ||
            !current.available ||
            current.user?.id !== accountId ||
            current.server?.id !== serverId
          )
            return;
          await action.onSelect(capture(userId));
        },
      });
      session = {
        key,
        end() {
          controller.abort();
          remove();
        },
      };
    })
    .then((remove) => {
      if (active) unsubscribe = remove;
      else remove();
    })
    .catch((error) => console.error('[yapmod] member context unavailable', error));
  return () => {
    active = false;
    unsubscribe?.();
    session?.end();
  };
}
