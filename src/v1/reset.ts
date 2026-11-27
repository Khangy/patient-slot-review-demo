import { STATE_VERSION } from '@v1/domain/seed';

export const V1_RESET_EVENT = 'psr-demo-reset-v1';

/** Reset demo: the Nov 20 tab starts over too, whether it is open or not. */
export function resetV1() {
  try {
    window.localStorage.removeItem(`psr-demo-state-v${STATE_VERSION}`);
  } catch {
    // storage blocked: nothing saved to clear
  }
  window.dispatchEvent(new Event(V1_RESET_EVENT));
}
