import type { CalendarCategory, Settings } from './types'

export const DEFAULT_SETTINGS: Settings = {
  closeToTray: true,
  minimizeToTray: false,
  launchAtLogin: false,
  weekStartsOn: 1,
  defaultView: 'month',
  widgetOpacity: 0.92,
  // 默认不置顶：悬浮窗和普通窗口同级，切到别的应用时会被自然遮挡，
  // 不会一直压在其他窗口上面碍事。需要常驻最前时可在设置里打开。
  widgetAlwaysOnTop: false,
  // 贴桌面层是「不遮挡别人」的极端版本：任何窗口都会盖住它
  widgetDesktopLayer: false,
  widgetBounds: null,
  showWidgetOnStart: false,
  hour24: true,

  // 提醒默认开：日程软件不提醒等于靠人肉盯屏幕
  reminderEnabled: true,
  reminderLeadMinutes: 10,
  // 应用内提醒卡默认开：系统通知容易被忽略，卡片能直接延后
  snoozeEnabled: true,

  // 首次使用引导：老用户升级上来也不需要再看一遍（已有数据时不会弹）
  onboarded: false,

  // 云同步默认关闭：没配置服务地址时开着只会不断报错
  syncEnabled: false,
  syncEndpoint: '',
  syncLastSeq: 0,
  syncLastAt: undefined
}

/**
 * 数据结构版本。
 * v2：悬浮窗默认改为不置顶，且对老数据做一次性迁移
 *     （已持久化的 true 不会被新的默认值覆盖，必须显式改写）
 * v3：新增待办列表（todos）、事件重复规则（rrule）、系统提醒设置
 *     老数据补空数组与默认值，不需要改已有字段
 * v4：新增首次使用引导标记；老用户直接标记为已看过，不再打扰
 * v5：新增多日历分类（工作 / 个人 / 家庭）与显隐状态；
 *     老事件不强行归类，保持「未分类」，只补默认分类列表
 * v6：新增稍后提醒（snoozeQueue + Settings.snoozeEnabled）；
 *     队列只存本机，老数据按空队列与默认开启兜底
 */
export const SCHEMA_VERSION = 6

/**
 * 默认分类。id 固定，避免每次启动重新随机生成导致显隐状态丢失。
 * 新建和迁移都补这三组，老事件保持 categoryId 为空。
 */
export function defaultCategories(): CalendarCategory[] {
  return [
    { id: 'cat-work', name: '工作', color: 'blue', visible: true, order: 0 },
    { id: 'cat-personal', name: '个人', color: 'violet', visible: true, order: 1 },
    { id: 'cat-family', name: '家庭', color: 'emerald', visible: true, order: 2 }
  ]
}

export const EVENT_COLORS = [
  { key: 'blue', label: '蓝', dot: '#3b6ff5', bg: '#e8efff', fg: '#1e4bd8' },
  { key: 'violet', label: '紫', dot: '#7c5cf0', bg: '#eee9ff', fg: '#5b34d6' },
  { key: 'emerald', label: '绿', dot: '#12a97a', bg: '#e2f7f0', fg: '#0a7a57' },
  { key: 'amber', label: '橙', dot: '#e08a0b', bg: '#fdf1dc', fg: '#a35f00' },
  { key: 'rose', label: '红', dot: '#e05070', bg: '#fde9ee', fg: '#b32347' },
  { key: 'slate', label: '灰', dot: '#6b7484', bg: '#eef0f3', fg: '#4a5261' }
] as const

export function colorOf(key: string) {
  return EVENT_COLORS.find((c) => c.key === key) ?? EVENT_COLORS[0]
}
