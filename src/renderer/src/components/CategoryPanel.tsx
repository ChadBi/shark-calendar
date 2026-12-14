import { useState } from 'react'
import type { EventColor } from '../../../shared/types'
import { EVENT_COLORS, colorOf } from '../../../shared/defaults'
import { useApp } from '../store'
import { Icon } from './Icon'

/** 设置面板里的「日历分类」管理区块 */
export function CategoryPanel(): React.ReactElement {
  const categories = useApp((s) => s.categories)
  const addCategory = useApp((s) => s.addCategory)
  const updateCategory = useApp((s) => s.updateCategory)
  const deleteCategory = useApp((s) => s.deleteCategory)

  const [adding, setAdding] = useState(false)
  const [name, setName] = useState('')
  const [color, setColor] = useState<EventColor>('blue')

  const ordered = [...categories].sort((a, b) => a.order - b.order)

  const submit = (): void => {
    const text = name.trim()
    if (!text) return
    void addCategory(text, color)
    setName('')
    setAdding(false)
  }

  return (
    <div className="sidebar-section">
      <div className="sidebar-title" style={{ padding: '0 0 8px' }}>
        <span>日历分类</span>
        <button
          className="btn ghost"
          style={{ height: 24, fontSize: 11.5 }}
          onClick={() => setAdding((v) => !v)}
        >
          <Icon name="plus" size={12} />
          添加
        </button>
      </div>

      {adding && (
        <div className="cat-form">
          <input
            className="input"
            placeholder="分类名称，如：健身"
            value={name}
            autoFocus
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                submit()
              }
            }}
          />
          <div className="cat-form-foot">
            <div className="cat-swatches">
              {EVENT_COLORS.map((c) => (
                <button
                  key={c.key}
                  className={`cat-swatch${color === c.key ? ' active' : ''}`}
                  style={{ background: c.dot, color: c.dot }}
                  onClick={() => setColor(c.key as EventColor)}
                  title={c.label}
                />
              ))}
            </div>
            <span className="spacer" />
            <button className="btn" onClick={() => setAdding(false)}>
              取消
            </button>
            <button className="btn primary" onClick={submit} disabled={!name.trim()}>
              添加
            </button>
          </div>
        </div>
      )}

      {ordered.length === 0 && !adding && (
        <div className="setting-desc" style={{ padding: '2px 0 6px', lineHeight: 1.7 }}>
          还没有分类。添加工作 / 个人 / 家庭等分组后，可以给日程归类，并按分类整体显示或隐藏。
        </div>
      )}

      {ordered.map((c) => (
        <div className="cat-manage" key={c.id}>
          <span className="category-dot" style={{ background: colorOf(c.color).dot }} />
          <input
            className="cat-name-input"
            defaultValue={c.name}
            key={c.id}
            title="回车或失焦保存"
            onBlur={(e) => {
              const value = e.target.value.trim()
              if (value && value !== c.name) void updateCategory(c.id, { name: value })
              else e.target.value = c.name
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault()
                ;(e.target as HTMLInputElement).blur()
              }
            }}
          />
          <div className="cat-swatches">
            {EVENT_COLORS.map((col) => (
              <button
                key={col.key}
                className={`cat-swatch${c.color === col.key ? ' active' : ''}`}
                style={{ background: col.dot, color: col.dot }}
                onClick={() => void updateCategory(c.id, { color: col.key as EventColor })}
                title={`改为${col.label}色`}
              />
            ))}
          </div>
          <button
            className={`category-eye${c.visible ? '' : ' off'}`}
            onClick={() => void updateCategory(c.id, { visible: !c.visible })}
            title={c.visible ? `隐藏「${c.name}」` : `显示「${c.name}」`}
          >
            <Icon name={c.visible ? 'eye' : 'eyeOff'} size={13} />
          </button>
          <button
            className="icon-btn plain"
            title="删除分类（事件退回未分类）"
            onClick={() => void deleteCategory(c.id)}
          >
            <Icon name="trash" size={13} />
          </button>
        </div>
      ))}

      <div className="setting-desc" style={{ padding: '6px 0 0', lineHeight: 1.6 }}>
        隐藏分类只会影响日历显示，不会删除事件；删除分类后事件退回「未分类」。
      </div>
    </div>
  )
}
