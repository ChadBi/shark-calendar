/**
 * 多日历分类与显隐断言。
 *
 * 覆盖：
 * - v4 → v5 迁移：补齐默认分类（工作/个人/家庭），老事件保留且不强行归类
 * - 新增 / 改名 / 改色 / 删除分类；事件分类归属
 * - 隐藏分类后月视图不再显示其事件，未分类事件不受影响
 * - 显隐状态落盘，重启后仍然生效
 * - 删除分类后事件退回「未分类」，不丢数据
 *
 * 用法：node scripts/test-categories.mjs
 */
import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const ROOT = process.cwd()
const ELECTRON = join(ROOT, 'node_modules', 'electron', 'dist', 'electron.exe')
const USERDATA = join(ROOT, 'smoke', `categories-${Date.now()}`)
const CDP_PORT = 9411

const SCHEMA_VERSION = Number(
  readFileSync(join(ROOT, 'src', 'shared', 'defaults.ts'), 'utf-8').match(
    /export const SCHEMA_VERSION\s*=\s*(\d+)/
  )?.[1]
)
if (!Number.isInteger(SCHEMA_VERSION)) {
  throw new Error('无法从 src/shared/defaults.ts 读取 SCHEMA_VERSION')
}

rmSync(USERDATA, { recursive: true, force: true })
mkdirSync(USERDATA, { recursive: true })

const OLD_EVENT = {
  id: 'old-1',
  title: '迁移前的日程',
  start: '2026-10-18T02:00:00.000Z',
  end: '2026-10-18T03:00:00.000Z',
  allDay: false,
  color: 'blue',
  createdAt: '2026-10-01T00:00:00.000Z',
  updatedAt: '2026-10-01T00:00:00.000Z',
  rev: 1,
  deleted: false
}

// 模拟 v4 数据：已有事件、待办和设置，但完全没有 categories 字段
writeFileSync(
  join(USERDATA, 'daily-list.json'),
  JSON.stringify(
    {
      schemaVersion: 4,
      deviceId: 'legacy-device',
      events: [OLD_EVENT],
      sources: [],
      todos: [],
      settings: {
        closeToTray: true,
        minimizeToTray: false,
        launchAtLogin: false,
        weekStartsOn: 1,
        defaultView: 'month',
        widgetOpacity: 0.92,
        widgetAlwaysOnTop: false,
        widgetDesktopLayer: false,
        widgetBounds: null,
        showWidgetOnStart: false,
        hour24: true,
        reminderEnabled: true,
        reminderLeadMinutes: 10,
        onboarded: true,
        syncEnabled: false,
        syncEndpoint: '',
        syncLastSeq: 0
      }
    },
    null,
    2
  )
)
console.log('✓ 已构造 v4 数据（1 条老事件，无 categories）')

const env = { ...process.env }
delete env.ELECTRON_RUN_AS_NODE
env.DAILY_LIST_DISABLE_GPU = '1'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function runOnce(label, expression) {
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
  if (!target) {
    child.kill()
    throw new Error(`${label}: 页面未就绪`)
  }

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

  await sleep(1500)
  const out = await evaluate(expression)

  // 退出时应用可能先销毁窗口，CDP 不会回包，不能 await
  evaluate('window.api.quit()').catch(() => {})
  await sleep(500)
  child.kill()
  await sleep(400)
  return JSON.parse(out)
}

let failures = 0
const check = (name, actual, expected) => {
  const ok = JSON.stringify(actual) === JSON.stringify(expected)
  console.log(
    `${ok ? '✓' : '✗'} ${name}${ok ? '' : `  实际=${JSON.stringify(actual)} 期望=${JSON.stringify(expected)}`}`
  )
  if (!ok) failures++
}

try {
  console.log('\n--- 第一次启动：v4 → v5 迁移 + 分类显隐 ---')
  const first = await runOnce(
    'first',
    `(async () => {
      const chips = () => Array.from(document.querySelectorAll('.month-cell .chip .chip-text')).map(e => e.textContent)
      const wait = (ms) => new Promise(r => setTimeout(r, ms))

      const before = await window.api.getData()

      const cat = await window.api.addCategory({ name: '健身', color: 'amber' })
      const today = new Date()
      const s1 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 10, 0, 0, 0)
      const s2 = new Date(today.getFullYear(), today.getMonth(), today.getDate(), 11, 0, 0, 0)
      const categorized = await window.api.upsertEvent({
        title: '分类内会议', start: s1.toISOString(), end: new Date(s1.getTime() + 3600000).toISOString(),
        allDay: false, color: 'blue', categoryId: cat.id
      })
      await window.api.upsertEvent({
        title: '未分类会议', start: s2.toISOString(), end: new Date(s2.getTime() + 3600000).toISOString(),
        allDay: false, color: 'blue'
      })
      await wait(350)
      const afterAddChips = chips()

      await window.api.updateCategory(cat.id, { visible: false })
      await wait(350)
      const afterHideChips = chips()
      const afterHide = await window.api.getData()
      const hiddenCat = afterHide.categories.find(c => c.id === cat.id)

      return JSON.stringify({
        schemaVersion: before.schemaVersion,
        migratedFrom: before.migratedFrom ?? null,
        categoryNames: before.categories.map(c => c.name),
        allVisible: before.categories.every(c => c.visible),
        oldTitle: before.events[0]?.title ?? null,
        oldCategory: before.events[0]?.categoryId ?? null,
        addedColor: (afterHide.categories.find(c => c.name === '健身') || {}).color ?? null,
        addedOrder: cat.order,
        categorizedId: categorized.id,
        afterAdd: {
          hasCategorized: afterAddChips.includes('分类内会议'),
          hasPlain: afterAddChips.includes('未分类会议'),
          count: afterAddChips.length
        },
        afterHide: {
          hasCategorized: afterHideChips.includes('分类内会议'),
          hasPlain: afterHideChips.includes('未分类会议'),
          count: afterHideChips.length
        },
        hiddenVisible: hiddenCat?.visible ?? null,
        eventCount: afterHide.events.length
      })
    })()`
  )

  check('schemaVersion 升到当前版本', first.schemaVersion, SCHEMA_VERSION)
  check('迁移标记为 4', first.migratedFrom, 4)
  check('补齐默认分类', first.categoryNames, ['工作', '个人', '家庭'])
  check('默认分类全部可见', first.allVisible, true)
  check('老事件未丢失', first.oldTitle, '迁移前的日程')
  check('老事件不强行归类', first.oldCategory, null)
  check('新增分类颜色', first.addedColor, 'amber')
  check('新增分类排到末尾', first.addedOrder, 3)
  check('归类事件与未分类事件同时显示', first.afterAdd, {
    hasCategorized: true,
    hasPlain: true,
    count: 2
  })
  check('隐藏分类后其事件从月视图消失', first.afterHide, {
    hasCategorized: false,
    hasPlain: true,
    count: 1
  })
  check('隐藏状态写入数据', first.hiddenVisible, false)
  check('隐藏分类不删除事件', first.eventCount, 3)

  const disk = JSON.parse(readFileSync(join(USERDATA, 'daily-list.json'), 'utf-8'))
  check('磁盘上 schemaVersion 已更新', disk.schemaVersion, SCHEMA_VERSION)
  check(
    '磁盘上保留隐藏状态',
    disk.categories.find((c) => c.name === '健身')?.visible,
    false
  )
  check(
    '磁盘上事件保留分类归属',
    disk.events.find((e) => e.id === first.categorizedId)?.categoryId,
    disk.categories.find((c) => c.name === '健身')?.id
  )

  console.log('\n--- 第二次启动：显隐持久化 + 改名 / 删分类 ---')
  const second = await runOnce(
    'second',
    `(async () => {
      const chips = () => Array.from(document.querySelectorAll('.month-cell .chip .chip-text')).map(e => e.textContent)
      const wait = (ms) => new Promise(r => setTimeout(r, ms))

      const before = await window.api.getData()
      const beforeChips = chips()
      const fit = before.categories.find(c => c.name === '健身')

      await window.api.updateCategory(fit.id, { visible: true })
      await wait(350)
      const shownChips = chips()

      await window.api.updateCategory(fit.id, { name: '健身训练', color: 'rose' })
      const renamed = await window.api.getData()
      const renamedCat = renamed.categories.find(c => c.id === fit.id)

      await window.api.deleteCategory(fit.id)
      await wait(350)
      const afterDelete = await window.api.getData()
      const afterDeleteChips = chips()
      const event = afterDelete.events.find(e => e.title === '分类内会议')

      return JSON.stringify({
        schemaVersion: before.schemaVersion,
        migratedFrom: before.migratedFrom ?? null,
        categoryCount: before.categories.length,
        persistedVisible: fit?.visible ?? null,
        beforeHide: {
          hasCategorized: beforeChips.includes('分类内会议'),
          hasPlain: beforeChips.includes('未分类会议'),
          count: beforeChips.length
        },
        afterShow: {
          hasCategorized: shownChips.includes('分类内会议'),
          hasPlain: shownChips.includes('未分类会议'),
          count: shownChips.length
        },
        renamed: renamedCat ? { name: renamedCat.name, color: renamedCat.color } : null,
        afterDeleteCategoryCount: afterDelete.categories.length,
        afterDeleteEventCategory: event?.categoryId ?? null,
        afterDeleteEventCount: afterDelete.events.length,
        afterDeleteChips: {
          hasCategorized: afterDeleteChips.includes('分类内会议'),
          hasPlain: afterDeleteChips.includes('未分类会议'),
          count: afterDeleteChips.length
        }
      })
    })()`
  )

  check('二次启动不再迁移', second.migratedFrom, null)
  check('分类列表完整（3 默认 + 1 新增）', second.categoryCount, 4)
  check('重启后隐藏状态保持', second.persistedVisible, false)
  check('重启后隐藏分类的事件仍不显示', second.beforeHide, {
    hasCategorized: false,
    hasPlain: true,
    count: 1
  })
  check('重新显示后事件回来', second.afterShow, {
    hasCategorized: true,
    hasPlain: true,
    count: 2
  })
  check('分类可改名与改色', second.renamed, { name: '健身训练', color: 'rose' })
  check('删除分类后只剩默认分类', second.afterDeleteCategoryCount, 3)
  check('删除分类不删事件', second.afterDeleteEventCount, 3)
  check('删除分类后事件退回未分类', second.afterDeleteEventCategory, null)
  check('退回未分类后事件仍显示', second.afterDeleteChips, {
    hasCategorized: true,
    hasPlain: true,
    count: 2
  })
} catch (err) {
  console.error('✗ 测试失败：', err.message)
  failures++
}

console.log(failures === 0 ? '\n多日历分类测试全部通过' : `\n${failures} 项失败`)
process.exit(failures === 0 ? 0 : 1)
