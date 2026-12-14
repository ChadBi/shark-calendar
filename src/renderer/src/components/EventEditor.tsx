import { useEffect, useMemo, useRef, useState } from 'react'
import type { EventColor } from '../../../shared/types'
import { EVENT_COLORS, colorOf } from '../../../shared/defaults'
import { durationLabel, format } from '../lib/date'
import type { EditorDraft } from '../store'
import { useApp } from '../store'
import { Icon } from './Icon'

interface Props {
  draft: EditorDraft
  onSave: (d: EditorDraft) => void
  onDelete?: (id: string) => void
  onClose: () => void
}

const toDateStr = (d: Date): string => format(d, 'yyyy-MM-dd')
const toTimeStr = (d: Date): string => format(d, 'HH:mm')

/** 常用的重复规则。刻意只做这几种，不做完整 RRULE 编辑器 */
const REPEAT_OPTIONS: Array<{ label: string; rule: string }> = [
  { label: '不重复', rule: '' },
  { label: '每天', rule: 'FREQ=DAILY' },
  { label: '每周', rule: 'FREQ=WEEKLY' },
  { label: '工作日', rule: 'FREQ=WEEKLY;BYDAY=MO,TU,WE,TH,FR' },
  { label: '每月', rule: 'FREQ=MONTHLY' },
  { label: '每年', rule: 'FREQ=YEARLY' }
]

export function EventEditor({ draft, onSave, onDelete, onClose }: Props): React.ReactElement {
  const [title, setTitle] = useState(draft.title)
  const [dateStr, setDateStr] = useState(toDateStr(draft.start))
  const [startStr, setStartStr] = useState(toTimeStr(draft.start))
  const [endStr, setEndStr] = useState(toTimeStr(draft.end))
  const [allDay, setAllDay] = useState(draft.allDay)
  const [color, setColor] = useState<EventColor>(draft.color)
  const [categoryId, setCategoryId] = useState(draft.categoryId ?? '')
  const [notes, setNotes] = useState(draft.notes ?? '')
  const [repeat, setRepeat] = useState(draft.rrule ?? '')
  const [repeatUntil, setRepeatUntil] = useState(draft.rruleUntil ?? '')
  const titleRef = useRef<HTMLInputElement>(null)

  const sources = useApp((s) => s.sources)
  const categories = useApp((s) => s.categories)
  const hideInstance = useApp((s) => s.hideInstance)

  const readOnly = !!draft.readOnly
  const sourceName = draft.sourceId ? sources.find((s) => s.id === draft.sourceId)?.name : undefined
  const orderedCategories = useMemo(
    () => [...categories].sort((a, b) => a.order - b.order),
    [categories]
  )
  const selectedCategory = orderedCategories.find((c) => c.id === categoryId)

  useEffect(() => {
    titleRef.current?.focus()
    if (!readOnly) titleRef.current?.select()
  }, [readOnly])

  // 结束时间早于开始时间 → 视为跨到次日，这是用户最自然的意图
  const { start, end } = useMemo(() => {
    const [y, m, d] = dateStr.split('-').map(Number)
    const [sh, sm] = startStr.split(':').map(Number)
    const [eh, em] = endStr.split(':').map(Number)
    if (allDay) {
      const s = new Date(y, m - 1, d, 0, 0, 0, 0)
      return { start: s, end: new Date(s.getTime() + 86400000) }
    }
    const s = new Date(y, m - 1, d, sh || 0, sm || 0, 0, 0)
    let e = new Date(y, m - 1, d, eh || 0, em || 0, 0, 0)
    if (e.getTime() <= s.getTime()) e = new Date(e.getTime() + 86400000)
    return { start: s, end: e }
  }, [dateStr, startStr, endStr, allDay])

  const commit = (): void => {
    onSave({
      id: draft.id,
      title: title.trim() || '未命名事件',
      start,
      end,
      allDay,
      color,
      categoryId: categoryId || undefined,
      notes: notes.trim() || undefined,
      // 截止日按本地时间存，避免 toISOString 把日期推到前一天
      rrule: repeat || undefined,
      rruleUntil: repeat && repeatUntil ? `${repeatUntil}T23:59:59` : undefined,
      recurringMasterId: draft.recurringMasterId
    })
  }

  /** 订阅事件不能改，但可以复制一份成自己的事件 */
  const duplicateAsLocal = (): void => {
    onSave({
      title: `${title}（副本）`,
      start,
      end,
      allDay,
      color,
      categoryId: categoryId || undefined,
      notes: notes.trim() || undefined
    })
  }

  /** 重复会议里只取消这一场：写进订阅黑名单，下次同步不会再生成 */
  const skipThisOccurrence = (): void => {
    if (!draft.sourceId || !draft.externalId) return
    void hideInstance(draft.sourceId, `${draft.externalId}:${draft.start.toISOString()}`)
    onClose()
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      if (!readOnly) commit()
    }
  }

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
      onKeyDown={onKeyDown}
    >
      <div className="modal" onKeyDown={onKeyDown}>
        <div className="modal-head">
          <h2>{readOnly ? '查看事件' : draft.id ? '编辑事件' : '新建事件'}</h2>
          <button className="icon-btn plain" onClick={onClose} title="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="modal-body">
          {readOnly && (
            <div className="readonly-banner">
              <Icon name="link" size={13} />
              <span>来自订阅《{sourceName ?? '外部日历'}》，只读。要修改请到原日历里操作。</span>
            </div>
          )}

          {draft.recurringMasterId && (
            <div className="readonly-banner">
              <Icon name="refresh" size={13} />
              <span>这是重复事件中的一场。修改会应用到整个系列。</span>
            </div>
          )}

          <input
            ref={titleRef}
            className="title-input"
            placeholder="要做什么？"
            value={title}
            readOnly={readOnly}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault()
                commit()
              }
            }}
          />

          <div className="field-row">
            <span className="field-label">日期</span>
            <input
              type="date"
              className="input"
              style={{ flex: 1 }}
              value={dateStr}
              disabled={readOnly}
              onChange={(e) => setDateStr(e.target.value)}
            />
            <button
              className="btn ghost"
              disabled={readOnly}
              onClick={() => {
                const t = new Date()
                setDateStr(toDateStr(t))
              }}
            >
              今天
            </button>
          </div>

          {!allDay && (
            <div className="field-row">
              <span className="field-label">时间</span>
              <input
                type="time"
                className="input"
                style={{ flex: 1 }}
                value={startStr}
                disabled={readOnly}
                onChange={(e) => setStartStr(e.target.value)}
              />
              <span style={{ color: 'var(--text-3)' }}>–</span>
              <input
                type="time"
                className="input"
                style={{ flex: 1 }}
                value={endStr}
                disabled={readOnly}
                onChange={(e) => setEndStr(e.target.value)}
              />
              <span style={{ fontSize: 11.5, color: 'var(--text-3)', width: 62, textAlign: 'right' }}>
                {durationLabel(start, end)}
              </span>
            </div>
          )}

          <div className="field-row">
            <span className="field-label">分类</span>
            <select
              className="input"
              style={{ flex: 1 }}
              value={categoryId}
              disabled={readOnly}
              onChange={(e) => setCategoryId(e.target.value)}
            >
              <option value="">未分类</option>
              {orderedCategories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            {selectedCategory && (
              <span className="cat-hint">
                <span className="cat-dot" style={{ background: colorOf(selectedCategory.color).dot }} />
                颜色跟随分类
              </span>
            )}
          </div>

          <div className="field-row">
            <span className="field-label">全天</span>
            <button
              className={`switch${allDay ? ' on' : ''}`}
              onClick={() => setAllDay((v) => !v)}
              disabled={readOnly}
              aria-pressed={allDay}
            />
            <span className="spacer" />
            {!categoryId && (
              <>
                <span className="field-label" style={{ width: 'auto' }}>
                  颜色
                </span>
                <div className="color-row">
                  {EVENT_COLORS.map((c) => (
                    <button
                      key={c.key}
                      className={`color-dot${color === c.key ? ' active' : ''}`}
                      style={{ background: c.dot, color: c.dot }}
                      onClick={() => setColor(c.key as EventColor)}
                      disabled={readOnly}
                      title={c.label}
                    />
                  ))}
                </div>
              </>
            )}
          </div>

          {!readOnly && (
            <>
              <div className="field-row">
                <span className="field-label">重复</span>
                <select
                  className="input"
                  style={{ flex: 1 }}
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                >
                  {REPEAT_OPTIONS.map((o) => (
                    <option key={o.label} value={o.rule}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </div>

              {repeat && (
                <div className="field-row">
                  <span className="field-label">截止</span>
                  <input
                    type="date"
                    className="input"
                    style={{ flex: 1 }}
                    value={repeatUntil}
                    onChange={(e) => setRepeatUntil(e.target.value)}
                  />
                  <button className="btn ghost" onClick={() => setRepeatUntil('')}>
                    一直重复
                  </button>
                </div>
              )}
            </>
          )}

          <div>
            <textarea
              className="textarea"
              placeholder="备注（可选）"
              value={notes}
              readOnly={readOnly}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="modal-foot">
          {readOnly ? (
            <>
              <button className="btn" onClick={skipThisOccurrence} title="本次不再显示，下次同步也不会再出现">
                忽略此次
              </button>
              <span className="spacer" />
              <button className="btn" onClick={duplicateAsLocal} title="复制成一条属于你自己的事件">
                <Icon name="plus" size={13} />
                复制为我的事件
              </button>
              <button className="btn primary" onClick={onClose}>
                关闭
              </button>
            </>
          ) : (
            <>
              {draft.id && onDelete && (
                <button className="btn danger" onClick={() => onDelete(draft.id!)}>
                  <Icon name="trash" size={13} />
                  删除
                </button>
              )}
              <span className="spacer" />
              <span style={{ fontSize: 11, color: 'var(--text-3)' }}>
                <kbd>Ctrl</kbd> + <kbd>Enter</kbd> 保存
              </span>
              <button className="btn" onClick={onClose}>
                取消
              </button>
              <button className="btn primary" onClick={commit}>
                <Icon name="check" size={13} strokeWidth={2.4} />
                保存
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  )
}
