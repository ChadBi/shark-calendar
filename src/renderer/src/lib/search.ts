import { endOfDay, endOfMonth, endOfWeek, startOfDay, startOfMonth, startOfWeek } from 'date-fns'
import { RRule } from 'rrule'
import type { CalendarCategory, CalendarEvent } from '../../../shared/types'

/**
 * 全局搜索的纯逻辑层，方便单独断言。
 *
 * 约定：
 * - 只搜「本地主事件」：重复事件的虚拟实例是渲染时展开的，搜索里再出现一遍会得到
 *   同一系列的多条重复结果，所以按主事件 id 去重。
 * - 空格分隔的多个关键词是「与」关系，必须全部命中标题 / 备注 / 地点之一。
 * - 没有关键词但有筛选时，列出筛选范围内的日程（最多 100 条）。
 * - 默认按开始时间升序；相关度模式按命中字段的权重排序，同分再按时间升序。
 */
export interface SearchHit {
  event: CalendarEvent
  /** 备注里命中关键词的一小段上下文，没有备注时为 undefined */
  snippet?: string
  /** 展示用的开始时间：重复日程取区间内首个实例，避免显示系列最初开始日 */
  start: string
  /** 是否重复日程（保留「重复」标记） */
  recurring: boolean
}

export type SearchRangePreset = 'all' | 'today' | 'week' | 'month' | 'future' | 'custom'

export interface SearchRange {
  preset: SearchRangePreset
  /** 自定义范围开始日，yyyy-MM-dd；仅在 preset 为 custom 时生效 */
  start?: string
  /** 自定义范围结束日，yyyy-MM-dd；仅在 preset 为 custom 时生效 */
  end?: string
}

export type SearchSortMode = 'time' | 'relevance'

export interface SearchOptions {
  categories?: CalendarCategory[]
  /**
   * 显式勾选的分类 id。
   * undefined 表示「跟随日历显隐」（隐藏分类不返回）；
   * 传数组时只返回数组中的分类，可包含被日历隐藏的分类。
   */
  selectedCategoryIds?: string[]
  range?: SearchRange
  sort?: SearchSortMode
  now?: Date
  weekStartsOn?: 0 | 1
  limit?: number
}

export interface SearchResult {
  hits: SearchHit[]
  /** 结果超过上限被截断 */
  truncated: boolean
  /** 自定义日期非法，调用方应提示用户而不是把空结果当成「没有匹配」 */
  invalidRange: boolean
}

export const SEARCH_LIMIT = 100

/** 「未分类」在筛选器里的虚拟 id：没有分类，或分类已被删除但事件还残留 id */
export const UNCATEGORIZED = '__uncategorized__'

export const RANGE_PRESETS: Array<{ key: SearchRangePreset; label: string }> = [
  { key: 'all', label: '全部' },
  { key: 'today', label: '今天' },
  { key: 'week', label: '本周' },
  { key: 'month', label: '本月' },
  { key: 'future', label: '未来' },
  { key: 'custom', label: '自定义' }
]

interface TimeRange {
  from: number
  to: number
}

export interface ResolvedRange {
  /** null 表示不限制时间；invalid 为 true 时调用方不应发起查询 */
  range: TimeRange | null
  invalid: boolean
}

function splitWords(query: string): string[] {
  return query.trim().toLowerCase().split(/\s+/).filter(Boolean)
}

function haystack(e: CalendarEvent): string {
  return [e.title, e.notes, e.location]
    .filter((v): v is string => typeof v === 'string' && v.length > 0)
    .join('\n')
    .toLowerCase()
}

function snippetOf(e: CalendarEvent, words: string[]): string | undefined {
  const notes = (e.notes ?? '').trim()
  if (!notes) return undefined

  const lower = notes.toLowerCase()
  const hits = words.map((w) => lower.indexOf(w)).filter((i) => i >= 0)
  const at = hits.length > 0 ? Math.min(...hits) : 0
  const start = Math.max(0, at - 12)
  const end = Math.min(notes.length, at + 46)
  return `${start > 0 ? '…' : ''}${notes.slice(start, end)}${end < notes.length ? '…' : ''}`
}

/** 严格解析 yyyy-MM-dd，避免 2026-02-31 这类被 Date 自动进位的「合法」日期 */
function parseDateOnly(value: string | undefined): Date | null {
  if (!value) return null
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!m) return null
  const year = Number(m[1])
  const month = Number(m[2])
  const day = Number(m[3])
  const d = new Date(year, month - 1, day, 0, 0, 0, 0)
  if (d.getFullYear() !== year || d.getMonth() !== month - 1 || d.getDate() !== day) return null
  return d
}

/**
 * 把时间预设解析成毫秒区间。
 * 自定义范围起 > 止时自动交换；任一日期非法则 invalid。
 */
export function resolveSearchRange(
  range: SearchRange = { preset: 'all' },
  now: Date = new Date(),
  weekStartsOn: 0 | 1 = 1
): ResolvedRange {
  if (range.preset === 'all') return { range: null, invalid: false }

  if (range.preset === 'future') {
    return { range: { from: now.getTime(), to: Number.POSITIVE_INFINITY }, invalid: false }
  }

  if (range.preset === 'custom') {
    const start = parseDateOnly(range.start)
    const end = parseDateOnly(range.end)
    if (!start || !end) return { range: null, invalid: true }
    const from = startOfDay(start.getTime() < end.getTime() ? start : end).getTime()
    const to = endOfDay(start.getTime() < end.getTime() ? end : start).getTime()
    return { range: { from, to }, invalid: false }
  }

  if (range.preset === 'today') {
    return { range: { from: startOfDay(now).getTime(), to: endOfDay(now).getTime() }, invalid: false }
  }

  if (range.preset === 'week') {
    return {
      range: {
        from: startOfWeek(now, { weekStartsOn }).getTime(),
        to: endOfWeek(now, { weekStartsOn }).getTime()
      },
      invalid: false
    }
  }

  if (range.preset === 'month') {
    return {
      range: { from: startOfMonth(now).getTime(), to: endOfMonth(now).getTime() },
      invalid: false
    }
  }

  // 运行时脏数据（例如旧 localStorage）落到未知预设时按不限制时间处理
  return { range: null, invalid: false }
}

/** 是否设置了除「全部时间 + 跟随日历显隐」以外的筛选 */
export function hasSearchFilters(
  range: SearchRange = { preset: 'all' },
  selectedCategoryIds?: string[]
): boolean {
  return range.preset !== 'all' || selectedCategoryIds !== undefined
}

/** 默认勾选集：日历里可见的分类 + 未分类（隐藏分类不在其中） */
export function defaultCategoryIds(categories: CalendarCategory[]): string[] {
  return [...categories.filter((c) => c.visible).map((c) => c.id), UNCATEGORIZED]
}

/** 事件在筛选器里的分类归属：分类被删除但残留 id 时归入「未分类」 */
export function categoryKeyOf(
  event: CalendarEvent,
  categories: CalendarCategory[]
): string {
  if (!event.categoryId) return UNCATEGORIZED
  return categories.some((c) => c.id === event.categoryId) ? event.categoryId : UNCATEGORIZED
}

function categoryAllowed(
  event: CalendarEvent,
  categories: CalendarCategory[],
  selectedCategoryIds?: string[]
): boolean {
  const key = categoryKeyOf(event, categories)
  if (selectedCategoryIds === undefined) {
    if (key === UNCATEGORIZED) return true
    const category = categories.find((c) => c.id === key)
    // 分类列表里查不到时按未分类处理，保证幽灵 categoryId 不会凭空消失
    return category ? category.visible : true
  }
  return selectedCategoryIds.includes(key)
}

function overlapsRange(start: number, end: number, range: TimeRange): boolean {
  // 极短 / 零时长事件按「时间点是否落在区间内」判断
  if (end <= start) return start >= range.from && start <= range.to
  return start <= range.to && end > range.from
}

/**
 * 重复事件在给定区间内是否有实例，返回首个与区间有交集的实例开始时间。
 * 用「区间起点 - 时长」作为搜索起点，覆盖从区间前开始、跨进区间的实例。
 */
function firstRecurringInstance(event: CalendarEvent, range: TimeRange): number | null {
  const baseMs = Date.parse(event.start)
  const endMs = Date.parse(event.end)
  if (!Number.isFinite(baseMs) || !Number.isFinite(endMs)) return null

  const duration = Math.max(0, endMs - baseMs)
  const searchFrom = new Date(range.from - duration)

  try {
    const parsed = RRule.parseString(event.rrule ?? '')
    const until = event.rruleUntil ? new Date(event.rruleUntil) : undefined
    const rule = new RRule({
      ...parsed,
      dtstart: new Date(baseMs),
      until: until && !Number.isNaN(until.getTime()) ? until : parsed.until
    })

    const starts = Number.isFinite(range.to)
      ? rule.between(searchFrom, new Date(range.to), true)
      : [rule.after(searchFrom, true)].filter((d): d is Date => !!d)

    for (const s of starts) {
      const start = s.getTime()
      if (start <= range.to && start + duration > range.from) return start
    }
    return null
  } catch {
    // 规则写坏了就当单次事件处理，至少不让这条事件消失
    return overlapsRange(baseMs, endMs, range) ? baseMs : null
  }
}

/** 相关度：标题完整命中 > 标题包含 > 地点 > 备注，同分再按时间升序 */
function relevanceScore(event: CalendarEvent, words: string[], rawQuery: string): number {
  const title = (event.title ?? '').toLowerCase()
  const location = (event.location ?? '').toLowerCase()
  const notes = (event.notes ?? '').toLowerCase()
  const phrase = rawQuery.trim().toLowerCase()

  if (phrase && title === phrase) return 5000
  if (phrase && title.includes(phrase)) return 4000

  const titleHits = words.filter((w) => title.includes(w)).length
  if (titleHits === words.length) return 3000 + titleHits

  const locationHits = words.filter((w) => location.includes(w)).length
  if (locationHits === words.length) return 2000 + locationHits

  const noteHits = words.filter((w) => notes.includes(w)).length
  if (noteHits === words.length) return 1000 + noteHits

  return 500 + titleHits * 30 + locationHits * 20 + noteHits * 10
}

export function searchEvents(
  events: CalendarEvent[],
  query: string,
  options: SearchOptions = {}
): SearchResult {
  const {
    categories = [],
    selectedCategoryIds,
    range: rangeInput = { preset: 'all' },
    sort = 'time',
    now = new Date(),
    weekStartsOn = 1,
    limit = SEARCH_LIMIT
  } = options

  const words = splitWords(query)
  const resolved = resolveSearchRange(rangeInput, now, weekStartsOn)
  if (resolved.invalid) return { hits: [], truncated: false, invalidRange: true }

  // 无关键词无筛选：交给界面展示最近搜索与引导，不做全量铺开
  if (words.length === 0 && !hasSearchFilters(rangeInput, selectedCategoryIds)) {
    return { hits: [], truncated: false, invalidRange: false }
  }

  const seen = new Set<string>()
  const hits: SearchHit[] = []

  for (const event of events) {
    if (event.deleted || event.recurringMasterId) continue
    if (seen.has(event.id)) continue
    if (!categoryAllowed(event, categories, selectedCategoryIds)) continue

    if (words.length > 0) {
      const text = haystack(event)
      if (!words.every((w) => text.includes(w))) continue
    }

    const isRecurring = !!event.rrule && !event.sourceId
    let displayStart: number

    if (isRecurring && resolved.range) {
      const first = firstRecurringInstance(event, resolved.range)
      if (first === null) continue
      displayStart = first
    } else {
      const start = Date.parse(event.start)
      const end = Date.parse(event.end)
      if (!Number.isFinite(start) || !Number.isFinite(end)) continue
      if (resolved.range && !overlapsRange(start, end, resolved.range)) continue
      displayStart = start
    }

    seen.add(event.id)
    hits.push({
      event,
      snippet: snippetOf(event, words),
      start: new Date(displayStart).toISOString(),
      recurring: isRecurring
    })
  }

  const scoreOf = new Map<string, number>()
  if (sort === 'relevance' && words.length > 0) {
    for (const hit of hits) scoreOf.set(hit.event.id, relevanceScore(hit.event, words, query))
  }

  hits.sort((a, b) => {
    if (sort === 'relevance' && words.length > 0) {
      const diff = (scoreOf.get(b.event.id) ?? 0) - (scoreOf.get(a.event.id) ?? 0)
      if (diff !== 0) return diff
    }
    const ta = new Date(a.start).getTime()
    const tb = new Date(b.start).getTime()
    const va = Number.isFinite(ta) ? ta : Number.MAX_SAFE_INTEGER
    const vb = Number.isFinite(tb) ? tb : Number.MAX_SAFE_INTEGER
    if (va !== vb) return va - vb
    return a.event.title.localeCompare(b.event.title, 'zh-CN')
  })

  return {
    hits: hits.slice(0, limit),
    truncated: hits.length > limit,
    invalidRange: false
  }
}

/** 时间预设的中文描述，用于最近搜索条目 */
export function rangeLabel(range: SearchRange = { preset: 'all' }): string {
  const preset = RANGE_PRESETS.find((p) => p.key === range.preset)
  if (range.preset !== 'custom') return preset?.label ?? '全部'
  return `${range.start || '?'} ~ ${range.end || '?'}`
}

/** 把关键词命中的片段拆出来，供结果列表做高亮 */
export function highlightParts(text: string, query: string): Array<{ text: string; hit: boolean }> {
  const words = splitWords(query)
  if (!words.length || !text) return [{ text, hit: false }]

  const escaped = words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
  const re = new RegExp(`(${escaped.join('|')})`, 'ig')
  const lowerWords = new Set(words)

  return text
    .split(re)
    .filter((part) => part.length > 0)
    .map((part) => ({ text: part, hit: lowerWords.has(part.toLowerCase()) }))
}
