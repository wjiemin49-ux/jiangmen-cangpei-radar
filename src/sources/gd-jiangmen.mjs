// 广东 / 江门本地采购线索接入词典与来源元数据。
// 本模块全部为确定性常量与纯函数：同输入同输出，不含时间戳、随机数或网络波动。

// 命中关键词：仓配物流类业务在标题/地域里的信号词。
export const hitKeywords = [
  '配送', '运输', '物流', '仓储', '快递', '供应链', '冷链', '食材配送', '物资配送',
  '车辆采购', '仓配', '短驳', '整车', '零担', '代发', '装卸', '送仓',
]

// 降噪关键词：形似采购但属设备/工程/监理类，不作为仓配线索保留。
export const noiseKeywords = [
  '托盘', '分拣线', 'PDA', '登车桥', '胶带', '维修', '改造', '土建', '监理', '评估', '设备采购',
]

// 江门下辖区（市）区划名 + 江门本体。
export const jiangmenRegions = ['江门', '蓬江', '江海', '新会', '台山', '开平', '鹤山', '恩平']

// 广东地市名（广东采购来源的地域兜底）。
export const gdRegions = [
  '广州', '深圳', '珠海', '佛山', '韶关', '湛江', '肇庆', '江门', '茂名', '惠州',
  '梅州', '汕尾', '河源', '阳江', '清远', '东莞', '中山', '潮州', '揭阳', '云浮',
]

// 接入状态枚举：
//   live       = 真实可解析（静态 HTML/稳定接口，可直接抓取并解析）
//   placeholder= 占位受限（门户 SPA / 403 / 登录门户 / 无公开门户，URL 结构预留）
//   stale      = 已停更（旧站采购板块不再更新，仅历史归档）
export const ACCESS = {LIVE: 'live', PLACEHOLDER: 'placeholder', STALE: 'stale'}

// filterKind：live.mjs 按来源名取用的列表解析分支（none = 占位/停更，不联网解析）。
//   salt   = 中盐详情页；ccgp = 中国政府采购网列表；gpcgd = 广东省政府采购中心列表。
export const FILTER_KIND = {SALT: 'salt', CCGP: 'ccgp', JM: 'jm', GPCGD: 'gpcgd', NONE: 'none'}

// 单一来源元数据表（label / url / access / note / filterKind 合一，不再另设 portals 清单）。
export const sources = {
  '中盐': {
    label: '中盐',
    url: 'https://ecp.chinasalt.com.cn/zbcg/001001/20261221/5536e53a-260d-4cf6-96a6-8052c646266a.html',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.SALT,
    note: '中盐电子采购平台指定公告详情页，静态 HTML，可解析报名/投标截止与招标编号。',
  },
  '中央采购': {
    label: '中央采购',
    url: 'https://www.ccgp.gov.cn/cggg/zygg/gkzb/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网中央公告（zygg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '地方采购': {
    label: '地方采购',
    url: 'https://www.ccgp.gov.cn/cggg/dfgg/gkzb/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网地方公告（dfgg，gkzb/jzxcs/cjgg/zbgg 目录）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '广东采购': {
    label: '广东采购',
    url: 'https://gpcgd.gd.gov.cn/bsfw/cgxx/cgxxgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.GPCGD,
    note: '广东省政府采购中心采购信息公告，按标题筛选仓配服务。',
  },
  '江门采购': {
    label: '江门采购',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsjtysj/zwgk/cgxx/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市交通运输局采购信息栏目，按标题筛选仓配服务，不代表全市采购。',
  },
  '中央磋商': {
    label: '中央磋商',
    url: 'https://www.ccgp.gov.cn/cggg/zygg/jzxcs/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网中央竞争性磋商（zygg/jzxcs）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '地方磋商': {
    label: '地方磋商',
    url: 'https://www.ccgp.gov.cn/cggg/dfgg/jzxcs/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网地方竞争性磋商（dfgg/jzxcs）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '中央询价': {
    label: '中央询价',
    url: 'https://www.ccgp.gov.cn/cggg/zygg/xjgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网中央询价公告（zygg/xjgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '地方询价': {
    label: '地方询价',
    url: 'https://www.ccgp.gov.cn/cggg/dfgg/xjgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网地方询价公告（dfgg/xjgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '中央成交': {
    label: '中央成交',
    url: 'https://www.ccgp.gov.cn/cggg/zygg/cjgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网中央成交公告（zygg/cjgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '地方成交': {
    label: '地方成交',
    url: 'https://www.ccgp.gov.cn/cggg/dfgg/cjgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网地方成交公告（dfgg/cjgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '中央中标': {
    label: '中央中标',
    url: 'https://www.ccgp.gov.cn/cggg/zygg/zbgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网中央中标公告（zygg/zbgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '地方中标': {
    label: '地方中标',
    url: 'https://www.ccgp.gov.cn/cggg/dfgg/zbgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.CCGP,
    note: '中国政府采购网地方中标公告（dfgg/zbgg）列表，静态 HTML，复用 ccgp 列表正则解析。',
  },
  '江门商务': {
    label: '江门商务',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsswj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市商务局通知公告栏目，含机关食堂食材配送采购，静态 HTML，复用江门栏目解析。',
  },
  '江门司法': {
    label: '江门司法',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmssfj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市司法局通知公告栏目，含机关食堂食材配送询价，静态 HTML，复用江门栏目解析。',
  },
  '江门农业': {
    label: '江门农业',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsnyncj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市农业农村局通知公告栏目，含食材配送与农产品采购，静态 HTML，复用江门栏目解析。',
  },
  '江门教育': {
    label: '江门教育',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsjyj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市教育局通知公告栏目，含学校食堂配送与物资采购，静态 HTML，复用江门栏目解析。',
  },
  '江门民政': {
    label: '江门民政',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsmzj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市民政局通知公告栏目，含养老机构食堂食材配送采购，静态 HTML，复用江门栏目解析。',
  },
  '江门财政': {
    label: '江门财政',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmsczj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市财政局通知公告栏目，含机关食堂配送与采购公告，静态 HTML，复用江门栏目解析。',
  },
  '江门文旅': {
    label: '江门文旅',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmswhgdlytyj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市文化广电旅游体育局通知公告栏目，含食堂配送与活动物资采购，静态 HTML，复用江门栏目解析。',
  },
  '江门退役': {
    label: '江门退役',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmstyjrswj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市退役军人事务局通知公告栏目，含光荣院食堂食材配送采购，静态 HTML，复用江门栏目解析。',
  },
  '江门环保': {
    label: '江门环保',
    url: 'https://www.jiangmen.gov.cn/bmpd/jmssthjj/zwgk/tzgg/',
    access: ACCESS.LIVE,
    filterKind: FILTER_KIND.JM,
    note: '江门市生态环境局通知公告栏目，含食堂配送与物资采购，静态 HTML，复用江门栏目解析。',
  },
  'ggzy全国平台': {
    label: 'ggzy全国平台',
    url: 'https://www.ggzy.gov.cn/deal/dealList.html',
    access: ACCESS.PLACEHOLDER,
    filterKind: FILTER_KIND.NONE,
    note: 'Vue SPA，列表走 POST 查询接口；地区过滤在服务端未生效且可能触发图形验证码，未接线，暂不联网解析。',
  },
  '广东省政府采购网': {
    label: '广东省政府采购网',
    url: 'https://gdgpo.czt.gd.gov.cn/',
    access: ACCESS.PLACEHOLDER,
    filterKind: FILTER_KIND.NONE,
    note: 'gdgpo.czt.gd.gov.cn 为 SPA 且访问受限（403），详情 URL 结构预留，暂不联网解析。',
  },
  '江门旧站': {
    label: '江门旧站',
    url: 'http://zyjy.jiangmen.cn/',
    access: ACCESS.STALE,
    filterKind: FILTER_KIND.NONE,
    note: 'zyjy.jiangmen.cn 采购板块自 2022 年起停更（现返回 403），仅作历史归档占位，不再抓取。',
  },
  '中通': {
    label: '中通',
    url: '',
    access: ACCESS.PLACEHOLDER,
    filterKind: FILTER_KIND.NONE,
    note: '中通快递无公开招标门户，仅线索占位，待接入企业供应商平台。',
  },
  '圆通': {
    label: '圆通',
    url: '',
    access: ACCESS.PLACEHOLDER,
    filterKind: FILTER_KIND.NONE,
    note: '圆通速递无公开招标门户，仅线索占位，待接入企业供应商平台。',
  },
  '申通': {
    label: '申通',
    url: '',
    access: ACCESS.PLACEHOLDER,
    filterKind: FILTER_KIND.NONE,
    note: '申通快递无公开招标门户，仅线索占位，待接入企业供应商平台。',
  },
}

// 兼容别名：旧调用方按 {access, note} 取用（server.mjs 透传 access/note）。
export const sourceMeta = Object.fromEntries(
  Object.entries(sources).map(([label, m]) => [label, {access: m.access, note: m.note}]),
)

const includes = (text, words) => words.some(w => String(text || '').includes(w))

// 标题/地域过滤：命中任一仓配关键词且不含降噪关键词。
export function matchHit(title, region = '') {
  const text = String(title || '') + ' ' + String(region || '')
  if (!includes(text, hitKeywords)) return false
  if (includes(text, noiseKeywords)) return false
  return true
}

// 江门区划判定（标题或地域中出现江门本体或下辖区/市名）。
export function inJiangmen(title, region = '') {
  const text = String(title || '') + ' ' + String(region || '')
  return includes(text, jiangmenRegions)
}

// 广东地市判定（标题或地域中出现广东名或广东地市名）。
export function inGuangdong(title, region = '') {
  const text = String(title || '') + ' ' + String(region || '')
  return text.includes('广东') || includes(text, gdRegions)
}

// 按来源名取元数据，缺省给占位标记（确定性兜底）。
export function metaOf(label) {
  const m = sources[label]
  return m ? {access: m.access, note: m.note} : {access: ACCESS.PLACEHOLDER, note: '未登记接入元数据的来源。'}
}
