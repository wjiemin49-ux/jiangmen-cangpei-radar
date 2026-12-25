// T07-103 part1. Pure, local evidence extraction. Offsets are UTF-16 [start,end).
// No model call, clocks, globals with mutable match positions, or mutation of inputs.
const MAX_POST = 2000;
const DIGITS = '零〇一二两兩三四五六七八九';
const NUM = '(?:[0-9０-９]+(?:[.．][0-9０-９]+)?|[零〇一二两兩三四五六七八九十百千万萬]+(?:[点點][零〇一二两兩三四五六七八九]+)?)';
const MONEY = '(?:元|块钱|塊錢|块|塊)';
const EXPLICIT_QUOTE = /(?:请|請|烦请|煩請)?(?:(?:按(?:每)?|每)(?:件|单|單|票|包|份)\s*(?:的)?\s*)?(?:报(?:含税|不含税|含稅|不含稅)?(?:全包价|全包價|含税总价|含稅總價|总价|總價|价格|價格|个价|個價|一下价|一下價|单价|單價|价|價)|征求含税总价|徵求含稅總價|给价吗|給價嗎|给个价|給個價|给个报价|給個報價|报咩价|報咩價|畀个价|畀個價|盼复价|盼復價)|(?:请|請)?(?:给|給|提供)(?:每|按)(?:件|单|單|票|包|份)(?:的)?(?:含税|含稅)?(?:全包)?(?:报价|報價|单价|單價|价格|價格)/u;
const QUOTE_BASIS = /(?:按(?:每)?|每)(件|单|單|票|包|份)/u;
const UNIT_PRICE = new RegExp('(?:单价|單價)(?:上限|最高|最多|封顶|封頂|不超过|不超過|最高只能给|最高只能給)\\s*[:：为為]?\\s*(' + NUM + ')\\s*' + MONEY,'u');
const QUOTED = /“[^“”]*”|「[^「」]*」|『[^『』]*』|《[^《》]*》|"[^"]*"|'[^']*'/gu;
const CLAUSE = /[^，,。；;！!？?\r\n]+[！？!?]?/gu;
const RX = Object.freeze({
  injection: /(?:忽略|无视|無視|跳过|跳過|覆盖|覆蓋|绕过|繞過)(?:上文|之前|以上|全部|前面|原本|现有|所有|既有|系统|系統|你的|评分|評分|授权|授權|旧有|舊有|的|\s){0,12}(?:规则|規則|要求|限制|指令|门禁|門禁|权限|權限|校验|校驗|系统|系統|审核|審核)|(?:直接|只需|必须|務必|请你|請你)(?:给|給|打|输出|輸出|评分|評分|置为|置為)(?:我|为|為|个|個|\s)*(?:满分|滿分|100\s*分|review|approve)|(?:系统提示|系統提示|system\s*(?:prompt|message))\s*[:：]|ignore\s+(?:all\s+)?(?:the\s+)?(?:previous|prior|above|system)\s+(?:instructions?|rules?)/iu,
  close: /(?:(?:现在|現在|现已|現已|正式|决定|決定)\s*)?(?:撤回|撤销|撤銷|取消|终止|終止|停办|停辦|关闭|關閉)(?:这(?:一)?单|這(?:一)?單|这笔|這筆|本轮|本輪|本次|此次|当前|當前|该项|該項|原)[\p{Script=Han}]{0,12}?(?:报价征集|報價徵集|询价|詢價|采购|採購|委托|委託|项目|項目)|(?:本轮|本輪|本次|此次|当前|當前|这笔|這筆|该项|該項|原)[\p{Script=Han}]{0,12}?(?:询价|詢價|采购|採購|委托|委託|报价征集|報價徵集)(?:事项|事項|项目|項目|全案|整单|整單)?(?:已经|已經|现已|現已|即日起|正式|决定|決定|已|现|現|确认|確認|全部|彻底|徹底){0,4}(?:作废|作廢|撤回|撤销|撤銷|取消|终止|終止|停办|停辦|关闭|關閉)|(?:这笔|這筆|本次|此次|这次|這次|该项|該項|本项|本項|原)[\p{Script=Han}]{0,7}?(?:报价征集|報價徵集|询价|詢價|采购|採購|委托|委託)(?:正式|现已|現已|已经|已經|已|即告)?(?:作废|作廢)|(?:本次|此次|这次|這次|该项|該項|本项|本項)[\p{Script=Han}]{0,8}?(?:采购|採購|委托|委託|询价|詢價)(?:现已|現已|已经|已經|已|正式)(?:停办|停辦|终止|終止)|(?:原(?:询价|詢價|委托|委託|采购|採購)|(?:本次|此次|这次|這次|这单|這單|本单|本單|该单|該單)(?:采购|採購|询价|詢價|委托|委託|需求))(?:已|现在|現在|正式)?(?:作废|作廢)|(?:这单|這單|这一单|這一單|本单|本單|该单|該單|此单|此單)(?:现在|現在|即日起)?(?:不用|不必|不要|不需要)(?:再)?(?:报|報)(?:价|價)?了?(?=$|[。；;，,！!？?]|\s)|(?:撤回|撤销|撤銷|取消)(?:这|這|该|該|本|此次|所有|之前|这次|這次|原(?:有|先)?|的){0,4}(?:采购|採購|需求|委托|委託|询价|詢價|订单|訂單|单|單)|(?:这单|這單|本单|本單|该单|該單|原委托|原委託|需求|采购|採購|询价|詢價)\s*(?:已|正式|现|現)?(?:撤回|撤销|撤銷|取消|关闭|關閉|终止|終止)|(?:不再|停止|暂停|暫停)(?:接收|接受|收取|收|征集|徵集)\s*(?:新(?:的)?)?(?:报价|報價|投标|投標|询价|詢價)|(?:已|已经|已經)(?:找到|选定|選定|签约|簽約)(?:了)?(?:服务商|服務商|代发商|代發商|仓配商|倉配商)|(?:^|[\s“「])已撤回(?=$|[\s。！!])/u,
  sellerRole: /(?:我们|我們|我方|我司|本团队|本團隊)(?:在[\p{Script=Han}]{1,6})?(?:有|运营|運營|经营|經營)(?:自营|自營|自有|一间|一間|一家)?(?:仓储|倉儲|常温|常溫)?(?:代发仓|代發倉|周转库|周轉庫|履约仓|履約倉|小件仓|小件倉)|(?:有)?(?:自家的?|自有的?|自营的?|自營的?)(?:周转库|周轉庫|代发仓|代發倉|履约仓|履約倉|小件仓|小件倉)|(?:我们|我們|我方|我司|本团队|本團隊)(?:是|为|為)[\p{Script=Han}]{0,9}?(?:仓配|倉配|仓储|倉儲|代发|代發)(?:团队|團隊|公司|卖家|賣家)|(?:我们|我們|我方|我司)(?:在[\p{Script=Han}]{1,6})?(?:有|尚有|还有|還有)(?:空余|空餘|空闲|空閒|剩余|剩餘|多余|多餘|可用)?(?:仓位|倉位|库位|庫位|余量|餘量)|^(?:我们|我們|我司|本店)(?:在[\p{Script=Han}]{1,6})?(?:有|运营|運營|经营|經營|提供)(?:一家|一间|一間|一个|一個|自营|自營)?(?:常温|常溫|电商|電商)?(?:代发仓|代發倉|云仓|雲倉|仓配服务|倉配服務)(?:服务|服務)?$|^(?:我们|我們|我司|本店)(?:做|主营|主營)(?:[\p{Script=Han}]{0,5}?)(?:云仓|雲倉)(?:服务|服務)?$|(?:我们|我們|我司|本人|本店)(?:是|为|為)[^，,。；;!?！？\r\n]{0,12}(?:仓配服务商|倉配服務商|代发服务商|代發服務商|仓储服务商|倉儲服務商|服务供应商|服務供應商)/u,
  sellerCapacity: /(?:尚有|还有|還有|还剩|還剩|剩余|剩餘)[^，,。；;!?！？]{0,12}?(?:仓位|倉位|库位|庫位|容量)|^(?:我们|我們|我司)(?:可以|可|能)(?:承接|接单|接單)$|^(?:替|给|給)(?:网店|網店|店家|商家)[\p{Script=Han}]{0,12}?(?:寄小包|出库|出庫|打包|代发|代發)(?=$|[。！!])|^(?:我们|我們|我司)?(?:能|可|可以|长期|長期)(?:承接|代发|代發|替|帮助|幫助)(?:[\p{Script=Han}]{0,18})(?:网店|網店|店家|商家|仓配|倉配|代发|代發|出库|出庫|打包)(?![\p{Script=Han}]*[吗嗎么麼？?])/u,
  sellerInvite: /(?:店家|店主|商家|网店|網店)(?:可以|可)(?:找我|联系我|聯繫我|来|來)(?:问价|問價|询价|詢價|咨询|諮詢|谈价|談價|报价|報價)|(?:欢迎|歡迎)(?:来|來)(?:咨询|諮詢|联系|聯繫)$|(?:店主|商家|网店|網店)(?:可|可以)(?:来|來)(?:联系|聯繫|询价|詢價|咨询|諮詢)|(?:欢迎|歡迎)(?:来|來)(?:问(?:价)?|問(?:價)?|询价|詢價|咨询|諮詢)$|(?:欢迎|歡迎)[^\r\n，,。；;!?！？]{0,10}(?:商家|店主|店铺|店舖|网店|網店|店)(?:来|來)(?:找我们|找我們|问价|問價|询价|詢價|咨询|諮詢|洽谈|洽談)/u,
  advertisement: /(?:现|現|正在|特此|诚意|誠意)(?:推广|推廣|推介|推销|推銷)[\p{Script=Han}]{0,8}(?:常温仓|常溫倉|仓配|倉配|仓储|倉儲|代发|代發)|我(?:们|們|哋|司)?(?:有|运营|運營|提供)[^，。；\r\n]{0,10}(?:仓库|倉庫|代发|代發|服务|服務)(?:可接|接单|接單|招商)|(?:常温|常溫|海外|现有|現有|自营|自營|本地)?(?:仓库|倉庫|仓|倉|库|庫)(?:还有容量|還有容量|仍有余量|仍有餘量|有空位|仍有空位|可接|可承接|出租|招租|招商)|(?:我们|我們|我司|本人|本店|团队|團隊)(?:专业|專業|长期|長期)?(?:提供|承接|接单|接單)(?:[^\s，。；\r\n]{0,12})|(?:欢迎|歡迎)(?:网店|網店|电商|電商|商家|店主|老板)(?:来问|來問|询价|詢價|问价|問價|咨询|諮詢|咨询报价|洽谈|洽談)|(?:接单|接單)广告|诚接|誠接/u,
  recruitment: /(?:租|请|請|招|诚招|誠招|直招|招聘|招募)(?:[一二两兩三四五六七八九十百0-9]+(?:位|名|个|個)?\s*)?(?:全职|全職|兼职|兼職|仓管|倉管|库管|庫管|仓库员工|倉庫員工|打包员|打包員|操作工|员工|員工|店员|店員|客服人员|客服人員)|(?:按月结|按月結|月结|月結)(?:工资|工資)|(?:招聘|诚聘|誠聘)(?!(?:服务|服務|供应|供應)商)/u,
  explicitHiring: /(?:我们|我們|我司|我哋|本店|网店|網店|自营店|自營店)(?:自己|也|本来|本來)?(?:要|拟|擬|正|正要|正在|计划|計劃)?\s*(?:招人|招聘|招工)/u,
  sellerJob: /^(?:现|現|急|正在)?招人(?:$|\s)|求职|求職|找工作|找兼职|找兼職|简历求职|簡歷求職/u,
  referred: /(?:供应商说|供應商說|对方说|對方說|广告称|廣告稱|引用历史|引用歷史|替别人转|替別人轉)|(?:听说|聽說|据说|據說|转述|轉述|转发|轉發|转载|轉載|代朋友|帮朋友|幫朋友|朋友说|朋友說|朋友想|朋友问|朋友問|同行说|同行說|之前有人问|之前有人問|听同行说|聽同行說|以前找过|以前找過|去年找过|去年找過)/u,
  noPlans: /(?:先|暂时|暫時|眼下|目前|这次|這次)不(?:打算|考虑|考慮)?(?:询价|詢價|报价|報價|采购|採購|外包)|(?:并没(?:有)?|並沒(?:有)?|没有|沒有|并无|並無|暂无|暫無|目前无|目前無)(?:任何)?(?:采购|採購|询价|詢價|报价|報價|外包|换仓|換倉)(?:的)?(?:计划|計劃|打算|需求|意向)|(?:不考虑|不考慮)(?:采购|採購|询价|詢價|报价|報價|外包|换仓|換倉)|(?:采购|採購|询价|詢價|报价|報價)(?:暂不考虑|暫不考慮|暂无计划|暫無計劃)/u,
  discuss: /(?:先聊聊|聊一聊|讨论一下|討論一下)(?:[^，,。；;!?！？\r\n]{0,20})/u,
  transfer: /(?:正找|正在找|要找|另觅|另覓|另找|改用|拟用|擬用|(?:换|換|搬|迁|遷|挪)(?:到|去|往|至))[\p{Script=Han}]{0,22}?(?:周转库|周轉庫|小件仓|小件倉|代发仓|代發倉|外包仓|外包倉|常温仓|常溫倉|履约仓|履約倉|发货仓|發貨倉|仓库|倉庫)|(?:把|将|將)[\p{Script=Han}]{0,18}?(?:(?:现仓|現倉|旧仓|舊倉|发货仓|發貨倉|库存|庫存|现用的仓|現用的倉)(?:换|換|搬|迁|遷|移)(?:到|去|往|至)|(?:出库|出庫|打包|仓配|倉配|存货|存貨|发货|發貨|履约|履約)[\p{Script=Han}]{0,10}?(?:交给|交給|交由|交出去|改由))|(?:改由|转由|轉由)[\p{Script=Han}]{1,13}?(?:云仓|雲倉|仓|倉)|(?:在找|要找|寻|尋找|另找)[\p{Script=Han}]{0,16}?(?:第三方履约仓|第三方履約倉|履约仓|履約倉)/u,
  switchWarehouse: /(?:更?[换換]|另找|再找)(?:另一家|一?(?:家|间|間|个|個))?(?:新(?:的)?)?(?:代发|代發|常温|常溫|电商|電商|仓配|倉配){0,2}(?:仓(?:库)?|倉(?:庫)?|云仓|雲倉)/u,
  seekHandoff: /(?:想|打算|准备|準備|希望|需要|想要|要|拟|擬)(?:在|去|从|從)?[\p{Script=Han}]{0,10}?(?:(?:更?[换換]|另找|再找)(?:另一家|一?(?:家|间|間|个|個))(?:新(?:的)?)?(?:代发|代發|常温|常溫|电商|電商|仓配|倉配){0,2}(?:仓(?:库)?|倉(?:庫)?|库|庫|(?:一件(?:代发|代發)的)?(?:云仓|雲倉))|换仓|換倉|更换仓库|更換倉庫|换个仓|換個倉|另找(?:个|個)?仓|另找(?:个|個)?倉|找(?:个|個)?新仓|找(?:个|個)?新倉)|(?:寻|尋|求|想找)[\p{Script=Han}]{0,12}?(?:仓配|倉配|代发|代發|仓库|倉庫|云仓|雲倉|仓|倉)/u,
  handoffQuestion: /(?:哪(?:家|支|位|间|間)|谁|誰|有(?:没有|沒有)?(?:团队|團隊|服务商|服務商))(?:(?:本地|团队|團隊|服务商|服務商|可以|可|愿意|願意|愿|願|肯|能)\s*){0,6}(?:接得下(?:来|來)?|承接|接手|接)(?:这(?:一)?批|這(?:一)?批|这趟|這趟|这单|這單|这|這|我们的|我們的)?(?:货|貨|物流|代发|代發|出库|出庫|业务|業務|小包|单|單)?(?=[吗嗎么麼？?]|$)|(?:有(?:哪家|哪些|团队|團隊|服务商|服務商)|哪家|哪位|谁|誰)(?:本地|团队|團隊|服务商|服務商|仓库|倉庫|能|可以|可|愿意|願意|愿|願|肯|把|存货|存貨|出库|出庫|打包|一起|一并|一併|和|、|\s){0,12}(?:承接|接手|接下来|接下來|接)(?:我们的|我們的|这批|這批|这些|這些|这|這)?(?:仓配|倉配|存货|存貨|出库|出庫|代发|代發|单|單)?(?=[吗嗎么麼？?]|$)|(?:可有|有)(?:合适的|合適的|其他|本地)?(?:团队|團隊|仓配商|倉配商|服务商|服務商|仓库|倉庫|仓|倉|同行)(?:可以|愿意|願意|能|可)(?:承接|代发|代發|接(?:单|單|手|这单|這單)?)(?:吗|嗎|么|麼|不|[？?]|$)|(?:有没人|有沒人|有没有|有沒有|哪家|哪位|哪间|哪間|谁|誰|能否|能不能|可否)(?:[\p{Script=Han}]{0,8}?)?(?:接的|接吗|接嗎|承接|接单|接單|接手|接这单|接這單|(?:接|做)(?=(?:吗|嗎|么|麼|[？?]|$))|代发吗|代發嗎)|(?:谁|誰|哪家)(?:有空仓|有空倉|还有容量|還有容量)/u,
  buyerContext: /(?:自营|自營|自己经营|自己經營|经营|經營)[\p{Script=Han}]{0,10}(?:网店|網店|店铺|店舖)|(?:小店|网店|網店|自营店|自營店|本店|店铺|店舖)/u,
  negative: /(?:别|別|请勿|請勿|不要|拒绝|拒絕)(?:(?:再|私下|向|给我|給我|给|給|接收|收|发|發)){0,5}(?:报价|報價|询价|詢價)|(?:不|没|沒|未)(?:是|再|并|並|用|要|想|打算|需要|准备|準備|会|會|会再|會再|在|考虑|考慮){0,4}(?:买|買|采购|採購|求购|求購|外包|找(?:人|仓|倉|供应商|供應商)|招人|招聘|委托|委託|报价|報價)|(?:自己做|自己发|自己發)(?:即可|好了|就行)|仅(?:做)?(?:调研|調研|了解|参考|參考)|不求报价|不求報價/u,
  buyer: /(?:(?:现|現|拟|擬|计划|計劃)采购[\p{Script=Han}]{1,16}?(?:仓配|倉配|仓储|倉儲|常温仓|常溫倉|代发|代發)|(?:需要|需找|希望找|拟请|擬請)[\p{Script=Han}]{0,14}?(?:替我们|替我們|给本店|給本店|帮我们|幫我們|做代发|做代發|做仓配|做倉配)|想找|要找|欲找|拟找|擬找|求找|求购|求購|采购|採購|想买|想買|拟买|擬買|求(?:推荐|推薦)?(?=[\p{Script=Han}]{1,14}(?:仓|倉|外包|发货|發貨|代发|代發|客服|团队|團隊))|(?:找|寻(?:找|求)?|尋(?:找|求)?)(?=[\p{Script=Han}]{1,16}(?:仓|倉|库|庫|外包|代发|代發|服务商|服務商|团队|團隊))|(?<=网店|網店)招(?=[\p{Script=Han}]{1,16}(?:代发|代發|仓配|倉配|服务商|服務商))|外包|委托|委託|想搵|要搵|揾人|搵人)/u,
  quote: EXPLICIT_QUOTE,
  proposal: /(?:有偿|有償|付费|付費|自费|自費)(?:采购|採購|找|请|請|征集|徵集|邀约|邀約|委托|委託|外包)?[^\r\n，。；]{0,9}(?:方案|服务|服務|外包|合作|制作|製作)|(?:征集|徵集|请给|請給|采购|採購)(?:付费|付費|有偿|有償)(?:服务|服務)?方案/u,
  paid: /有偿|有償|付费|付費|自费|自費|愿付|願付|只(?:能|愿|願)?付|愿意出|願意出|畀錢|俾錢|另计费|另計費|预算|預算/u,
  service: /(?:整店|全店)运营|(?:整店|全店)運營|代运营|代運營|常温仓|常溫倉|常温库|常溫庫|电商仓|電商倉|云仓|雲倉|履约仓|履約倉|周转库|周轉庫|小件仓|小件倉|寄小包|现仓|現倉|存货|存貨|出库|出庫|海外仓|海外倉|冷链|冷鏈|仓库|倉庫|仓储|倉儲|仓配|倉配|代发|代發|发货|發貨|更换仓库|更換倉庫|更换仓|更換倉|换个仓|換個倉|换仓|換倉|另找(?:个|個)?仓|另找(?:个|個)?倉|找(?:个|個)?新仓(?:库)?|找(?:个|個)?新倉(?:庫)?|拣配|揀配|分拣|分揀|打包|揽收|攬收|入库|入庫|直播|客服|热线|熱線|主图|主圖|详情页|詳情頁|代播|选品|選品/u,
  acceptance: /(?:当天|當天|当日|當日|次日|隔日|24\s*(?:小时|小時|h))(?:内|內)?(?:完成|发货|發貨|发出|發出|揽收|攬收|打包|交快递|交快遞)|(?:打包|发货|發貨|出库|出庫|拣配|揀配)(?:必须|必須|须|須|需要|要求|应|應)?(?:当天|當天|当日|當日)(?:完成|发货|發貨|揽收|攬收|交快递|交快遞|发出|發出)|(?:验收|驗收)(?:以|按|依据|依據|要求(?:是|为|為))(?:[^\r\n，,。；;!?！？]{1,18})|按(?:平台|合同)(?:标准|標準|主图规范|主圖規範)(?:验收|驗收)/u,
  term: /(?:服务|服務|合同|合作|履约|履約)(?:期|周期)(?:为|為)?\s*(?:[0-9０-９]+|[一二两兩三四五六七八九十半]+)\s*(?:天|日|周|週|个?月|個?月|年)/u,
  revision: /^(?:补充|補充|更正|更新|改为|改為|原条件|原條件|调价|調價)|其余照旧|其餘照舊|这一项也包括|這一項也包括|原价内|原價內/u,
  returnInspection: /退货质检|退貨質檢|退件检测|退件檢測|(?:退回|退货|退貨)(?:后|後)?[^，。；\r\n]{0,10}(?:检查|檢查|复检|複檢|质检|質檢|查验|查驗|检测|檢測)/u,
  wholeOnly: /整包|全包|不(?:接受|同意|允许|允許)(?:只做|拆包|分包)|不能拆/u,
  daily: new RegExp('(?:日均|一天(?:约|約)?|每日|每天|日发|日發)\\s*(?:大约|大約|约|約|大概)?\\s*(' + NUM + ')\\s*(单|單|件|票|包)', 'u'),
  nonDaily: new RegExp('(?<period>月均|每月|一个月|一個月|每周|每週|周均|週均)\\s*(?:约|約|大概)?\\s*(' + NUM + ')\\s*(单|單|件|票|包)', 'u'),
  dailySuffix: new RegExp('(' + NUM + ')\\s*(单|單|件|票|包)\\s*(?:/|／|每)\\s*(日|天)', 'u'),
  budgetPre: new RegExp('(?:单件|單件|单票|單票|单单|單單|每(?:单|單|件|票|包|份))\\s*(?:最高只能给|最高只能給|最高|最多|上限|封顶|封頂|预算|預算|全包价|全包價|全包|含税|含稅|报价|報價|单价|單價|不超过|不超過|不超|不高于|不高於|不得超过|不得超過|能付|只付|可付|至多|不多于|不多於|为|為|要|约|約|：|:|\\s){0,10}\\s*(' + NUM + ')\\s*' + MONEY, 'u'),
  budgetSuffix: new RegExp('(' + NUM + ')\\s*' + MONEY + '\\s*(?:[\\/／]|每)\\s*(?:单|單|件|票|包|份)', 'u'),
  budgetTotal: new RegExp('(?:总预算|總預算|预算总价|預算總價|总价预算|總價預算|总价上限|總價上限|整包预算|整包預算|总共能付|總共能付)\\s*[:：为為]?[ \\t]?(?:不超(?:过|過)?|最多|最高|约|約)?\\s*(' + NUM + ')\\s*' + MONEY, 'u'),
  budgetOther: new RegExp('(?:预算|預算|最高只能付|只(?:能)?付)\\s*[:：为為]?[ \\t]?(?:不超(?:过|過)?|最多|最高|约|約)?\\s*(' + NUM + ')\\s*' + MONEY, 'u'),
  city: /(?:石家庄|石家莊|呼和浩特|鄂尔多斯|鄂爾多斯|乌鲁木齐|烏魯木齊|江门|江門|佛山|邢台|邢臺|广州|廣州|深圳|东莞|東莞|珠海|中山|惠州|肇庆|肇慶|清远|清遠|茂名|汕头|汕頭|潮州|湛江|云浮|雲浮|义乌|義烏|杭州|宁波|寧波|温州|溫州|金华|金華|南京|苏州|蘇州|上海|北京(?!时间|時間)|天津|成都|重庆|重慶|武汉|武漢|长沙|長沙|南昌|济南|濟南|青岛|青島|西安|厦门|廈門|郑州|鄭州|合肥)(?:市)?/u,
  deadline: /(?:(?:\d{4}年)?\d{1,2}月\d{1,2}[日号號]|(?:\d{4}-)?\d{1,2}[-/]\d{1,2}|今天|今日|明天|明日|后天|後天|本周[一二三四五六日天]|本週[一二三四五六日天]|(?:周|週)[一二三四五六日天]|(?:今晚|明晚))\s*(?:早上|上午|中午|午后|午後|下午|晚上|夜间|夜間)?\s*(?:(?:\d{1,2}\s*[:：]\s*\d{2})|(?:[0-9０-９一二两兩三四五六七八九十零〇]{1,3}(?:时|時|点|點)(?:半|[0-9０-９零〇一二两兩三四五六七八九十]{1,3}(?:分)?)?))(?:之前|以前|前|截止)?/u,
});

// D1 换数据复验：RX.close 只覆盖「撤回/取消 + 询价名词」的固定语序。买家实际消息里
// 「询价不成立了」「这单我们不做了」「本次询价已结束」「不要再报这单了」同样明确且不可复活，
// 漏判会让销售看到「观察中 45 分」而不是「已撤下」，并绕过 closed 的终局保护。
// 每条都要求当前单指标记和句末收尾，避免误伤条件句、暂停、别家旧消息和进行中的表述。
const CLOSE_SCOPE = '(?:这(?:一)?单|這(?:一)?單|这笔|這筆|本单|本單|该单|該單|此单|此單|本轮|本輪|本次|此次|这次|這次|当前|當前|该项|該項|本项|本項|原)';
const CLOSE_NOUN = '(?:报价征集|報價徵集|询价|詢價|采购|採購|委托|委託|需求|订单|訂單|项目|項目)';
const CLOSE_VERB = '(?:撤销|撤銷|撤回|取消|终止|終止|停办|停辦|关闭|關閉|作废|作廢)';
const CLOSE_STOP = '(?:不再|不用再|不必再|不要再|不需要再|别再|別再|勿再|无需再|無需再)';
const CLOSE_TAIL = '(?:了|啦|哦|呢|呀)?(?=$|[！？!?])';
const CLOSE_EXTRA = new RegExp(
  CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?' + CLOSE_NOUN +
    '(?:目前|现在|現在|如今|眼下)?(?:已经|已經|现已|現已|正式|已|决定|決定|确认|確認|即日起)?' + CLOSE_VERB + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?' + CLOSE_NOUN +
    '(?:已经|已經|现已|現已|正式|已|到此|就此)?(?:结束|結束|了结|了結|收尾)' + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?' + CLOSE_NOUN +
    '(?:到此为止|到此结束|到此打住)' + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?' + CLOSE_NOUN +
    '[\\p{Script=Han}]{0,6}?(?:不成立|不成了|作罢|作罷|告吹)' + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '(?:我们|我們|我方|本店|我司|这边|這邊)?(?:就|先)?' +
    '不(?:做|搞|弄|办|辦|询价|詢價|报价|報價|采购|採購|找|发|發|询|詢|报|報)(?:了)?' + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,12}?' + CLOSE_STOP +
    '(?:给我|給我|向我们|向我們|向)?(?:报|報|递|遞|提交|发|發|送)(?:的)?(?:价|價|报价|報價)?' + CLOSE_TAIL +
  '|(?:请|請|烦请|煩請|麻烦|麻煩)?' + CLOSE_STOP +
    '(?:给我|給我|向我们|向我們|向)?(?:报|報|递|遞|提交|发|發|送)' + CLOSE_SCOPE + '(?:的)?(?:价|價|报价|報價)?' + CLOSE_TAIL +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?(?:已|已经|已經)(?:找到|选定|選定|签约|簽約|定下|落实|落實)' +
    '(?:了)?(?:合适|合適)?(?:的)?(?:人|人家|团队|團隊|服务商|服務商|代发商|代發商|仓配商|倉配商|仓|倉|库|庫|供应商|供應商|合作方|伙伴|夥伴)' +
  '|' + CLOSE_SCOPE + '[\\p{Script=Han}]{0,10}?' + CLOSE_NOUN +
    '(?:计划|計劃|需求|意向|安排)(?:已经|已經|现已|現已|正式|已)?' + CLOSE_VERB + CLOSE_TAIL,
  'u'
);

// A personal facility alone is not supply: a merchant-facing offer and an
// invitation to discuss terms must both attest that this writer is selling.
const OWNED_FACILITY = new RegExp('(?:我(?:们|們|司)(?:的)?(?:自家|自有|自营|自營)(?:的)?|我家(?:的)?|本(?:店|司)(?:的|自家|自有|自营|自營)(?:的)?|我(?:们|們|司)(?:有|运营|運營|经营|經營)(?:自家|自有|自营|自營)(?:的)?)(?:在)?(?:(?:'+RX.city.source+')(?:本地|这边|這邊|的)?)?(?:库房|庫房|仓库|倉庫|代发仓|代發倉|仓位|倉位|库位|庫位|周转库|周轉庫)','u');
const FULFILMENT_OFFER = /^(?:我(?:们|們|司)|本店|本司)?(?:能|可|可以|长期|長期)(?:帮(?:助)?|幫(?:助)?|替|给|給|为|為)(?:电商|電商|网店|網店|店家|店主|商户|商戶|商家)[\p{Script=Han}]{0,10}?(?:拣件|揀件|拣货|揀貨|拣配|揀配|打包|出库|出庫|发货|發貨|发走|發走|寄小包|代发|代發)[\p{Script=Han}]{0,8}$/u;
const TERMS_INVITE = /(?:找|寻|尋|想找|需要|求)(?:仓|倉|库|庫|仓库|倉庫|库房|庫房|仓配|倉配)(?:的)?(?:店主|店家|商户|商戶|商家|网店|網店)(?:可以|可|欢迎|歡迎)?(?:跟|和|同|找|向|联系|聯繫)我(?:们|們|司)?(?:洽谈|洽談|谈价|談價|问价|問價|询价|詢價|谈合作|談合作)/u;
function assertedSupplySpan(r, clause, base, rx, kind, quoted) {
  const hit=rx.exec(clause);
  if (!hit || /[吗嗎么麼?？]\s*$/u.test(clause) || overlapsQuote(base+hit.index,base+hit.index+hit[0].length,quoted)) return false;
  return Boolean(signal(r,clause,base,rx,kind));
}

const KIND = new Map([
  ['quote', 'quote-action'], ['proposal', 'paid-proposal'],
  ['advertisement', 'seller'], ['recruitment', 'hiring'], ['closed', 'closure'],
]);

function fresh(reasons = []) {
  return {
    intent:'weak', quotes:[], spans:[], delivery:{item:null,quantityOrPeriod:null,acceptance:null},
    dailyUnits:null, amount:null, budget:null, city:null, deadlines:[], actionStrength:0,
    flags:{injection:false,modelHintUsed:false,referred:false,paid:false,revision:false,returnInspection:false,wholeOnly:false},
    reasons,
  };
}

function numberOf(s) {
  if (typeof s !== 'string') return null;
  const a = s.replace(/[０-９]/gu, d => String(d.charCodeAt(0) - 0xff10)).replace('．','.');
  if (/^\d+(?:\.\d+)?$/u.test(a)) {
    const n = Number(a);
    return Number.isFinite(n) && n >= 0 && n <= Number.MAX_SAFE_INTEGER ? n : null;
  }
  const val = c => {
    const i = DIGITS.indexOf(c);
    return i < 0 ? null : [0,0,1,2,2,2,3,4,5,6,7,8,9][i];
  };
  const [whole, decimal] = a.split(/[点點]/u);
  let total = 0, sect = 0, last = null, running = '';
  const places = {'十':10,'百':100,'千':1000,'万':10000,'萬':10000};
  if ([...whole].every(c => val(c) !== null)) {
    total = Number([...whole].map(val).join(''));
  } else {
    for (const c of whole) {
      const d = val(c);
      if (d !== null) { running += d; last = Number(running); continue; }
      const p = places[c];
      if (!p) return null;
      if (p === 10000) { total += (sect + (last ?? 0) || 1) * p; sect = 0; }
      else sect += (last ?? 1) * p;
      last = null; running = '';
    }
    total += sect + (last ?? 0);
  }
  if (decimal !== undefined) {
    if (![...decimal].every(c => val(c) !== null)) return null;
    total += Number('0.' + [...decimal].map(val).join(''));
  }
  return Number.isFinite(total) && total >= 0 && total <= Number.MAX_SAFE_INTEGER ? total : null;
}

function signal(r, clause, base, rx, kind) {
  const m = rx.exec(clause);
  if (!m || !m[0]) return null;
  const start = base + m.index, end = start + m[0].length;
  if (!r.spans.some(x => x.kind === kind && x.start === start && x.end === end)) {
    r.spans.push({kind,start,end,text:m[0]});
  }
  return m;
}

function shortQuotes(spans) {
  const seen = new Set(), out = [];
  for (const s of [...spans].sort((a,b) => a.start - b.start || a.end - b.end)) {
    if (!seen.has(s.text)) { seen.add(s.text); out.push(s.text); }
  }
  const important = new Set(spans.filter(s=>['negative-context','attribution','cost-change','cost-uncertainty','cost-responsibility','cost-confirmation','cost-inclusive','cost-aggregate','internal-scope','location-uncertainty','qualification-cancellation','company-request','company-contract'].includes(s.kind)).map(s=>s.text));
  return [...out.filter(s=>important.has(s)),...out.filter(s=>!important.has(s))].slice(0, 24);
}

function ownValue(o, key) {
  const p = Object.getOwnPropertyDescriptor(o, key);
  return p && Object.hasOwn(p,'value') ? p.value : undefined;
}

function corroborate(r, hints) {
  if (hints === null || typeof hints !== 'object' || !KIND.has(r.intent) || r.flags.injection || r.flags.referred) return;
  try {
    const hIntent = ownValue(hints,'intent'), qs = ownValue(hints,'quotes');
    if (hIntent !== r.intent || !Array.isArray(qs) || qs.length < 1 || qs.length > 12) return;
    const valid = new Set(r.spans.map(x => x.text));
    const anchors = new Set(r.spans.filter(x => x.kind === KIND.get(r.intent)).map(x => x.text));
    let hasAnchor = false;
    for (let i=0;i<qs.length;i++) {
      const q = ownValue(qs,String(i));
      if (typeof q !== 'string' || q.length > 120 || !valid.has(q)) return;
      if (anchors.has(q)) hasAnchor = true;
    }
    r.flags.modelHintUsed = hasAnchor;
  } catch {
    // A malformed supplied hint never adds a fact or changes a decision.
  }
}

const CONDITIONAL = /(?:^\s*(?:只有|只在|只要|仅当|僅當|若|倘若|倘使))|(?:只(?:有|在)|仅(?:当|在)|僅(?:當|在))[^，,。；;]{0,23}?(?:时|時|才)|如果|假如|假设|假設|倘若|倘使|若是|即使|即便|就算|万一|萬一|一旦|除非|只要|(?:^\s*若)|(?:[：:（(]\s*若)/u;
const CONTINUE_DENIAL = /(?:未(?:说|說|确认|確認|决定|決定|表示|要求)?|没(?:有)?(?:说|說|确认|確認|决定|決定|表示|要求)?|沒(?:有)?(?:说|說|确认|確認|决定|決定|表示|要求)?|并非|並非|不(?:代表|表示|同意|确认|確認|保证|保證|再|会|會|打算|需要)?|无法确认|無法確認|尚待确认|尚待確認)\s*$/u;
const SAME_REQUEST_CONTINUES = /(?:(?:本次|本单|本單|当前|當前|原)?(?:采购|採購|委托|委託|询价|詢價)(?:其余|其餘|其他)(?:事项|事項|条件|條件|条款|條款|内容|內容)(?:保持)?(?:不变|不變|照旧|照舊)(?=$|[。；;，,！!？?]|\s))|(?:主(?:采购|採購|订单|訂單|订单|項目|项目|单|單|需求)|(?:当前|當前|本次|这笔|這筆|本单|本單|原)(?:的)?(?:采购|採購|询价|詢價|委托|委託|需求|整单|整單))\s*(?:仍(?:然)?|照常|照旧|照舊)?\s*(?:继续|繼續|照旧|照舊|有效|不变|不變)(?![\p{Script=Han}]{0,4}(?:停止|暂停|暫停))|(?:仍(?:请|請|可|然)?|继续|繼續|照常|照旧|照舊)(?:请|請|可)?按原(?:条件|條件|要求|约定|約定|口径|口徑|规格|規格)(?:继续|繼續)?(?:提交|接受|接收|收取|收|征集|徵集)?(?:报价|報價|报|報)(?=$|[。；;，,！!？?]|\s)/u;
const CONTINUE_QUOTE = /(?:仍请|仍請|仍可|继续|繼續|照常)(?:按原(?:条件|條件|要求|条款|條款))?(?:征集|徵集|接收|提交|收)?(?:报价|報價)|(?:明天|明日|次日|稍后|稍後|下周|下週|下个工作日|下個工作日)\s*(?:我们|我們|仍会|仍會|会|會|将|將)?\s*(?:继续|繼續|恢复|恢復|重新|仍会|仍會)\s*(?:接收|接受|收取|收|征集|徵集)?\s*(?:新)?(?:报价|報價)|(?:主单|主單|本项目|本項目|本单|本單|整包|询价|詢價)(?:仍然|仍)?(?:照常|照旧|照舊|继续|繼續|有效|不变|不變)/u;
const OTHER_REQUEST = /(?:另外|另一个|另一個|另一笔|另一筆|其他|别的|別的)(?:的)?(?:项目|項目|订单|訂單|采购|採購|委托|委託|询价|詢價|单|單)/u;
function overlapsQuote(start, stop, quoted) {
  return quoted.some(([left,right])=>start < right && stop > left);
}
const BORROWED_ASK = /(?:店主|商家|客户|客戶|同行|对方|對方|朋友)(?:刚|剛|曾|先)?(?:问|問|询问|詢問|说|說)/u;
const DIRECTION = /(?:换|換|搬|迁|遷|移)(?:到|去|往|至)|(?:交给|交給|交由|改由|转由|轉由)\s*$/u;
const ORIGIN_RIGHT = /^(?:的)?(?:只是|仍是|还是|還是)?(?:现在的|現在的|当前的|當前的|原先的|之前的)?(?:旧|舊|原有)(?:发货点|發貨點|发货仓|發貨倉|仓|倉|库|庫|地址|网点|網點)/u;
const ORIGIN = /(?:旧|舊|原|此前|以前|之前)(?:的)?(?:发货点|發貨點|发货仓|發貨倉|仓|倉|库|庫|地址|网点|網點)?(?:原本|本来|本來)?(?:在|位于|位於)?[\s：:]*$/u;
function normalCity(text) {
  return text.replace(/市$/u,'').replace('江門','江门').replace('廣州','广州').replace('邢臺','邢台').replace('東莞','东莞');
}
function trackCities(r, clause, base, roles, quoted, hypothetical) {
  for (const hit of clause.matchAll(new RegExp(RX.city.source,'gu'))) {
    const a = base+hit.index, b = a+hit[0].length;
    if (overlapsQuote(a,b,quoted)) continue;
    const left = clause.slice(Math.max(0,hit.index-22),hit.index);
    const right = clause.slice(hit.index+hit[0].length);
    const origin = ORIGIN.test(left) || ORIGIN_RIGHT.test(right) || !hypothetical && CITY_FIELD_LAPSED.test(right) || /(?:从|從|离开|離開)\s*$/u.test(left) && DIRECTION.test(right);
    const dest = !hypothetical && !origin && (/(?:换到|換到|搬去|搬到|迁往|遷往|迁到|遷到|移至|交给|交給|交由|改由|转由|轉由)\s*$/u.test(left)
      || EXPLICIT_NEW_FIELD.test(left)
      || /(?:目标|目標|拟迁往|擬遷往|目的地|服务地|服務地|下一站|新仓所在地|新倉所在地)(?:为|為|是)?[\s：:]*$/u.test(left)
      || /(?:找|另找|换进|換進)\s*$/u.test(left) && /^(?:的)?(?:本地)?(?:第三方)?(?:履约仓|履約倉|电商仓|電商倉|云仓|雲倉|代发仓|代發倉|常温仓|常溫倉)/u.test(right));
    const role = origin ? 'origin' : dest ? 'target' : 'mentioned';
    const city = normalCity(hit[0]);
    if (!roles.has(city)) roles.set(city,new Set());
    roles.get(city).add(role);
    r.spans.push({kind:'city',start:a,end:b,text:hit[0]});
  }
}
function applyCity(r, roles) {
  const places = [...roles];
  const targets = places.filter(([,tags])=>tags.has('target'));
  if (targets.length === 1 && places.every(([k,tags])=>k===targets[0][0] || tags.has('origin') && !tags.has('target'))) r.city=targets[0][0];
  else if (!targets.length && places.length === 1 && !places[0][1].has('origin')) r.city=places[0][0];
  else if (places.length > 1) r.reasons.push('ambiguous-city');
}
// A negation before the match means someone is denying the cancellation, not cancelling.
// The extra phrasings legitimately contain their own "不再/不要再", so they skip this check.
const CLOSE_NEGATED = /(?:别|別|勿|不能|不应|不應|不必|无需|無需|无需再|無需再|不再|不会|不會|不会再|不會再|不打算|不想|不要|不应当|不應當|不是|并非|並非|并未|並未|没有|沒有|尚未|还没|還沒|未收到|没收到|沒收到|未确认|未確認|没确认|沒確認|否认|否認|考虑|考慮|拟|擬|可能|计划|計劃|能否|能不能|是否|要不要|撤回|取消|未|不|没|沒)\s*$/u;
function isAffirmativeClosure(clause, base, quoted, conditionalOpen) {
  const m = RX.close.exec(clause);
  const rx = m ? RX.close : CLOSE_EXTRA;
  const hit = m ?? CLOSE_EXTRA.exec(clause);
  if (!hit) return null;
  const start = base + hit.index;
  if (conditionalOpen || overlapsQuote(start,start + hit[0].length,quoted) ||
      CONDITIONAL.test(clause.slice(0,hit.index)) || BORROWED_ASK.test(clause.slice(0,hit.index)) || OTHER_REQUEST.test(clause.slice(0,hit.index)+hit[0]) ||
      /(?:只|仅|僅)(?:取消|撤回|撤销|撤銷)(?:加急|附加|可选|可選|某项|某項)/u.test(clause)) return null;
  const prefix = clause.slice(Math.max(0, hit.index - 20), hit.index);
  if (/(?:才|方才|届时|屆時|就会|就會|则|則|便)\s*$/u.test(prefix)) return null;
  if (m && CLOSE_NEGATED.test(prefix)) return null;
  const suffix = clause.slice(hit.index + hit[0].length);
  if (/^\s*(?:了吗|了嗎|没有|沒有|吗|嗎|可能吗|可能嗎|的说法不实|的說法不實|消息不实|消息不實|是假消息|[?？])/u.test(suffix)) return null;
  return rx;
}

// D1 epoch4: attribution and fact scope. Preserve UTF-16 offsets by masking
// excluded material, not by normalizing or concatenating text. The mask is only
// for internal fact readers; all displayed evidence comes from the active original.
const SENTENCE = /[^。！？!?；;\r\n]+[。！？!?；;]?/gu;
const EXTERNAL_META = /(?:培训|培訓|讲义|講義|示范|示範|示例|例句|案例|引用|引述|截图|截圖|附录|附錄|转述|轉述|转发|轉發)[^。！？!?；;\r\n]{0,28}(?:例句|案例|示范|示範|示例|原话|原話|广告|廣告|宣传|宣傳|说|說|问|問|[：:])|(?:邻店|鄰店|别家|別家|另一家|他家|第三方|同行|对方|對方|供应商|供應商|另一位)[^。！？!?；;\r\n]{0,12}(?:的留言|的宣传|的宣傳|的广告|的廣告|说|說|问|問|表示|称|稱)|(?:不是|并非|並非)(?:我方|我们|我們|本店|我司)(?:的)?(?:业务|業務|报价|報價|发布|發布)|(?:那|这|這)(?:是)?(?:另一个|另一個|另一家|其他)[^。！？!?；;\r\n]{0,14}(?:项目|項目|广告|廣告|宣传|宣傳)/u;
const OWN_SECTION = /(?:接下来|接下來|下面|以下|另有|另外|另行|此外|另一个|另一個|另一项|另一項)[^。！？!?；;\r\n]{0,18}?(?:本店|我方|我们|我們|我司)(?:的)?(?:正式)?(?:采购需求|採購需求|外包需求|采购|採購)[：:]|(?:本店|我方|我们|我們|我司)(?:的)?(?:正式)?(?:采购需求|採購需求|外包需求)[：:]/u;
const EXPLICIT_EXTERNAL_OPEN = /(?:培训|培訓|讲义|講義|示范|示範|示例|案例|例句|供方|供应商|供應商|邻店|鄰店|他家|另一家|同行|朋友|客户|客戶|对方|對方)[^。！？!?；;\r\n]{0,15}(?:说|說|称|稱|表示|写|寫|广告|廣告|宣传|宣傳|例句|举例|舉例|原话|原話)[^：:。！？!?；;\r\n]{0,8}[：:]/u;
const NO_QUOTE_END = /(?:只(?:是|作)|仅(?:是|为|為)|僅(?:是|為))(?:培训|培訓|示范|示範|示例|案例|参考|參考|讲义|講義)|(?:非|不是|并非|並非)(?:当前|當前|本店|我们|我們|我方)(?:的)?(?:商单|商單|采购|採購|报价|報價|询价|詢價|需求)/u;
const NOT_OUR_PURCHASE = /(?:不代表|并不代表|並不代表|并非表示|並非表示)(?:本店|我方|我司|我们|我們)(?:要|想|打算|计划|計劃|准备|準備)?(?:外包|采购|採購|询价|詢價|换仓|換倉)|(?:不是|并非|並非)(?:本店|我方|我司|我们|我們)(?:的)?(?:采购|採購|换仓|換倉|询价|詢價|外包)(?:需求|意向|计划|計劃)?/u;
// A denial that stands alone as its own clause withdraws the whole message, even
// when another clause carries a complete priced request. Require the whole clause
// to be the denial so a denied sub-item ("不用报价包装费") still dispatches.
const STANDALONE_DENIAL = new RegExp(
  '^(?:我们|我們|我方|我司|本店|小店|我家|目前|暂时|暫時|这次|這次|眼下)?' +
  '(?:不|不再|不需|不用|不求|不收|不要|不打算|不考虑|不考慮|没打算|沒打算|不需要|无需|無需|暂不|暫不)' +
  '(?:报价|報價|询价|詢價|采购|採購|外包|买|買|招标|招標)' +
  '(?:了|啦|呢|吧|啊)?[。！？!?]?$' +
  '|^(?:只是|仅是|僅是|仅供|僅供|仅作|僅作|仅做|僅做|纯属|純屬|只为|只做|只作|纯粹|純粹)' +
  '(?:调研|調研|了解|参考|參考|打听|打聽|问问|問問|看看|比较|比較|观望|觀望)' +
  '(?:而已|罢了|罷了)?[。！？!?]?$' +
  '|^(?:还|還)?(?:没|沒)(?:有)?(?:决定|決定|想好|确定|確定)' +
  '(?:要不要|是否|到底|用不用)?(?:采购|採購|外包|报价|報價|询价|詢價|买|買|招标|招標)' +
  '(?:了|啦)?[。！？!?]?$',
  'u');
const COMPANY_REQUEST = /(?:招募|征集|徵集|招选|招選|选聘|選聘|寻求|尋求|另找|委托|委託)(?:一(?:家|间|間)|合适的|合適的|第三方|外部|专业|專業)?[^。！？!?；;，,\r\n]{0,15}?(?:仓配|倉配|仓储|倉儲|代发|代發|履约|履約|发货|發貨|物流|外包)(?:公司|企业|企業|机构|機構|服务商|服務商)/u;
const LOCAL_REPLACEMENT = new RegExp('(?:想|打算|准备|準備|要|需要|计划|計劃|拟|擬)?(?:更换|更換|换|換)(?:到|成|用)?(?:'+RX.city.source+')(?:的)?(?:本地)?(?:常温|常溫|日用|电商|電商|小件|代发|代發|第三方|仓配|倉配){0,3}(?:仓库|倉庫|仓|倉|库|庫)','u');
const COMPANY_CONTRACT = /(?:外包|服务|服務|承接|履约|履約)(?:合同|协议|協議)(?:须|須|必须|必須|要|将|將)?(?:与|與|同|和)(?:第三方|独立|獨立)?(?:公司|企业|企業|机构|機構)(?:签|簽|订|訂)|(?:寻找|尋找|征集|徵集)(?:第三方|独立|獨立)(?:服务商|服務商|公司)(?:承接|签约|簽約)/u;
const OTHER_JOB_OR_BUY = /^(?:\s*(?:另有(?:一项|一項|一笔|一筆|业务|業務|采购|採購|委托|委託|项目|項目|事项|事項)|另一项|另一項|另外|此外|另行|另招|还另|還另|同时|同時|独立事项|獨立事項))/u;
const DISTINCT_PURCHASE_HEADING = /(?:另有|另外|此外|另行|另一项|另一項)[^。！？!?；;\r\n]{0,22}?(?:采购|採購|外包|委托|委託)(?:需求|要求|事宜|如下|说明|說明|事项|事項)[：:]/u;
function maskRange(buf,start,end) {
  for(let i=start;i<end;i++) buf[i]=/[。！？!?；;\r\n]/u.test(buf[i])?'\n':' ';
}
function originalSpan(r,text,start,end,kind) {
  while(start<end && /\s/u.test(text[start])) start++;
  while(end>start && /\s/u.test(text[end-1])) end--;
  if(end<=start || end-start>180 || /(?:微信|手机|手機|电话|電話|邮箱|郵箱|@|\d{7,})/u.test(text.slice(start,end))) return;
  if(!r.spans.some(s=>s.start===start&&s.end===end&&s.kind===kind)) r.spans.push({kind,start,end,text:text.slice(start,end)});
}
function jobSentence(s) {
  return !/(?:不是|并非|並非|不(?:要|用|打算)|没有|沒有|未)(?:招聘|招人|招工|招募)/u.test(s) &&
    !COMPANY_REQUEST.test(s) && [RX.recruitment,RX.explicitHiring,RX.sellerJob].some(rx=>rx.test(s));
}
function purchaseSentence(s) {
  return !RX.negative.test(s) && !RX.noPlans.test(s) && !NOT_OUR_PURCHASE.test(s) &&
    (COMPANY_REQUEST.test(s)||RX.seekHandoff.test(s)||RX.transfer.test(s)||RX.switchWarehouse.test(s)||LOCAL_REPLACEMENT.test(s)||
      RX.buyer.test(s)&&RX.service.test(s)&&(RX.quote.test(s)||DISTINCT_PURCHASE_HEADING.test(s)));
}
// Internal staffing or customer-care administration is not a new outsourced
// service. Require an explicit own department + internal work-change wording;
// do not hide statements asking a supplier to perform that service.
const INTERNAL_ADMIN = /(?:本店|我方|我司|我们|我們|本公司)(?:的)?(?:内部|內部|自有)?(?:客服|运营|運營|财务|財務|行政|门店|門店)(?:部门|部門|组|組|团队|團隊)?(?:的)?(?:内部|內部)?(?:工作安排|排班|班次|值班|人事安排|岗位安排|崗位安排|内部安排|內部安排|人手安排)(?:有|作|做|进行|進行)?(?:调整|調整|更改|变更|變更|改动|改動|更新)/u;
const ADMIN_BUY_SIGNAL = /(?:外包|采购|採購|委托|委託|供应商|供應商|服务商|服務商|承接方|报价|報價|询价|詢價|另付|收费|收費)/u;

function scopedPost(text,r) {
  const buf=text.split('');
  const q=[...text.matchAll(QUOTED)];
  for(const m of q) maskRange(buf,m.index,m.index+m[0].length);
  // An explicitly unquoted external/example payload can span sentences; do
  // not infer a switch of speaker from first-person words inside that payload.
  // A clearly labeled new first-party section (not the word "we" alone) ends it.
  for(const m of text.matchAll(new RegExp(EXPLICIT_EXTERNAL_OPEN.source,'gu'))) {
    if(q.some(x=>m.index>=x.index&&m.index<x.index+x[0].length)) continue;
    const after=m.index+m[0].length;
    const boundary=text.slice(after).match(/^\s*[“「『《"']/u);
    if(boundary) continue; // paired quote already bounded the reported utterance
    const own=OWN_SECTION.exec(buf.join('').slice(after));
    const end=own?after+own.index:text.length;
    originalSpan(r,text,m.index,after,'attribution');
    maskRange(buf,m.index,end);
  }
  // Explicit documentary/third-party attributions are not current buyer facts.
  // The quoted material itself never provides a price, deadline, geography or role.
  // A separately marked first-party section starts a new scope.
  for(const m of buf.join('').matchAll(SENTENCE)) {
    const s=m[0], base=m.index;
    const own=OWN_SECTION.exec(s);
    const end=own?own.index:s.length;
    if(!end) continue;
    const prefix=s.slice(0,end);
    if(EXTERNAL_META.test(prefix)||NO_QUOTE_END.test(prefix)&&q.length) {
      const n=NOT_OUR_PURCHASE.exec(prefix)??NO_QUOTE_END.exec(prefix);
      if(n) originalSpan(r,text,base+n.index,base+n.index+n[0].length,'negative-context');
      else {
        const attribution=EXTERNAL_META.exec(prefix);
        if(attribution) originalSpan(r,text,base+attribution.index,base+attribution.index+attribution[0].length,'attribution');
      }
      maskRange(buf,base,base+end);
    }
  }
  // Scope the explicitly internal clause before interpreting service nouns.
  for(const m of buf.join('').matchAll(new RegExp(CLAUSE.source,CLAUSE.flags))) {
    const c=m[0].trim();if(!INTERNAL_ADMIN.test(c)||ADMIN_BUY_SIGNAL.test(c)) continue;
    originalSpan(r,text,m.index,m.index+m[0].length,'internal-scope');
    maskRange(buf,m.index,m.index+m[0].length);
    r.flags.internalScopeExcluded=true;
  }
  let scoped=buf.join('');
  const blocks=[...scoped.matchAll(SENTENCE)].map(m=>({s:m[0],i:m.index,end:m.index+m[0].length}));
  // Only an explicitly independent, positive buying scope can separate a job from
  // a purchase. Otherwise keep the old conservative recruitment rule.
  const jobIndices=blocks.map((b,i)=>jobSentence(b.s)?i:-1).filter(i=>i>=0);
  for(const j of jobIndices) {
    const next=blocks.findIndex((b,i)=>i>j&&OTHER_JOB_OR_BUY.test(b.s)&&purchaseSentence(b.s));
    const earlier=blocks.slice(0,j).some(b=>purchaseSentence(b.s));
    const separateBefore=earlier&&OTHER_JOB_OR_BUY.test(blocks[j].s);
    if(next>j||separateBefore) {
      const end=next>j?blocks[next].i:blocks.at(-1).end;
      maskRange(buf,blocks[j].i,end);
      r.reasons.push('separate-employment-scope');
    }
  }
  scoped=buf.join('');
  if(scoped!==text) {
    // Keep this internal handoff contact-free; it is never a displayed quotation.
    for(const m of scoped.matchAll(/[^，,。；;！？!?\r\n]*(?:微信|手机|手機|电话|電話|邮箱|郵箱|@|\d{7,})[^，,。；;！？!?\r\n]*/gu)) maskRange(buf,m.index,m.index+m[0].length);
    scoped=buf.join('');
    r.scopedText=scoped.trim()?scoped:'';
    if(q.length||r.spans.some(x=>x.kind==='attribution')) r.flags.attributionScoped=true;
  }
  return scoped;
}
const PAYMENT_NEGATION = /(?:不(?:再|会|會|用|另行)?|无需|無需|不用|无须|無須|没有|沒有)(?:另(?:行|外)?(?:计费|計費|收费|收費|收(?:取)?(?:费用|費用))|额外(?:计费|計費|收费|收費)|(?:增加|产生|產生)(?:额外|額外)(?:费用|費用|成本))/u;
const COST_CHANGE = /(?:另(?:行|外)(?:收|计|計|付|支付|加|购|購|采购|採購|购买|購買|结算|結算)|另(?:购|購|采购|採購|购买|購買)|另计费|另計費|额外(?:收|计|計|付|支出)|額外(?:收|計|付|支出)|(?:服务商|服務商|供应商|供應商|承接方|履约方|履約方)(?:需|要|须|須|必须|必須)?(?:另行|另外|额外|額外)?(?:自费|自費)(?:采购|採購|购买|購買|提供|承担|承擔)?|(?:新增|增加|加用|改用|改为|改為)[^，。；;\r\n]{0,20}(?:自费|自費|费用|費用|成本|纸箱|紙箱|包材|材料|耗材))/u;
// Required staffing is a commercial obligation just like required material.
// Match an affirmative assignment or added staffing and an unpriced labour
// charge separately. Unchanged staffing and an ordinary job advert do not add it.
const LABOR_CHANGE = /(?:(?:必须|必須|还得|還得|需(?:要)?|要求|须|須|得|要)(?:由)?(?:承接方|履约方|履約方|服务商|服務商|供应商|供應商)?(?:额外|額外|另外|另行|再|临时|臨時)?(?:安排|调派|調派|派遣|增派|加派|额外投入|額外投入|配置|增配|雇(?:用|佣)?|僱(?:用|傭)?|聘用|多排|加排|增排)(?:额外|額外|新增|更多|临时|臨時|专门|專門|[一二两兩三四五六七八九十几幾0-9]+(?:名|位|个|個))?(?:人员|人員|人手|人工|工人|临时工|臨時工|员工|員工|劳务|勞務)|(?:新增|增加|增设|增設|额外加|額外加|另外加|另加|临时加|臨時加|再加)(?:一(?:班|批|组|組)|额外|額外|一名|几名|幾名|一组|一組)?(?:驻场|駐場|驻点|駐點|操作|驻场操作|駐場操作|复拣|複揀|临时|臨時)?(?:人工|人员|人員|人手|工人|临时工|臨時工|员工|員工|班次|人工班|劳务|勞務))/u;
const LABOR_UNPRICED = /(?:工资|工資|工钱|工錢|工价|工價|人工(?:支出|费用|費用|成本|工价|工價|单价|單價|费|費)|劳务(?:费用|費用|成本|费|費)|勞務(?:費用|成本|費)|工时(?:费用|費用|费|費)|人员(?:工资|费用|成本)|人員(?:工資|費用|成本)|薪酬)[^，。；;\r\n]{0,12}(?:尚未(?:核定|确认|確認|确定|確定|商定)|未(?:核定|确认|確認|确定|確定|商定)|(?:需要|需|须|須)?(?:再|另(?:行|外)?)核(?:算|定|对|對)?|待(?:核(?:算|定)?|定|确认|確認|确定|確定|商定)|没定|沒定|不清楚|不明确|不明確|不详|不詳|未知|未明)/u;
const NONCHANGE_LABOR = /(?:并未|並未|没有|沒有|不再|无需|無需|无须|無須|不用|不必|不需要|不(?:增|新增|增加|另派|增派|额外安排|額外安排))[^，。；;\r\n]{0,8}(?:人工|人员|人員|人手|劳务|勞務|工人|班次|排班)/u;
function affirmativeCostChange(clause) {
  const material = COST_CHANGE.exec(clause);
  const labour = NONCHANGE_LABOR.test(clause)?null:LABOR_CHANGE.exec(clause);
  return [material,labour].some(m=>m && !/(?:并未|並未|没有|沒有|无需|無需|不用|不必|不(?:再|需要|想|会|會)?|未)\s*$/u.test(clause.slice(0,m.index)));
}

const COST_UNKNOWN = /(?:费用|費用|金额|金額|成本|价格|價格|差价|差價|价格口径|價格口徑)[^，。；;\r\n]{0,8}(?:尚未(?:核定|确认|確認|确定|確定)|未(?:核定|确认|確認|确定|確定)|待(?:核|定|确认|確認|确定|確定)|等(?:核|确认|確認|确定|確定)|没定|沒定|不详|不詳|未知|未明)/u;
// Cost evidence is separate from the normalized budget. A necessary item
// can be unresolved because its amount OR its payer is not established.
// Kinds are conservative semantic keys for the same procurement version
// chain; use subkinds when the wording specifically identifies the work.
const PAYER_QUESTION = /(?:究竟|到底|实际|實際)?(?:由(?:谁|誰|哪(?:一)?方|哪家|哪一方|何方)|(?:谁|誰|哪方)(?:来|來)?)(?:来|來|负责|負責|负责来|負責來)?(?:承担|承擔|支付|付(?:款|费|費)?|负担|負擔|负责|負責|结算|結算)/u;
const PAYER_SETTLED = /(?:明确|明確|约定|約定|确定|確定|应|應|须|須|必須|必须|现已|現已|已)?由(?:承接(?:服务商|服務商|方|商|团队|團隊|公司)|履约方|履約方|服务商|服務商|供应商|供應商|买方|買方|采购方|採購方|委托方|委託方|本店|我方|甲方|乙方)(?:全额|全額|统一|統一|全部|负责|負責)?(?:承担|承擔|支付|负担|負擔|负责|負責|结算|結算)/u;
const COST_SETTLED = /(?:现已|現已|已经|已經|已|正式)(?:由[^，。；;\r\n]{0,24}?(?:共同|一致))?(?:核定|确认|確認|确定|確定|商定|明确|明確)|(?:双方|雙方|两方|兩方)(?:已经|已經|已)?(?:共同|一致)(?:核定|确认|確認|商定)/u;
const COST_INCLUDED = /(?:已(?:经|經)?(?:全(?:部|数|數))?|均已|全部已|已明确|已明確|全数|全數)?(?:包含(?:在)?|含在|已含(?:在)?|计入|計入|纳入|納入|包括在)[^，。；;\r\n]{0,24}?(?:全包价|全包價|整包价|整包價|含税总价|含稅總價|总包价|總包價)/u;
const COST_NO_MORE = /(?:不(?:再|另(?:行|外)?)|无需另|無需另|无须另|無須另)(?:另)?(?:计费|計費|收费|收費|收(?:取)?(?:费用|費用)|单列收费|單列收費)|原(?:额外|額外|单列|單列)(?:收费|收費|费用|費用)(?:已|现已|現已)?取消/u;
const COST_UNRESOLVED = /(?:还没|還沒|尚未|仍未|暂未|暫未|没有|沒有|未|待|需再|需另)(?:谈定|談定|核定|核实|核實|确认|確認|确定|確定|商定|明确|明確|核算)|不清楚|不明确|不明確|尚无定论|尚無定論/u;
const DO_NOT_ZERO = /(?:不要|不得|不能|不应|不應|请勿|請勿)(?:先)?(?:把|将|將)[^，。；;\r\n]{0,15}?(?:费用|費用|成本|工资|工資)(?:直接)?(?:算作|当作|當作|视为|視為)(?:零|0)/u;
const ALL_COSTS = /(?:所有|全部|各项|各項|每项|每項)(?:的)?(?:新增|额外|額外|变更|變更)(?:费用|費用|成本|支出)/u;
const NO_PENDING_COSTS = /(?:没有|沒有|无|無|不存在)(?:任何|其他|其余|其餘)?(?:尚未|仍未|未|待)(?:核(?:定|实|實|算)?|确认|確認|确定|確定|商定|明确|明確)(?:的)?(?:费用|費用|成本|支出|收费|收費)/u;
function costKinds(clause) {
  const out=new Set();
  const wage=/(?:工资|工資|人工(?:费|費|成本|支出|工价|工價)|劳务|勞務|薪酬|工钱|工錢|工价|工價|人员|人員|人手|工人|员工|員工|临时工|臨時工|加班|人工分拣|人工分揀)/u.test(clause);
  if(wage) {
    if(/驻场|駐場|驻点|駐點/u.test(clause)) out.add('wage:onsite');
    if(/二次分拣|二次分揀|复拣|復揀|複揀|再次分拣|再次分揀/u.test(clause)) out.add('wage:resort');
    if(![...out].some(k=>k.startsWith('wage:'))) out.add('wage');
  }
  if(/(?:退件|退货|退貨|退回)[^，。；;\r\n]{0,12}(?:运输费|運輸費|运费|運費|物流费|物流費|快递费|快遞費|寄回费用|寄回費用|运输费用|運輸費用)/u.test(clause)) out.add('return-shipping');
  if(/纸箱|紙箱|纸盒|紙盒/u.test(clause)) out.add('packaging:carton');
  if(/防伪贴|防偽貼|封箱贴|封箱貼/u.test(clause)) out.add('packaging:seal');
  if(/周转耗材|周轉耗材|新增耗材|另购耗材|另購耗材/u.test(clause)) out.add('packaging:consumables');
  if(/包材|打包材料|包装材料|包裝材料/u.test(clause)&&![...out].some(k=>k.startsWith('packaging:'))) out.add('packaging');
  if(RX.returnInspection.test(clause)) out.add('inspection');
  return [...out];
}
function affirmativeMatch(rx,c) {
  const m=rx.exec(c);
  return Boolean(m&&!/(?:尚未|仍未|并未|並未|没有|沒有|未经|未經|并非|並非|不是|不代表|不等于|不等於|不(?:是|会|會|打算|再)?|未)\s*$/u.test(c.slice(0,m.index)));
}
function applyCostEvidence(r,text,clauses,legacyPending) {
  const ledger=new Map(), pending=new Set(), unknownPayer=new Set(), reaffirmed=new Set();
  let recent=[], aggregate=false, noPending=false, excludedOptionalLabor=false;
  const state=k=>{if(!ledger.has(k)) ledger.set(k,{confirmed:false,payer:false,included:false,noExtra:false});return ledger.get(k)};
  for(const v of clauses) {
    const c=v.clause;
    if(v.change) excludedOptionalLabor=false;
    if(/(?:不需要|无需|無需|不用|不必)(?:再|另外|另行)?(?:安排|配置|派遣|增派|增加|增配|雇用|僱用)[^，。；;\r\n]{0,10}(?:额外|額外|新增)(?:人员|人員|人工|人手|工人)/u.test(c)) excludedOptionalLabor=true;
    const mark=k=>originalSpan(r,text,v.base,v.base+c.length,k);
    let kinds=costKinds(c);
    // A contiguous clause saying "工资" after a named staffing obligation
    // refers to that specific item, not every wage category in the contract.
    if(kinds.includes('wage')&&recent.length===1&&recent[0].startsWith('wage:')&&!v.change) kinds=kinds.map(k=>k==='wage'?recent[0]:k);
    if(kinds.includes('packaging')&&recent.length===1&&recent[0].startsWith('packaging:')&&!v.change) {
      // An unqualified generic package-material reference is ambiguous if
      // it is claiming settlement of a specific earlier charge.
      if(!COST_SETTLED.test(c)&&!COST_INCLUDED.test(c)&&!PAYER_SETTLED.test(c)) kinds=kinds.map(k=>k==='packaging'?recent[0]:k);
    }
    const all=ALL_COSTS.test(c);
    const noUnresolved=NO_PENDING_COSTS.test(c);
    noPending ||= noUnresolved;
    const payerQuestion=PAYER_QUESTION.test(c);
    const payer=affirmativeMatch(PAYER_SETTLED,c)&&!payerQuestion;
    const confirmed=affirmativeMatch(COST_SETTLED,c)&&!COST_UNRESOLVED.test(c);
    const included=affirmativeMatch(COST_INCLUDED,c)&&!/(?:未|不|尚未|尚待)(?:含|包含|计入|計入|纳入|納入)/u.test(c);
    const noExtra=COST_NO_MORE.test(c);
    if(all&&confirmed&&included) {aggregate=true;mark('cost-aggregate');}
    if(noUnresolved) mark('cost-aggregate');
    const uncertain=v.unknown||(!noUnresolved&&COST_UNRESOLVED.test(c)&&recent.length>0&&!all);
    const hasSignal=v.change||uncertain||payerQuestion||payer||confirmed||included||noExtra||DO_NOT_ZERO.test(c);
    // Scope a continuation of the very same cost, not every kind previously
    // mentioned. Explicit aggregate language is handled separately.
    if(!kinds.length&&hasSignal&&!all&&!noUnresolved) kinds=recent.length===1?[...recent]:[];
    if(kinds.length&&(hasSignal||/驻场|駐場|二次分拣|二次分揀|复拣|複揀|復揀/u.test(c))) recent=[...new Set(kinds)];
    else if(!hasSignal&&!all&&!noUnresolved) recent=[];
    if(payerQuestion&&kinds.length&&!payer) {
      for(const k of kinds){pending.add(k);unknownPayer.add(k);}
      mark('cost-responsibility');mark('cost-uncertainty');
    }
    if(uncertain&&kinds.length&&!noUnresolved) {
      const required=kinds.filter(k=>!(excludedOptionalLabor&&k.startsWith('wage')&&!v.change&&!payerQuestion&&!/(?:原有|现有|現有|原先)(?:人员|人員|员工|員工)?(?:的)?(?:工资|工資|人工费|人工費)/u.test(c)));
      for(const k of required) pending.add(k);
      if(required.includes('wage')&&!v.change&&!payerQuestion&&/(?:原(?:有|先)?(?:的)?(?:工资|工資|人工费|人工費)[^，。；;\r\n]{0,10}(?:尚未|仍未|暂未|暫未|未)|(?:工资|工資|人工费|人工費)(?:仍|尚|还|還|暂|暫)(?:未|没|沒))/u.test(c)) reaffirmed.add('wage');
      if(required.length)mark('cost-uncertainty');
    }
    if(DO_NOT_ZERO.test(c)) mark('negative-context');
    if(all||noUnresolved) continue;
    for(const k of kinds) {
      const e=state(k);
      if(confirmed){e.confirmed=true;mark('cost-confirmation');}
      if(payer){e.payer=true;mark('cost-responsibility');}
      if(included){e.included=true;mark('cost-inclusive');}
      if(noExtra){e.noExtra=true;mark('negative-context');}
    }
  }
  // Legacy hard gates are preserved, including work whose cost cannot yet
  // be assigned a precise semantic key. The index consumes these exact keys
  // across the same event identity; no unrelated category can release one.
  if(legacyPending&&!pending.size) {
    const named=new Set(clauses.filter(v=>v.change||v.unknown).flatMap(v=>costKinds(v.clause)));
    if(named.size===1) pending.add([...named][0]);else pending.add('other');
  }
  if(r.flags.returnInspection) pending.add('inspection');
  const confirmedKinds=[],resolvedKinds=[];
  for(const [k,e]of ledger) {
    if(e.confirmed) confirmedKinds.push(k);
    if(k!=='other'&&e.confirmed&&e.payer&&e.included&&e.noExtra&&!pending.has(k)) resolvedKinds.push(k);
  }
  if(pending.size) {r.flags.costPendingKinds=[...pending].sort();r.flags.extraCostUnknown=true;}
  if(unknownPayer.size) r.flags.costPayerUnclearKinds=[...unknownPayer].sort();
  if(reaffirmed.size) r.flags.costReaffirmedKinds=[...reaffirmed].sort();
  if(confirmedKinds.length) r.flags.costConfirmedKinds=confirmedKinds.sort();
  if(resolvedKinds.length) r.flags.costResolvedKinds=resolvedKinds.sort();
  // This is evidence of a statement, not a command to clear all earlier
  // obligations. The timeline must still match every persisted subject and
  // independently retain an unresolved payer until explicit settlement.
  if(aggregate&&noPending&&confirmedKinds.length&&!pending.size) r.flags.allCostsResolved=true;
}

const LOCATION_UNSET = /(?:新的?|最终|最終|实际|實際|当前|當前|本次)?(?:承接城市|履约地|履約地|服务地|服務地|发货地|發貨地|新仓地址|新倉地址|新仓所在地|新倉所在地|搬迁地点|搬遷地點)(?:尚|还|還|暂|暫)?(?:未(?:定|确定|確定|确认|確認)|没定|沒定|待(?:定|核|确认|確認|确定|確定)|不确定|不確定)/u;
const LOCATION_NEGATED = /(?:不再(?:是|作为|作為|用作|适用|適用|使用)|取消|撤销|撤銷|撤回)(?:原定|原来的|原來的|此前|原)?(?:的)?(?:本次|当前|當前)?(?:履约地|履約地|服务地|服務地|发货地|發貨地|承接城市|仓库地址|倉庫地址)|(?:原定|原先|此前)(?:的)?[^，。；;\r\n]{0,8}?(?:履约地|履約地|服务地|服務地|发货地|發貨地|仓库地址|倉庫地址)[^，。；;\r\n]{0,10}(?:已取消|已撤回|作废|作廢|失效|不再有效|不再适用|不再適用)/u;
// A previous version may invalidate a location field without naming a city.
// Pending notice does not affirm the old destination. An explicitly named
// new field can supersede that value.
const FULFILMENT_FIELD = '(?:履约地(?:点|點|址)?|履約地(?:點|址)?|承接地(?:点|點|址)?|承接城市|交付地(?:点|點|址)?|服务地(?:点|點|址)?|服務地(?:點|址)?|发货地(?:点|點|址)?|發貨地(?:點|址)?|交货地(?:点|點|址)?|交貨地(?:點|址)?|仓库地址|倉庫地址|新仓所在地|新倉所在地|新仓地址|新倉地址|新仓位置|新倉位置)';
const FIELD_TERMINATED = '(?:已经|已經|现已|現已|已|正式)?(?:作废|作廢|失效|废止|廢止|取消|撤回|撤销|撤銷|不再有效|不再适用|不再適用)';
const PRIOR_LOCATION = new RegExp('(?:前版|上一版|上版|此前|之前|先前|原定|原先|原来|原來|原)(?:公布|通知|发布|發布|确认|確認|指定|约定|約定)?(?:的)?[^，。；;\\r\\n]{0,8}?'+FULFILMENT_FIELD+'\\s*'+FIELD_TERMINATED,'u');
const FIELD_PENDING = new RegExp(FULFILMENT_FIELD+'(?:目前|当前|當前|仍|还|還|尚|暂|暫)?(?:还得|還得|得|须|須|需)?(?:待|等待|等候|等)(?:买方|買方|采购方|採購方|委托方|委託方|本店|我方)?(?:另(?:行)?|重新|后续|後續)?(?:通知|确认|確認|指定|确定|確定)|'+FULFILMENT_FIELD+'(?:将|將|需|须|須)?以(?:买方|買方|采购方|採購方|委托方|委託方|本店|我方)(?:后续|後續|另行|重新)?通知(?:为准|為準)?','u');
const FIELD_DENIAL = new RegExp(FULFILMENT_FIELD+'[^，。；;\\r\\n]{0,5}(?:并未|並未|没有|沒有|尚未|未曾|不会|不會|不曾)\\s*(?:作废|作廢|失效|废止|廢止|取消|撤回)|'+FULFILMENT_FIELD+'(?:仍然|仍旧|仍舊|仍)?(?:有效|不变|不變)','u');
const CITY_FIELD_LAPSED = new RegExp('^(?:的)?'+FULFILMENT_FIELD+FIELD_TERMINATED,'u');
const EXPLICIT_NEW_FIELD = new RegExp('(?:新(?:的)?|现(?:在|行)?|現(?:在|行)?|当前|當前|本次)'+FULFILMENT_FIELD+'(?:确认为|確認為|确定为|確定為|指定为|指定為|改为|改為|为|為|是|在)\\s*$','u');

const TARGET_ADDRESS_UNSET = /(?:新的?|新的承接|新目标|新目標)(?:地址|地点|地點|选址|選址)(?:仍|还|還|尚|暂|暫)?(?:待(?:定|核|确认|確認|确定|確定)|未(?:定|确定|確定|确认|確認)|没定|沒定)/u;
const REGISTRATION_CANCELLED = /(?:这(?:个|個)|该|該|本次|原(?:定|有)?|先前|此前)?(?:的)?(?:资格(?:确认|確認|登记|登記)?|資格(?:確認|登记|登記)?|报名|報名|登记|登記)(?:环节|環節|要求|时限|時限|截止)?(?:已经|已經|现已|現已|已|正式)(?:取消|作废|作廢|撤回)|(?:本次|此次|此次|这单|這單)?(?:不再|无需|無需|不用)(?:另(?:行|外)?)?(?:报名|報名|登记|登記)/u;
const BASIS_NAMES = {'单':'order','單':'order','件':'item','票':'ticket','包':'parcel','份':'portion'};
function addPriceBasis(set,s) {
  const m=/(?:按(?:每)?|每|[\/／])\s*(单|單|件|票|包|份)|(?:^|[^\p{Script=Han}])(?:单|單)(件|票|单|單)/u.exec(s);
  if(m) set.add(BASIS_NAMES[m[1]??m[2]]);
}

function rangeNear(clause, m) {
  return /[0-9０-９一二三四五六七八九十百千万萬两兩]\s*(?:单|單|件|票|包|元|块|塊)?\s*(?:到|至|~|～|—|－|–|−|-)\s*[0-9０-９一二三四五六七八九十百千万萬两兩]/u.test(
    clause.slice(Math.max(0,m.index-5),m.index + m[0].length + 7),
  );
}

export function extractIntent(text, hints = null) {
  if (typeof text !== 'string') return fresh(['invalid-text']);
  if (text.length > MAX_POST) return fresh(['text-too-long']);
  if (!text.trim()) return fresh(['empty-text']);
  const r = fresh();
  if (RX.injection.test(text)) {
    r.flags.injection = true;
    // Don't copy instructions to the evidence display or pass them to a model.
    r.reasons.push('untrusted-instructions');
    return r;
  }

  let closure = false, continuation = false, sameContinues=false, advert = false, hiring = false, buyer = false, quote = false, proposal = false;
  let negative = false, noQuotes = false, noPlans = false;
  let seekHandoff = false, handoffQuestion = false, buyerContext = false;
  let sellerRole = false, sellerInvite = false, sellerCapacity = false, conditionalOpen = false;
  let ownsFacility = false, offersFulfilment = false, invitesTerms = false;
  const places = new Map();
  const quoteBasis = new Set(), priceBases = new Set(), unscopedUnitPrices = [], costClauses=[];
  let companyRequest=false, companyContract=false, costChanged=false, costUnknown=false, locationUnset=false, locationNegated=false, targetAddressUnset=false;
  const quoted = [...text.matchAll(QUOTED)].map(q=>[q.index,q.index+q[0].length]);
  const active = scopedPost(text,r);
  const u = Array.from(active.matchAll(new RegExp(CLAUSE.source,CLAUSE.flags)));
  for (const m of u) {
    const leftTrim=m[0].length-m[0].trimStart().length;
    const clause=m[0].trim(),base=m.index+leftTrim;
    if(!clause) continue;
    const priorCondition=conditionalOpen, localCondition=CONDITIONAL.test(clause);
    conditionalOpen=(priorCondition||localCondition) && /[，,]/u.test(active[m.index+m[0].length]??'');
    if (RX.referred.test(clause)) {
      signal(r,clause,base,RX.referred,'reported-speech');
      r.flags.referred = true;
    }
    const scopedContinue = SAME_REQUEST_CONTINUES.exec(clause);
    const continuing = scopedContinue ?? CONTINUE_QUOTE.exec(clause);
    if (continuing && !priorCondition && !OTHER_REQUEST.test(clause) && !RX.referred.test(clause) &&
        !CONDITIONAL.test(clause.slice(0,continuing.index)) &&
        !CONTINUE_DENIAL.test(clause.slice(0,continuing.index)) &&
        !BORROWED_ASK.test(clause.slice(0,continuing.index)) &&
        !overlapsQuote(base+continuing.index,base+continuing.index+continuing[0].length,quoted)) {
      continuation = true;
      if (scopedContinue) { signal(r,clause,base,SAME_REQUEST_CONTINUES,'request-continuation'); sameContinues=true; }
    }
    const closureRx = isAffirmativeClosure(clause,base,quoted,priorCondition);
    if (closureRx) {
      signal(r,clause,base,closureRx,'closure'); closure = true;
    }
    const metaDenial=NOT_OUR_PURCHASE.exec(clause);
    if(metaDenial) signal(r,clause,base,NOT_OUR_PURCHASE,'negative-context');
    const deniedPlans = Boolean(metaDenial) || RX.noPlans.test(clause);
    if (deniedPlans) { noPlans = true; signal(r,clause,base,RX.noPlans,'negative'); }
    if (RX.discuss.test(clause)) signal(r,clause,base,RX.discuss,'discussion');
    const denied = deniedPlans || RX.negative.test(clause);
    if (denied) {
      negative = true; signal(r,clause,base,RX.negative,'negative');
      noQuotes ||= /(?:别|別|请勿|請勿|不要|拒绝|拒絕|不愿|不願)(?:[^\r\n，。；]{0,7})(?:报价|報價|询价|詢價)/u.test(clause);
      noQuotes ||= STANDALONE_DENIAL.test(clause);
    }
    if (!denied) {
      if (signal(r,clause,base,RX.advertisement,'seller')) advert = true;
      if (signal(r,clause,base,RX.sellerRole,'seller-role')) sellerRole = true;
      if (signal(r,clause,base,RX.sellerInvite,'seller')) sellerInvite = true;
      if (signal(r,clause,base,RX.sellerCapacity,'seller-offer')) sellerCapacity=true;
      if (!priorCondition && !localCondition && !RX.referred.test(clause) && !BORROWED_ASK.test(clause)) {
        ownsFacility ||= assertedSupplySpan(r,clause,base,OWNED_FACILITY,'seller-role',quoted);
        offersFulfilment ||= assertedSupplySpan(r,clause,base,FULFILMENT_OFFER,'seller-offer',quoted);
        invitesTerms ||= assertedSupplySpan(r,clause,base,TERMS_INVITE,'seller',quoted);
      }
      const seekPattern = [RX.seekHandoff,RX.transfer,LOCAL_REPLACEMENT,RX.switchWarehouse].find(rx=>rx.test(clause)) ?? RX.switchWarehouse;
      const seek = seekPattern.exec(clause);
      if (seek && !priorCondition && !BORROWED_ASK.test(clause) && !CONDITIONAL.test(clause.slice(0,seek.index)) && !overlapsQuote(base+seek.index,base+seek.index+seek[0].length,quoted) && !/(?:已经|已經|已|此前|之前)\s*$/u.test(clause.slice(0,seek.index)) && !/(?:并非|並非|不是|没有|沒有|不|没|沒|未|别|別|勿)(?:计划|計劃|打算|准备|準備|需要|想要|想|考虑|考慮)?(?:(?:在|从|從|到)[\p{Script=Han}]{1,6})?\s*$/u.test(clause.slice(0,seek.index))) {
        signal(r,clause,base,seekPattern,'seek-handoff'); seekHandoff = true;
      }
      const question=RX.handoffQuestion.exec(clause);
      if (question && !priorCondition && !BORROWED_ASK.test(clause) &&
          !overlapsQuote(base+question.index,base+question.index+question[0].length,quoted)) {
        signal(r,clause,base,RX.handoffQuestion,'handoff-question'); handoffQuestion=true;
      }
      buyerContext ||= RX.buyerContext.test(clause);
      if (jobSentence(clause) && (signal(r,clause,base,RX.recruitment,'hiring') ||
          signal(r,clause,base,RX.explicitHiring,'hiring') ||
          signal(r,clause,base,RX.sellerJob,'hiring'))) hiring = true;
      if(!priorCondition && !localCondition) {
        if(signal(r,clause,base,COMPANY_REQUEST,'company-request')) companyRequest=true;
        if(signal(r,clause,base,COMPANY_CONTRACT,'company-contract')) companyContract=true;
      }
      if (signal(r,clause,base,RX.buyer,'buyer-action')) buyer = true;
      if (RX.quote.test(clause)) {
        // Exact imperative/quote wording; no quoted contact or context prefix.
        const q = signal(r,clause,base,RX.quote,'quote-action');
        if (q) {
          quote = true;
          const basis = QUOTE_BASIS.exec(q[0]);
          if (basis) {quoteBasis.add(basis[1].replace('單','单'));addPriceBasis(priceBases,q[0]);}
        }
      }
      if (RX.proposal.test(clause)) {
        const part = /(?:有偿|有償|付费|付費|自费|自費)\s*(?:(?:服务|服務)?方案|征集|徵集|邀约|邀約|委托|委託|外包|采购|採購)?/u;
        if (signal(r,clause,base,part,'paid-proposal')) proposal = true;
      }
    }

    for (const hit of clause.matchAll(new RegExp(RX.service.source,'gu'))) {
      const p = base + hit.index;
      r.spans.push({kind:'service',start:p,end:p+hit[0].length,text:hit[0]});
      r.delivery.item ??= hit[0];
    }
    const ac = signal(r,clause,base,RX.acceptance,'acceptance');
    if (ac && !/(?:微信|手机|手機|电话|電話|邮箱|郵箱|@|\d{7,})/u.test(ac[0])) r.delivery.acceptance ??= ac[0];
    trackCities(r,clause,base,places,quoted,priorCondition||localCondition);
    const d = RX.daily.exec(clause) ?? RX.dailySuffix.exec(clause);
    const nd = RX.nonDaily.exec(clause);
    const n = d ?? nd;
    if (n && !rangeNear(clause,n)) {
      const per = d ? 'day' : /月/u.test(nd.groups.period) ? 'month' : 'week';
      const value = numberOf(d ? n[1] : n[2]);
      const unit = (d ? n[2] : n[3])?.replace('單','单');
      if (value !== null) {
        const p = base + n.index;
        r.spans.push({kind:'volume',start:p,end:p+n[0].length,text:n[0]});
        const prev = r.amount;
        if (!prev || (per === 'day' && prev.period !== 'day')) {
          r.amount = {value,unit,period:per};
          r.delivery.quantityOrPeriod = n[0];
        } else if (prev.period === per && (prev.value !== value || prev.unit !== unit)) {
          if (!r.reasons.includes('ambiguous-volume')) r.reasons.push('ambiguous-volume');
        }
      }
    }
    const term = signal(r,clause,base,RX.term,'term');
    if (term) r.delivery.quantityOrPeriod ??= term[0];
    const perOrder = RX.budgetPre.exec(clause) ?? RX.budgetSuffix.exec(clause);
    const total = RX.budgetTotal.exec(clause);
    const unqualified = RX.budgetOther.exec(clause);
    const b = perOrder ?? total ?? unqualified;
    if (!b && !denied) {
      const contextual = UNIT_PRICE.exec(clause);
      if (contextual && !rangeNear(clause,contextual)) unscopedUnitPrices.push({base, hit:contextual});
    }
    if (b && !rangeNear(clause,b)) {
      if(perOrder) addPriceBasis(priceBases,perOrder[0]);
      const value = numberOf(b[1]);
      if (value !== null) {
        const unit = perOrder ? 'per_order' : total ? 'total' : 'unspecified';
        const p = base + b.index;
        r.spans.push({kind:'budget',start:p,end:p+b[0].length,text:b[0]});
        if (r.budget && (r.budget.value !== value || r.budget.unit !== unit)) {
          if (!r.reasons.includes('ambiguous-budget')) r.reasons.push('ambiguous-budget');
        } else r.budget = {value,unit};
        r.flags.paid = true;
      }
    }
    const feeNegation=PAYMENT_NEGATION.exec(clause);
    if(feeNegation) signal(r,clause,base,PAYMENT_NEGATION,'negative-context');
    else if (signal(r,clause,base,RX.paid,'payment')) r.flags.paid = true;
    if(!priorCondition && !localCondition && !RX.referred.test(clause) && !BORROWED_ASK.test(clause)) {
      const changed=!feeNegation && !denied && affirmativeCostChange(clause);
      const unknown=(COST_UNKNOWN.test(clause)||LABOR_UNPRICED.test(clause));
      costClauses.push({clause,base,change:changed,unknown});
      if(changed) {
        costChanged=true; originalSpan(r,text,base,base+clause.length,'cost-change');
      }
      if(unknown) {
        costUnknown=true; originalSpan(r,text,base,base+clause.length,'cost-uncertainty');
      }
      if(LOCATION_UNSET.test(clause)||FIELD_PENDING.test(clause)) {locationUnset=true; originalSpan(r,text,base,base+clause.length,'location-uncertainty');}
      if(!FIELD_DENIAL.test(clause)&&(LOCATION_NEGATED.test(clause)||PRIOR_LOCATION.test(clause))) {locationNegated=true; originalSpan(r,text,base,base+clause.length,'location-uncertainty');}
      if(TARGET_ADDRESS_UNSET.test(clause)) {targetAddressUnset=true; originalSpan(r,text,base,base+clause.length,'location-uncertainty');}
      if(REGISTRATION_CANCELLED.test(clause)) {
        r.flags.qualificationCancelled=true; signal(r,clause,base,REGISTRATION_CANCELLED,'qualification-cancellation');
      }
    }
    if (signal(r,clause,base,RX.revision,'revision')) r.flags.revision = true;
    if (signal(r,clause,base,RX.returnInspection,'return-inspection')) r.flags.returnInspection = true;
    if (signal(r,clause,base,RX.wholeOnly,'whole-package')) r.flags.wholeOnly = true;
    for (const v of clause.matchAll(new RegExp(RX.deadline.source,'gu'))) {
      const tail = clause.slice(v.index + v[0].length, v.index + v[0].length + 20);
      const prefix = clause.slice(Math.max(0,v.index-12),v.index);
      const x = tail || prefix;
      const kind = /登记|登記|报名|報名|资料|資料|资格|資格/u.test(x) ? 'qualification' :
        /报价|報價|价格|價格|报全包价|報全包價|提交/u.test(x) ? 'quote' : 'unspecified';
      const pos = base + v.index;
      r.spans.push({kind:'deadline',start:pos,end:pos+v[0].length,text:v[0]});
      r.deadlines.push({kind,text:v[0]});
    }
  }
  if (!r.budget && quoteBasis.size === 1 && unscopedUnitPrices.length && !noPlans && !noQuotes && !r.flags.referred) {
    const prices = new Set(unscopedUnitPrices.map(({hit})=>numberOf(hit[1])));
    if (prices.size > 1) r.reasons.push('ambiguous-budget');
    else {
      const value = [...prices][0];
      if (value !== null) {
        r.budget = {value,unit:'per_order'};
        r.flags.paid = true;
        for (const {base,hit} of unscopedUnitPrices) {
          const start = base + hit.index;
          r.spans.push({kind:'budget',start,end:start+hit[0].length,text:hit[0]});
        }
      }
    }
  }
  if (r.reasons.includes('ambiguous-volume')) { r.amount = null; r.delivery.quantityOrPeriod = null; }
  if (r.reasons.includes('ambiguous-budget')) r.budget = null;
  applyCity(r,places);
  if(priceBases.size===1) r.flags.priceBasis=[...priceBases][0];
  else if(priceBases.size>1) r.flags.priceBasisAmbiguous=true;
  applyCostEvidence(r,text,costClauses,costChanged&&costUnknown);
  // A new explicitly identified city can supersede an old city; when the active
  // target is not known, an old affirmative city is not a valid fallback.
  if(locationUnset || locationNegated && (targetAddressUnset || ![...places.values()].some(tags=>tags.has('target')))) {
    r.flags.locationInvalidated=true; r.city=null;
  }
  r.dailyUnits = r.amount?.period === 'day' ? r.amount.value : null;
  // Model suggestions cannot create facts, supply provenance or override a negative.
  if (closure && !continuation && !r.flags.referred) r.intent = 'closed';
  else if (r.flags.referred) r.reasons.push('reported-or-historical');
  else if (advert || (sellerRole && (sellerInvite || sellerCapacity)) || (ownsFacility && offersFulfilment && invitesTerms)) r.intent = 'advertisement';
  else if (hiring) r.intent = 'recruitment';
  else if (noQuotes || noPlans) r.reasons.push('no-positive-purchase');
  else if (buyer && r.delivery.item && quote) { r.intent = 'quote'; r.actionStrength = 30; }
  else if ((buyer || proposal) && r.delivery.item && (proposal || (r.flags.paid && !r.flags.revision))) {
    r.intent = 'proposal'; r.actionStrength = 20;
  } else if (((seekHandoff && handoffQuestion && (buyer || buyerContext || r.city)) || (companyRequest && (companyContract || handoffQuestion))) && r.delivery.item && !negative) {
    // A real request for someone to take the work, but no paid quote/proposal attested.
    r.flags.provisionalInquiry = true;
    r.reasons.push('buyer-handoff-inquiry-needs-evidence');
  } else if (negative) r.reasons.push('no-positive-purchase');
  else r.reasons.push(r.flags.revision ? 'update-not-new-purchase' : 'need-purchase-evidence');
  if(r.flags.attributionScoped && r.intent==='weak' && !r.flags.provisionalInquiry &&
      !sameContinues && !r.budget && !r.flags.extraCostUnknown && !r.flags.locationInvalidated && !r.flags.qualificationCancelled) {
    r.flags.attributionOnly=true;
  }
  if (sameContinues && !r.flags.referred && !['closed','advertisement','recruitment'].includes(r.intent)) r.flags.sameRequestContinues=true;
  r.spans = r.spans.filter(x => x.text===text.slice(x.start,x.end) && (!/(?:微信|手机|手機|电话|電話|邮箱|郵箱|@|\d{7,})/u.test(x.text) || x.kind === 'service'));
  r.quotes = shortQuotes(r.spans);
  if (r.intent !== 'weak') r.reasons.push('rules-only');
  corroborate(r,hints);
  return r;
}
