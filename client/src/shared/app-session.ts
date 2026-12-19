const RETURN_HOME_AFTER = 10 * 60 * 1000;
let hiddenAt: number | null = null;
let navigationVersion = 0;

export function markAppHidden() { hiddenAt = Date.now(); }
export function consumeReturnHome() {
  if (hiddenAt === null) return false;
  const elapsed = Date.now() - hiddenAt;
  hiddenAt = null;
  if (elapsed <= RETURN_HOME_AFTER) return false;
  navigationVersion++;
  return true;
}
// Prevent a save started before a long absence from navigating away from the home page.
export function currentNavigationVersion() { return navigationVersion; }
