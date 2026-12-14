import type { CalendarEvent } from '../../../shared/types'

/**
 * 全局搜索的纯逻辑层，方便单独断言。
 *
 * 约定：
 * - 只搜「本地主事件」：重复事件的虚拟实例是渲染时展开的，搜索里再出现一遍会得到
 *   同一系列的多条重复结果，所以按 id 去重并跳过 recurringMasterId。
 * - 空格分隔的多个关键词是「与」关系，必须全部命中标题 / 备注 / 地点之一。
 * - 结果按开始时间升序，满足「按时间排序」的产品要求。
 */
export interface SearchHit {
  event: CalendarEvent
  /** 备注里命中关键词的一小段上下文，没有备注时为 undefined */
  snippet?: string
}

export const SEARCH_LIMIT = 100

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

export function searchEvents(
  events: CalendarEvent[],
  query: string,
  limit = SEARCH_LIMIT
): SearchHit[] {
  const words = splitWords(query)
  if (words.length === 0) return []

  const seen = new Set<string>()
  const hits: SearchHit[] = []

  for (const event of events) {
    if (event.deleted || event.recurringMasterId) continue
    if (seen.has(event.id)) continue

    const text = haystack(event)
    if (!words.every((w) => text.includes(w))) continue

    seen.add(event.id)
    hits.push({ event, snippet: snippetOf(event, words) })
  }

  hits.sort((a, b) => {
    const ta = new Date(a.event.start).getTime()
    const tb = new Date(b.event.start).getTime()
    const va = Number.isFinite(ta) ? ta : Number.MAX_SAFE_INTEGER
    const vb = Number.isFinite(tb) ? tb : Number.MAX_SAFE_INTEGER
    if (va !== vb) return va - vb
    return a.event.title.localeCompare(b.event.title, 'zh-CN')
  })

  return hits.slice(0, limit)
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
