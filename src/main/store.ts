import { app } from 'electron'
import { join } from 'path'
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync, copyFileSync } from 'fs'
import type {
  AppData,
  CalendarCategory,
  CalendarEvent,
  CalendarSource,
  Settings,
  SnoozeEntry,
  Todo
} from '../shared/types'
import { DEFAULT_SETTINGS, SCHEMA_VERSION, colorOf, defaultCategories } from '../shared/defaults'
import { MAX_SNOOZE_COUNT } from './snooze'

export { DEFAULT_SETTINGS, SCHEMA_VERSION }

function emptyData(): AppData {
  return {
    schemaVersion: SCHEMA_VERSION,
    deviceId: crypto.randomUUID(),
    events: [],
    sources: [],
    categories: defaultCategories(),
    todos: [],
    reminderLog: [],
    snoozeQueue: [],
    settings: { ...DEFAULT_SETTINGS }
  }
}

/** 容错读取分类：字段缺失时补默认值，非法项直接丢弃 */
function normalizeCategories(input: unknown): CalendarCategory[] {
  if (!Array.isArray(input)) return []
  const out: CalendarCategory[] = []
  input.forEach((raw, i) => {
    if (!raw || typeof raw !== 'object') return
    const c = raw as Partial<CalendarCategory>
    if (!c.id || !c.name) return
    out.push({
      id: c.id,
      name: String(c.name),
      color: colorOf(String(c.color)).key as CalendarCategory['color'],
      visible: c.visible !== false,
      order: Number.isFinite(c.order) ? Number(c.order) : i
    })
  })
  return out.sort((a, b) => a.order - b.order)
}

/** 容错读取稍后提醒队列：字段不完整或时间非法的条目直接丢弃，同 key 以靠后的为准 */
function normalizeSnoozeQueue(input: unknown): SnoozeEntry[] {
  if (!Array.isArray(input)) return []
  const seen = new Set<string>()
  const out: SnoozeEntry[] = []
  for (const raw of input) {
    if (!raw || typeof raw !== 'object') continue
    const q = raw as Partial<SnoozeEntry>
    if (!q.key || !q.eventId || !q.instanceStart || !q.triggerAt) continue
    if (Number.isNaN(new Date(q.instanceStart).getTime())) continue
    if (Number.isNaN(new Date(q.triggerAt).getTime())) continue
    if (seen.has(q.key)) continue
    seen.add(q.key)
    out.push({
      key: String(q.key),
      eventId: String(q.eventId),
      instanceStart: String(q.instanceStart),
      triggerAt: String(q.triggerAt),
      snoozeCount: Math.min(MAX_SNOOZE_COUNT, Math.max(0, Math.floor(Number(q.snoozeCount) || 0)))
    })
  }
  return out.sort((a, b) => new Date(a.triggerAt).getTime() - new Date(b.triggerAt).getTime())
}

/**
 * 单文件 JSON 存储。
 *
 * 为什么不是 SQLite：better-sqlite3 是原生模块，在 Electron 下需要 electron-rebuild，
 * 会显著提高"装完就能跑"的门槛。个人日程的数据量（几千条）用 JSON 全量读写完全够用，
 * 而原子写（tmp + rename）已经能防住崩溃导致的半截文件。
 *
 * 但数据结构按多设备同步设计：id / rev / updatedAt / deleted 四个字段现在就存在，
 * 未来接云同步不需要做数据迁移。
 */
export class Store {
  private filePath: string
  private saveTimer: NodeJS.Timeout | null = null
  /** 本次启动是否从旧版本迁移而来，用于给用户一次性提示 */
  migratedFrom: number | null = null
  data: AppData

  constructor() {
    const dir = app.getPath('userData')
    if (!existsSync(dir)) mkdirSync(dir, { recursive: true })
    this.filePath = join(dir, 'daily-list.json')
    this.data = this.load()
    if (this.migratedFrom !== null) this.saveNow()
  }

  private load(): AppData {
    if (!existsSync(this.filePath)) return emptyData()
    try {
      const raw = readFileSync(this.filePath, 'utf-8')
      const parsed = JSON.parse(raw) as Partial<AppData>
      const version = parsed.schemaVersion ?? 1
      let settings: Settings = { ...DEFAULT_SETTINGS, ...(parsed.settings ?? {}) }
      let categories = normalizeCategories(parsed.categories)

      if (version < 2) {
        // v2 迁移：悬浮窗从「始终置顶」改为「与普通窗口同级」。
        // 关键点：老配置里已经持久化了 widgetAlwaysOnTop: true，
        // 仅修改默认值对老用户完全无效，必须在这里显式改写。
        settings = { ...settings, widgetAlwaysOnTop: false }
        this.migratedFrom = version
      }

      if (version < 3) {
        // v3 只新增字段（待办、重复规则、提醒设置），不改动已有数据。
        // settings 已经在上面用默认值兜底，这里只需要保证 todos 是数组。
        this.migratedFrom = this.migratedFrom ?? version
      }

      if (version < 4) {
        // v4：首次引导只对新装用户有意义。老用户已经会用，直接标记已看过，
        // 否则升级上来突然弹一个「欢迎使用」会莫名其妙。
        settings = { ...settings, onboarded: true }
        this.migratedFrom = this.migratedFrom ?? version
      }

      if (version < 5) {
        // v5：新增多日历分类。老事件保持未分类（不强行塞进「工作」），
        // 只补默认分组，全部默认可见，保证升级后日历内容一点不少。
        categories = defaultCategories()
        this.migratedFrom = this.migratedFrom ?? version
      }

      if (version < 6) {
        // v6：新增稍后提醒。队列本身只存本机，老数据补空数组即可；
        // settings.snoozeEnabled 已由 DEFAULT_SETTINGS 兜底为 true。
        // 这里标记迁移是为了让构造函数立即落盘（schemaVersion 升到 6）；
        // 渲染层只对 v1 显示迁移提示，所以 v6 对用户是无感的。
        this.migratedFrom = this.migratedFrom ?? version
      }

      return {
        // 数据来自更新版本时不要把版本号降下来，否则未来 v3 的数据
        // 被旧版程序打开会被误标成 v2，回滚时又触发一次迁移
        schemaVersion: version > SCHEMA_VERSION ? version : SCHEMA_VERSION,
        deviceId: parsed.deviceId ?? crypto.randomUUID(),
        events: Array.isArray(parsed.events) ? parsed.events : [],
        sources: Array.isArray(parsed.sources) ? parsed.sources : [],
        categories,
        todos: Array.isArray(parsed.todos) ? parsed.todos : [],
        reminderLog: Array.isArray(parsed.reminderLog) ? parsed.reminderLog : [],
        snoozeQueue: normalizeSnoozeQueue(parsed.snoozeQueue),
        settings
      }
    } catch (err) {
      // 文件损坏时先留档再重置，避免用户数据被静默清空
      try {
        copyFileSync(this.filePath, `${this.filePath}.corrupt-${Date.now()}.bak`)
      } catch {
        /* ignore */
      }
      console.error('[store] 数据文件解析失败，已备份并重置：', err)
      return emptyData()
    }
  }

  get settings(): Settings {
    return this.data.settings
  }

  /** 防抖落盘，避免高频写入 */
  save(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer)
    this.saveTimer = setTimeout(() => this.saveNow(), 180)
  }

  saveNow(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer)
      this.saveTimer = null
    }
    const tmp = `${this.filePath}.tmp`
    try {
      writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf-8')
      renameSync(tmp, this.filePath)
    } catch (err) {
      console.error('[store] 写入失败：', err)
    }
  }

  upsertEvent(input: Partial<CalendarEvent> & { title: string; start: string; end: string }): CalendarEvent {
    const now = new Date().toISOString()
    const existing = input.id ? this.data.events.find((e) => e.id === input.id) : undefined
    if (existing) {
      Object.assign(existing, {
        title: input.title,
        start: input.start,
        end: input.end,
        allDay: input.allDay ?? existing.allDay,
        color: input.color ?? existing.color,
        categoryId: 'categoryId' in input ? input.categoryId : existing.categoryId,
        notes: input.notes ?? existing.notes,
        // 重复规则可能被「改成不重复」，必须用 in 判断而不是 ??，
        // 否则传 undefined 会被当成"没传"而保留旧规则
        rrule: 'rrule' in input ? input.rrule : existing.rrule,
        rruleUntil: 'rruleUntil' in input ? input.rruleUntil : existing.rruleUntil,
        updatedAt: now,
        rev: existing.rev + 1,
        // 标记为待推送；订阅事件不参与云同步，永远不置 dirty
        dirty: existing.sourceId ? false : true
      })
      this.save()
      return existing
    }
    const created: CalendarEvent = {
      id: input.id ?? crypto.randomUUID(),
      title: input.title,
      start: input.start,
      end: input.end,
      allDay: input.allDay ?? false,
      color: input.color ?? 'blue',
      categoryId: input.categoryId,
      notes: input.notes,
      rrule: input.rrule,
      rruleUntil: input.rruleUntil,
      createdAt: now,
      updatedAt: now,
      rev: 1,
      deleted: false,
      dirty: true
    }
    this.data.events.push(created)
    this.save()
    return created
  }

  deleteEvent(id: string): void {
    const target = this.data.events.find((e) => e.id === id)
    if (!target) return
    // 软删除：保留墓碑记录，为将来同步做准备
    target.deleted = true
    target.updatedAt = new Date().toISOString()
    target.rev += 1
    target.dirty = !target.sourceId
    this.save()
  }

  importEvents(events: CalendarEvent[]): number {
    let added = 0
    for (const e of events) {
      if (!e?.id || !e?.start || !e?.end) continue
      if (this.data.events.some((x) => x.id === e.id)) continue
      this.data.events.push({ ...e, deleted: e.deleted ?? false })
      added++
    }
    this.save()
    return added
  }

  /* ------------------------------------------------------------ 待办 */

  addTodo(input: { title: string; dueAt?: string; notes?: string }): Todo {
    const now = new Date().toISOString()
    // 新建的排在最前：取当前最小 order 再减一
    const minOrder = this.data.todos.reduce((m, t) => Math.min(m, t.order ?? 0), 0)
    const todo: Todo = {
      id: crypto.randomUUID(),
      title: input.title.trim() || '未命名待办',
      done: false,
      createdAt: now,
      updatedAt: now,
      rev: 1,
      deleted: false,
      dirty: true,
      dueAt: input.dueAt || undefined,
      notes: input.notes?.trim() || undefined,
      pinned: false,
      order: minOrder - 1
    }
    this.data.todos.push(todo)
    this.save()
    return todo
  }

  updateTodo(
    id: string,
    patch: Partial<Pick<Todo, 'title' | 'done' | 'dueAt' | 'pinned' | 'order' | 'notes'>>
  ): Todo | null {
    const t = this.data.todos.find((x) => x.id === id)
    if (!t) return null
    const now = new Date().toISOString()

    if (patch.title !== undefined) t.title = patch.title.trim() || t.title
    if (patch.dueAt !== undefined) t.dueAt = patch.dueAt || undefined
    if (patch.notes !== undefined) t.notes = patch.notes || undefined
    if (patch.pinned !== undefined) t.pinned = patch.pinned
    if (patch.order !== undefined) t.order = patch.order
    if (patch.done !== undefined) {
      t.done = patch.done
      t.doneAt = patch.done ? now : undefined
    }

    t.updatedAt = now
    t.rev += 1
    t.dirty = true
    this.save()
    return t
  }

  deleteTodo(id: string): void {
    const t = this.data.todos.find((x) => x.id === id)
    if (!t) return
    t.deleted = true
    t.updatedAt = new Date().toISOString()
    t.rev += 1
    t.dirty = true
    this.save()
  }

  /** 按给定顺序批量重排；未出现在列表里的保持原顺序 */
  reorderTodos(ids: string[]): void {
    const now = new Date().toISOString()
    ids.forEach((id, i) => {
      const t = this.data.todos.find((x) => x.id === id)
      if (!t) return
      t.order = i
      t.updatedAt = now
      t.rev += 1
      t.dirty = true
    })
    this.save()
  }

  /* ------------------------------------------------------------ 分类 */

  addCategory(input: { name: string; color?: CalendarCategory['color'] }): CalendarCategory {
    const maxOrder = this.data.categories.reduce((m, c) => Math.max(m, c.order ?? 0), -1)
    const created: CalendarCategory = {
      id: crypto.randomUUID(),
      name: input.name.trim() || '新分类',
      color: input.color ?? 'blue',
      visible: true,
      order: maxOrder + 1
    }
    this.data.categories.push(created)
    this.save()
    return created
  }

  updateCategory(
    id: string,
    patch: Partial<Pick<CalendarCategory, 'name' | 'color' | 'visible' | 'order'>>
  ): CalendarCategory | null {
    const c = this.data.categories.find((x) => x.id === id)
    if (!c) return null
    if (patch.name !== undefined) c.name = patch.name.trim() || c.name
    if (patch.color !== undefined) c.color = patch.color
    if (patch.visible !== undefined) c.visible = patch.visible
    if (patch.order !== undefined) c.order = patch.order
    this.save()
    return c
  }

  /** 删除分类不删事件：事件退回「未分类」，仍可正常显示和编辑 */
  deleteCategory(id: string): void {
    const existed = this.data.categories.some((c) => c.id === id)
    if (!existed) return
    this.data.categories = this.data.categories.filter((c) => c.id !== id)
    const now = new Date().toISOString()
    for (const e of this.data.events) {
      if (e.categoryId !== id) continue
      e.categoryId = undefined
      e.updatedAt = now
      e.rev += 1
      e.dirty = !e.sourceId
    }
    this.save()
  }

  /* -------------------------------------------------------- 提醒去重 */

  wasReminded(key: string): boolean {
    return (this.data.reminderLog ?? []).includes(key)
  }

  markReminded(key: string): void {
    const log = this.data.reminderLog ?? (this.data.reminderLog = [])
    log.push(key)
    // 只保留最近 500 条：一个一年前的 key 不可能再命中
    if (log.length > 500) this.data.reminderLog = log.slice(-500)
    this.save()
  }

  /* -------------------------------------------------------- 稍后提醒队列 */

  get snoozeQueue(): SnoozeEntry[] {
    return this.data.snoozeQueue ?? (this.data.snoozeQueue = [])
  }

  /** 队列只存本机：不参与云同步，也不进 snapshot */
  setSnoozeQueue(queue: SnoozeEntry[]): void {
    this.data.snoozeQueue = queue
    this.save()
  }

  patchSettings(patch: Partial<Settings>): Settings {
    this.data.settings = { ...this.data.settings, ...patch }
    this.save()
    return this.data.settings
  }

  /* ------------------------------------------------------------ 订阅源 */

  upsertSource(input: Partial<CalendarSource> & { name: string; url: string }): CalendarSource {
    const existing = input.id ? this.data.sources.find((s) => s.id === input.id) : undefined
    if (existing) {
      existing.name = input.name
      existing.url = input.url
      if (input.color) existing.color = input.color
      if (input.enabled !== undefined) existing.enabled = input.enabled
      this.save()
      return existing
    }
    const created: CalendarSource = {
      id: crypto.randomUUID(),
      name: input.name,
      url: input.url,
      color: input.color ?? 'violet',
      enabled: input.enabled ?? true,
      hidden: []
    }
    this.data.sources.push(created)
    this.save()
    return created
  }

  removeSource(id: string): void {
    this.data.sources = this.data.sources.filter((s) => s.id !== id)
    this.data.events = this.data.events.filter((e) => e.sourceId !== id)
    this.save()
  }

  /** 用最新拉取结果整体替换某个源的事件，避免重复堆积 */
  replaceSourceEvents(sourceId: string, events: CalendarEvent[]): { before: number; after: number } {
    const before = this.data.events.filter((e) => e.sourceId === sourceId && !e.deleted).length
    this.data.events = this.data.events.filter((e) => e.sourceId !== sourceId)
    this.data.events.push(...events)
    this.save()
    return { before, after: events.length }
  }

  /** 「忽略此次」：把某个重复实例加入黑名单，下次同步不再生成 */
  hideInstance(sourceId: string, key: string): void {
    const src = this.data.sources.find((s) => s.id === sourceId)
    if (!src) return
    src.hidden = Array.from(new Set([...(src.hidden ?? []), key]))
    this.data.events = this.data.events.filter(
      (e) => !(e.sourceId === sourceId && `${e.externalId}:${e.start}` === key)
    )
    this.save()
  }

  /** 渲染进程可见的数据：过滤掉软删除的墓碑；reminderLog 不对外暴露 */
  snapshot(): AppData {
    return {
      schemaVersion: this.data.schemaVersion,
      deviceId: this.data.deviceId,
      events: this.data.events.filter((e) => !e.deleted),
      sources: this.data.sources,
      categories: this.data.categories,
      todos: this.data.todos.filter((t) => !t.deleted),
      settings: this.data.settings
    }
  }

  get dataDir(): string {
    return app.getPath('userData')
  }
}
