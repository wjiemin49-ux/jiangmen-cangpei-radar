import { dailyAndUrgent } from "./part1.mjs";
import { stopNotices } from "./part2.mjs";
import { finalizeDigest, prepareDigestInput } from "./part3.mjs";

/** Pure, offline D1 entry point. The caller owns successful-delivery persistence. */
export function buildDigest(decisions, previous, now, complete) {
  const input = prepareDigestInput(decisions, previous, now, complete);
  // Stop proposals rely on past delivery evidence rather than full current coverage.
  const stops = stopNotices(input.history, input.previous, input.now, input.complete);
  const normal = input.complete
    ? dailyAndUrgent(input.history, input.previous, input.now, true)
    : null;
  return finalizeDigest(input.complete, normal, stops, input.previous);
}
