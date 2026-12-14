/**
 * 全局搜索（Ctrl+F）端到端断言。
 *
 * 覆盖：
 * - Ctrl+F 唤起搜索面板、Esc 关闭
 * - 标题 / 备注命中、多关键词「与」匹配、大小写不敏感
 * - 结果按开始时间升序
 * - 点击结果跳转到对应日期并打开条目
 * - 行尾「定位」只跳日期、不打开条目
 *
 * 用法：node scripts/test-search.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const USERDATA = join(ROOT, 'smoke', `search-${Date.now()}`)
const CDP_PORT = 9410

rmSync(USERDATA, { recursive: true, force: true })
mkdirSync(USERDATA, { recursive: true })

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.DAILY_LIST_DISABLE_GPU = '1'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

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

let failures = 0
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? '✓' : '✗'} ${name}${ok ? '' : `  实际=${JSON.stringify(actual)} 期望=${JSON.stringify(expected)}`}`
  )
  if (!ok) failures++
}

try {
  let target = null
  for (let i = 0; i < 120; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/list`)).json()
      target = list.find((x) => x.type === 'page' && x.url.includes('index.html'))
      if (target) break
    } catch {
      /* not ready */
    }
    await sleep(250)
  }
  if (!target) throw new Error('页面未就绪')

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

  await sleep(1500)

  console.log('\n--- 准备数据 ---')
  const seeded = await json(`(async () => {
    const mk = async (title, notes, y, m, d, h) => {
      const s = new Date(y, m - 1, d, h, 0, 0, 0)
      const e = new Date(s.getTime() + 3600000)
      return window.api.upsertEvent({ title, notes, start: s.toISOString(), end: e.toISOString(), allDay: false, color: 'blue' })
    }
    await mk('牙医预约', '带上保险卡', 2026, 11, 8, 9)
    await mk('季度评审会议', '讨论 roadmap 与预算', 2026, 11, 10, 10)
    await mk('和设计对需求', '设计稿评审', 2026, 12, 1, 14)
    const d = await window.api.getData()
    return JSON.stringify({ count: d.events.length })
  })()`)
  check('3 条测试事件写入本地', seeded.count, 3)

  console.log('\n--- Ctrl+F 唤起 ---')
  const opened = await json(`(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await new Promise(r => setTimeout(r, 200))
    return JSON.stringify({
      panel: !!document.querySelector('.search-box'),
      focused: document.activeElement?.className ?? null,
      entry: !!document.querySelector('.toolbar .icon-btn[title*="Ctrl+F"]')
    })
  })()`)
  check('Ctrl+F 打开搜索面板', opened.panel, true)
  check('输入框自动聚焦', opened.focused, 'search-input')
  check('工具栏有可点击的搜索入口', opened.entry, true)

  const type = async (text) => {
    await evaluate(`(async () => {
      const input = document.querySelector('.search-input')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(text)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r => setTimeout(r, 160))
      return 'ok'
    })()`)
  }

  const titles = async () => json(`(async () => {
    return JSON.stringify(Array.from(document.querySelectorAll('.search-title')).map(e => e.textContent))
  })()`)

  console.log('\n--- 标题 / 备注 / 多关键词 ---')
  await type('评审')
  check('标题与备注都能命中，且按时间升序', await titles(), ['季度评审会议', '和设计对需求'])

  await type('保险')
  check('只命中备注里的词', await titles(), ['牙医预约'])

  await type('roadmap 预算')
  check('空格分隔的多关键词为「与」关系', await titles(), ['季度评审会议'])

  await type('roadmap 牙医')
  check('跨事件的关键词不误命中', await titles(), [])

  await type('ROADMAP')
  check('关键词大小写不敏感', await titles(), ['季度评审会议'])

  const highlighted = await json(`(async () => {
    return JSON.stringify({ marks: document.querySelectorAll('.search-title mark, .search-snippet mark').length })
  })()`)
  check('命中词有高亮', highlighted.marks > 0, true)

  console.log('\n--- 点击结果：跳转 + 打开 ---')
  await type('评审')
  const openedHit = await json(`(async () => {
    document.querySelector('.search-result').click()
    await new Promise(r => setTimeout(r, 250))
    return JSON.stringify({
      search: !!document.querySelector('.search-box'),
      title: document.querySelector('.modal .title-input')?.value ?? null,
      view: document.querySelector('.toolbar-title')?.textContent ?? null
    })
  })()`)
  check('点击后搜索面板关闭', openedHit.search, false)
  check('打开对应条目', openedHit.title, '季度评审会议')
  check('日历跳到对应日期（日视图）', String(openedHit.view).includes('11 月 10 日'), true)

  console.log('\n--- 行尾「定位」只跳日期 ---')
  await evaluate(`(async () => {
    document.querySelector('.modal').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    return 'ok'
  })()`)
  await type('牙医')
  const jumped = await json(`(async () => {
    document.querySelector('.search-jump').click()
    await new Promise(r => setTimeout(r, 250))
    return JSON.stringify({
      search: !!document.querySelector('.search-box'),
      editor: !!document.querySelector('.modal'),
      view: document.querySelector('.toolbar-title')?.textContent ?? null
    })
  })()`)
  check('定位后搜索面板关闭', jumped.search, false)
  check('定位不打开编辑框', jumped.editor, false)
  check('日历跳到对应日期', String(jumped.view).includes('11 月 8 日'), true)

  console.log('\n--- 键盘操作与 Esc ---')
  await evaluate(`(async () => {
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    return 'ok'
  })()`)
  await type('牙医')
  const entered = await json(`(async () => {
    const input = document.querySelector('.search-input')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    await new Promise(r => setTimeout(r, 250))
    return JSON.stringify({ title: document.querySelector('.modal .title-input')?.value ?? null })
  })()`)
  check('Enter 打开当前选中结果', entered.title, '牙医预约')

  const escaped = await json(`(async () => {
    document.querySelector('.modal').dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    const input = document.querySelector('.search-input')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    await new Promise(r => setTimeout(r, 150))
    return JSON.stringify({ panel: !!document.querySelector('.search-box'), editor: !!document.querySelector('.modal') })
  })()`)
  check('Esc 关闭搜索面板', escaped.panel, false)
  check('Esc 不会误开编辑框', escaped.editor, false)

  // 退出时应用可能先销毁窗口，CDP 不会回包，不能 await
  evaluate('window.api.quit()').catch(() => {})
  await sleep(500)
} catch (err) {
  console.error('✗ 测试失败：', err.message)
  failures++
} finally {
  child.kill()
}

console.log(failures === 0 ? '\n全局搜索测试全部通过' : `\n${failures} 项失败`)
process.exit(failures === 0 ? 0 : 1)
