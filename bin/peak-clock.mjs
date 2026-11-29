#!/usr/bin/env node
// 命令行版峰谷时钟：不装 dsh-go 也能在任何装了 Node 的电脑上看当前是峰时还是闲时。
//   node bin/peak-clock.mjs            看一次
//   node bin/peak-clock.mjs --watch    常驻刷新（30 秒一次，Ctrl+C 退出）
//   node bin/peak-clock.mjs --json     机器可读
//   node bin/peak-clock.mjs --at 2026-12-01T10:00+08:00   查指定时刻
//   node bin/peak-clock.mjs --force peak                   强制按峰时算（测试用）
import { PRICES, phaseAt, priceRows } from '../lib/clock.js'

const argv = process.argv.slice(2)
const has = (flag) => argv.includes(flag)
const valueOf = (flag) => {
  const i = argv.indexOf(flag)
  return i >= 0 ? argv[i + 1] : undefined
}

function snapshot() {
  const at = valueOf('--at')
  const when = at === undefined ? new Date() : new Date(at)
  if (Number.isNaN(when.getTime())) {
    console.error(`时间看不懂：${at}（写成 2026-12-01T10:00+08:00 这样）`)
    process.exit(2)
  }
  const p = phaseAt(when)
  const force = valueOf('--force')
  if (force === 'peak' || force === 'off') {
    p.peak = force === 'peak'
    p.why = force === 'peak' ? '强制峰时' : '强制闲时'
  }
  return p
}

function render(p) {
  const tier = p.peak ? '峰时 · 原价' : '闲时 · 5 折'
  const nextKind = p.peak ? '转闲时' : '转峰时'
  const left =
    p.minutesLeft === undefined
      ? ''
      : p.minutesLeft >= 120
        ? `，约 ${Math.round(p.minutesLeft / 60)} 小时后`
        : `，约 ${p.minutesLeft} 分钟后`
  const rows = priceRows('flash', p.peak)
  // 按显示宽度对齐：中文算 2 格
  const dw = (s) => [...s].reduce((n, c) => n + (c.charCodeAt(0) > 0x2e80 ? 2 : 1), 0)
  const pad = (s, w) => s + ' '.repeat(Math.max(0, w - dw(s)))
  const width = Math.max(...rows.map(([k]) => dw(k)))
  return [
    `DeepSeek 峰谷时钟 · 北京时间 ${p.beijing.date} ${p.beijing.clock}`,
    ``,
    `当前：${tier}（${p.why}）`,
    `下次：${p.nextLabel} ${nextKind}${left}`,
    ``,
    `deepseek-flash 单价（美元 / 百万 token）`,
    ...rows.map(([k, v]) => `  ${pad(k, width)}  ${v}`),
    ``,
    `峰时 = 周一至周五 09:00–12:00、14:00–18:00；其余时间、周末、法定节假日全天半价。`,
  ].join('\n')
}

const p = snapshot()
if (has('--json')) {
  console.log(
    JSON.stringify(
      {
        peak: p.peak,
        why: p.why,
        beijing: p.beijing,
        next: p.next?.toISOString(),
        nextLabel: p.nextLabel,
        minutesLeft: p.minutesLeft,
        prices: { model: PRICES.flash.label, unit: 'USD / 1M tokens', rows: priceRows('flash', p.peak) },
      },
      null,
      2,
    ),
  )
  process.exit(0)
}

console.log(render(snapshot()))
if (has('--watch')) {
  const timer = setInterval(() => {
    process.stdout.write('\u001b[2J\u001b[H')
    console.log(render(snapshot()))
  }, 30_000)
  process.on('SIGINT', () => {
    clearInterval(timer)
    process.exit(0)
  })
}
