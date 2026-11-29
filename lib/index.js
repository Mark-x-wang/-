// 峰谷时钟：实时告诉你现在用的 DeepSeek flash 处在峰时还是闲时；
// 峰时（贵）直接拦下模型调用，回一条拒绝消息，不发出请求、不产生费用。
import { PRICES, phaseAt, priceRows } from './clock.js'

export const name = 'local-peak-clock'

/** 临时放行的截止时间（毫秒）。进程内有效，引擎重启后自动失效。 */
let bypassUntil = 0
const BYPASS_MS = 30 * 60_000

/** 测试用：PEAK_CLOCK_FORCE=peak / off 强制覆盖判定结果。 */
function forced() {
  const v = String(process.env.PEAK_CLOCK_FORCE ?? '').toLowerCase()
  return v === 'peak' ? true : v === 'off' ? false : undefined
}

function stateAt(date = new Date()) {
  const p = phaseAt(date)
  const force = forced()
  if (force !== undefined) return { ...p, peak: force, why: force ? '强制峰时（测试）' : '强制闲时（测试）' }
  return p
}

function bypassLeft() {
  const left = bypassUntil - Date.now()
  return left > 0 ? Math.ceil(left / 60_000) : 0
}

const money = (v) => `$${String(v).replace(/(\.\d*?)0+$/, '$1').replace(/\.$/, '')}`

/** 拒绝消息正文。 */
function refusalText(p) {
  const tier = PRICES.flash
  const left = p.minutesLeft
  const leftText =
    left === undefined ? '' : left >= 120 ? `约 ${Math.round(left / 60)} 小时后` : `约 ${left} 分钟后`
  return [
    `⏳ 现在是 DeepSeek 峰时：${p.why}，北京时间 09:00–12:00、14:00–18:00 是原价时段。`,
    `按你设的省钱策略，这次调用被拦下了：请求没有发出去，也没有产生费用。`,
    ``,
    `· 下一次闲时：${p.nextLabel}${leftText === '' ? '' : `（${leftText}）`}，到点自动恢复，不用管。`,
    `· 急着问：点输入框上方的「峰谷价」状态条，面板里选「放行30分」。`,
    ``,
    `参考价（deepseek-flash，每百万 token）：峰时 输入 ${money(tier.miss[0])} / 输出 ${money(tier.out[0])}；闲时 输入 ${money(tier.miss[1])} / 输出 ${money(tier.out[1])}。`,
  ].join('\n')
}

/**
 * 合成的模型输出流：只发一条文本，不碰网络。
 * 分块格式与适配器一致（text-delta + finish），Agent 会把它当成正常的一次回复。
 */
async function* refusalStream(p) {
  const text = refusalText(p)
  yield { type: 'block-start', index: 0, blockType: 'text' }
  yield { type: 'text-delta', index: 0, text }
  yield { type: 'block-end', index: 0, block: { type: 'text', text } }
  yield { type: 'finish', reason: { kind: 'stop' } }
}

/** 只拦对话回合（带工具定义的 agent loop 请求），标题、摘要这类内部小调用照常放行。 */
function isChatTurn(options) {
  if (options === null || typeof options !== 'object') return false
  return Array.isArray(options.tools) && options.tools.length > 0
}

export function apply(ctx) {
  // 引擎级闸门：峰时把 llm/stream 整个截断，适配器不会被调用。
  ctx.on(
    'llm/stream',
    (options, next) => {
      if (!isChatTurn(options)) return next()
      if (bypassLeft() > 0) return next()
      const p = stateAt()
      if (!p.peak) return next()
      return refusalStream(p)
    },
    { global: true, prepend: true },
  )

  ctx.inject(['dshGo'], (ctx) => {
    const en = (caps) => String(caps?.locale ?? '').startsWith('en')

    ctx.dshGo.strip('peak-strip', (scope, emit, caps) => {
      const tick = () => {
        const p = stateAt()
        const left = bypassLeft()
        const isEn = en(caps)
        if (left > 0) {
          emit({
            icon: 'clock',
            tone: 'info',
            text: isEn ? `Bypass ${left}m left` : `已放行 · 剩 ${left} 分钟`,
          })
          return
        }
        if (p.peak) {
          emit({
            icon: 'warning',
            tone: 'warn',
            text: isEn ? `Peak price · off at ${p.nextLabel}` : `峰时原价 · ${p.nextLabel}转闲时`,
          })
          return
        }
        emit({
          icon: 'clock',
          tone: 'good',
          text: isEn ? `Off-peak 50% · peak at ${p.nextLabel}` : `闲时5折 · ${p.nextLabel}转峰时`,
        })
      }
      tick()
      const timer = setInterval(tick, 20_000)
      return () => clearInterval(timer)
    })

    ctx.dshGo.on('peak-bypass', (scope, event) => {
      bypassUntil = Date.now() + BYPASS_MS
      return { toast: en({ locale: event?.locale }) ? 'Bypassed for 30 minutes' : '已放行 30 分钟' }
    })

    ctx.dshGo.panel('peak-panel', {
      view: () => ({
        type: 'stack',
        title: 'DeepSeek 峰谷价',
        children: [
          {
            type: 'metric',
            label: '当前时段',
            value: { $: 'data.phaseText' },
            tone: { $: 'data.tone' },
            caption: { $: 'data.caption' },
          },
          { type: 'keyValue', items: { $: 'data.prices' } },
          { type: 'text', text: { $: 'data.next' } },
          { type: 'text', text: '峰时：周一至周五 09:00–12:00、14:00–18:00（北京时间）。闲时：其余时间、周末、中国法定节假日，单价减半。', tone: 'muted' },
          {
            type: 'actions',
            items: [
              { label: '刷新', action: 'refresh', icon: 'refresh' },
              { label: '放行30分', action: 'bypass', icon: 'play' },
              { label: '复制时段表', action: 'copy', icon: 'copy' },
            ],
          },
        ],
      }),
      data: (scope, emit) => {
        const tick = () => {
          const p = stateAt()
          const left = bypassLeft()
          const cut = p.nextLabel
          emit({
            phaseText: left > 0 ? `已放行 ${left} 分钟` : p.peak ? '峰时 · 原价' : '闲时 · 5 折',
            tone: left > 0 ? 'info' : p.peak ? 'warn' : 'good',
            caption: left > 0 ? '放行结束后恢复拦截' : `${p.why} · 北京 ${p.beijing.clock}`,
            prices: priceRows('flash', p.peak),
            next:
              left > 0
                ? `放行期间照常调用；到点后若仍在峰时会重新拦截。`
                : p.peak
                  ? `下一次降价：${cut}（约 ${p.minutesLeft ?? '?'} 分钟后）。`
                  : `下一次涨价：${cut}（约 ${p.minutesLeft ?? '?'} 分钟后）。`,
          })
        }
        tick()
        const timer = setInterval(tick, 20_000)
        return () => clearInterval(timer)
      },
      actions: {
        refresh: () => ({ refresh: true }),
        bypass: () => {
          bypassUntil = Date.now() + BYPASS_MS
          return { toast: '已放行 30 分钟', refresh: true }
        },
        copy: () => {
          const p = stateAt()
          const rows = priceRows('flash', p.peak)
          const text = [
            'DeepSeek 峰谷价（北京时间）',
            '峰时：周一至周五 09:00–12:00、14:00–18:00 原价',
            '闲时：其余时间、周末、法定节假日 5 折',
            `当前：${p.peak ? '峰时·原价' : '闲时·5折'}（${p.why}），切换点 ${p.nextLabel}`,
            `deepseek-flash：${rows.map(([k, v]) => `${k} ${v}`).join('；')}`,
          ].join('\n')
          return { copy: text, toast: '时段表已复制' }
        },
      },
    })
  })
}
