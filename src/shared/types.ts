export type ViewMode = 'month' | 'week' | 'day'

export type EventColor = 'blue' | 'violet' | 'emerald' | 'amber' | 'rose' | 'slate'

/**
 * 日历分类：给事件分组，并决定这一组的显示颜色与显隐。
 * 事件没有 categoryId 时视为「未分类」，沿用事件自身的 color。
 */
export interface CalendarCategory {
  id: string
  name: string
  color: EventColor
  /** 是否在日历视图中显示；用户手动切换并持久化 */
  visible: boolean
  /** 排序权重，小的在前 */
  order: number
}

export interface CalendarEvent {
  id: string
  title: string
  /** ISO 8601 */
  start: string
  /** ISO 8601 */
  end: string
  allDay: boolean
  color: EventColor
  /** 所属分类；为空表示未分类 */
  categoryId?: string
  notes?: string
  createdAt: string
  updatedAt: string
  /** 预留云同步：单调递增版本号 */
  rev: number
  /** 软删除，供未来同步墓碑使用 */
  deleted?: boolean
  /** 来自订阅源时记录来源；本地创建的事件为空 */
  sourceId?: string
  /** 订阅源里的原始 UID，用于稳定生成实例 id */
  externalId?: string
  /** 订阅事件只读，不能直接编辑或删除 */
  readOnly?: boolean
  location?: string
  /** 服务端分配的单调递增序号，用于增量拉取；undefined 表示尚未同步 */
  serverSeq?: number
  /** 本地有未推送的修改 */
  dirty?: boolean
  /**
   * 本地重复规则（RFC 5545 的 RRULE 值，不含 "RRULE:" 前缀）。
   * 例：`FREQ=WEEKLY;BYDAY=MO`。渲染时展开成虚拟实例，不落盘。
   */
  rrule?: string
  /** 重复规则截止日（本地时间当天 23:59:59），与 rrule 配合使用 */
  rruleUntil?: string
  /**
   * 虚拟实例指向的主事件 id。
   * 带这个字段的事件是渲染时展开出来的，不能单独改，改主事件。
   */
  recurringMasterId?: string
  /**
   * 由待办截止日映射出来的「伪事件」指向的待办 id。
   * 这类事件只用于渲染，点击时打开待办编辑而不是事件编辑。
   */
  todoId?: string
}

/**
 * 无日期待办：只记「要做」，不占日历格子。
 * 可选填截止日；填了就作为全天事件出现在当天日历里。
 */
export interface Todo {
  id: string
  title: string
  done: boolean
  /** 完成时间 ISO，未完成时为空 */
  doneAt?: string
  createdAt: string
  updatedAt: string
  rev: number
  deleted?: boolean
  dirty?: boolean
  /** 截止日（yyyy-MM-dd），为空表示「有空再做」 */
  dueAt?: string
  /** 置顶 */
  pinned?: boolean
  /** 手动排序权重，小的在前 */
  order: number
  notes?: string
  serverSeq?: number
}

/** 一个 ICS 订阅源 */
export interface CalendarSource {
  id: string
  name: string
  url: string
  color: EventColor
  enabled: boolean
  /** 上次同步时间 ISO */
  lastSyncAt?: string
  lastError?: string
  eventCount?: number
  /** 命中单源实例上限，只导入了部分事件 */
  truncated?: boolean
  /** 被用户「忽略此次」的实例 key（uid:startISO） */
  hidden?: string[]
}

export interface WidgetBounds {
  x: number
  y: number
  width: number
  height: number
}

/**
 * 稍后提醒队列里的一条。
 * key 由「事件 id + 实例开始时刻」组成，保证重复日程只影响本次实例。
 * 只存在本机，不参与云同步，也不发给主窗口渲染进程。
 */
export interface SnoozeEntry {
  /** `eventId@instanceStartISO` */
  key: string
  eventId: string
  /** 本次实例的开始时刻 ISO */
  instanceStart: string
  /** 下一次该弹出的时刻 ISO */
  triggerAt: string
  /** 已延后次数，0 表示还没延后过 */
  snoozeCount: number
}

/** 提醒卡展示所需的数据 */
export interface ReminderCardPayload {
  key: string
  title: string
  notes?: string
  /** 实例开始时刻 ISO */
  start: string
  snoozeCount: number
  maxSnoozeCount: number
  /** 固定档位，分钟 */
  options: number[]
}

export interface Settings {
  /** 关闭主窗口时隐藏到系统托盘 */
  closeToTray: boolean
  /** 最小化时隐藏到系统托盘（否则最小化到任务栏） */
  minimizeToTray: boolean
  launchAtLogin: boolean
  weekStartsOn: 0 | 1
  defaultView: ViewMode
  widgetOpacity: number
  widgetAlwaysOnTop: boolean
  /** 压到桌面层（z-order 最底）：永不遮挡其他窗口，但会被任何窗口遮住 */
  widgetDesktopLayer: boolean
  widgetBounds: WidgetBounds | null
  showWidgetOnStart: boolean
  /** 24 小时制 */
  hour24: boolean

  /* ---------------- 提醒 ---------------- */
  /** 事件开始前弹系统通知 */
  reminderEnabled: boolean
  /** 提前多少分钟提醒 */
  reminderLeadMinutes: number
  /** 提醒触发时额外弹应用内提醒卡，支持稍后提醒 */
  snoozeEnabled: boolean

  /* ---------------- 引导 ---------------- */
  /** 首次使用引导是否已看过 */
  onboarded: boolean

  /* ---------------- 云同步 ---------------- */
  syncEnabled: boolean
  /** 同步服务地址，例如云函数的 HTTP 触发地址 */
  syncEndpoint: string
  /** 已拉取到的最大序号，增量游标 */
  syncLastSeq: number
  /** 上次成功同步时间 ISO */
  syncLastAt?: string
}

export interface AppData {
  /** 数据结构版本，供未来迁移/同步使用 */
  schemaVersion: number
  /** 本机标识，同步时用于区分来源设备 */
  deviceId: string
  events: CalendarEvent[]
  sources: CalendarSource[]
  /** 多日历分类，显隐状态随数据一起持久化 */
  categories: CalendarCategory[]
  /** 无日期待办 */
  todos: Todo[]
  settings: Settings
  /**
   * 已提醒过的实例 key（`eventId@startISO`），防止重启后重复弹窗。
   * 不发给渲染进程，也不参与云同步。
   */
  reminderLog?: string[]
  /**
   * 稍后提醒队列，只存本机：不参与云同步，也不进 snapshot。
   * 老数据没有这个字段时按空队列处理。
   */
  snoozeQueue?: SnoozeEntry[]
  /** 本次启动发生迁移时带旧版本号，渲染进程据此给一次性提示 */
  migratedFrom?: number | null
}

/** 单次订阅同步的结果 */
export interface SyncResult {
  ok: boolean
  sourceId: string
  sourceName: string
  added: number
  removed: number
  /** 命中单源实例上限，结果被截断 */
  truncated: boolean
  error?: string
}

/* ------------------------------------------------------------ 云同步 */

/** 与服务端交换的单条记录 */
export interface SyncWireRecord {
  id: string
  payload: CalendarEvent
  /** 毫秒时间戳，冲突时按它取新 */
  updatedAt: number
  deleted: boolean
  /** 服务端分配，客户端只读 */
  seq?: number
}

export interface SyncPullResponse {
  serverSeq: number
  records: SyncWireRecord[]
}

export interface SyncOutcome {
  ok: boolean
  pushed: number
  pulled: number
  applied: number
  conflicts: number
  error?: string
  at?: string
}

export interface SyncStatus {
  enabled: boolean
  hasToken: boolean
  endpoint: string
  lastSeq: number
  lastAt?: string
  /** 本地待推送条数 */
  pending: number
}

/* ------------------------------------------------------------ 自动更新 */

export type UpdateStatus =
  | 'idle'
  | 'dev'
  | 'checking'
  | 'available'
  | 'downloading'
  | 'downloaded'
  | 'not-available'
  | 'error'

export interface UpdateState {
  status: UpdateStatus
  currentVersion: string
  /** 新版本号（available / downloading / downloaded 时有） */
  version?: string
  /** 下载进度 0-100 */
  percent?: number
  message?: string
  /** 上次检查时间 ISO */
  checkedAt?: string
}

export interface AppApi {
  getData(): Promise<AppData>
  upsertEvent(input: Partial<CalendarEvent> & { title: string; start: string; end: string }): Promise<CalendarEvent>
  deleteEvent(id: string): Promise<void>
  importEvents(events: CalendarEvent[]): Promise<number>
  patchSettings(patch: Partial<Settings>): Promise<Settings>
  toggleWidget(force?: boolean): Promise<boolean>
  setWidgetOpacity(value: number): Promise<void>
  setWidgetPinned(pinned: boolean): Promise<void>
  setWidgetHeight(height: number): Promise<void>
  openMain(): Promise<void>
  openEvent(id: string): Promise<void>
  quit(): Promise<void>
  openDataFolder(): Promise<void>

  /* 日历订阅 */
  addSource(input: { name: string; url: string; color?: EventColor }): Promise<{
    source?: CalendarSource
    result: SyncResult
  }>
  removeSource(id: string): Promise<void>
  syncSources(id?: string): Promise<SyncResult[]>
  hideInstance(sourceId: string, key: string): Promise<void>

  /* 云同步 */
  syncNow(): Promise<SyncOutcome>
  getSyncStatus(): Promise<SyncStatus>
  setSyncToken(token: string): Promise<void>

  /* 待办 */
  addTodo(input: { title: string; dueAt?: string; notes?: string }): Promise<Todo>
  updateTodo(id: string, patch: Partial<Pick<Todo, 'title' | 'done' | 'dueAt' | 'pinned' | 'order' | 'notes'>>): Promise<Todo | null>
  deleteTodo(id: string): Promise<void>
  reorderTodos(ids: string[]): Promise<void>

  /* 日历分类 */
  addCategory(input: { name: string; color?: EventColor }): Promise<CalendarCategory>
  updateCategory(
    id: string,
    patch: Partial<Pick<CalendarCategory, 'name' | 'color' | 'visible' | 'order'>>
  ): Promise<CalendarCategory | null>
  deleteCategory(id: string): Promise<void>

  /* 提醒 */
  testNotification(): Promise<boolean>
  getActiveReminder(): Promise<ReminderCardPayload | null>
  snoozeReminder(key: string, minutes: number): Promise<void>
  dismissReminder(key: string): Promise<void>
  onReminderShow(cb: (payload: ReminderCardPayload) => void): () => void
  onReminderHide(cb: () => void): () => void

  /* 自动更新 */
  getUpdateState(): Promise<UpdateState>
  checkForUpdates(): Promise<UpdateState>
  installUpdate(): Promise<void>
  onUpdateState(cb: (s: UpdateState) => void): () => void

  onDataChanged(cb: (data: AppData) => void): () => void
  onQuickAdd(cb: () => void): () => void
  onOpenEvent(cb: (id: string) => void): () => void
  onMigrated(cb: (fromVersion: number) => void): () => void
}

declare global {
  interface Window {
    api: AppApi
  }
}
