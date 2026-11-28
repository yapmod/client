import { appendStyle } from '@yapmod/ui';
import { createEffect, createRoot, onCleanup } from 'solid-js';
import type { PromptKind } from '@yapmod/types';
import { observeElements } from './observe';

interface PopupRule {
  root: string;
  dismiss?: string;
}
const rules: Record<PromptKind, PopupRule[]> = {
  install: [
    { root: '.desktop-promo[role="dialog"]', dismiss: 'button.btn.ghost' },
    { root: '.install-nudge[role="dialog"]', dismiss: '.install-nudge-btns > button.secondary' },
  ],
  push: [
    { root: '.notify-prompt[role="dialog"]', dismiss: 'button.btn.small.ghost' },
    // The iOS instructions have a single "Got it" button. The permission request
    // always has a second button; never activate its primary "Turn on" action.
    {
      root: '.notify-prompt.push-ask[role="dialog"]',
      dismiss: 'div > button.btn.small:only-child',
    },
    // Its "Not now" closes the entire recap, so hide just the inline invitation.
    { root: '.ret-card .ret-push[role="note"]' },
  ],
  offers: [
    { root: '.plus-nudge[role="dialog"]', dismiss: 'button.plus-nudge-x' },
    // Review updates share this class. Only the invitation opens /creator in a new tab.
    {
      root: '.creator-ping[role="dialog"]:has(.creator-ping-actions > a[href="/creator"][target="_blank"])',
      dismiss: '.creator-ping-actions > button.btn.ghost',
    },
  ],
  return: [{ root: '.ret-card[role="dialog"]', dismiss: '.ret-head > button.icon-btn.plain' }],
  tips: [
    { root: 'aside.tip-card[role="status"]', dismiss: 'button.tip-x' },
    { root: '.alone-nudge[role="note"]' },
  ],
  onboarding: [
    { root: 'button.gs-pill' },
    { root: '.gs-card[role="dialog"]' },
    { root: '.gs-party[role="status"]' },
  ],
  shards: [{ root: '.reward-pop[role="status"]' }, { root: '.shard-event-bar[role="status"]' }],
};

export function registerPromptPolicy(kinds: () => readonly PromptKind[]) {
  return createRoot<() => void>((dispose) => {
    createEffect(() => {
      const hidden: string[] = [];
      const controls: string[] = [];
      for (const kind of new Set(kinds())) {
        for (const rule of rules[kind] ?? []) {
          if (rule.dismiss) {
            hidden.push(rule.root + ':has(' + rule.dismiss + ')');
            controls.push(rule.root + ' ' + rule.dismiss);
          } else hidden.push(rule.root);
        }
      }
      if (hidden.length) {
        const style = appendStyle(hidden.join(',') + ' { display:none !important }');
        onCleanup(() => style.remove());
      }
      if (controls.length)
        onCleanup(
          observeElements(controls.join(','), (element) => {
            if (element instanceof HTMLButtonElement && element.isConnected && !element.disabled)
              element.click();
          }),
        );
    });
    return dispose;
  });
}
