import { app, BrowserWindow, Notification, screen } from 'electron'
import { join } from 'path'
import { RRule } from 'rrule'
import type { CalendarEvent, ReminderCardPayload, SnoozeEntry } from '../shared/types'
import type { Store } from './store'
import {
  MAX_SNOOZE_COUNT,
  SNOOZE_OPTIONS,
  applySnooze,
  canSnooze,
  dismissSnooze,
  dueSnooze,
  enqueueSnooze,
  makeSnoozeEntry,
  pruneExpiredSnooze,
  snoozeKey
} from './snooze'

/**
 * 事件提醒：系统通知 + 应用内稍后提醒卡。
 *
 * 四个设计要点：
 * 1. **轮询而不是为每个事件建定时器**：事件会被编辑/删除/同步覆盖，
 *    定时器要跟着增删改，容易漏。30 秒扫一次未来 12 小时，代价可以忽略。
 * 2. **去重落盘**：key 是 `eventId@startISO`，存进 reminderLog。
 *    否则每次重启应用都会把已经提醒过的事件再弹一遍。
 * 3. **重复事件在扫描窗口内展开**：主进程拿不到渲染进程展开的虚拟实例，
 *    这里用 rrule 只算未来 12 小时内的实例，成本很低。
 * 4. **提醒卡串行展示**：队列里同一时刻可能有多条，一次只弹一张，
 *    用户处理完（延后 / 关闭）再弹下一条。队列本身持久化在 snoozeQueue。
 */

const TICK_MS = 30_000
/** 提前扫描的窗口：12 小时足够覆盖「提前 60 分钟」这类设置 */
const HORIZON_MS = 12 * 60 * 60 * 1000
/** 事件已经开始超过这个时间就不再补弹（避免开机时被历史事件轰炸） */
const GRACE_MS = 60_000

/** 提醒卡尺寸与右下角留白 */
const CARD_W = 372
const CARD_H = 198
const CARD_MARGIN = 24

let timer: NodeJS.Timeout | null = null
let stopped = true
let cardWindow: BrowserWindow | null = null
let reminderStore: Store | null = null

interface ActiveReminder {
  entry: SnoozeEntry
  event: CalendarEvent
  start: Date
  payload: ReminderCardPayload
}

/** 当前正在展示的一条；非空时不会再弹下一条 */
let active: ActiveReminder | null = null

export interface ReminderOptions {
  /** 点击通知时回调，用来打开对应事件 */
  onOpenEvent: (id: string) => void
}

/** 算出事件在 [from, to] 内的所有开始时刻；非重复事件只有一个 */
function occurrenceStarts(e: CalendarEvent, from: Date, to: Date): Date[] {
  const base = new Date(e.start)
  if (Number.isNaN(base.getTime())) return []
  if (!e.rrule) return [base]

  try {
    const until = e.rruleUntil ? new Date(e.rruleUntil) : undefined
    const parsed = RRule.parseString(e.rrule)
    const rule = new RRule({
      ...parsed,
      dtstart: base,
      // 显式设置的截止日优先于规则里自带的 UNTIL
      until: until && !Number.isNaN(until.getTime()) ? until : parsed.until
    })
    return rule.between(from, to, true)
  } catch (err) {
    console.warn('[reminder] 重复规则解析失败，按单次事件处理：', e.rrule, err)
    return [base]
  }
}

function fmtClock(d: Date): string {
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

function showNotification(
  e: CalendarEvent,
  start: Date,
  leadMinutes: number,
  opts: ReminderOptions
): void {
  const when =
    leadMinutes > 0 ? `${fmtClock(start)} 开始 · 还有 ${leadMinutes} 分钟` : `${fmtClock(start)} 开始`
  const body = e.notes?.trim() ? `${when}\n${e.notes.trim().slice(0, 90)}` : when

  const n = new Notification({
    title: e.title || '未命名事件',
    body,
    silent: false
  })
  n.on('click', () => opts.onOpenEvent(e.id))
  n.show()
}

/* ------------------------------------------------------------ 提醒卡窗口 */

function positionCard(win: BrowserWindow): void {
  const { workArea } = screen.getPrimaryDisplay()
  win.setBounds({
    x: workArea.x + workArea.width - CARD_W - CARD_MARGIN,
    y: workArea.y + workArea.height - CARD_H - CARD_MARGIN,
    width: CARD_W,
    height: CARD_H
  })
}

function loadCardPage(win: BrowserWindow): void {
  const devUrl = process.env['ELECTRON_RENDERER_URL']
  if (!app.isPackaged && devUrl) {
    win.loadURL(`${devUrl}/reminder.html`)
  } else {
    win.loadFile(join(__dirname, '../renderer/reminder.html'))
  }
}

function ensureCardWindow(): BrowserWindow {
  if (cardWindow && !cardWindow.isDestroyed()) return cardWindow

  const win = new BrowserWindow({
    width: CARD_W,
    height: CARD_H,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    resizable: false,
    movable: false,
    minimizable: false,
    maximizable: false,
    fullscreenable: false,
    skipTaskbar: true,
    alwaysOnTop: true,
    hasShadow: false,
    // 用 showInactive 展示，不抢用户当前输入焦点
    show: false,
    title: '鲨鱼日程提醒',
    webPreferences: {
      preload: join(__dirname, '../preload/index.js'),
      sandbox: false,
      contextIsolation: true,
      nodeIntegration: false
    }
  })

  win.setAlwaysOnTop(true, 'floating')
  win.setMenuBarVisibility(false)

  win.on('closed', () => {
    cardWindow = null
    // 用户用 Alt+F4 之类的方式关掉卡片，等同于关闭当前提醒
    if (active && reminderStore && !stopped) {
      active = null
      pumpSnoozeQueue(reminderStore)
    } else {
      active = null
    }
  })

  loadCardPage(win)
  cardWindow = win
  return win
}

function sendToCard(channel: string, ...args: unknown[]): void {
  if (!cardWindow || cardWindow.isDestroyed()) return
  cardWindow.webContents.send(channel, ...args)
}

function buildPayload(entry: SnoozeEntry, event: CalendarEvent, start: Date): ReminderCardPayload {
  return {
    key: entry.key,
    title: event.title || '未命名事件',
    notes: event.notes?.trim() || undefined,
    start: start.toISOString(),
    snoozeCount: entry.snoozeCount,
    maxSnoozeCount: MAX_SNOOZE_COUNT,
    options: [...SNOOZE_OPTIONS]
  }
}

function showCard(store: Store, entry: SnoozeEntry, event: CalendarEvent, start: Date): void {
  const payload = buildPayload(entry, event, start)
  active = { entry, event, start, payload }
  reminderStore = store

  const win = ensureCardWindow()
  const reveal = (): void => {
    if (win.isDestroyed()) return
    positionCard(win)
    sendToCard('reminder:show', payload)
    win.showInactive()
  }

  // 首次创建时等页面加载完再显示，避免闪一下空白卡片
  if (win.webContents.isLoading()) win.webContents.once('did-finish-load', reveal)
  else reveal()
}

function hideCard(): void {
  active = null
  sendToCard('reminder:hide')
  if (cardWindow && !cardWindow.isDestroyed()) cardWindow.hide()
}

/** 提醒卡当前要展示的数据；渲染进程挂载时主动拉一次，避免和 show 事件抢时序 */
export function getActiveReminder(): ReminderCardPayload | null {
  return active?.payload ?? null
}

/* -------------------------------------------------------------- 队列调度 */

/**
 * 检查延后实例是否还在。
 * - 非重复事件：开始时刻必须和入队时一致，改期视为丢弃；
 * - 重复事件：本次实例必须仍能被 rrule 算出来，删系列或改规则视为丢弃；
 * - 全天事件 / 已删除事件：丢弃。
 * 任何异常都返回 null 静默处理，不向用户报错。
 */
function resolveSnoozeTarget(
  store: Store,
  entry: SnoozeEntry
): { event: CalendarEvent; start: Date } | null {
  const event = store.data.events.find((e) => e.id === entry.eventId && !e.deleted)
  if (!event || event.allDay) return null

  const start = new Date(entry.instanceStart)
  if (Number.isNaN(start.getTime())) return null

  if (!event.rrule) {
    const base = new Date(event.start)
    if (Number.isNaN(base.getTime()) || base.getTime() !== start.getTime()) return null
    return { event, start }
  }

  const hits = occurrenceStarts(
    event,
    new Date(start.getTime() - 1000),
    new Date(start.getTime() + 1000)
  )
  if (!hits.some((d) => d.getTime() === start.getTime())) return null
  return { event, start }
}

/**
 * 串行展示：没有正在展示的卡片时，取最早到点的一条。
 * 过期条目、事件已删除/改期的条目会先被清理，然后尝试下一条。
 */
function pumpSnoozeQueue(store: Store): void {
  if (active || stopped) return

  // 先清过期项（即使提醒开关关掉了，也不让队列无限堆积）
  const now = Date.now()
  const pruned = pruneExpiredSnooze(store.snoozeQueue, now)
  if (pruned.length !== store.snoozeQueue.length) store.setSnoozeQueue(pruned)

  if (!store.settings.reminderEnabled || !store.settings.snoozeEnabled) return

  for (;;) {
    if (active) return
    const entry = dueSnooze(store.snoozeQueue, Date.now())
    if (!entry) {
      hideCard()
      return
    }

    const target = resolveSnoozeTarget(store, entry)
    if (!target) {
      // 实例已消失：静默丢弃，继续看下一条
      store.setSnoozeQueue(dismissSnooze(store.snoozeQueue, entry.key))
      continue
    }

    // 从持久化队列移到内存里的 active，处理完再决定重新入队还是彻底关闭
    store.setSnoozeQueue(dismissSnooze(store.snoozeQueue, entry.key))
    showCard(store, entry, target.event, target.start)
    return
  }
}

/** 用户点「5 / 15 / 60 分钟」 */
export function snoozeReminder(key: string, minutes: number): void {
  const store = reminderStore
  if (!store || !active || active.entry.key !== key) return
  if (!canSnooze(active.entry)) return

  const next = applySnooze([active.entry], key, minutes, Date.now())[0]
  if (!next || next.snoozeCount === active.entry.snoozeCount) return

  store.setSnoozeQueue(enqueueSnooze(store.snoozeQueue, next))
  hideCard()
  // 处理完当前这条，立刻看下一条（可能是同一时刻触发的另一个事件）
  pumpSnoozeQueue(store)
}

/** 用户点关闭 */
export function dismissReminder(key: string): void {
  const store = reminderStore
  if (!store || !active || active.entry.key !== key) return
  hideCard()
  pumpSnoozeQueue(store)
}

/** 点击系统通知打开事件时，关掉对应的提醒卡 */
export function closeReminderForEvent(eventId: string): void {
  if (!active) return
  if (active.event.id !== eventId) return
  dismissReminder(active.entry.key)
}

/** 设置页开关变化：关掉时立即收起卡片 */
export function handleSnoozeEnabledChange(enabled: boolean): void {
  if (!enabled && active) {
    dismissReminder(active.entry.key)
    return
  }
  if (enabled && reminderStore) pumpSnoozeQueue(reminderStore)
}

/* -------------------------------------------------------------- 定时扫描 */

export function checkReminders(store: Store, opts: ReminderOptions): void {
  reminderStore = store
  const s = store.settings
  if (!s.reminderEnabled) {
    // 提醒总开关关闭时不再扫描，但仍需要清理过期的延后项
    pumpSnoozeQueue(store)
    return
  }

  const leadMinutes = Math.max(0, Number(s.reminderLeadMinutes) || 0)
  const leadMs = leadMinutes * 60_000
  const notifySupported = Notification.isSupported()

  const now = Date.now()
  const from = new Date(now - GRACE_MS)
  const to = new Date(now + HORIZON_MS)

  for (const e of store.data.events) {
    if (e.deleted) continue
    // 全天事件没有具体时刻，提醒它「今天有这件事」价值不大，先不打扰
    if (e.allDay) continue

    for (const start of occurrenceStarts(e, from, to)) {
      const startMs = start.getTime()
      if (startMs > now + HORIZON_MS) continue
      // 还没到提醒时间
      if (now < startMs - leadMs) continue
      // 已经开始了很久，不补弹
      if (startMs < now - GRACE_MS) continue

      const key = snoozeKey(e.id, start.toISOString())
      if (store.wasReminded(key)) continue

      // 系统通知保持原有行为；即使系统不支持通知，提醒卡也照常工作
      if (notifySupported) showNotification(e, start, leadMinutes, opts)

      if (s.snoozeEnabled) {
        store.setSnoozeQueue(
          enqueueSnooze(store.snoozeQueue, makeSnoozeEntry(e.id, start.toISOString(), now))
        )
      }
      store.markReminded(key)
    }
  }

  pumpSnoozeQueue(store)
}

export function startReminders(store: Store, opts: ReminderOptions): void {
  stopReminders()
  stopped = false
  reminderStore = store

  timer = setInterval(() => checkReminders(store, opts), TICK_MS)
  timer.unref?.()

  // 启动后稍等一下再扫，别和窗口初始化抢资源
  const kickoff = setTimeout(() => checkReminders(store, opts), 3000)
  kickoff.unref?.()
}

export function stopReminders(): void {
  stopped = true
  if (timer) {
    clearInterval(timer)
    timer = null
  }
  active = null
  if (cardWindow && !cardWindow.isDestroyed()) cardWindow.destroy()
  cardWindow = null
}

/** 设置页「发送测试通知」用，不写去重记录 */
export function showTestNotification(): boolean {
  if (!Notification.isSupported()) return false
  const n = new Notification({
    title: '鲨鱼日程 · 通知测试',
    body: '看到这条说明系统通知正常。事件开始前会按你的设置提醒。'
  })
  n.show()
  return true
}
