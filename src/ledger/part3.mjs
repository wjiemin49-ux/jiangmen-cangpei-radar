// T07-102 / jack-3 — compose the fixed version and closure helpers.
// Runtime module: no clock, IO, mutation, or dependency outside this checkout.
export function makeMerge({resolveSameKey, detectSimilar, isWithdrawn, enforceWithdrawal}) {
  return function merge(history, event) {
    const same = resolveSameKey(history, event);
    if (same !== null) {
      // Only the closure authority can veto an otherwise accepted same-key update.
      const kept = enforceWithdrawal(history, event, same);
      return {action: kept.action, events: [...kept.events]};
    }
    // Even a withdrawal seen before its original request must create a tombstone.
    if (isWithdrawn(event)) return {action: 'new', events: [event]};
    // A similarity flag never makes two keys share a history, even cross-source.
    return {action: detectSimilar(history, event) ? 'similar' : 'new', events: [event]};
  };
}
