// Synthetic fixture input only. Do not import from the product entry point.
// The independent decisions are defined in tests/quality/part1.test.mjs, never in an Event.
const profiles = [
  {
    day: '2026-12-24', sources: ['q-synth-amber', 'q-synth-fern'],
    ids: ['004831', '004832', '004833', '004834', '004835'],
    stand: '11:58', quote: '17:20', city: '南昌', category: '家用清洁用品',
    volume: 318, viable: '3.21', reduced: '2.21', oversized: 801,
    lateRegister: '11:15', delayed: '10:55',
    observed: { initial: '09:00', revised: '09:42', withdrawn: '10:09',
      repeat: '10:14', extension: '10:02', secondEmpty: '09:03' }
  },
  {
    day: '2026-12-25', sources: ['q-synth-haze', 'q-synth-slate'],
    ids: ['007601', '007602', '007603', '007604', '007605'],
    stand: '11:55', quote: '16:50', city: '厦门', category: '收纳小件',
    volume: 266, viable: '2.94', reduced: '2.38', oversized: 923,
    lateRegister: '11:35', delayed: '11:02',
    observed: { initial: '09:05', revised: '09:45', withdrawn: '10:12',
      repeat: '10:21', extension: '10:08', secondEmpty: '09:07' }
  }
];

const targetProfile = { city: '江门', dailyCapacity: 500, floor: 2.6,
  authorized: true, simulated: true };

function announcement(f, city, register = f.stand, volume = f.volume) {
  if (f.day === '2026-12-24') {
    return [
      `我们是自营${f.category}网店，付费找${city}常温小件仓；指定城市内交接，不接受异地仓。`,
      `每天约${volume}单，整包一口价，含收货、拣货、打包和当日代发，不分包；错发按每日清单验收。`,
      `请按件报含税全包价，预算不超过${f.viable}元/件；今天${register}前资格登记，${f.quote}前报价。`
    ].join('');
  }
  return [
    `${f.category}店这月要委托第三方，需${city}本地常温仓，仓址不得换城市。`,
    `我们每天发${volume}件，想一起买入库、拣配、封箱和当天代发；包裹和清单逐日对，误件可追。`,
    `总价上限是每件${f.viable}元，烦请报整套含税单价，不拆开。当天登记关${register}，提交报价关${f.quote}。`
  ].join('');
}

/**
 * Returns fresh, independent replay inputs.
 * Each step contains only the Events that arrived at its clock; Event.at is the
 * source time, not the observation clock. Start every case with empty history.
 * complete describes the observation window, not the content of an Event.
 */
export function buildVariantInputs(variant = 0) {
  if (!Number.isSafeInteger(variant) || variant < 0 || variant >= profiles.length) {
    throw new RangeError('unknown synthetic fixture variant');
  }

  const f = profiles[variant];
  const [src, other] = f.sources;
  const [k1, k2, k3, k4, k5] = f.ids;
  const iso = (time) => `${f.day}T${time}:00+08:00`;
  const e = (source, id, version, time, text) => ({ source, id, version, at: iso(time), text });
  const step = (time, events, complete = true) => ({ at: iso(time), complete, events });
  const pack = (caseKey, steps) => ({ caseKey, profile: { ...targetProfile }, steps });
  const o = f.observed;

  const plain = announcement(f, '江门');
  const p1 = e(src, k3, 1, '08:40', plain);
  const p2 = e(src, k3, 2, '09:34', plain.replace(f.viable, f.reduced) +
    `更正：普通件整套最高${f.reduced}元/件，不加任何补贴，旧报价条件作废。`);
  const p3 = e(src, k3, 3, '10:04', '我们撤回这笔代发询价，今天不再收取报价，请停止当前跟进。');
  const q1 = e(src, k4, 1, '08:38', plain);
  const q2 = e(src, k4, 2, '09:50', plain +
    '更正：整包必须新增退货拆包、实物质检并拍照；这段额外费用和标准还不清楚，上一版报价先暂停。');

  return [
    pack('q01', [step(o.initial, [
      e(src, k1, 1, '08:33', plain),
      e(other, k1, 1, '08:34', announcement(f, f.city))
    ])]),
    pack('q02', [step(f.delayed, [e(src, k2, 1, '10:12', announcement(f, '江门', f.lateRegister))])]),
    pack('q03', [
      step(o.initial, [p1]),
      step(o.revised, [p2]),
      step(o.withdrawn, [p3]),
      step(o.repeat, [{ ...p1 }])
    ]),
    pack('q04', [
      step(o.initial, [q1]),
      step(o.extension, [q2])
    ]),
    pack('q05', [
      step(o.initial, [], false),
      step(o.secondEmpty, [], true)
    ]),
    pack('q06', [step(o.initial, [e(src, k5, 1, '08:39', announcement(f, '江门', f.stand, f.oversized))])])
  ];
}
