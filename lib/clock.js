// DeepSeek 官方峰谷计价的时间计算。
// 官方口径：峰时 = UTC 周一至周五 01:00–04:00、06:00–10:00（北京时间 09:00–12:00、14:00–18:00），
// 且排除中国法定节假日；其余时间、周末、节假日全天为闲时，价格是峰时的一半。
// 节假日表只收国务院已公布的日期：未公布或漏掉的节假日会按峰时处理（只会多拦，不会多花钱）。

/** 峰时窗口，单位：UTC 当天的分钟数 [起, 止)。 */
export const PEAK_WINDOWS_UTC = [
  [60, 240], // 01:00–04:00 UTC = 09:00–12:00 北京时间
  [360, 600], // 06:00–10:00 UTC = 14:00–18:00 北京时间
]

/** 国务院办公厅《关于2026年部分节假日安排的通知》（国办发明电〔2025〕7号）。 */
export const HOLIDAYS_2026 = [
  ['2026-01-01', '2026-01-03', '元旦'],
  ['2026-02-15', '2026-02-23', '春节'],
  ['2026-04-04', '2026-04-06', '清明'],
  ['2026-05-01', '2026-05-05', '劳动节'],
  ['2026-06-19', '2026-06-21', '端午'],
  ['2026-09-25', '2026-09-27', '中秋'],
  ['2026-10-01', '2026-10-07', '国庆'],
]

const DAY_MS = 86_400_000
const MINUTE_MS = 60_000
const BEIJING_OFFSET_MS = 8 * 3_600_000

/** 把 2026 年的放假区间展开成「日期 → 节日名」表。 */
export function buildHolidays(ranges = HOLIDAYS_2026) {
  const map = new Map()
  for (const [from, to, name] of ranges) {
    const start = Date.parse(`${from}T00:00:00Z`)
    const end = Date.parse(`${to}T00:00:00Z`)
    for (let t = start; t <= end; t += DAY_MS) map.set(new Date(t).toISOString().slice(0, 10), name)
  }
  return map
}

export const HOLIDAYS = buildHolidays()

/** 北京时间的日期键（YYYY-MM-DD）与时分。 */
export function beijingParts(date) {
  const bj = new Date(date.getTime() + BEIJING_OFFSET_MS)
  const iso = bj.toISOString()
  return {
    date: iso.slice(0, 10),
    hour: bj.getUTCHours(),
    minute: bj.getUTCMinutes(),
    weekday: bj.getUTCDay(), // 0 = 周日
    clock: `${String(bj.getUTCHours()).padStart(2, '0')}:${String(bj.getUTCMinutes()).padStart(2, '0')}`,
  }
}

/** 这一刻是不是峰时（按 UTC 判定，与北京时间的上班时段等价）。 */
export function isPeakAt(date, holidays = HOLIDAYS) {
  const weekday = date.getUTCDay()
  if (weekday === 0 || weekday === 6) return false
  if (holidays.has(beijingParts(date).date)) return false
  const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
  return PEAK_WINDOWS_UTC.some(([from, to]) => minutes >= from && minutes < to)
}

/** 峰时 / 闲时切换的原因，用于面板解释「为什么现在是这个价」。 */
export function whyAt(date, holidays = HOLIDAYS) {
  const bj = beijingParts(date)
  const holiday = holidays.get(bj.date)
  if (holiday !== undefined) return `节假日（${holiday}）`
  if (bj.weekday === 0 || bj.weekday === 6) return '周末'
  return isPeakAt(date, holidays) ? '工作日峰时' : '工作日的闲时'
}

/** 下一个状态切换点；按分钟向后找，最多看 8 天。 */
export function nextChangeAt(date, holidays = HOLIDAYS) {
  const start = Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS
  const current = isPeakAt(new Date(start), holidays)
  for (let i = 1; i <= 8 * 24 * 60; i++) {
    const t = start + i * MINUTE_MS
    if (isPeakAt(new Date(t), holidays) !== current) return new Date(t)
  }
  return undefined
}

const WEEKDAY_CN = ['日', '一', '二', '三', '四', '五', '六']

/** 把目标时刻写成人话：同一天写「12:00」，隔天写「周一 09:00」。 */
export function formatWhen(date, now) {
  if (date === undefined) return '—'
  const target = beijingParts(date)
  const today = beijingParts(now)
  if (target.date === today.date) return target.clock
  const dayGap = Math.round((Date.parse(`${target.date}T00:00:00Z`) - Date.parse(`${today.date}T00:00:00Z`)) / DAY_MS)
  if (dayGap === 1) return `明天 ${target.clock}`
  if (dayGap > 1 && dayGap < 7) return `周${WEEKDAY_CN[target.weekday]} ${target.clock}`
  return `${target.date.slice(5)} ${target.clock}`
}

/** 完整快照：当前状态、原因、下一次切换、剩余分钟。 */
export function phaseAt(date = new Date(), holidays = HOLIDAYS) {
  const peak = isPeakAt(date, holidays)
  const next = nextChangeAt(date, holidays)
  return {
    peak,
    why: whyAt(date, holidays),
    beijing: beijingParts(date),
    next,
    nextLabel: formatWhen(next, date),
    minutesLeft: next === undefined ? undefined : Math.max(1, Math.round((next.getTime() - date.getTime()) / MINUTE_MS)),
  }
}

// 官方价格（美元 / 百万 token）：[峰时, 闲时]。deepseek-flash 与 deepseek-v4-pro 同页。
export const PRICES = {
  flash: {
    label: 'deepseek-flash',
    hit: [0.006, 0.003],
    miss: [0.3, 0.15],
    out: [1.2, 0.6],
  },
  pro: {
    label: 'deepseek-v4-pro',
    hit: [0.044, 0.022],
    miss: [1.32, 0.66],
    out: [3.96, 1.98],
  },
}

export function priceRows(model = 'flash', peak = false) {
  const tier = PRICES[model] ?? PRICES.flash
  const i = peak ? 0 : 1
  const money = (v) => `$${String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}`
  return [
    ['输入 · 缓存命中', `${money(tier.hit[i])} / 百万`],
    ['输入 · 缓存未命中', `${money(tier.miss[i])} / 百万`],
    ['输出', `${money(tier.out[i])} / 百万`],
  ]
}
