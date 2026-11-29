// Web GUI 侧的峰谷数字：挂在输入框左侧工具行的紧凑胶囊上。
// 这是浏览器端模块，由 Harness 的客户端模块加载器按 window.__ModuleLoader__.load 协议注册；
// 判定逻辑与 lib/clock.js 一致（客户端读不到服务端文件，因此内联一份），
// test/client-parity.test.mjs 会校验两边结果相同。
window.__ModuleLoader__.load({
  id: 'local-peak-clock',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports
    Object.defineProperty(exports, Symbol.toStringTag, { value: 'Module' })
    const react = require('react')

    // ---- 与 lib/clock.js 同源的判定（UTC 峰时窗口 + 2026 节假日） ----
    const PEAK_WINDOWS_UTC = [
      [60, 240],
      [360, 600],
    ]
    const HOLIDAY_RANGES = [
      ['2026-01-01', '2026-01-03'],
      ['2026-02-15', '2026-02-23'],
      ['2026-04-04', '2026-04-06'],
      ['2026-05-01', '2026-05-05'],
      ['2026-06-19', '2026-06-21'],
      ['2026-09-25', '2026-09-27'],
      ['2026-10-01', '2026-10-07'],
    ]
    const DAY_MS = 86400000
    const MINUTE_MS = 60000
    const BEIJING_OFFSET_MS = 28800000
    const holidays = (() => {
      const map = new Set()
      for (const [from, to] of HOLIDAY_RANGES) {
        for (let t = Date.parse(from + 'T00:00:00Z'); t <= Date.parse(to + 'T00:00:00Z'); t += DAY_MS) {
          map.add(new Date(t).toISOString().slice(0, 10))
        }
      }
      return map
    })()

    function beijing(date) {
      const bj = new Date(date.getTime() + BEIJING_OFFSET_MS)
      return {
        date: bj.toISOString().slice(0, 10),
        clock:
          String(bj.getUTCHours()).padStart(2, '0') + ':' + String(bj.getUTCMinutes()).padStart(2, '0'),
        weekday: bj.getUTCDay(),
      }
    }

    function isPeakAt(date) {
      const weekday = date.getUTCDay()
      if (weekday === 0 || weekday === 6) return false
      if (holidays.has(beijing(date).date)) return false
      const minutes = date.getUTCHours() * 60 + date.getUTCMinutes()
      return PEAK_WINDOWS_UTC.some(([from, to]) => minutes >= from && minutes < to)
    }

    function nextChangeAt(date) {
      const start = Math.floor(date.getTime() / MINUTE_MS) * MINUTE_MS
      const current = isPeakAt(new Date(start))
      for (let i = 1; i <= 8 * 24 * 60; i++) {
        const t = start + i * MINUTE_MS
        if (isPeakAt(new Date(t)) !== current) return new Date(t)
      }
      return undefined
    }

    const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六']
    function formatWhen(target, now) {
      if (target === undefined) return '—'
      const t = beijing(target)
      const n = beijing(now)
      if (t.date === n.date) return t.clock
      const gap = Math.round((Date.parse(t.date + 'T00:00:00Z') - Date.parse(n.date + 'T00:00:00Z')) / DAY_MS)
      if (gap === 1) return '明天 ' + t.clock
      if (gap > 1 && gap < 7) return '周' + WEEKDAYS[t.weekday] + ' ' + t.clock
      return t.date.slice(5) + ' ' + t.clock
    }

    // ---- 组件 ----
    function useNow(intervalMs) {
      const [now, setNow] = react.useState(() => new Date())
      react.useEffect(() => {
        const timer = setInterval(() => setNow(new Date()), intervalMs)
        return () => clearInterval(timer)
      }, [intervalMs])
      return now
    }

    function PeakClockChip() {
      const now = useNow(1000)
      const peak = isPeakAt(now)
      const next = nextChangeAt(now)
      const label = peak ? '峰时 原价' : '闲时 5折'
      const title = peak
        ? '现在是 DeepSeek 峰时（周一至周五 09:00–12:00、14:00–18:00），' +
          formatWhen(next, now) +
          ' 转闲时（半价）'
        : '现在是 DeepSeek 闲时，单价减半；' + formatWhen(next, now) + ' 转峰时（原价）'
      const dot = {
        width: 6,
        height: 6,
        borderRadius: 999,
        background: peak ? '#e8833a' : '#3fbf7f',
        flex: '0 0 auto',
      }
      const chip = {
        display: 'inline-flex',
        alignItems: 'center',
        gap: 6,
        height: 24,
        padding: '0 9px',
        marginRight: 6,
        borderRadius: 999,
        fontSize: 11,
        lineHeight: '24px',
        whiteSpace: 'nowrap',
        userSelect: 'none',
        color: peak ? '#e8833a' : 'inherit',
        background: peak ? 'rgba(232,131,58,0.14)' : 'rgba(127,127,127,0.12)',
        opacity: peak ? 1 : 0.85,
      }
      return react.createElement('span', { style: chip, title: title }, [
        react.createElement('span', { key: 'dot', style: dot }),
        react.createElement('span', { key: 'text' }, label),
      ])
    }

    const inject = ['slots']
    function apply(ctx) {
      ctx.slots.inject('conversation.input.left', () =>
        ctx.slots.register({ name: 'conversation.input.left', id: 'peak-clock', order: 40, label: '峰谷价' }, PeakClockChip),
      )
    }

    exports.apply = apply
    exports.inject = inject
    // 只给测试用：验证与 lib/clock.js 判定一致
    exports.__peakClock = { isPeakAt, nextChangeAt, beijing, formatWhen }
    return module.exports
  },
})
