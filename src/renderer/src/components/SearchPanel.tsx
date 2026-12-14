import { useEffect, useMemo, useRef, useState } from 'react'
import type { CalendarCategory } from '../../../shared/types'
import { colorOf } from '../../../shared/defaults'
import { colorOfEvent } from '../lib/category'
import { format, fmtTime, startOfDay } from '../lib/date'
import {
  RANGE_PRESETS,
  UNCATEGORIZED,
  defaultCategoryIds,
  hasSearchFilters,
  highlightParts,
  rangeLabel,
  resolveSearchRange,
  searchEvents,
  type SearchRangePreset,
  type SearchSortMode
} from '../lib/search'
import {
  addRecentSearch,
  clearRecentSearches,
  loadRecentSearches,
  removeRecentSearch,
  type RecentSearch
} from '../lib/search-history'
import { useApp } from '../store'
import { Icon } from './Icon'

function Highlight({ text, query }: { text: string; query: string }): React.ReactElement {
  return (
    <>
      {highlightParts(text, query).map((part, i) =>
        part.hit ? <mark key={i}>{part.text}</mark> : <span key={i}>{part.text}</span>
      )}
    </>
  )
}

function categorySummary(ids: string[] | undefined, categories: CalendarCategory[]): string {
  if (ids === undefined) return '跟随日历显隐'
  if (ids.length === 0) return '无分类'
  return ids
    .map((id) => (id === UNCATEGORIZED ? '未分类' : categories.find((c) => c.id === id)?.name ?? '未分类'))
    .join('、')
}

/**
 * 应用内全局搜索（Ctrl+F）。
 *
 * 点击结果会先把日历跳到事件所在日期，再打开编辑框；
 * 行尾的「定位」按钮只跳日期、不打开条目，方便只看上下文。
 * 搜索条件保存在 store 里，关闭重开仍保留。
 */
export function SearchPanel(): React.ReactElement {
  const events = useApp((s) => s.events)
  const categories = useApp((s) => s.categories)
  const settings = useApp((s) => s.settings)
  const setSearchOpen = useApp((s) => s.setSearchOpen)
  const setCursor = useApp((s) => s.setCursor)
  const setView = useApp((s) => s.setView)
  const openEdit = useApp((s) => s.openEdit)
  const query = useApp((s) => s.searchQuery)
  const range = useApp((s) => s.searchRange)
  const selectedCategoryIds = useApp((s) => s.searchCategoryIds)
  const sort = useApp((s) => s.searchSort)
  const patchSearch = useApp((s) => s.patchSearch)

  const [active, setActive] = useState(0)
  const [recent, setRecent] = useState<RecentSearch[]>(() => loadRecentSearches())
  const inputRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)
  // 面板每次打开重新取「现在」，避免长时间挂着导致今天/本周的边界过期
  const now = useMemo(() => new Date(), [])

  const fallbackCategoryIds = useMemo(() => defaultCategoryIds(categories), [categories])
  const checkedCategoryIds = selectedCategoryIds ?? fallbackCategoryIds
  const hasFilters = hasSearchFilters(range, selectedCategoryIds)

  const result = useMemo(
    () =>
      searchEvents(events, query, {
        categories,
        selectedCategoryIds,
        range,
        sort,
        now,
        weekStartsOn: settings.weekStartsOn
      }),
    [events, query, categories, selectedCategoryIds, range, sort, now, settings.weekStartsOn]
  )

  const hits = result.hits
  const showInitial = query.trim() === '' && !hasFilters

  const resolvedRange = useMemo(
    () => resolveSearchRange(range, now, settings.weekStartsOn),
    [range, now, settings.weekStartsOn]
  )
  const swappedCustomRange =
    range.preset === 'custom' &&
    !!range.start &&
    !!range.end &&
    range.start > range.end &&
    !resolvedRange.invalid

  useEffect(() => {
    const el = inputRef.current
    el?.focus()
    el?.setSelectionRange(el.value.length, el.value.length)
    setActive(0)
  }, [])

  useEffect(() => {
    setActive(0)
  }, [query, range, selectedCategoryIds, sort])

  useEffect(() => {
    // 只在结果数量变化时收敛下标；用函数式更新，避免覆盖上面「新条件重置到第一条」
    setActive((i) => (i >= hits.length ? Math.max(0, hits.length - 1) : i))
  }, [hits.length])

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active, hits.length])

  const close = (): void => setSearchOpen(false)

  /** 把当前条件写入最近搜索；空关键词且无筛选时不记录 */
  const remember = (): void => {
    if (!query.trim() && !hasFilters) return
    setRecent((list) =>
      addRecentSearch(list, { query, range, categoryIds: selectedCategoryIds })
    )
  }

  const jump = (hit: (typeof hits)[number], open: boolean): void => {
    remember()
    // 重复日程用区间内首个实例的时间定位，而不是系列最初开始日
    setCursor(startOfDay(new Date(hit.start)))
    setView('day')
    close()
    if (open) openEdit(hit.event)
  }

  const toggleCategory = (id: string): void => {
    const next = checkedCategoryIds.includes(id)
      ? checkedCategoryIds.filter((x) => x !== id)
      : [...checkedCategoryIds, id]
    patchSearch({ categoryIds: next })
  }

  const cyclePreset = (dir: 1 | -1): void => {
    const index = RANGE_PRESETS.findIndex((p) => p.key === range.preset)
    const next = RANGE_PRESETS[(index + dir + RANGE_PRESETS.length) % RANGE_PRESETS.length]
    patchSearch({ range: { ...range, preset: next.key } })
  }

  const restoreRecent = (entry: RecentSearch): void => {
    patchSearch({
      query: entry.query,
      range: entry.range,
      categoryIds: entry.categoryIds
    })
    setRecent((list) => addRecentSearch(list, entry))
    inputRef.current?.focus()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    const target = e.target as HTMLInputElement | HTMLElement
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
      return
    }
    // 日期输入框内部保留上下 / 左右键的原生行为
    const isDateInput = target instanceof HTMLInputElement && target.type === 'date'
    if (
      isDateInput &&
      (e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'ArrowLeft' || e.key === 'ArrowRight')
    ) {
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (hits.length > 0) setActive((i) => Math.min(hits.length - 1, i + 1))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (hits.length > 0) setActive((i) => Math.max(0, i - 1))
      return
    }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') {
      e.preventDefault()
      e.stopPropagation()
      cyclePreset(e.key === 'ArrowRight' ? 1 : -1)
      return
    }
    if (e.key === 'Enter' && hits[active]) {
      // 焦点在筛选按钮 / 结果行的操作按钮上时，Enter 交给按钮自己处理
      if (target instanceof HTMLButtonElement) return
      e.preventDefault()
      // Ctrl / Cmd + Enter 只定位，不打开编辑框
      jump(hits[active], !(e.ctrlKey || e.metaKey))
    }
  }

  const setPreset = (preset: SearchRangePreset): void => {
    patchSearch({ range: { ...range, preset } })
  }

  return (
    <div
      className="search-overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div className="search-box" onKeyDown={onKeyDown}>
        <div className="search-input-row">
          <Icon name="search" size={17} />
          <input
            ref={inputRef}
            className="search-input"
            placeholder="搜索标题、备注或地点…"
            value={query}
            onChange={(e) => patchSearch({ query: e.target.value })}
          />
          {query && (
            <button
              className="icon-btn plain"
              onClick={() => patchSearch({ query: '' })}
              title="清空关键词"
            >
              <Icon name="x" size={14} />
            </button>
          )}
          <kbd className="search-esc">Esc</kbd>
        </div>

        <div className="search-filters">
          <div className="search-filter-row">
            <span className="search-filter-label">时间</span>
            <div className="search-presets" role="group" aria-label="时间范围">
              {RANGE_PRESETS.map((p) => (
                <button
                  key={p.key}
                  type="button"
                  className={`search-preset${range.preset === p.key ? ' active' : ''}`}
                  data-preset={p.key}
                  onClick={() => setPreset(p.key)}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {range.preset === 'custom' && (
            <div className="search-filter-row">
              <span className="search-filter-label" />
              <div className="search-custom-range">
                <input
                  type="date"
                  className="search-date"
                  aria-label="开始日期"
                  value={range.start ?? ''}
                  onChange={(e) =>
                    patchSearch({ range: { ...range, preset: 'custom', start: e.target.value } })
                  }
                />
                <span className="search-range-sep">至</span>
                <input
                  type="date"
                  className="search-date"
                  aria-label="结束日期"
                  value={range.end ?? ''}
                  onChange={(e) =>
                    patchSearch({ range: { ...range, preset: 'custom', end: e.target.value } })
                  }
                />
                {swappedCustomRange && <span className="search-range-note">起止已自动交换</span>}
              </div>
            </div>
          )}

          <div className="search-filter-row">
            <span className="search-filter-label">分类</span>
            <div className="search-chips" role="group" aria-label="分类筛选">
              {categories.map((c) => {
                const checked = checkedCategoryIds.includes(c.id)
                return (
                  <button
                    key={c.id}
                    type="button"
                    role="checkbox"
                    aria-checked={checked}
                    className={`search-chip${checked ? ' active' : ''}${c.visible ? '' : ' is-hidden'}`}
                    data-category={c.id}
                    title={c.visible ? c.name : `${c.name}（日历中已隐藏，勾选后仅纳入搜索结果）`}
                    onClick={() => toggleCategory(c.id)}
                  >
                    <span className="search-chip-dot" style={{ background: colorOf(c.color).dot }} />
                    {c.name}
                    {!c.visible && <span className="search-chip-note">隐藏</span>}
                  </button>
                )
              })}
              <button
                type="button"
                role="checkbox"
                aria-checked={checkedCategoryIds.includes(UNCATEGORIZED)}
                className={`search-chip${checkedCategoryIds.includes(UNCATEGORIZED) ? ' active' : ''}`}
                data-category={UNCATEGORIZED}
                onClick={() => toggleCategory(UNCATEGORIZED)}
              >
                未分类
              </button>
              {selectedCategoryIds !== undefined && (
                <button
                  type="button"
                  className="search-chip search-chip-reset"
                  data-category-reset="1"
                  title="清除手动选择，恢复跟随日历分类显隐"
                  onClick={() => patchSearch({ categoryIds: undefined })}
                >
                  按日历显隐
                </button>
              )}
            </div>
          </div>

          <div className="search-filter-row">
            <span className="search-filter-label">排序</span>
            <div className="search-sorts" role="group" aria-label="排序方式">
              {(
                [
                  ['time', '时间升序'],
                  ['relevance', '相关度']
                ] as Array<[SearchSortMode, string]>
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`search-sort${sort === key ? ' active' : ''}`}
                  data-sort={key}
                  onClick={() => patchSearch({ sort: key })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </div>

        <div className="search-results">
          {showInitial && (
            <>
              <div className="search-hint">
                输入关键词搜索标题、备注或地点；也可以直接用上方筛选浏览。
                <br />
                空格分隔多个关键词表示同时满足。
              </div>
              <div className="search-recent">
                <div className="search-recent-head">
                  <span>最近搜索</span>
                  {recent.length > 0 && (
                    <button
                      type="button"
                      className="search-recent-clear"
                      onClick={() => setRecent(clearRecentSearches())}
                    >
                      清空
                    </button>
                  )}
                </div>
                {recent.length === 0 && <div className="search-hint">暂无最近搜索。</div>}
                {recent.map((entry, i) => (
                  <div
                    key={`${entry.query}-${entry.range.preset}-${entry.range.start ?? ''}-${entry.range.end ?? ''}-${i}`}
                    className="search-recent-item"
                    onClick={() => restoreRecent(entry)}
                  >
                    <Icon name="clock" size={13} />
                    <span className="search-recent-query">{entry.query || '（无关键词）'}</span>
                    <span className="search-recent-meta">
                      {rangeLabel(entry.range)} · {categorySummary(entry.categoryIds, categories)}
                    </span>
                    <button
                      type="button"
                      className="search-recent-delete"
                      title="删除这条最近搜索"
                      onClick={(e) => {
                        e.stopPropagation()
                        setRecent(removeRecentSearch(recent, entry))
                      }}
                    >
                      <Icon name="x" size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </>
          )}

          {!showInitial && result.invalidRange && (
            <div className="search-hint">日期范围无效，请重新选择开始与结束日期。</div>
          )}

          {!showInitial && !result.invalidRange && result.truncated && (
            <div className="search-hint search-limit">仅显示前 100 条，请缩小范围</div>
          )}

          {!showInitial && !result.invalidRange && hits.length === 0 && (
            <div className="search-hint">
              {query.trim()
                ? `没有找到匹配「${query.trim()}」的日程。`
                : '当前筛选条件下没有日程。'}
            </div>
          )}

          {!showInitial &&
            hits.map((hit, i) => {
              const c = colorOfEvent(hit.event, categories)
              const day = new Date(hit.start)
              return (
                <div
                  key={hit.event.id}
                  ref={i === active ? activeRef : null}
                  className={`search-result${i === active ? ' active' : ''}`}
                  data-event-id={hit.event.id}
                  data-title={hit.event.title}
                  data-recurring={hit.recurring ? '1' : '0'}
                  onClick={() => jump(hit, true)}
                  onMouseMove={() => setActive(i)}
                >
                  <span className="search-dot" style={{ background: c.dot }} />
                  <span className="search-when">
                    {format(day, 'M/d')} {hit.event.allDay ? '全天' : fmtTime(day, settings.hour24)}
                  </span>
                  <div className="search-main">
                    <div className="search-title">
                      <Highlight text={hit.event.title} query={query} />
                      {hit.recurring && <span className="search-badge">重复</span>}
                    </div>
                    {hit.snippet && (
                      <div className="search-snippet">
                        <Highlight text={hit.snippet} query={query} />
                      </div>
                    )}
                  </div>
                  <button
                    className="search-jump"
                    title="只跳转到这一天"
                    onClick={(e) => {
                      e.stopPropagation()
                      jump(hit, false)
                    }}
                  >
                    <Icon name="calendar" size={13} />
                  </button>
                </div>
              )
            })}
        </div>

        <div className="search-foot">
          <span>
            <kbd>↑</kbd> <kbd>↓</kbd> 选择
          </span>
          <span>
            <kbd>Enter</kbd> 打开
          </span>
          <span>
            <kbd>Ctrl</kbd>+<kbd>Enter</kbd> 定位
          </span>
          <span>
            <kbd>←</kbd> <kbd>→</kbd> 时间
          </span>
          <span className="spacer" />
          <span>
            {result.invalidRange
              ? '范围无效'
              : showInitial
                ? 'Ctrl+F 搜索'
                : `${hits.length}${result.truncated ? '+' : ''} 条结果`}
          </span>
        </div>
      </div>
    </div>
  )
}
