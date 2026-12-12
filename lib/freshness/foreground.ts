/** Own a selected trip only while its screen is focused and the app is active. */
export function watchTripForeground(
  acquire: () => (() => void),
  active: () => boolean,
  subscribe: (changed: (active: boolean) => void) => () => void,
) {
  let release: (() => void) | undefined;
  let stopped = false;
  const changed = (visible: boolean) => {
    if (stopped) return;
    if (visible && !release) release = acquire();
    if (!visible && release) { release(); release = undefined; }
  };
  const unsubscribe = subscribe(changed);
  changed(active());
  return () => {
    stopped = true;
    unsubscribe();
    release?.();
  };
}
