// 校验浏览器端（lib/client.js 内联判定）与服务端（lib/clock.js）结果一致。
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { isPeakAt, nextChangeAt } from '../lib/clock.js'

/** 载入浏览器包：伪造 window.__ModuleLoader__ 与 require('react')，取出 __peakClock。 */
function loadClient() {
  const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
  let captured
  const fakeWindow = { __ModuleLoader__: { load: (mod) => (captured = mod) } }
  const fakeRequire = (id) => {
    if (id === 'react') {
      return {
        useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
        useEffect: () => {},
        createElement: () => null,
      }
    }
    throw new Error(`unexpected require: ${id}`)
  }
  new Function('window', 'require', src)(fakeWindow, fakeRequire)
  assert.ok(captured, '客户端包没有调用 window.__ModuleLoader__.load')
  const mod = captured.factory(fakeRequire)
  assert.equal(captured.id, 'local-peak-clock')
  return mod
}

const client = loadClient()

test('客户端与服务端对同一时刻的峰谷判定一致', () => {
  const start = Date.parse('2026-11-29T00:00:00+08:00')
  for (let i = 0; i < 24 * 30; i++) {
    const at = new Date(start + i * 3_600_000)
    assert.equal(client.__peakClock.isPeakAt(at), isPeakAt(at), `判定不一致：${at.toISOString()}`)
  }
})

test('客户端与服务端的下次切换点一致', () => {
  for (const iso of ['2026-11-30T11:00:00+08:00', '2026-11-29T14:09:00+08:00', '2026-10-01T10:00:00+08:00']) {
    const at = new Date(iso)
    assert.equal(
      client.__peakClock.nextChangeAt(at)?.toISOString(),
      nextChangeAt(at)?.toISOString(),
      `切换点不一致：${iso}`,
    )
  }
})

test('浏览器端按插槽协议注册', () => {
  assert.deepEqual(client.inject, ['slots'])
  const registered = []
  const ctx = {
    slots: {
      inject: (name, fn) => fn(),
      register: (options, component) => registered.push({ options, component }),
    },
  }
  client.apply(ctx)
  assert.equal(registered.length, 1)
  assert.equal(registered[0].options.name, 'conversation.input.left')
  assert.equal(registered[0].options.id, 'peak-clock')
  assert.equal(typeof registered[0].component, 'function')
})
