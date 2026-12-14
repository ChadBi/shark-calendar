/**
 * v0.6.1 搜索增强端到端断言。
 *
 * 覆盖：
 * - 日期范围（今天 / 本周 / 本月 / 未来 / 自定义、起止交换、非法日期）
 * - 分类筛选：默认跟随日历显隐、显式勾选隐藏分类、未分类与幽灵分类
 * - 最近搜索：去重上移、单条删除、一键清空、点击复原条件
 * - 排序：默认时间升序 vs 相关度（标题完整 > 标题包含 > 地点 > 备注）
 * - 空关键词 + 筛选、100 条上限提示
 * - 键盘：↑/↓、Enter、Ctrl+Enter、Esc、Tab、←/→
 * - 重复日程按区间展开、保留重复标记、按主事件去重
 * - 编辑后结果实时刷新、关闭重开保留关键词与筛选
 *
 * 用法：node scripts/test-search-filters.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const USERDATA = join(ROOT, 'smoke', `search-filters-${Date.now()}`)
const CDP_PORT = 9413
const STORAGE_KEY = 'shark-calendar.search.recent.v1'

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
const checkTrue = (name, actual) => check(name, !!actual, true)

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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text ?? '页面执行失败')
    return r.result.value
  }
  const json = async (expr) => JSON.parse(await evaluate(expr))
  const click = async (selector) => {
    await evaluate(
      `(async () => { document.querySelector(${JSON.stringify(selector)})?.click(); await new Promise(r => setTimeout(r, 220)); return 'ok' })()`
    )
  }
  const typeQuery = async (text) => {
    await evaluate(`(async () => {
      const input = document.querySelector('.search-input')
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(text)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      await new Promise(r => setTimeout(r, 200))
      return 'ok'
    })()`)
  }
  const setDate = async (selector, value) => {
    await evaluate(`(async () => {
      const input = document.querySelector(${JSON.stringify(selector)})
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(value)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      input.dispatchEvent(new Event('change', { bubbles: true }))
      await new Promise(r => setTimeout(r, 220))
      return 'ok'
    })()`)
  }
  const openSearch = async () => {
    await evaluate(`(async () => {
      window.dispatchEvent(new KeyboardEvent('keydown', { key: 'f', ctrlKey: true, bubbles: true }))
      await new Promise(r => setTimeout(r, 220))
      return 'ok'
    })()`)
  }
  const closeSearch = async () => {
    await evaluate(`(async () => {
      document.querySelector('.search-box')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise(r => setTimeout(r, 180))
      return 'ok'
    })()`)
  }
  const pressOn = async (selector, init) => {
    await evaluate(`(async () => {
      document.querySelector(${JSON.stringify(selector)})?.dispatchEvent(
        new KeyboardEvent('keydown', ${JSON.stringify({ bubbles: true, ...init })})
      )
      await new Promise(r => setTimeout(r, 180))
      return 'ok'
    })()`)
  }
  const titles = async () =>
    json(`JSON.stringify(Array.from(document.querySelectorAll('.search-result')).map(e => e.dataset.title))`)
  const recentQueries = async () =>
    json(`JSON.stringify(Array.from(document.querySelectorAll('.search-recent-query')).map(e => e.textContent))`)
  const activePreset = async () =>
    evaluate(`document.querySelector('.search-preset.active')?.getAttribute('data-preset') ?? null`)
  const resultCount = async () => evaluate(`document.querySelectorAll('.search-result').length`)
  const includesAll = (actual, expected) => expected.every((x) => actual.includes(x))
  const excludesAll = (actual, expected) => expected.every((x) => !actual.includes(x))

  await sleep(1600)

  console.log('\n--- 准备数据 ---')
  const seeded = await json(`(async () => {
    const wait = (ms) => new Promise(r => setTimeout(r, ms))
    const today = new Date()
    const day = (offset, h, m = 0) =>
      new Date(today.getFullYear(), today.getMonth(), today.getDate() + offset, h, m, 0, 0)
    const mk = async (title, opts = {}) => {
      const start = opts.start ?? day(0, 9)
      const end = opts.end ?? new Date(start.getTime() + 3600000)
      return window.api.upsertEvent({
        title,
        start: start.toISOString(),
        end: end.toISOString(),
        allDay: false,
        color: 'blue',
        categoryId: opts.categoryId,
        notes: opts.notes,
        location: opts.location,
        rrule: opts.rrule
      })
    }

    await mk('分类工作事件', { start: day(0, 9), categoryId: 'cat-work' })
    await mk('未分类事件', { start: day(0, 10) })
    await mk('跨天事件', { start: day(0, 23), end: day(1, 2), categoryId: 'cat-personal' })
    await mk('两天前事件', { start: day(-2, 9) })
    await mk('幽灵分类事件', { start: day(0, 11), categoryId: 'ghost-cat' })
    const recurring = await mk('每日重复事件', {
      start: day(-1, 8),
      end: day(-1, 9),
      rrule: 'FREQ=DAILY;COUNT=10'
    })

    await mk('季度目标', { start: day(0, 15) })
    await mk('季度目标复盘', { start: day(0, 14) })
    // 事件的 location 目前只能随订阅导入落盘，用导入构造一条带地点的本地数据
    const locatedStart = day(0, 13)
    await window.api.importEvents([
      {
        id: 'located-event',
        title: '外部对齐会',
        start: locatedStart.toISOString(),
        end: new Date(locatedStart.getTime() + 3600000).toISOString(),
        allDay: false,
        color: 'blue',
        location: '季度目标会议室',
        createdAt: locatedStart.toISOString(),
        updatedAt: locatedStart.toISOString(),
        rev: 1,
        deleted: false
      }
    ])
    await mk('随手记录', { start: day(0, 12), notes: '与季度目标相关' })

    await mk('今天筛选目标', { start: day(0, 16) })
    await mk('明日筛选目标', { start: day(1, 9) })
    const refresh = await mk('刷新目标', { start: day(0, 17) })

    // 隐藏「工作」分类：默认搜索不应返回它的事件
    await window.api.updateCategory('cat-work', { visible: false })
    await wait(400)

    const pad = (n) => String(n).padStart(2, '0')
    const dstr = (d) => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate())

    return JSON.stringify({
      recurringId: recurring.id,
      refreshId: refresh.id,
      today: dstr(today),
      tomorrow: dstr(day(1, 9)),
      twoDaysAgo: dstr(day(-2, 9))
    })
  })()`)

  const todayLabel = await evaluate(
    `(() => { const d = new Date(); return d.getMonth() + 1 + '/' + d.getDate() })()`
  )
  const todayCNDate = await evaluate(
    `(() => { const d = new Date(); return (d.getMonth() + 1) + ' 月 ' + d.getDate() + ' 日' })()`
  )

  console.log('\n--- 默认状态与分类显隐 ---')
  await openSearch()
  const initial = await json(`(() => JSON.stringify({
    presets: Array.from(document.querySelectorAll('.search-preset')).map(e => e.dataset.preset),
    activePreset: document.querySelector('.search-preset.active')?.dataset.preset ?? null,
    recent: document.querySelectorAll('.search-recent-item').length,
    hint: !!document.querySelector('.search-recent'),
    workChecked: document.querySelector('[data-category="cat-work"]')?.getAttribute('aria-checked') ?? null,
    workHidden: document.querySelector('[data-category="cat-work"]')?.classList.contains('is-hidden') ?? false,
    uncatChecked: document.querySelector('[data-category="__uncategorized__"]')?.getAttribute('aria-checked') ?? null
  }))()`)
  check('时间预设齐全', initial.presets, ['all', 'today', 'week', 'month', 'future', 'custom'])
  check('默认全部时间', initial.activePreset, 'all')
  check('无关键词无筛选时显示最近搜索区', initial.hint, true)
  check('最近搜索初始为空', initial.recent, 0)
  check('隐藏分类默认不勾选', initial.workChecked, 'false')
  check('隐藏分类有标记', initial.workHidden, true)
  check('未分类默认勾选', initial.uncatChecked, 'true')

  await click('[data-preset="today"]')
  let list = await titles()
  checkTrue('今天范围内包含今天事件', includesAll(list, ['未分类事件', '今天筛选目标']))
  checkTrue('跨天事件按与区间有交集计入今天', list.includes('跨天事件'))
  checkTrue('隐藏分类的事件默认不返回', !list.includes('分类工作事件'))
  checkTrue('今天范围排除两天前事件', !list.includes('两天前事件'))
  checkTrue('今天范围排除明天事件', !list.includes('明日筛选目标'))

  const workVisibility = await json(`(async () => {
    const d = await window.api.getData()
    return JSON.stringify(d.categories.find(c => c.id === 'cat-work')?.visible ?? null)
  })()`)
  check('默认搜索不改变日历分类显隐', workVisibility, false)

  await click('[data-category="cat-work"]')
  list = await titles()
  checkTrue('显式勾选隐藏分类后纳入结果', list.includes('分类工作事件'))
  const workVisibility2 = await json(`(async () => {
    const d = await window.api.getData()
    return JSON.stringify(d.categories.find(c => c.id === 'cat-work')?.visible ?? null)
  })()`)
  check('勾选隐藏分类仍不改变日历显隐', workVisibility2, false)

  // 只保留「未分类」：验证幽灵 categoryId 归入未分类
  await click('[data-category="cat-work"]')
  await click('[data-category="cat-personal"]')
  await click('[data-category="cat-family"]')
  list = await titles()
  checkTrue('只选未分类时幽灵分类事件可见', list.includes('幽灵分类事件'))
  checkTrue('只选未分类时未分类事件可见', list.includes('未分类事件'))
  checkTrue('只选未分类时分类事件被排除', !list.includes('跨天事件') && !list.includes('分类工作事件'))

  // 恢复跟随日历显隐
  await click('[data-category-reset]')
  check('可恢复跟随日历显隐', await evaluate(`document.querySelector('[data-category="cat-personal"]')?.getAttribute('aria-checked')`), 'true')

  console.log('\n--- 日期范围 ---')
  await click('[data-preset="future"]')
  list = await titles()
  checkTrue('未来范围包含明天事件', list.includes('明日筛选目标'))
  checkTrue('未来范围排除两天前事件', !list.includes('两天前事件'))

  await click('[data-preset="week"]')
  list = await titles()
  checkTrue('本周范围包含今天事件', list.includes('今天筛选目标'))
  await click('[data-preset="month"]')
  list = await titles()
  checkTrue('本月范围包含今天事件', list.includes('今天筛选目标'))

  await click('[data-preset="custom"]')
  await setDate('[aria-label="开始日期"]', seeded.tomorrow)
  await setDate('[aria-label="结束日期"]', seeded.tomorrow)
  list = await titles()
  checkTrue('自定义范围包含区间内事件', list.includes('明日筛选目标'))
  checkTrue('自定义范围排除区间外事件', !list.includes('今天筛选目标'))

  await setDate('[aria-label="开始日期"]', seeded.tomorrow)
  await setDate('[aria-label="结束日期"]', seeded.today)
  const swappedNote = await evaluate(`document.querySelector('.search-range-note')?.textContent ?? null`)
  list = await titles()
  check('起止颠倒时提示自动交换', swappedNote, '起止已自动交换')
  checkTrue('起止颠倒后仍按交换后的区间查询', list.includes('今天筛选目标') && list.includes('明日筛选目标'))

  await setDate('[aria-label="结束日期"]', '')
  const invalid = await json(`JSON.stringify({
    hint: Array.from(document.querySelectorAll('.search-hint')).map(e => e.textContent).join('|'),
    rows: document.querySelectorAll('.search-result').length
  })`)
  checkTrue('非法日期不查询并提示', invalid.hint.includes('日期范围无效') && invalid.rows === 0)

  console.log('\n--- 排序 ---')
  await click('[data-preset="all"]')
  await typeQuery('季度目标')
  const timeOrder = await titles()
  check('默认按开始时间升序', timeOrder, ['随手记录', '外部对齐会', '季度目标复盘', '季度目标'])
  await click('[data-sort="relevance"]')
  const relevanceOrder = await titles()
  check('相关度：标题完整 > 标题包含 > 地点 > 备注', relevanceOrder, [
    '季度目标',
    '季度目标复盘',
    '外部对齐会',
    '随手记录'
  ])
  await click('[data-sort="time"]')
  check('可切回时间升序', await titles(), timeOrder)

  console.log('\n--- 重复日程 ---')
  await click('[data-preset="today"]')
  await typeQuery('每日重复事件')
  const recurring = await json(`JSON.stringify({
    count: document.querySelectorAll('.search-result').length,
    badge: document.querySelector('.search-result .search-badge')?.textContent ?? null,
    recurring: document.querySelector('.search-result')?.dataset.recurring ?? null,
    when: document.querySelector('.search-result .search-when')?.textContent ?? null
  })`)
  check('重复日程区间内只返回一条（按主事件去重）', recurring.count, 1)
  check('保留重复标记', recurring.badge, '重复')
  check('结果标记为重复', recurring.recurring, '1')
  check('展示区间内首个实例时间', recurring.when, `${todayLabel} 08:00`)
  await click('[data-preset="month"]')
  check('本月范围仍按主事件去重为一条', await resultCount(), 1)
  const firstId = await evaluate(`document.querySelector('.search-result')?.dataset.eventId ?? null`)
  check('重复结果使用主事件 id', firstId, seeded.recurringId)

  console.log('\n--- 空关键词 + 筛选 / 100 条上限 ---')
  const bulk = await json(`(async () => {
    const today = new Date()
    const list = []
    for (let i = 0; i < 105; i++) {
      const start = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 18, 0, 0, 0)
      start.setMinutes(i)
      list.push({
        id: 'bulk-' + i,
        title: '批量事件 ' + i,
        start: start.toISOString(),
        end: new Date(start.getTime() + 60000).toISOString(),
        allDay: false,
        color: 'blue',
        createdAt: start.toISOString(),
        updatedAt: start.toISOString(),
        rev: 1,
        deleted: false
      })
    }
    const n = await window.api.importEvents(list)
    await new Promise(r => setTimeout(r, 400))
    return JSON.stringify({ n })
  })()`)
  check('批量事件写入', bulk.n, 105)
  await typeQuery('')
  await click('[data-preset="today"]')
  const limited = await json(`JSON.stringify({
    rows: document.querySelectorAll('.search-result').length,
    hint: document.querySelector('.search-limit')?.textContent ?? null,
    foot: document.querySelector('.search-foot')?.textContent ?? ''
  })`)
  check('空关键词 + 筛选列出结果并截断到 100 条', limited.rows, 100)
  check('超过 100 条给出提示', limited.hint, '仅显示前 100 条，请缩小范围')
  checkTrue('底部显示 100+ 条结果', limited.foot.includes('100+ 条结果'))

  console.log('\n--- 键盘操作 ---')
  await click('[data-preset="all"]')
  await typeQuery('季度目标')
  await pressOn('.search-input', { key: 'ArrowDown' })
  check(
    '↓ 选中下一条',
    await evaluate(`document.querySelector('.search-result.active')?.dataset.title ?? null`),
    '外部对齐会'
  )
  await pressOn('.search-input', { key: 'ArrowUp' })
  check(
    '↑ 选回上一条',
    await evaluate(`document.querySelector('.search-result.active')?.dataset.title ?? null`),
    '随手记录'
  )

  await pressOn('.search-input', { key: 'Enter', ctrlKey: true })
  const located = await json(`JSON.stringify({
    panel: !!document.querySelector('.search-box'),
    editor: !!document.querySelector('.modal'),
    view: document.querySelector('.toolbar-title')?.textContent ?? null
  })`)
  check('Ctrl+Enter 关闭搜索', located.panel, false)
  check('Ctrl+Enter 不打开编辑框', located.editor, false)
  checkTrue('Ctrl+Enter 定位到事件日期', String(located.view).includes(todayCNDate))

  await openSearch()
  check('重开后保留关键词', await evaluate(`document.querySelector('.search-input')?.value ?? null`), '季度目标')
  check('重开后保留时间范围', await activePreset(), 'all')

  await typeQuery('')
  await evaluate(`document.querySelector('[data-preset="all"]')?.focus(); 'ok'`)
  await pressOn('[data-preset="all"]', { key: 'ArrowRight' })
  check('→ 切到下一个时间预设', await activePreset(), 'today')
  await pressOn('[data-preset="today"]', { key: 'ArrowRight' })
  check('→ 继续切到本周', await activePreset(), 'week')
  await pressOn('[data-preset="week"]', { key: 'ArrowLeft' })
  check('← 切回上一个时间预设', await activePreset(), 'today')

  await click('[data-preset="all"]')
  await evaluate(`document.querySelector('.search-input')?.focus(); 'ok'`)
  await send('Input.dispatchKeyEvent', {
    type: 'rawKeyDown',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9
  })
  await send('Input.dispatchKeyEvent', {
    type: 'keyUp',
    key: 'Tab',
    code: 'Tab',
    windowsVirtualKeyCode: 9,
    nativeVirtualKeyCode: 9
  })
  await sleep(180)
  check(
    'Tab 从输入框进入筛选区',
    await evaluate(`document.activeElement?.getAttribute('data-preset') ?? null`),
    'all'
  )

  console.log('\n--- 编辑后实时刷新 ---')
  await typeQuery('刷新目标')
  check('编辑前能搜到事件', await resultCount(), 1)
  await evaluate(`(async () => {
    const data = await window.api.getData()
    const ev = data.events.find(e => e.id === ${JSON.stringify(seeded.refreshId)})
    await window.api.upsertEvent({ id: ev.id, title: '已改名事件', start: ev.start, end: ev.end })
    await new Promise(r => setTimeout(r, 450))
    return 'ok'
  })()`)
  check('编辑后搜索结果实时刷新', await resultCount(), 0)
  check(
    '不再命中的关键词给出空结果提示',
    await evaluate(`Array.from(document.querySelectorAll('.search-hint')).map(e => e.textContent).join('')`),
    '没有找到匹配「刷新目标」的日程。'
  )

  console.log('\n--- 最近搜索 ---')
  // 清空历史并重开面板，让组件重新从 localStorage 读取
  await evaluate(`localStorage.removeItem(${JSON.stringify(STORAGE_KEY)}); 'ok'`)
  await closeSearch()
  await openSearch()
  await typeQuery('')
  await click('[data-preset="all"]')
  await click('[data-category-reset]')
  check('清空后最近搜索为空', await evaluate(`document.querySelectorAll('.search-recent-item').length`), 0)

  const runAndSave = async (text, preset) => {
    await typeQuery(text)
    await click(`[data-preset="${preset}"]`)
    await pressOn('.search-input', { key: 'Enter' })
    await evaluate(`(async () => {
      document.querySelector('.modal')?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      await new Promise(r => setTimeout(r, 180))
      return 'ok'
    })()`)
    await openSearch()
  }

  await runAndSave('季度目标', 'today')
  await runAndSave('每日重复事件', 'today')
  await runAndSave('季度目标', 'today')

  await typeQuery('')
  await click('[data-preset="all"]')
  await click('[data-category-reset]')
  check('最近搜索去重并命中上移', await recentQueries(), ['季度目标', '每日重复事件'])
  const stored = await json(`JSON.stringify(JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '[]').length)`)
  check('最近搜索落盘', stored, 2)

  await click('.search-recent-item')
  check('点击最近搜索复原关键词', await evaluate(`document.querySelector('.search-input')?.value ?? null`), '季度目标')
  check('点击最近搜索复原时间范围', await activePreset(), 'today')
  checkTrue('点击最近搜索后立即有结果', (await resultCount()) > 0)

  await typeQuery('')
  await click('[data-preset="all"]')
  await click('[data-category-reset]')
  await evaluate(`document.querySelectorAll('.search-recent-item')[1]?.querySelector('.search-recent-delete')?.click(); 'ok'`)
  await sleep(220)
  check('单条删除最近搜索', await recentQueries(), ['季度目标'])
  const storedAfterDelete = await json(
    `JSON.stringify(JSON.parse(localStorage.getItem(${JSON.stringify(STORAGE_KEY)}) || '[]').length)`
  )
  check('单条删除同步落盘', storedAfterDelete, 1)

  await click('.search-recent-clear')
  check('一键清空最近搜索', await recentQueries(), [])
  check(
    '清空后 localStorage 同步',
    await evaluate(`localStorage.getItem(${JSON.stringify(STORAGE_KEY)})`),
    null
  )

  console.log('\n--- 关闭重开保留筛选 ---')
  await typeQuery('季度目标')
  await click('[data-preset="today"]')
  await click('[data-category="cat-personal"]')
  check(
    '手动取消一个分类',
    await evaluate(`document.querySelector('[data-category="cat-personal"]')?.getAttribute('aria-checked')`),
    'false'
  )
  await closeSearch()
  await openSearch()
  check('重开后保留关键词', await evaluate(`document.querySelector('.search-input')?.value ?? null`), '季度目标')
  check('重开后保留时间预设', await activePreset(), 'today')
  check(
    '重开后保留分类筛选',
    await evaluate(`document.querySelector('[data-category="cat-personal"]')?.getAttribute('aria-checked')`),
    'false'
  )

  // 退出时应用可能先销毁窗口，CDP 不会回包，不能 await
  evaluate('window.api.quit()').catch(() => {})
  await sleep(500)
} catch (err) {
  console.error('✗ 测试失败：', err.message)
  failures++
} finally {
  child.kill()
}

console.log(failures === 0 ? '\n搜索增强测试全部通过' : `\n${failures} 项失败`)
process.exit(failures === 0 ? 0 : 1)
