import assert from 'node:assert/strict'
import { test } from 'node:test'
import { formatWhen, isPeakAt, nextChangeAt, phaseAt } from '../lib/clock.js'

// 北京时间的简写：bj('2026-11-30 09:30') → Date
const bj = (s) => new Date(`${s.replace(' ', 'T')}:00+08:00`)

test('工作日的峰时窗口是 09:00–12:00 与 14:00–18:00', () => {
  assert.equal(isPeakAt(bj('2026-11-30 09:00')), true)
  assert.equal(isPeakAt(bj('2026-11-30 11:59')), true)
  assert.equal(isPeakAt(bj('2026-11-30 12:00')), false)
  assert.equal(isPeakAt(bj('2026-11-30 13:59')), false)
  assert.equal(isPeakAt(bj('2026-11-30 14:00')), true)
  assert.equal(isPeakAt(bj('2026-11-30 17:59')), true)
  assert.equal(isPeakAt(bj('2026-11-30 18:00')), false)
  assert.equal(isPeakAt(bj('2026-11-30 23:30')), false)
})

test('凌晨和清晨都是闲时', () => {
  assert.equal(isPeakAt(bj('2026-12-01 00:30')), false)
  assert.equal(isPeakAt(bj('2026-12-01 07:00')), false)
  assert.equal(isPeakAt(bj('2026-12-01 08:59')), false)
})

test('周末全天闲时', () => {
  assert.equal(isPeakAt(bj('2026-11-29 10:00')), false) // 周日
  assert.equal(isPeakAt(bj('2026-12-05 15:00')), false) // 周六
})

test('法定节假日全天闲时', () => {
  assert.equal(isPeakAt(bj('2026-10-01 10:00')), false) // 国庆，周四
  assert.equal(isPeakAt(bj('2026-02-17 15:00')), false) // 春节
  assert.equal(isPeakAt(bj('2026-09-30 10:00')), true) // 节前一天，周三
})

test('下一次切换点', () => {
  const next = nextChangeAt(bj('2026-11-30 11:00'))
  assert.equal(next.toISOString(), bj('2026-11-30 12:00').toISOString())
  const next2 = nextChangeAt(bj('2026-11-30 20:00'))
  assert.equal(next2.toISOString(), bj('2026-12-01 09:00').toISOString())
})

test('周末的切换点会跳到周一早上', () => {
  const p = phaseAt(bj('2026-11-29 14:09'))
  assert.equal(p.peak, false)
  assert.equal(p.next.toISOString(), bj('2026-11-30 09:00').toISOString())
  assert.equal(formatWhen(p.next, bj('2026-11-29 14:09')), '明天 09:00')
})
