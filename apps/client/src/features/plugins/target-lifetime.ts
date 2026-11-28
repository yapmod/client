/** Action activations survive closing the menu. Expire them when their underlying subject changes. */
export function targetLifetime() {
  const active = new Map<AbortController, () => boolean>();
  let observer: MutationObserver | undefined;
  function refresh() {
    for (const [controller, valid] of active)
      if (!valid()) {
        controller.abort();
        active.delete(controller);
      }
    if (!active.size) {
      observer?.disconnect();
      observer = undefined;
    }
  }
  function capture(valid: () => boolean) {
    for (const previous of active.keys()) previous.abort();
    active.clear();
    const owner = new AbortController();
    active.set(owner, valid);
    if (!observer) {
      observer = new MutationObserver(refresh);
      observer.observe(document.documentElement, {
        subtree: true,
        childList: true,
        attributes: true,
        attributeFilter: ['data-user-id', 'src', 'class', 'data-vkey'],
      });
    }
    refresh();
    return owner.signal;
  }
  return {
    capture,
    refresh,
    stop() {
      observer?.disconnect();
      observer = undefined;
      for (const owner of active.keys()) owner.abort();
      active.clear();
    },
  };
}
