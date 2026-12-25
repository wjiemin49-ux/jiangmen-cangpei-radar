// T07-102 · part 2: advisory similarities and final withdrawals.
// Works on events already accepted by the ledger. No I/O or input mutation.
function hasKey(event) {
  return typeof event?.source === "string" && event.source.length > 0
    && typeof event.id === "string" && event.id.length > 0;
}

function sameKey(a, b) {
  return hasKey(a) && hasKey(b) && a.source === b.source && a.id === b.id;
}

function normalizedText(event) {
  if (typeof event?.text !== "string") return "";
  return event.text.normalize("NFKC").replace(/\s+/gu, " ").trim();
}

// Same normalized words across different keys are a review hint, never a merge.
export function detectSimilar(history, event) {
  if (!Array.isArray(history) || !hasKey(event)) return false;
  const target = normalizedText(event);
  if (!target) return false;
  return history.some((past) => hasKey(past)
    && !sameKey(past, event) && normalizedText(past) === target);
}

const QUOTED = /“[^“”]*”|「[^「」]*」|『[^『』]*』|《[^《》]*》|"[^"]*"|'[^']*'/gu;
// Keep explicit cancellation narrow: a lower price, tentative wording, a
// negation or a cancellation of just a prior quote is not an order withdrawal.
const CLOSED_CLAUSE = /^(?:(?:公告|通知|更正|更新)\s*[:：]\s*)?(?:(?:我们|我方|我司|本店)\s*)?(?:(?:本次|此次|这次|本单|该单|此单|本项目|该项目|此项目|这单|这笔)(?:的)?(?:采购|委托|需求|项目|询价|报价征集)?\s*)?(?:(?:已经|已|现|决定)?(?:撤回|撤单|取消|终止|关闭)(?:(?:本次|此次|这次|本单|该单|此单|这单)(?:的)?(?:采购|委托|项目|需求|询价|报价征集)?|本项目|该项目|此项目)?|不再(?:接收|接受|收取|收)\s*(?:任何|新(?:的)?)?\s*报价|不再(?:征集|征求)\s*(?:报价|供应商)|停止(?:接受|接收|收取|收|征集)\s*报价|不找服务商了|不用再报价|不要再报价)了?$/u;

// Explicitly name the current procurement; an amendment to one priced line,
// a quoted sentence, or a plan to resume taking quotes is not a tombstone.
const CURRENT_WITHDRAWAL = /^(?:(?:公告|通知|更正|更新)\s*[:：]\s*)?(?:(?:我们|我方|我司|本店)\s*)?(?:已经|已|现|决定)?(?:撤回|取消|终止|关闭)\s*(?:本次|此次|这次|本单|该单|此单|这单|这笔)(?:的)?\s*(?:仓配|仓储|代发|退货|店铺|搬店|迁店|搬迁|数据迁移|跨境|履约|电商|商品|物流|运输|客服|包装|推广|整包){0,4}\s*(?:采购|委托|需求|项目|询价|报价征集)了?$/u;
const DATED_NO_MORE_QUOTES = /^(?:(?:我们|我方|我司|本店)\s*)?(?:从今天起|即日起|今天|今日)\s*不再(?:接收|接受|收取|收)\s*(?:任何|新(?:的)?)?\s*报价了?$/u;
const STILL_ACTIVE_SCOPE = /(?:主单|整包|本项目|本单|本轮|剩余部分|原需求|代发流程|(?:原)?询价|(?:原)?比价|(?:原)?采购)(?:仍然|仍|照)?(?:照常|照旧|继续|有效|不变)/u;
const PLANNED_RESUMPTION = /(?:明天|明日|次日|稍后|下周|下个工作日).{0,10}(?:继续|恢复|重新|仍|再开放)(?:接收|接受|收取|收|征集|开放)?\s*(?:报价|比价|询比价)/u;

const DIFFERENT_PROJECT = /(?:另一个|另外的|另外一笔|另一笔|其他|别的|另一|其余)(?:的)?(?:项目|订单|采购|委托|询价|单)|另(?:发|立|建|开)(?:新)?(?:编号|单号|原号|号|单)|新(?:编号|单号|原号)(?:继续|重新|另行)/u;

// Common declarative forms: subject/state order, a verb with an explicit
// procurement target, and scoped quote shorthand. Never treat a prior offer,
// its price, or a single provision as the procurement itself.
const PROCUREMENT_NOUN = "(?:采购(?:项目|需求|订单)?|购单|订单|委托(?:项目)?|项目|需求|询价(?:单|项目)?|(?:询)?比价(?:单|项目)?|招标|报名征集|报价征集)";
const TARGET_SCOPE = "(?:(?:原(?:来|定)?|本(?:次|轮|单|项目)?|此次|此轮|当前|这次|这轮|这笔|这单|此单|该(?:轮|单|项目)?)(?:的)?\\s*(?:(?!(?:旧报价|报价单|附件|加急|附加|子项|局部|部分|上版|上一版))\\p{Script=Han}){0,12}?)?";
// A declaration may be made by the original requester or organizer. The ledger
// does not authenticate authors: only pass source events approved upstream.
const AUTHOR_ROLE = "(?:我们|我方|我司|本店|本公司|采购方|采购人|主办方|招标方)";
const AUTHOR_PREFIX = "(?:(?:(?:正式)?(?:公告|通知)|更正|更新)\\s*[:：]\\s*)?(?:" + AUTHOR_ROLE + "\\s*)?";
// A positive review/decision heading can introduce a declarative clause.
// An unconfirmed audit, quoted attribution or conditional is not this heading.
const CONFIRMED_HEADING = new RegExp("^" + AUTHOR_ROLE
  + "\\s*(?:(?:经(?:内部|再次|重新)?)?(?:复核|复查|审核|审查|审议|核实|确认)(?:后)?\\s*)?"
  + "(?:已经|已|正式)?\\s*(?:确认|决定|认定|核定)\\s*[:：]\\s*", "u");
const FINAL_ACTION = "(?:撤回|撤销|取消|终止|关闭|作废|废止|撤单|停办|停掉|停止|结束|终结)";
const ASSERTED_ASPECT = "(?:(?:目前|当前|现在|现阶段)\\s*)?(?:(?:现已|已经|正式|确已|已|现|决定|确认|到此|至此|全案|全部|整体)\\s*){0,3}";
const PROCUREMENT_STATE = new RegExp("^" + AUTHOR_PREFIX + TARGET_SCOPE + PROCUREMENT_NOUN
  + "\\s*" + ASSERTED_ASPECT + "(?:" + FINAL_ACTION + "|(?:到此|至此)为止|不(?:再)?成立|失效)了?$", "u");
const PROCUREMENT_COMMAND = new RegExp("^" + AUTHOR_PREFIX
  + ASSERTED_ASPECT + FINAL_ACTION + "\\s*" + TARGET_SCOPE + PROCUREMENT_NOUN + "了?$", "u");
// A closing modifier must govern the current inquiry, not an attached or
// explicitly out-of-scope request. An expressly distributive predicate can
// close two named objects, provided this procurement is one of them.
const RELATIVE_NON_PRIMARY = /(?:以外|之外|所附|从属的|附属的|(?:里|中|下)的单独|里的独立|中的独立|附件的)\s*\p{Script=Han}{0,12}(?:采购|订单|委托|项目|询价|(?:询)?比价|需求|招标)/u;
const COORDINATED_TERMINAL = new RegExp("^" + AUTHOR_PREFIX
  + "(?=(?:本次|此次|这次|本轮|这轮|本单|这单|这笔|当前))" + TARGET_SCOPE + PROCUREMENT_NOUN
  + "\\s*(?:以及|和|及|与)\\s*另一(?:份|笔|个)?\\s*\\p{Script=Han}{0,12}?"
  + "(?:" + PROCUREMENT_NOUN + "|报价单?|单)\\s*(?:均|都|一并|全部)\\s*"
  + ASSERTED_ASPECT + "(?:" + FINAL_ACTION + "|不(?:再)?成立|失效)了?$", "u");
const SCOPED_QUOTE_STOP = new RegExp("^" + AUTHOR_PREFIX
  + "(?:本次|此次|这次|本轮|这轮|此轮|该轮|本单|这(?:一)?单|此单|该单|这笔(?:采购|询价|比价)?|本项目|(?:这个|该|本)原号)\\s*"
  + "(?:(?:从(?:现在|今日|今天)起|即日起|现在)\\s*)?"
  + "(?:不(?:用|必|需要|要)|不再|无须|无需)\\s*(?:再|继续)?\\s*"
  + "(?:报(?:价)?|(?:递交|递送|递|提交|报送|征集|征求|征)\\s*(?:后续|任何|新(?:的)?)?\\s*报价)了?$", "u");
const CONTINUING_QUOTE = /^(?:请|烦请|请大家)?\s*(?:按原(?:条件|要求|计划)\s*)?(?:继续|照常|仍可|还是可以|仍然|仍)\s*(?:接受|接收|收取|收|提交|征集)?\s*报价(?:即可|吧)?$/u;
const CONDITIONAL = new RegExp("^" + AUTHOR_PREFIX
  + "(?:(?:但|并且|不过)\\s*)?(?:如果|假如|要是|除非|倘若|一旦|假若|若|假设)", "u");

// An unquoted indirect report still is not the original sender's declaration.
const REPORTED_PREFIX = /^(?:据[^,，。；;!?！？]{1,28}?(?:说|称|转述|透露|所述)|(?:供应商|服务商|承运方|第三方|渠道方|中介)(?:反馈|表示|转述|称|说|提到))/u;

// Explicit context, scope and predicate are independent. The lexicon supplies
// grammatical roles, not complete messages. Identity and author authorization
// remain an upstream responsibility. Unknown/ambiguous text does not gain a
// closure certificate just because it contains a terminal word.
// An authorized source may use first-person, institutional or a role title.
// Titles are grammatical subjects only; the ledger does not authenticate them.
const SPEAKER = /^(?:我们|我方|我司|本店|本公司|采购方|采购人|采购单位|主办方|招标方|委托方|需求方|买方|(?:(?:该|本|项目|采购|委托|业务|店铺|需求|招标)?(?:负责人|经办人|主管|采购经理)))(?:(?:采购|项目|业务)?(?:负责人|主管|经办人|采购经理))?\s*/u;
const TOPIC_LINK = /^(?:关于|针对|对于|就|对)\s*/u;
const NOTICE_HEADING = /^(?:(?:兹|现|正式)?(?:公告|通知|通告|声明)|更正|更新)\s*[:：]\s*/u;
const REVIEW_HEADING = /^(?:经(?:双方|采购双方|买卖双方|内部|公司|委员会|本店|我方|采购单位|再次|重新)?(?:复核|签核|审查|审核|审批|审议|核实|核准|确认|商议|研究)(?:之后|后)?(?:已)?(?:确认|决定|认定|核定)?)(?:\s*[:：])?\s*/u;
// A directly stated, completed audit can itself introduce the decision.
const DECISION_HEADING = /^(?:(?:(?:复核|签核|审核|审查|审议|审批|核准|核实)(?:之后|后)?)?\s*(?:(?:已|已经|正式|本人|亲自|另行|再次|重新|现)\s*){0,4}(?:确认|决定|认定|核定|宣布|定案|声明|说明|明确告知)|(?:已|已经|正式)\s*(?:签核|审核|审批|核准|核实))\s*[:：]\s*/u;
function removeSpeakerHeading(text) {
  const role=text.match(SPEAKER);
  if(!role) return text;
  const rest=text.slice(role[0].length).trim(), body=rest.replace(DECISION_HEADING,"");
  return body===rest?text:body;
}
// Deictic prefix + optional numeral/whole marker + business classifier.
// This preserves the key's exact id; the words identify scope, not a new id.
const CURRENT_SCOPE = /^(?:(?:本|此|该|这)(?:(?:一)?(?:个)?(?:整)?(?:项目|编号|原号|单号|订单|委托|需求|案|次|轮|批|项|单|宗|笔|件|号))|这个(?:原号|编号|项目)?|当前|原(?:来|定|编号|单号|原号|号)?|旧(?:编号|单号|号))\s*/u;
const OTHER_START = /^(?:另外(?:一|的)?|另(?:一|个)|其他|别的|其余|别家|他方|另一轮)/u;
const OTHER_OR_RELATIVE = /(?:本单|本轮|本批|本次|本项目)(?:之外|以外)|(?:所附|附属的|从属的|(?:里|中|下)的(?:单独|独立)|附件的)|(?:采购|询价|寻价|征价|比价|委托|项目|订单)(?:的|中|内)(?:资质|审核|审查|预审|材料|文件|附件|报价|加急|局部|子项|附加|单独|配套|备用|历史)/u;
const SUBSET_TITLE = /(?:旧报价|报价附件|报价单|历史报价|上一版|上版|附加服务|子项|局部|仅|只|备件询价|备用件询价)/u;
const TASK_END = /(?:采购(?:项目|订单|需求)?|购单|订单|委托(?:项目)?|需求|项目|任务|招标(?:项目)?|比选(?:项目)?|(?:询比|询|寻|征|比|招)价(?:单|项目)?|征询(?:单|项目|事项)?|询购(?:项目)?|寻购(?:项目)?|报名征集|报价征集|供应商征集|服务商征集)$/u;
const WHOLE_TARGET = /^(?:整项|整单|全案|整案|整个(?:项目|采购|委托|需求|订单|任务)|整体(?:项目|采购|委托|需求|订单)?|所有(?:采购|委托|订单|需求))$/u;
const DIRECT_CONDITION = /(?:如果|假如|倘若|除非|一旦|假若|要是|假设|(?:^|[：:\s])若|(?:买方|采购方|采购人|本店|我方|我们)若)/u;
const NOT_DECLARED = /(?:尚未|暂未|仍未|未能|没有|并未|未经|未曾|未(?:正式|明确|决定|确认|核准|批准|签核|取消|撤回|撤销|终止|废止|停止)|不(?:是|会|准备|打算|拟|计划)(?:再)?(?:取消|撤回|撤销|终止|废止|停止|停办)|(?:考虑|拟议|暂拟|拟|打算|建议|提议|可能|也许|有意|计划|准备)(?:对|将|于|在|正式|彻底)?(?:取消|撤回|撤销|终止|废止|停办|停掉|停止|结束|宣告)|(?:待|等待|尚待|仍待)(?:.*(?:确认|决定|核准|批准|通知))|是否|是不是|真的吗|了吗|吗$|么$)/u;
const INDIRECT_REPORT = /^(?:据[^,，。；;!?！？]{1,28}(?:说|称|转述|信息|消息|反馈|所述)|经(?:供应商|服务商|承运方|第三方|渠道方|中介|同事|代理商)(?:转述|告知|反馈|传达)|(?:同事|代理商|供应商|服务商|承运方|第三方|渠道方|中介|他人|采购方|采购人|本店|我方)(?:转述|传闻|据说|听说)|(?:供应商|服务商|承运方|第三方|渠道方|中介|同事|代理商|他人)(?:反馈|表示|称|说|提到))/u;
// A supplier-side or intermediary reporting actor is not an original
// requester assertion, including when an authority title is used in speech.
const OUTSIDE_SPEECH = /^(?:(?:供(?:应|货)?|卖|服务|承运|运输|承包|承接|渠道|代理|中介)(?:商|方|单位)?|第三方|他人|同事)(?:(?:项目|业务|采购|服务)?(?:人员|代表|负责人|经办人|主管))?\s*(?:说|称|反馈|表示|转述|传闻|提到|听说|传达|告知)/u;
const MODIFIERS = [
  "从现在起","从今天起","从今日起","即日起","即刻","至此","到此","到这里","就此","即告",
  // Immediate aspect is independent of the terminal action or object.
  ...["即","立","随即"].flatMap(head=>["行","时","刻","日","日起"].map(tail=>head+tail)),
  "目前","现在","现阶段","最终","正式","已经","现已","已被","予以","宣布","宣告","决定","确认","核准",
  "经确认","明确","全面","拍板","定案","定下","彻底","整个项目","整项","整个","整单","全部","全案","整案","整体","一律","确已","已","现","被",
].sort((a,b)=>b.length-a.length);
const TERMINALS = [
  "不再实施","不再执行","不再办理","不再推进","不再开展","划上句号","画上句号",
  "停止办理","停止实施","停止执行","停止开展","停止推进","停止采购","终止办理",
  "不再成立","不成立","到此为止","至此为止","撤销","撤回","撤单","取消","废止","作废","终止",
  "终结","结束","停办","停掉","停止","关闭","关停","失效",
  // Withdrawal / conclusion predicates, combined with an explicit case scope.
  ...["撤"].flatMap(head=>["下","去"].map(tail=>head+tail)), "收口","结案",
].sort((a,b)=>b.length-a.length);
const QUOTE_STOP = /(?:不再|不会再|不(?:需要|用|要|必)(?:再|继续)?|无需|无须|拒绝再|停止|终止)\s*(?:再|继续)?\s*(?:接收|接受|收取|受理|征集|征求|收集|递交|递送|递|提交|报送|征|收)?\s*(?:任何|所有|全部|新(?:的)?|后续)?\s*报价(?:了)?$/u;
const OTHER_FUTURE = /另(?:行|外)?(?:发|立|建|开|用)?(?:新)?(?:编号|单号|原号|新号|新项目)|用(?:一个)?新(?:编号|号|单号)|(?:另一个|另一笔|另一项|另一轮|另外的|其他|别的|其余).{0,12}(?:项目|采购|委托|询价|比价|订单)/u;
const LIVE_CONTINUATION = /(?:明天|明日|次日|稍后|下周|下个工作日|后天|随后|往后|来日).{0,16}(?:继续|恢复|重新|仍(?:可|能|然)?|再开放|再)(?:接收|接受|收取|收|征集|提交|投递|递交|递送|报送|提供|开放|受理)?\s*(?:报价|比价|询价|询比价|征价|寻价|征询)|(?:本次|本轮|本批|本单|本项目|原需求|原采购|原询价|本号)(?:仍然|仍|照)?(?:照常|照旧|继续|有效|不变|正常推进)/u;

function trimTokens(value, tokens, side) {
  let result = value.trim();
  // Finite input shortening at each step; no unbounded wildcard backtracking.
  for (let i=0; i<12; ++i) {
    const token=tokens.find(t=>side==="start"?result.startsWith(t):result.endsWith(t));
    if (!token) break;
    result=(side==="start"?result.slice(token.length):result.slice(0,-token.length)).trim();
  }
  return result;
}

function removeDirectContext(value) {
  let text=value.trim();
  // Strip only explicit direct-author or institutional announcement syntax.
  for (let i=0;i<3;i++) {
    const next=removeSpeakerHeading(text.replace(NOTICE_HEADING,"")).replace(REVIEW_HEADING,"").trim();
    if(next===text) break;
    text=next;
  }
  return text;
}

function contentWithScope(value) {
  return value.trim().replace(SPEAKER,"").replace(TOPIC_LINK,"").trim();
}

function excludedScope(text) {
  const target=contentWithScope(text);
  return OTHER_START.test(target) || OTHER_OR_RELATIVE.test(target)
    || RELATIVE_NON_PRIMARY.test(target) || /^(?:仅|只)(?:对|停止|终止|撤回|撤销|取消|废止|作废|本|这|该)/u.test(target);
}

function targetScope(value) {
  const target=contentWithScope(value);
  if (!target) return "none";
  if (excludedScope(target) || SUBSET_TITLE.test(target)) return "excluded";
  if (WHOLE_TARGET.test(target)) return "current";
  const prefix=target.match(CURRENT_SCOPE);
  if (prefix && !target.slice(prefix[0].length).trim()) return "current";
  const end=target.match(TASK_END);
  if (!end) return "unknown";
  const title = target.slice(prefix?prefix[0].length:0,end.index).trim();
  // A service descriptor can be arbitrary, but cannot contain a sentence,
  // modifier of a different object, quote history, or a hypothetical action.
  if (title && (!prefix || title.length>40 || !/^[\p{L}\p{N}\s·\-]+$/u.test(title)
    || NOT_DECLARED.test(title) || OTHER_START.test(title)
    || /(?:只|仅|是否|之前|以后|过去|上期|上轮|拟|暂时|供应商称)/u.test(title)
    || TERMINALS.some(term=>title.includes(term)))) return "unknown";
  return "current";
}

function terminalShape(text, carried) {
  const content=contentWithScope(text);
  if (excludedScope(content)) return {scope:"excluded",reason:"different-or-partial"};
  // State-before-action and action-before-object use the same token categories.
  const base=content.endsWith("了")?content.slice(0,-1).trim():content;
  // Mandarin disposal construction: confirmed modifiers + 把/将 + object +
  // terminal result. 将 without a definite decision is future, not closure.
  const frame=trimTokens(base,MODIFIERS,"start");
  const front=frame.match(/^(把|将)\s*/u);
  const assertion=base.slice(0,base.length-frame.length);
  const confirmed=/(?:已经|已|正式|决定|确认|核准|拍板|定案|定下)/u.test(assertion);
  const admitted=front && (confirmed || (front[1]==="把" && content.endsWith("了")));
  const stateBody=admitted?frame.slice(front[0].length).trim():base;
  const last=TERMINALS.find(verb=>stateBody.endsWith(verb));
  if(last) {
    const beforeVerb=stateBody.slice(0,-last.length).trim();
    const object=trimTokens(beforeVerb,MODIFIERS,"end");
    const scope=targetScope(object);
    if(scope==="current" || WHOLE_TARGET.test(beforeVerb)
       || (scope==="none" && (carried==="current" || /^(?:整项|整单|全案|整体)/u.test(beforeVerb)))) {
      return {scope:"current",closed:true,reason:admitted?"asserted-fronted-current-object":"current-object-terminal-state"};
    }
    if(scope==="excluded") return {scope,reason:"excluded-terminal-state"};
  }
  const command=trimTokens(base,MODIFIERS,"start");
  const verb=TERMINALS.find(v=>command.startsWith(v));
  if(verb) {
    // Perfective 了 belongs to the verb, not the following business object.
    const scope=targetScope(command.slice(verb.length).trim().replace(/^了\s*/u,""));
    if(scope==="current") return {scope,closed:true,reason:"asserted-action-current-object"};
    if(scope==="excluded") return {scope,reason:"excluded-terminal-object"};
  }
  const intake=content.match(QUOTE_STOP);
  if(intake) {
    const subject=trimTokens(content.slice(0,intake.index),MODIFIERS,"end");
    const scope=targetScope(subject);
    if(scope==="current" || (scope==="none" && carried!=="excluded"))
      return {scope:"current",closed:true,reason:"current-original-quote-stop"};
    if(scope==="excluded") return {scope,reason:"excluded-quote-stop"};
  }
  return {scope:targetScope(content),reason:"no-explicit-terminal"};
}

// Reporting is a grammatical relation, not a list of known acquaintances.
// A transfer/hearsay verb makes its payload indirect even in an approved
// source. Generic speech verbs are direct only for an explicit original role.
const PRIMARY_DECLARANT = /^(?:原(?:采购方|采购人|采购单位|委托方|需求方)|本店|本公司|我方|我司|我们|采购方|采购人|采购单位|委托方|需求方|主办方|招标方|买方)(?:(?:采购|项目|业务)?(?:负责人|主管|经办人|采购经理))?\s*/u;
const SPEECH_INTRO = /^([\p{L}\p{N}\s·\-]{0,32}?)(转述|转告|转引|转达|代传|传话|听说|听闻|听信|传闻|据说|据传|表示|反馈|说|称|告知)(?=[:：\s\p{Script=Han}]|$)/u;
const TRANSFER_SPEECH = /^(?:转述|转告|转引|转达|代传|传话|听说|听闻|听信|传闻|据说|据传)$/u;
const CONTRAST_INTRO = /^(?:但|不过|然而|随后|之后|另外|另行|但随后)\s*/u;
const INDEPENDENT_CONFIRMATION = /(?:本人|亲自|另行|独立|再次|重新|正式|明确|已|已经|决定|确认|核准|核定|证实|宣布)/u;
const TERMINAL_REFERENCE = /^(?:(?:已|已经|正式|另行|再次|确已|现)\s*)*(?:确认|证实|核实|核定)\s*(?:了)?\s*(?:上述|该|此|这条|这一)?\s*(?:整单|本单|本次|本轮|原单|原编号)?\s*(?:撤单|停办|终止|撤回|撤销|取消|废止)(?:的)?(?:消息|决定|声明|通知|公告|说法)(?:属实|无误|有效|确实)$/u;
const NOT_CONFIRMED_REFERENCE = /(?:尚未|暂无|暂未|仍未|没有|并未|未(?:予|能|正式|曾)?)(?:确认|证实|核准|批准|认可|承认)\s*(?:(?:上述|该|此|这条|这一)(?:的)?)?(?:整单|本单|本次|本轮|原单|原编号)?\s*(?:(?:撤单|停办|终止|撤回|撤销|取消|废止)(?:的)?)?(?:消息|决定|声明|通知|公告|说法)$/u;
// A first-party verification may be split into two adjacent clauses:
// independently verifying, then affirmatively confirming the current stop.
// Neither receipt nor an intention to verify supplies the second clause.
const INDEPENDENT_VERIFICATION = /^(?:(?:随后|此后|之后|另行|本人|亲自|独立|重新|再次|已|已经|正式|刚刚|现)\s*){1,4}(?:核实|核验|复核|核查|核对|查证|查明)(?:了|后|完毕|完成|清楚|无误)?(?:此事|该消息|上述消息|此消息)?$/u;
const VERIFIED_CONFIRMATION = /^(?:(?:已|已经|正式|明确|现)\s*){0,3}(?:确认|证实|查明|核定)\s*[:：]?\s*/u;
// Same verified transition with the completed check and confirmation in
// one clause; an uncompleted intention to verify cannot match this frame.
const COMPLETED_VERIFICATION_FRAME = /^(?:(?:随后|此后|之后|另行|本人|亲自|独立|重新|再次|已|已经|正式|刚刚|现)\s*){0,4}(?:核实|核验|复核|核查|核对|查证|查明)(?:了)?(?:此事|该消息|上述消息|此消息)?(?:后|完毕后?|完成后?|清楚后|无误后)\s*/u;

function attributedIntroduction(raw,clause) {
  if(INDIRECT_REPORT.test(raw)||INDIRECT_REPORT.test(clause)||OUTSIDE_SPEECH.test(raw)
    ||OUTSIDE_SPEECH.test(clause)||REPORTED_PREFIX.test(raw)||REPORTED_PREFIX.test(clause))
    return true;
  for(const text of [raw,clause]) {
    const hit=text.match(SPEECH_INTRO);
    if(!hit) continue;
    const nominal=hit[1].trim();
    // An arbitrary person's transfer does not authenticate a statement; a
    // task name containing speech-related characters is not a speaker.
    if(CURRENT_SCOPE.test(nominal) || TASK_END.test(nominal)) continue;
    if(TRANSFER_SPEECH.test(hit[2]) || !PRIMARY_DECLARANT.test(text)) return true;
  }
  return false;
}

// An identifier can be retired or renumbered without closing the procurement.
// This is corroboration for the compound evidence gate, not a terminal
// declaration by itself. Explicit no-more-intake predicates are separate.
const IDENTIFIER_ONLY = /^(?:(?:原|旧|本|该|这个)(?:来|次|轮|项目|报名|采购|征集|询价)?(?:的)?(?:编号|单号|原号|报名号|项目号)|原号|旧号|本号)$/u;
function identifierRetirementOnly(clause) {
  const core=contentWithScope(clause),bare=core.endsWith("了")?core.slice(0,-1):core;
  const action=TERMINALS.find(v=>bare.endsWith(v));
  if(!action) return false;
  const object=trimTokens(bare.slice(0,-action.length),MODIFIERS,"end");
  return IDENTIFIER_ONLY.test(object);
}

function semanticClause(clause,carried) {
  if(identifierRetirementOnly(clause))return {scope:"current",reason:null,live:false};
  const parsed=terminalShape(clause,carried);
  // Compatibility for previous narrow forms. Never bypass context/scope.
  const distributed=!excludedScope(clause) && COORDINATED_TERMINAL.test(clause);
  const inheritedExclusion=carried==="excluded" && parsed.scope!=="current" && !distributed;
  if(inheritedExclusion || (parsed.scope==="excluded" && !distributed)) return {scope:parsed.scope,reason:null,live:false};
  const live=!DIFFERENT_PROJECT.test(clause) && !OTHER_FUTURE.test(clause)
    && (STILL_ACTIVE_SCOPE.test(clause)||PLANNED_RESUMPTION.test(clause)||CONTINUING_QUOTE.test(clause)||LIVE_CONTINUATION.test(clause));
  const legacy=!excludedScope(clause) && (CLOSED_CLAUSE.test(clause)||CURRENT_WITHDRAWAL.test(clause)||DATED_NO_MORE_QUOTES.test(clause)
    || PROCUREMENT_STATE.test(clause)||PROCUREMENT_COMMAND.test(clause)||SCOPED_QUOTE_STOP.test(clause));
  return {scope:parsed.scope,reason:parsed.closed?parsed.reason:distributed?"explicit-distributive-terminal":legacy?"legacy-scoped-assertion":null,live};
}

// Identical predicate/object test whether verification and confirmation are
// adjacent clauses or parts of one completed-verification frame.
function verifiedCurrentStop(input) {
  const confirmation=input.match(VERIFIED_CONFIRMATION);
  if(!confirmation) return false;
  const affirmed=removeDirectContext(input.slice(confirmation[0].length));
  if(NOT_DECLARED.test(affirmed) || attributedIntroduction(affirmed,affirmed)
    || DIRECT_CONDITION.test(affirmed) || CONDITIONAL.test(affirmed)) return false;
  const own=semanticClause(affirmed,"none");
  return own.scope==="current" && Boolean(own.reason) && !own.live;
}

// A compound finality certificate is a last, conservative semantic route for
// direct multi-clause business announcements whose word order is unfamiliar.
// It cannot be built from archiving, number changes or a report alone. The
// actual authority of an approved event remains an upstream decision.
const COMPOUND_NOTICE = /^(?:(?:采购|委托|招标|项目|征价|询价|征询|比价|招采)?(?:公告|通知|通告|声明)(?:更正|更新|修订)?|(?:公告|通知)(?:更正|更新))\s*[:：]\s*/u;
const COMPOUND_SCOPE_TOKEN = /(?:(?:本|此|该|这)(?:(?:一)?(?:个)?(?:整)?(?:项目|编号|原号|单号|订单|委托|需求|案|次|轮|批|项|单|档|回|宗|笔|件|号))|当前|整个|整项|整单|全案)/u;
const STRONG_BUSINESS_OBJECT = /(?:采购|委托|外包|询价|征询|征价|寻价|比价|招标|招采|竞价|征集|订单|需求|项目)/u;
const DECLARED_DECISION = /(?:已|已经|现|正式|最终|明确|确定|作出|作了|经由|核准|批准|拍板|定案|结清)(?:[\p{L}\p{N}\s]{0,20})(?:决定|确认|核准|核定|宣布|宣告|批准|撤回|撤销|取消|终止|终结|停办|不做|不再)/u;
// Completed decision frames, regardless of whether action follows or precedes
// the approval noun. A completion of paperwork is not itself procurement stop.
const DECISION_EFFECT = /(?:决定|决议|核准|批准|审批)(?:已|已经|正式|现)?(?:生效|获准|通过|完成|落实)|(?:已|已经|正式)?(?:生效|完成|通过)(?:了)?(?:终止|撤销|撤回|取消|停办)?(?:审批|决议|决定|核准|批准)/u;
const APPROVAL_HEADING = /^(?:已|已经|正式)?(?:完成|办结|通过)(?:了)?(?:终止|撤销|撤回|取消|停办)?(?:审批|核准|批准|决议)\s*[:：]\s*/u;
const DECLARED_ACT_PREFIX = /^(?:(?:现|已|已经|正式|明确|最终)\s*){0,4}(?:决定|确认|宣布|宣告|核定|批准|核准|定案|拍板)/u;
const CARRIED_BUSINESS_OBJECT = /^(?:原|本|该)?(?:采购|委托|外包|询价|征询|征价|寻价|比价|招采|招标|征集|订单|需求)(?:工作|程序|事项|流程|活动|项目|整体)?$/u;
const ORIGINAL_APPROVAL = /(?:经|由)(?:采购双方|买卖双方|双方|本店|本公司|我方|我司|采购方|采购人|采购单位|委托方|需求方|买方)(?:的)?(?:审查|复核|签核|审核|核准|批准|确认|商定|决议|结清|同意)/u;
const WHOLE_ACTION_END = /(?:撤销|撤回|取消|作废|废止|终止|终结|结束|停办|结案|(?:到此|至此|到这里)为止|停止进行|停止|停止办理|停止实施|停止执行|关停|不再(?:推进|实施|开展|执行|办理|安排|恢复|继续)|不(?:再)?做|(?:中止|暂停)(?:并|且)?(?:不再|不会再)恢复)(?:了)?$/u;
const WHOLE_VERB_START = /^(?:撤销|撤回|取消|作废|废止|终止|终结|停办|不再(?:推进|实施|开展|执行|办理|安排|继续)|停止办理)/u;
const ARCHIVE_OBJECT = /(?:资料|材料|文件|方案|报价单|旧报价|报价文件|已收(?:到|取)?报价|报名信息|报名资料|意向表|已递交|已提交|已收到|前期)/u;
const ARCHIVE_STATE = /(?:归档|档案|封存|存档|留存|备查|留档|备档|留底|只供账务查阅|仅供账务查阅)(?:而已|留存|保留|使用|处理)?$/u;
const ARCHIVE_LEADING_ACTION = /^(?:(?:仅|只|一律|统一|已经|已)\s*)?(?:归档|封存|存档|留存|留底|备档|保留)(?:了)?\s*/u;
function archiveCorroboration(core) {
  return ARCHIVE_OBJECT.test(core) && (ARCHIVE_STATE.test(core)||ARCHIVE_LEADING_ACTION.test(core));
}
const CURRENT_ID_REF = /(?:原|旧|本)(?:来|次|轮|项目|报名|采购|征集|询价)?(?:的)?(?:编号|单号|原号|报名号|项目号)|原号|旧号|本号/u;
const ID_INVALID = /(?:失效|作废|注销|不再使用|不再有效|取消|不再恢复)(?:了)?$/u;
const INTAKE_OBJECT = /(?:报价|征价|征询|意向|报名|受理|报价入口|报价通道|收件窗口)/u;
const INTAKE_CEASE = /(?:不再(?:开放|接受|接收|收取|收|征集|征求|受理|接办)|不会再(?:开放|接受|接收|受理|收)|不予(?:受理|接受|接收)|拒绝再(?:接收|接受|受理)|停止(?:开放|接收|接受|受理|征集|收|办理)|关闭(?:本|原)?(?:编号|入口|报价|征集|受理|窗口|通道)?)/u;
const DIFFERENT_NEW_KEY = /(?:另(?:有|外|行)?(?:安排|办|起|新|一)?|其他|下一(?:批|轮)|后续新).{0,18}(?:重新编号|另发(?:新)?编号|新编号|新原号|新单号|新号|另起申请|另行发布)/u;
const TEMPORARY_STOP = /(?:暂时|暂缓|暂不|暂停|等待|尚待|拟|考虑|计划|准备)(?:(?!不再恢复).){0,16}(?:停止|停办|取消|撤销|关闭|中止|不再推进|不做|终止)/u;
const ANNOUNCED_ACTIVE = /(?:仍(?:然|旧|可|能|将)?|继续|照常|照旧|恢复|重新开放).{0,8}(?:接收|接受|收|受理|办理|报价|询价|比价|征询|进行|推进|开放)/u;
const CESSATION_NEGATION = /(?:不再|不会再|明确不|不予)(?:(?:继续|恢复|开放|接受|接收|受理|征集|推进|收|办理))/u;
const LOCAL_OBJECT = /(?:仅|只)(?:针对|停止|处理|撤回|撤销|取消|不收|不接受|本项|该项)|(?:旧报价|报价附件|报价单|历史报价|附加服务|加急|子项|局部|部分|上版|上一版)/u;

function compoundEvidence(text) {
  // All fields are separately justified. Software must not infer closure
  // from a score or from multiple weak hints that lack a real stop.
  const facts={scope:false,determinate:false,wholeStop:false,intakeStop:false,keyIntakeStop:false,archive:false,retiredId:false,newId:false};
  let current=false, denied=false, pendingDetermination=false;
  for(const [,sentence,end]of text.matchAll(/([^。.!！?？\n]+)([。.!！?？\n]|$)/gu)) {
    if(end==="?"||end==="？"||/(?:是否属实|真的吗|了吗|吗\s*$)/u.test(sentence)) continue;
    for(const fragment of sentence.split(/[,，;；]/u)) {
      const raw=fragment.trim();
      if(!raw) continue;
      const priorDetermination=pendingDetermination;
      pendingDetermination=false; // only the adjacent object can inherit a bare declaration
      const primaryRole=raw.match(PRIMARY_DECLARANT);
      const spoken=primaryRole?raw.slice(primaryRole[0].length).trim():raw;
      const signedHeading=APPROVAL_HEADING.test(spoken);
      const notice=COMPOUND_NOTICE.test(spoken)||COMPOUND_NOTICE.test(raw);
      const directive=(notice||signedHeading)?spoken.replace(COMPOUND_NOTICE,"").replace(APPROVAL_HEADING,""):raw;
      const body=removeDirectContext(directive);
      const core=contentWithScope(body);
      // An explicitly different future identity only corroborates a current
      // stop already being discussed. A condition inside that *new* object
      // cannot make a stopped current identifier live, nor prove a stop.
      const newIdentity=(DIFFERENT_NEW_KEY.test(body)||OTHER_FUTURE.test(body))
        && !COMPOUND_SCOPE_TOKEN.test(body) && !WHOLE_ACTION_END.test(body);
      if(newIdentity) {if(current&&facts.scope) facts.newId=true;continue;}
      // Reuse the directness/subject grammar. Unconfirmed or hypothetical
      // business stop evidence is never allowed through the compound route.
      if(attributedIntroduction(raw,body)||DIRECT_CONDITION.test(body)||DIRECT_CONDITION.test(core)
          ||CONDITIONAL.test(body)||CONDITIONAL.test(core)) return null;
      if(NOT_DECLARED.test(body) && (/(?:撤单|终止|停止|撤销|取消|停办|决定|确认.*(?:消息|决定)|不做|不再推进)/u.test(body)))
        return null;
      if(DIFFERENT_NEW_KEY.test(body)) {if(current && facts.scope) facts.newId=true;continue;}
      if(OTHER_START.test(core)||OTHER_OR_RELATIVE.test(core)||RELATIVE_NON_PRIMARY.test(core)) {current=false;continue;}
      const declaration= Boolean(primaryRole&&(DECLARED_DECISION.test(raw)||DECLARED_ACT_PREFIX.test(spoken)||DECISION_EFFECT.test(spoken)||notice))
        || ORIGINAL_APPROVAL.test(raw) || (notice&&DECLARED_DECISION.test(raw)) || signedHeading
        || (COMPOUND_SCOPE_TOKEN.test(core)&&DECISION_EFFECT.test(core));
      const m=core.match(COMPOUND_SCOPE_TOKEN);
      const object=m?core.slice(m.index).trim():"";
      const anchored=Boolean(m && m.index<=70 && (m.index===0||declaration)
         && STRONG_BUSINESS_OBJECT.test(object.slice(0,85)) && object.length<=120
         && !excludedScope(object) && !LOCAL_OBJECT.test(object));
      if(anchored){facts.scope=true;current=true;}
      else if(m && excludedScope(object)){current=false;}
      // A confirmation of documents or another object cannot lend authority
      // to a later stopped case. Only a bare decision can bridge to the next
      // named object; otherwise bind approval to the current terminal claim.
      const bareDecision=declaration && !m && (/(?:决定|确认|宣布|宣告|核定|核准|批准|拍板|定案)(?:了)?$/u.test(core)||DECISION_EFFECT.test(core))
        && !ARCHIVE_OBJECT.test(core) && !INTAKE_OBJECT.test(core) && !LOCAL_OBJECT.test(core);
      const namedDecision=anchored && declaration && !archiveCorroboration(core);
      const scopedDecision=current && declaration && WHOLE_ACTION_END.test(core)
        && !ARCHIVE_OBJECT.test(core) && !LOCAL_OBJECT.test(core);
      if((anchored&&priorDetermination)||namedDecision||scopedDecision||(current&&bareDecision)) facts.determinate=true;
      if(bareDecision&&!anchored)pendingDetermination=true;
      // A subordinate object never contributes stop or intake evidence; its
      // own documents may still be archive corroboration for a separate whole
      // stop that was already positively established.
      const local=LOCAL_OBJECT.test(core) && !archiveCorroboration(core);
      if((current||anchored)&&!local
        && (TEMPORARY_STOP.test(core)&&!/(?:中止|暂停)(?:并|且)?(?:不再|不会再)恢复/u.test(core)
           || (!CESSATION_NEGATION.test(core)&&(LIVE_CONTINUATION.test(core)||ANNOUNCED_ACTIVE.test(core)||CONTINUING_QUOTE.test(core)))))
        denied=true;
      if(!current)continue;
      if(!local) {
        // A stop must govern the current named object, or the immediately
        // active object in a separately approved declaration. Merely filing a
        // quote, or closing one form of supplement, is not enough.
        const stop=WHOLE_ACTION_END.test(core) && !ARCHIVE_OBJECT.test(core)
          && !INTAKE_OBJECT.test(core.replace(STRONG_BUSINESS_OBJECT,""));
        const stopOnObject=anchored && (WHOLE_ACTION_END.test(object)
            || (WHOLE_VERB_START.test(trimTokens(core,MODIFIERS,"start")) && object.length>0));
        const explicitStopOnCarry=declaration && WHOLE_ACTION_END.test(core) && !ARCHIVE_OBJECT.test(core)
          && !INTAKE_OBJECT.test(core);
        const stopPredicate=core.match(WHOLE_ACTION_END);
        const carryObject=stopPredicate?trimTokens(core.slice(0,stopPredicate.index),MODIFIERS,"end"):"";
        const carriedNamedStop=facts.scope&&facts.determinate&&stopPredicate&&CARRIED_BUSINESS_OBJECT.test(carryObject);
        if((stopOnObject || explicitStopOnCarry || carriedNamedStop || (stop&&object.length>0))&&!TEMPORARY_STOP.test(core))
          facts.wholeStop=true;
        // A permanent refusal must refer to the full intake, not addenda.
        if(INTAKE_OBJECT.test(core)&&INTAKE_CEASE.test(core)
          && !/(?:补充|补价|加急|附加|局部|暂时|暂不|仅|只|附件|旧报价)/u.test(core))
          {facts.intakeStop=true;if(CURRENT_ID_REF.test(core))facts.keyIntakeStop=true;}
      }
      if(archiveCorroboration(core))facts.archive=true;
      if(CURRENT_ID_REF.test(core)&&ID_INVALID.test(core))facts.retiredId=true;
    }
  }
  return !denied && facts.scope && facts.determinate && (facts.wholeStop||facts.intakeStop)
      && (facts.archive||facts.retiredId||facts.newId||(facts.wholeStop&&facts.keyIntakeStop))?facts:null;
}

function classifiedWithdrawal(event) {
  const original=typeof event?.text==="string"?event.text:"";
  const text=original.normalize("NFKC").replace(QUOTED," ");
  let terminal=null, activeReason=null, pendingReport=false, reportedTerminal=null, disputed=false;
  // Intermediary attribution can continue across sentences. A confirmed
  // current-case declaration by an explicit original role can release it;
  // merely repeating an authority's name inside the report cannot.
  for(const [,sentence,end] of text.matchAll(/([^。.!！?？\n]+)([。.!！?？\n]|$)/gu)) {
    if(end==="?"||end==="？" || /(?:真的吗|是否属实|了吗|吗\s*$|么\s*$)/u.test(sentence)) continue;
    let conditional=false, reportHere=false, reportColon=false, carried="none", attributedScope="none", verifiedByPrimary=false;
    for(const [,boundary,fragment] of sentence.matchAll(/(^|[,，;；])([^,，;；]+)/gu)) {
      const raw=fragment.trim();
      if(!raw) continue;
      const previousVerification=verifiedByPrimary;
      verifiedByPrimary=false; // consumed by the next meaningful clause
      const pivot=raw.match(CONTRAST_INTRO);
      const direct=pivot?raw.slice(pivot[0].length).trim():raw;
      const primary=direct.match(PRIMARY_DECLARANT);
      const directBody=primary?direct.slice(primary[0].length).trim():direct;
      const clause=removeDirectContext(direct);
      if(!clause) continue;
      const embedded=contentWithScope(clause);
      if(DIRECT_CONDITION.test(clause)||DIRECT_CONDITION.test(embedded)||CONDITIONAL.test(clause)||CONDITIONAL.test(embedded)) conditional=true;
      if(conditional) continue;
      if(attributedIntroduction(direct,clause) || /^(?:转述|听说|据说|传闻|听闻)/u.test(embedded)) {
        pendingReport=true;
        reportHere=true;
        reportedTerminal=null;
        attributedScope="none";
        // A report can have a same-fragment payload after a colon, but its
        // result is only a candidate to be corroborated, never a terminal.
        const colon=direct.search(/[:：]/u);
        reportColon=colon>=0;
        if(colon>=0) {
          const payload=removeDirectContext(direct.slice(colon+1));
          if(!NOT_DECLARED.test(payload) && !DIRECT_CONDITION.test(payload) && !CONDITIONAL.test(payload)) {
            const draft=semanticClause(payload,attributedScope);
            if(draft.reason) reportedTerminal=draft.reason;
            if(draft.scope==="current"||draft.scope==="excluded") attributedScope=draft.scope;
          }
        }
        continue;
      }
      // A neutral/reporting actor cannot create this bridge. An explicit
      // original role can independently verify, but the very next clause
      // must confirm a specific current-object terminal predicate.
      if(pendingReport && primary && !NOT_DECLARED.test(clause)
        && INDEPENDENT_VERIFICATION.test(directBody)) {
        verifiedByPrimary=true;
        continue;
      }
      // Explicit original role after an independent boundary may complete the
      // same verification->confirmation relation within one phrase. A
      // semicolon in an explicitly introduced quoted payload is not by itself
      // independence; a comma still requires the explicit independence cue.
      const independentBoundary=Boolean(primary) && (!reportHere || Boolean(pivot)
        || /(?:本人|亲自|另行|独立|随后|此后|重新|再次)/u.test(directBody)
        || (!reportColon && (boundary===";"||boundary==="；")));
      const completed=independentBoundary?directBody.match(COMPLETED_VERIFICATION_FRAME):null;
      const confirmedInput=previousVerification?directBody:completed?directBody.slice(completed[0].length):null;
      if(pendingReport && confirmedInput!==null && !NOT_DECLARED.test(clause)
        && verifiedCurrentStop(confirmedInput)) {
        terminal="independent-primary-verified-current-stop";
        pendingReport=false; reportHere=false; reportColon=false; reportedTerminal=null;
        disputed=false; carried="current";
        continue;
      }
      const independent=Boolean(primary) && (!reportHere || Boolean(pivot)
        || /(?:本人|亲自|另行|独立)/u.test(directBody));
      // Dispute only the reported/current stop, not an attachment, invoice or
      // future procurement whose approval happens to be outstanding.
      if(independent && NOT_CONFIRMED_REFERENCE.test(directBody)) {
        disputed=true;
        continue;
      }
      if(NOT_DECLARED.test(clause)) continue;
      if(pendingReport) {
        if(independent && reportedTerminal && TERMINAL_REFERENCE.test(directBody)) {
          terminal="primary-confirmed-explicit-stop-reference";
          pendingReport=false; reportHere=false; reportedTerminal=null; disputed=false;
          continue;
        }
        if(!independent) {
          const draft=semanticClause(clause,attributedScope);
          if(draft.reason) reportedTerminal=draft.reason;
          if(draft.scope==="current"||draft.scope==="excluded") attributedScope=draft.scope;
          continue;
        }
        const own=semanticClause(clause,"none");
        if(own.live) activeReason="same-case-explicit-continuation";
        if(!own.reason) continue; // generic approval cannot confirm a report
        terminal=own.reason;
        pendingReport=false; reportHere=false; reportedTerminal=null; disputed=false;
        if(own.scope==="current"||own.scope==="excluded") carried=own.scope;
        continue;
      }
      const decision=semanticClause(clause,carried);
      if(decision.live) activeReason="same-case-explicit-continuation";
      if(decision.reason) {
        terminal=decision.reason;
        if(independent && INDEPENDENT_CONFIRMATION.test(directBody)) disputed=false;
      }
      if(decision.scope==="current"||decision.scope==="excluded") carried=decision.scope;
    }
  }
  // Only the unresolved direct case can try a corroborated multi-clause
  // certificate; none of the existing denial, authority or live gates may be bypassed.
  if(!terminal && !activeReason && !disputed && !pendingReport) {
    const facts=compoundEvidence(text);
    if(facts) terminal="corroborated-current-whole-stop";
  }
  return {closed:!activeReason&&!disputed&&Boolean(terminal),
    reason:activeReason||(disputed?"current-stop-assertion-unconfirmed":null)||terminal
       ||(pendingReport?"unconfirmed-attributed-report":"no-certain-current-terminal")};
}

export function isWithdrawn(event) {
  return classifiedWithdrawal(event).closed;
}

export function hasPriorWithdrawal(history, event) {
  if (!Array.isArray(history) || !hasKey(event)) return false;
  return history.some((past) => sameKey(past, event) && isWithdrawn(past));
}

// Apply before persisting part1's accepted update. Replays and conflicts retain
// part1's original classification; a post-close higher version remains stale.
export function enforceWithdrawal(history, event, resolution) {
  if (resolution?.action !== "update" || !hasPriorWithdrawal(history, event)) {
    return resolution;
  }
  const events = history.filter((past) => sameKey(past, event))
    .sort((a, b) => a.version - b.version);
  return { action: "stale", events };
}
