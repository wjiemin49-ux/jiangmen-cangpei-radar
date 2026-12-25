import { extractIntent } from './part1.mjs';
import { evaluateFit } from './part2.mjs';
import { STATUS, boundedHints, currentFacts, literalQuotes, selectTimeline } from './part3.mjs';

const NO_RULE = '仅按规则复核；不自动报价或外发。';

function outcome(event, status, reasons, quotes = []) {
  const { source, id, version, at } = event;
  return { source, id, version, at, status, score: null, parts: [], reasons, quotes };
}

function validateFit(fit) {
  if (!fit || !STATUS.includes(fit.status) || !Array.isArray(fit.reasons) ||
      !fit.reasons.every(reason => typeof reason === 'string')) throw new TypeError('invalid fit result');
  const { status, score, parts } = fit;
  if (!Array.isArray(parts)) throw new TypeError('invalid scoring parts');
  if (score === null) {
    if (parts.length !== 0 || status === 'review') throw new TypeError('unearned scoring result');
    return;
  }
  const caps = [30,25,20,15,10];
  if (!Number.isInteger(score) || parts.length !== caps.length ||
      !parts.every((n,i) => Number.isInteger(n) && n >= 0 && n <= caps[i]) ||
      parts.reduce((sum,n) => sum+n,0) !== score ||
      (status === 'review' && score < 80) ||
      (status !== 'review' && score >= 80)) throw new TypeError('invalid weighted scoring result');
}

/** One source/id history. All clocks and rights are caller inputs, never taken from hints. */
export function assess(events, profile, now, hints = null) {
  if (!profile || typeof profile !== 'object' || Array.isArray(profile)) throw new TypeError('invalid assessment profile');
  // The host may retain source/id/version metadata for a stop notice. Do not inspect body when use is forbidden.
  const canRead = profile.authorized === true && profile.simulated === true;
  const history = selectTimeline(events, now, canRead ? extractIntent : () => ({}), { readText: canRead });
  const active = history.accepted[history.accepted.length - 1];
  if (!canRead) return outcome(active.event, 'reject', ['未获本次隔离处理许可，停止派单。', NO_RULE]);
  const safeQuotes = literalQuotes(active.facts, active.event.text);
  if (active.closed) return outcome(active.event, 'closed', ['买方现在不再收这笔报价；该轮不复活。', NO_RULE], safeQuotes);
  if (history.conflict) return outcome(active.event, 'verify', ['同版本正文冲突，不能派单或沿用旧报价。', NO_RULE]);
  const facts = currentFacts(history.accepted);
  const fit = evaluateFit(facts, profile, now);
  validateFit(fit);
  const bounded = boundedHints(hints, active.event.text);
  // Existing classification and arithmetic never depend on a model hint. Only corroboration can be mentioned.
  let corroborated = false;
  if (bounded && bounded.intent === active.facts.intent) {
    const result = extractIntent(active.event.text, bounded);
    corroborated = result?.intent === active.facts.intent && result?.flags?.modelHintUsed === true;
  }
  const tags = [];
  if (facts.continuedFromVersion !== null) tags.push('本次为已到达前版的明确变更，引用只列当前版原话。');
  if (corroborated) tags.push('建议片段在当前原文可定位，仅作佐证。');
  const base = outcome(active.event, fit.status, [...fit.reasons, ...tags, NO_RULE], safeQuotes);
  return { ...base, score: fit.score, parts: fit.parts.slice() };
}
