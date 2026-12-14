/**
 * 稍后提醒（snooze）测试。
 *
 * 覆盖两部分：
 * 1. 队列纯函数：同一实例覆盖、延后次数累加、3 次上限、超过 10 分钟丢弃、
 *    关闭后从队列移除。纯函数从 out/main/snooze.js 读取，不需要 Electron。
 * 2. CDP 端到端：真实触发一次提醒卡，点「15 分钟」，断言队列落盘且卡片收起。
 *
 * 用法：node scripts/test-snooze.mjs（需先 npm run build）
 */
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync } from 'node:fs'
import { createRequire } from 'node:module'
import { join } from 'node:path'

const ROOT = process.cwd()
const require = createRequire(import.meta.url)
const SNOOZE_MODULE = join(ROOT, 'out', 'main', 'snooze.js')

if (!existsSync(SNOOZE_MODULE)) {
  console.error('✗ 未找到 out/main/snooze.js，请先运行 npm run build')
  process.exit(1)
}

const {
  MAX_SNOOZE_COUNT,
  SNOOZE_EXPIRE_MS,
  SNOOZE_OPTIONS,
  applySnooze,
  dismissSnooze,
  dueSnooze,
  enqueueSnooze,
  makeSnoozeEntry,
  pruneExpiredSnooze
} = require(SNOOZE_MODULE)

let failures = 0
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? '✓' : '✗'} ${name}${ok ? '' : `  实际=${JSON.stringify(actual)} 期望=${JSON.stringify(expected)}`}`
  )
  if (!ok) failures++
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ---------------------------------------------------------- 纯函数断言 */

console.log('\n--- 队列纯函数 ---')
const T0 = Date.parse('2026-12-14T10:00:00.000Z')

check('固定档位为 5 / 15 / 60', [...SNOOZE_OPTIONS], [5, 15, 60])
check('延后次数上限为 3', MAX_SNOOZE_COUNT, 3)
check('过期窗口为 10 分钟', SNOOZE_EXPIRE_MS, 10 * 60 * 1000)

const entry = makeSnoozeEntry('evt-1', '2026-12-14T10:30:00.000Z', T0)
check('同一个实例 key = eventId@实例开始时刻', entry.key, 'evt-1@2026-12-14T10:30:00.000Z')

// 同一实例重复入队：以最后一次为准，但已用掉的延后次数不能被重置
const first = makeSnoozeEntry('evt-1', '2026-12-14T10:30:00.000Z', T0)
const again = { ...makeSnoozeEntry('evt-1', '2026-12-14T10:30:00.000Z', T0 + 60_000), snoozeCount: 2 }
const replaced = enqueueSnooze(enqueueSnooze([], first), again)
check('同一实例只保留一条', replaced.length, 1)
check('重复入队以最后一次触发时间为准', replaced[0].triggerAt, new Date(T0 + 60_000).toISOString())
check('重复入队不重置延后次数', replaced[0].snoozeCount, 2)

// 同一时刻多个实例：都在队列里，按触发时间排序
const queue = enqueueSnooze(
  enqueueSnooze([], makeSnoozeEntry('evt-b', '2026-12-14T11:00:00.000Z', T0 + 30_000)),
  makeSnoozeEntry('evt-a', '2026-12-14T10:00:00.000Z', T0)
)
check('不同实例各自保留', queue.map((q) => q.eventId), ['evt-a', 'evt-b'])
check('队列按触发时间升序', queue.map((q) => q.triggerAt), [
  new Date(T0).toISOString(),
  new Date(T0 + 30_000).toISOString()
])

// 延后：次数累加，触发时间以最后一次为准
let snoozed = applySnooze([first], first.key, 5, T0)
check('延后 5 分钟：次数 +1', snoozed[0].snoozeCount, 1)
check('延后 5 分钟：触发时间 = 现在 + 5 分钟', snoozed[0].triggerAt, new Date(T0 + 5 * 60_000).toISOString())
snoozed = applySnooze(snoozed, first.key, 15, T0 + 10_000)
check('再点 15 分钟：次数累加到 2', snoozed[0].snoozeCount, 2)
check('重复点延后以最后一次为准', snoozed[0].triggerAt, new Date(T0 + 10_000 + 15 * 60_000).toISOString())

// 3 次上限：第 4 次不再改变队列
let capped = [first]
for (let i = 0; i < 3; i++) capped = applySnooze(capped, first.key, 5, T0 + i * 1000)
check('第 3 次后次数为 3', capped[0].snoozeCount, 3)
const beforeCap = { ...capped[0] }
capped = applySnooze(capped, first.key, 60, T0 + 60 * 60_000)
check('到达上限后第 4 次延后无效', capped[0], beforeCap)

// 非法档位直接忽略
const invalid = applySnooze([first], first.key, 7, T0)
check('非固定档位被忽略', invalid[0].snoozeCount, 0)

// 过期：超过触发点 10 分钟丢弃，10 分钟内保留
const expired = pruneExpiredSnooze(
  [
    makeSnoozeEntry('old', '2026-12-14T09:00:00.000Z', T0 - SNOOZE_EXPIRE_MS - 1),
    makeSnoozeEntry('fresh', '2026-12-14T09:30:00.000Z', T0 - SNOOZE_EXPIRE_MS + 1)
  ],
  T0
)
check('超过 10 分钟的条目被丢弃', expired.map((q) => q.eventId), ['fresh'])
check('10 分钟内的条目保留可补弹', expired.length, 1)

// 到点筛选 + 关闭
check('只取到点且最早的一条', dueSnooze(queue, T0 + 1)?.eventId, 'evt-a')
check('未到点时不弹', dueSnooze(queue, T0 - 1000), null)
check('关闭后从队列移除', dismissSnooze(queue, queue[0].key).map((q) => q.eventId), ['evt-b'])

/* ------------------------------------------------------- CDP 端到端断言 */

const ELECTRON = join(
  ROOT,
  'node_modules',
  'electron',
  'dist',
  process.platform === 'win32' ? 'electron.exe' : 'electron'
)

if (!existsSync(ELECTRON)) {
  console.log('\n⚠ 未找到 Electron 可执行文件，跳过 CDP 部分（纯函数断言已完成）')
  console.log(failures === 0 ? '\n稍后提醒测试（纯函数）全部通过' : `\n${failures} 项失败`)
  process.exit(failures === 0 ? 0 : 1)
}

const USERDATA = join(ROOT, 'smoke', `snooze-${Date.now()}`)
const CDP_PORT = 9412

rmSync(USERDATA, { recursive: true, force: true })
mkdirSync(USERDATA, { recursive: true })

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.DAILY_LIST_DISABLE_GPU = '1'

const child = spawn(
  ELECTRON,
  [
    '.',
    `--remote-debugging-port=${CDP_PORT}`,
    '--no-sandbox',
    '--disable-gpu',
    '--disable-gpu-compositing',
    `--user-data-dir=${USERDATA}`
  ],
  { cwd: ROOT, env, stdio: ['ignore', 'pipe', 'pipe'] }
)

/** 建立一个极简 CDP 客户端 */
async function connect(target) {
  const ws = new WebSocket(target.webSocketDebuggerUrl)
  let seq = 0
  const pending = new Map()
  ws.addEventListener('message', (ev) => {
    const m = JSON.parse(ev.data)
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id)
      pending.delete(m.id)
      m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)
    }
  })
  await new Promise((res, rej) => {
    ws.addEventListener('open', res)
    ws.addEventListener('error', rej)
  })

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq
      pending.set(id, { resolve, reject })
      ws.send(JSON.stringify({ id, method, params }))
    })

  const evaluate = async (expr) => {
    const r = await send('Runtime.evaluate', {
      expression: expr,
      awaitPromise: true,
      returnByValue: true
    })
    return r.result.value
  }
  const json = async (expr) => JSON.parse(await evaluate(expr))
  return { evaluate, json, close: () => ws.close() }
}

try {
  let indexTarget = null
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      indexTarget = list.find((x) => x.type === 'page' && x.url.includes('index.html'))
      if (indexTarget) break
    } catch {
      /* not ready */
    }
    await sleep(250)
  }
  if (!indexTarget) throw new Error('主窗口未就绪')

  const main = await connect(indexTarget)
  await sleep(1500)

  console.log('\n--- 准备一条马上开始的日程 ---')
  const seeded = await main.json(`(async () => {
    await window.api.patchSettings({ reminderEnabled: true, reminderLeadMinutes: 0, snoozeEnabled: true })
    const start = new Date(Date.now() + 2000)
    const end = new Date(start.getTime() + 3600000)
    const ev = await window.api.upsertEvent({
      title: '稍后提醒测试',
      notes: '点 15 分钟稍后再提醒',
      start: start.toISOString(),
      end: end.toISOString(),
      allDay: false,
      color: 'blue'
    })
    return JSON.stringify({ id: ev.id, start: ev.start })
  })()`)
  check('测试事件已写入', typeof seeded.id, 'string')

  console.log('\n--- 等待提醒卡弹出（最多 60 秒）---')
  let reminderTarget = null
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      reminderTarget = list.find((x) => x.type === 'page' && x.url.includes('reminder.html'))
      if (reminderTarget) break
    } catch {
      /* not ready */
    }
    await sleep(500)
  }
  if (!reminderTarget) throw new Error('提醒卡窗口未出现')

  const card = await connect(reminderTarget)
  for (let i = 0; i < 40; i++) {
    const title = await card.evaluate(`document.querySelector('.rc-title')?.textContent ?? null`)
    if (title) break
    await sleep(250)
  }

  const cardInfo = await card.json(`JSON.stringify({
    title: document.querySelector('.rc-title')?.textContent ?? null,
    options: Array.from(document.querySelectorAll('.rc-snooze')).map(b => Number(b.dataset.minutes)),
    count: document.querySelector('.rc-count')?.textContent ?? null
  })`)
  check('提醒卡渲染出事件标题', cardInfo.title, '稍后提醒测试')
  check('档位固定为 5 / 15 / 60', cardInfo.options, [5, 15, 60])
  check('首次弹出没有「已延后」计数', cardInfo.count, null)

  console.log('\n--- 点「15 分钟」延后 ---')
  const clicked = await card.evaluate(`(() => {
    const btn = document.querySelector('.rc-snooze[data-minutes="15"]')
    if (!btn) return 'missing'
    btn.click()
    return 'clicked'
  })()`)
  check('找到并点击 15 分钟按钮', clicked, 'clicked')

  await sleep(900)

  const disk = JSON.parse(readFileSync(join(USERDATA, 'daily-list.json'), 'utf-8'))
  const queued = (disk.snoozeQueue ?? []).find((q) => q.eventId === seeded.id)
  check('延后条目已持久化', !!queued, true)
  check('同一实例只存一条', (disk.snoozeQueue ?? []).length, 1)
  check('延后次数累加为 1', queued?.snoozeCount, 1)
  check('key 使用实例开始时刻', queued?.key, `${seeded.id}@${seeded.start}`)

  const delta = queued ? Date.parse(queued.triggerAt) - (Date.now() + 15 * 60_000) : NaN
  check('触发时间约为 15 分钟后', Math.abs(delta) < 90_000, true)

  const hidden = await card.evaluate(`!document.querySelector('.rc-card')`)
  check('延后后卡片收起', hidden, true)

  // 退出时窗口可能先销毁，CDP 不会回包，不能 await
  main.evaluate('window.api.quit()').catch(() => {})
  await sleep(600)
} catch (err) {
  console.error('✗ 测试失败：', err.message)
  failures++
} finally {
  child.kill()
}

console.log(failures === 0 ? '\n稍后提醒测试全部通过' : `\n${failures} 项失败`)
process.exit(failures === 0 ? 0 : 1)
