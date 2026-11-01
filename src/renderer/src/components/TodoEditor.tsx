import { useEffect, useRef, useState } from 'react'
import type { Todo } from '../../../shared/types'
import { Icon } from './Icon'

interface Props {
  todo: Todo
  onSave: (patch: Partial<Pick<Todo, 'title' | 'done' | 'dueAt' | 'notes'>>) => void
  onDelete: (id: string) => void
  onClose: () => void
}

/**
 * 待办编辑弹窗。
 * 从日历上点「待办映射出来的全天事件」进来时用它，
 * 避免用户改了半天才发现改的是事件的字段、而待办本身没动。
 */
export function TodoEditor({ todo, onSave, onDelete, onClose }: Props): React.ReactElement {
  const [title, setTitle] = useState(todo.title)
  const [done, setDone] = useState(todo.done)
  const [dueAt, setDueAt] = useState(todo.dueAt ?? '')
  const [notes, setNotes] = useState(todo.notes ?? '')
  const titleRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    titleRef.current?.focus()
    titleRef.current?.select()
  }, [])

  const commit = (): void => {
    onSave({
      title: title.trim() || todo.title,
      done,
      dueAt: dueAt || undefined,
      notes: notes.trim() || undefined
    })
  }

  const onKeyDown = (e: React.KeyboardEvent): void => {
    if (e.key === 'Escape') {
      e.stopPropagation()
      onClose()
    }
    if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) {
      e.preventDefault()
      commit()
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
          <h2>编辑待办</h2>
          <button className="icon-btn plain" onClick={onClose} title="关闭">
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="modal-body">
          <input
            ref={titleRef}
            className="title-input"
            placeholder="要做的事"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.metaKey && !e.ctrlKey) {
                e.preventDefault()
                commit()
              }
            }}
          />

          <div className="field-row">
            <span className="field-label">已完成</span>
            <button
              className={`switch${done ? ' on' : ''}`}
              onClick={() => setDone((v) => !v)}
              aria-pressed={done}
            />
            <span className="spacer" />
            <span className="field-label" style={{ width: 'auto' }}>
              截止日
            </span>
            <input
              type="date"
              className="input"
              style={{ width: 150 }}
              value={dueAt}
              onChange={(e) => setDueAt(e.target.value)}
            />
          </div>

          <div>
            <textarea
              className="textarea"
              placeholder="备注（可选）"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />
          </div>

          <div style={{ fontSize: 11.5, color: 'var(--text-3)', lineHeight: 1.6 }}>
            填了截止日，这条待办会作为全天事项出现在当天日历里；标为完成后就不再占日历。
          </div>
        </div>

        <div className="modal-foot">
          <button className="btn danger" onClick={() => onDelete(todo.id)}>
            <Icon name="trash" size={13} />
            删除
          </button>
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
        </div>
      </div>
    </div>
  )
}
