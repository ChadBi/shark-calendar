import { useEffect, useMemo, useRef, useState } from 'react'
import type { CalendarEvent } from '../../../shared/types'
import { colorOf } from '../../../shared/defaults'
import { format, fmtTime, startOfDay } from '../lib/date'
import { highlightParts, searchEvents } from '../lib/search'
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

/**
 * 应用内全局搜索（Ctrl+F）。
 *
 * 点击结果会先把日历跳到事件所在日期，再打开编辑框；
 * 行尾的「定位」按钮只跳日期、不打开条目，方便只看上下文。
 */
export function SearchPanel(): React.ReactElement {
  const events = useApp((s) => s.events)
  const settings = useApp((s) => s.settings)
  const setSearchOpen = useApp((s) => s.setSearchOpen)
  const setCursor = useApp((s) => s.setCursor)
  const setView = useApp((s) => s.setView)
  const openEdit = useApp((s) => s.openEdit)

  const [query, setQuery] = useState('')
  const [active, setActive] = useState(0)
  const inputRef = useRef<HTMLInputElement>(null)
  const activeRef = useRef<HTMLDivElement>(null)

  const hits = useMemo(() => searchEvents(events, query), [events, query])

  useEffect(() => {
    inputRef.current?.focus()
  }, [])

  useEffect(() => {
    setActive(0)
  }, [query])

  useEffect(() => {
    if (active >= hits.length) setActive(Math.max(0, hits.length - 1))
  }, [hits.length, active])

  useEffect(() => {
    activeRef.current?.scrollIntoView({ block: 'nearest' })
  }, [active])

  const close = (): void => setSearchOpen(false)

  const jump = (event: CalendarEvent, open: boolean): void => {
    setCursor(startOfDay(new Date(event.start)))
    setView('day')
    close()
    if (open) openEdit(event)
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      close()
      return
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(hits.length - 1, i + 1))
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
      return
    }
    if (e.key === 'Enter' && hits[active]) {
      e.preventDefault()
      jump(hits[active].event, true)
    }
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
            onChange={(e) => setQuery(e.target.value)}
          />
          {query && (
            <button className="icon-btn plain" onClick={() => setQuery('')} title="清空">
              <Icon name="x" size={14} />
            </button>
          )}
          <kbd className="search-esc">Esc</kbd>
        </div>

        <div className="search-results">
          {query.trim() === '' && (
            <div className="search-hint">
              输入关键词开始搜索，空格分隔多个关键词表示同时满足。
              <br />
              可以搜到标题、备注与地点。
            </div>
          )}

          {query.trim() !== '' && hits.length === 0 && (
            <div className="search-hint">没有找到匹配「{query.trim()}」的日程。</div>
          )}

          {hits.map((hit, i) => {
            const c = colorOf(hit.event.color)
            const day = new Date(hit.event.start)
            return (
              <div
                key={hit.event.id}
                ref={i === active ? activeRef : null}
                className={`search-result${i === active ? ' active' : ''}`}
                onClick={() => jump(hit.event, true)}
                onMouseEnter={() => setActive(i)}
              >
                <span className="search-dot" style={{ background: c.dot }} />
                <span className="search-when">
                  {format(day, 'M/d')} {hit.event.allDay ? '全天' : fmtTime(day, settings.hour24)}
                </span>
                <div className="search-main">
                  <div className="search-title">
                    <Highlight text={hit.event.title} query={query} />
                    {hit.event.rrule && <span className="search-badge">重复</span>}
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
                    jump(hit.event, false)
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
          <span className="spacer" />
          <span>{hits.length > 0 ? `${hits.length} 条结果` : 'Ctrl+F 搜索'}</span>
        </div>
      </div>
    </div>
  )
}
