import type { SearchRange } from './search'

const PRESETS = new Set(['all', 'today', 'week', 'month', 'future', 'custom'])

/**
 * 最近搜索：只存关键词 + 时间范围 + 分类条件，最多 8 条。
 * 只放 localStorage，不进入 AppData，也不参与云同步。
 */
export interface RecentSearch {
  query: string
  range: SearchRange
  /** undefined 表示跟随日历显隐 */
  categoryIds?: string[]
}

export const RECENT_SEARCH_LIMIT = 8
const STORAGE_KEY = 'shark-calendar.search.recent.v1'

function normalize(entry: RecentSearch): RecentSearch {
  const source = entry.range ?? { preset: 'all' as const }
  const preset = source.preset
  const range: SearchRange =
    preset === 'custom'
      ? { preset, start: source.start, end: source.end }
      : { preset }
  const categoryIds = entry.categoryIds
    ? [...new Set(entry.categoryIds)].sort()
    : undefined
  return { query: (entry.query ?? '').trim(), range, categoryIds }
}

/** 同一组条件（大小写、空格、分类顺序不敏感）视为同一条 */
export function recentSignature(entry: RecentSearch): string {
  const n = normalize(entry)
  return JSON.stringify([
    n.query.toLowerCase(),
    n.range.preset,
    n.range.start ?? '',
    n.range.end ?? '',
    n.categoryIds ?? null
  ])
}

function persist(list: RecentSearch[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(list))
  } catch {
    /* 隐私模式 / 配额不足时静默降级，不影响搜索本身 */
  }
}

export function loadRecentSearches(): RecentSearch[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    const seen = new Set<string>()
    const list: RecentSearch[] = []
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || typeof item.query !== 'string') continue
      if (!item.range || typeof item.range.preset !== 'string') continue
      if (!PRESETS.has(item.range.preset)) continue
      const entry = normalize(item as RecentSearch)
      const sig = recentSignature(entry)
      if (seen.has(sig)) continue
      seen.add(sig)
      list.push(entry)
      if (list.length >= RECENT_SEARCH_LIMIT) break
    }
    return list
  } catch {
    return []
  }
}

/** 新条目置顶；同条件不重复，命中已有条目时上移 */
export function addRecentSearch(
  list: RecentSearch[],
  entry: RecentSearch
): RecentSearch[] {
  const nextEntry = normalize(entry)
  const sig = recentSignature(nextEntry)
  const next = [nextEntry, ...list.filter((x) => recentSignature(x) !== sig)].slice(
    0,
    RECENT_SEARCH_LIMIT
  )
  persist(next)
  return next
}

export function removeRecentSearch(
  list: RecentSearch[],
  entry: RecentSearch
): RecentSearch[] {
  const sig = recentSignature(entry)
  const next = list.filter((x) => recentSignature(x) !== sig)
  persist(next)
  return next
}

export function clearRecentSearches(): RecentSearch[] {
  try {
    localStorage.removeItem(STORAGE_KEY)
  } catch {
    /* ignore */
  }
  return []
}
