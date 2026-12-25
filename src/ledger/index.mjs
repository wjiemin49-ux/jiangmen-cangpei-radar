// The ledger exposes only merge(history,event).
import {resolveSameKey} from './part1.mjs';
import {detectSimilar, isWithdrawn, enforceWithdrawal} from './part2.mjs';
import {makeMerge} from './part3.mjs';

export const merge = makeMerge({
  resolveSameKey, detectSimilar, isWithdrawn, enforceWithdrawal
});
