# dsh-go 峰谷时钟（local-peak-clock）

给 dsh-go 手机 App 用的本地插件：**实时显示现在调用 DeepSeek flash 是峰时还是闲时**，处在贵的峰时就直接把这次模型调用拦下来，回你一条说明，请求根本不出网，也就不产生费用。

## 它做什么

| 位置 | 表现 |
|---|---|
| 输入框上方状态条 | `峰时原价 · 12:00转闲时` / `闲时5折 · 14:00转峰时` / `已放行 · 剩 12 分钟`，每 20 秒刷新 |
| 点状态条 → 峰谷价面板 | 当前时段、原因（工作日峰时 / 周末 / 节假日）、flash 三档单价、下一次切换倒计时 |
| 面板按钮 | 刷新 · 放行30分 · 复制时段表 |
| 输入框上方胶囊「放行30分」 | 峰时临时放行 30 分钟，到点自动恢复拦截 |
| 峰时发消息 | 不调用模型，直接回一条拒绝说明（含下一次降价时间、参考单价） |

## 判定规则（北京时间）

官方口径按 UTC 划峰时，换算过来是：

| 时段 | 价格 |
|---|---|
| 周一至周五 **09:00–12:00**、**14:00–18:00** | 峰时，全价 |
| 周一至周五 其余时间（含 12:00–14:00、18:00–次日 09:00） | 闲时，**5 折** |
| 周六、周日全天 | 闲时，5 折 |
| 中国法定节假日全天 | 闲时，5 折 |

单价（美元 / 百万 token，`deepseek-flash`）：

| 项目 | 峰时 | 闲时 |
|---|---|---|
| 输入 · 缓存命中 | $0.006 | $0.003 |
| 输入 · 缓存未命中 | $0.3 | $0.15 |
| 输出 | $1.2 | $0.6 |

节假日表只收国务院已公布的日期（目前是 2026 年全套）。**没公布或漏掉的节假日会按峰时处理**——只会多拦一次，不会让你多花钱。跨年前记得补新一年的放假通知。

## 拦截范围

只拦**带工具定义的对话回合**（agent loop 请求）。会话标题、上下文摘要这类内部小调用照常放行，避免标题被写成一段拒绝文案。想连它们一起拦，把 `lib/index.js` 里 `isChatTurn()` 改成 `() => true`。

## 安装

```sh
git clone https://github.com/Mark-x-wang/-.git dsh-go-peak-clock
dsh plugin --profile web add ./dsh-go-peak-clock
```

装完在 App 里就能看到状态条。改了 `lib/` 里的代码要在 App 的「引擎」页重启一次引擎；只改 `package.json` 会自动重读。

卸载：

```sh
dsh plugin --profile web remove local-peak-clock
```

## 测试

```sh
node --test test/clock.test.mjs     # 峰谷判定
PEAK_CLOCK_FORCE=peak node -e "…"   # 强制峰时，看拦截文案
```

`PEAK_CLOCK_FORCE` 支持 `peak` / `off`，用来在闲时验证拦截路径（只对引擎进程生效，别写进常驻环境变量）。

## 结构

```
lib/clock.js      峰谷判定、下次切换点、价格表（纯函数，可单测）
lib/index.js      插件本体：llm/stream 闸门 + 状态条 + 面板 + 胶囊
test/clock.test.mjs
cordis.patch.yml  引擎侧注册
```

## 在电脑上用

同一份代码，三种跑法：

| 场景 | 怎么跑 | 状态条/面板 | 峰时拦截 |
|---|---|---|---|
| 任意电脑的终端（Node 18+，不用装 DSH） | `node bin/peak-clock.mjs`，加 `--watch` 常驻、加 `--json` 给脚本用 | 无 | 无（只提醒） |
| 桌面 / 服务器上的 DSH Harness | `dsh plugin --profile web add ./dsh-go-peak-clock` | ✅ 输入框左侧「峰时 原价 / 闲时 5折」胶囊（悬停看切换时间） | ✅ 一样拦 |
| 手机 dsh-go App | 同上 | ✅ 输入框上方状态条 + 峰谷价面板 | ✅ |

拦截做在引擎的 `llm/stream` 瀑布上，跟界面无关，所以 Mac / Linux / Windows 的 Harness 上照样生效。

界面有两套，各自渲染各自的：

| 界面 | 挂在哪 | 长什么样 |
|---|---|---|
| 手机 dsh-go | `composer.strip` + 面板 | 输入框上方状态条 + 峰谷价面板 |
| Web GUI（桌面 / 浏览器） | `lib/client.js` → 插槽 `conversation.input.left` | 输入框工具行左侧的圆角胶囊，峰时橙色「峰时 原价」，闲时灰色「闲时 5折」，悬停显示几点切换 |

浏览器端跑的是 `lib/client.js`，由客户端模块加载器按 `window.__ModuleLoader__.load({ id, factory })` 注册（`package.json` 的 `dsh.client` 声明）。它读不到服务端文件，所以判定逻辑内联了一份；`test/client-parity.test.mjs` 会把两边在 30 天逐小时上对一遍，防止改一边忘一边。

装完或改了 `lib/client.js` 之后刷新一次网页；如果胶囊没出现，去 dsh-go 的「引擎」页重启引擎让宿主重新扫一遍客户端模块。

命令行示例：

```sh
node bin/peak-clock.mjs                      # 看一次
node bin/peak-clock.mjs --watch              # 常驻，30 秒刷新
node bin/peak-clock.mjs --at 2026-12-01T10:00+08:00   # 查某个时刻
```

## 已知边界

- 拦截发生在引擎的 `llm/stream` 瀑布上，替代品是模型原本要回的那条消息；被拦的回合不写 token 计费。
- 走第三方中转（阿里云百炼、火山方舟等）时这套峰谷价不适用，插件只是按官方口径提醒。
- 放行状态只存在内存里，引擎重启即清空。

MIT License.
