import { useEffect, useMemo } from 'react'
import { useApp } from './store'
import { Sidebar } from './components/Sidebar'
import { MonthView } from './components/MonthView'
import { TimeGrid } from './components/TimeGrid'
import { EventEditor } from './components/EventEditor'
import { QuickAdd } from './components/QuickAdd'
import { SettingsPanel } from './components/SettingsPanel'
import { TodoEditor } from './components/TodoEditor'
import { WelcomeGuide } from './components/WelcomeGuide'
import { SearchPanel } from './components/SearchPanel'
import { Icon } from './components/Icon'
import { colorOfEvent, filterVisibleEvents } from './lib/category'
import type { CalendarEvent, ViewMode } from '../../shared/types'
import {
  durationLabel,
  endOfDay,
  eventsOnDay,
  fmtDayLabel,
  fmtTime,
  monthMatrix,
  startOfDay,
  viewTitle,
  weekDays
} from './lib/date'
import { expandRecurring } from './lib/recur'
import { todosAsEvents } from './lib/todo'

const VIEWS: Array<{ key: ViewMode; label: string }> = [
  { key: 'month', label: '月' },
  { key: 'week', label: '周' },
  { key: 'day', label: '日' }
]

export default function App(): React.ReactElement {
  const ready = useApp((s) => s.ready)
  const events = useApp((s) => s.events)
  const todos = useApp((s) => s.todos)
  const categories = useApp((s) => s.categories)
  const settings = useApp((s) => s.settings)
  const view = useApp((s) => s.view)
  const cursor = useApp((s) => s.cursor)
  const editing = useApp((s) => s.editing)
  const settingsOpen = useApp((s) => s.settingsOpen)
  const quickAddOpen = useApp((s) => s.quickAddOpen)
  const searchOpen = useApp((s) => s.searchOpen)
  const toast = useApp((s) => s.toast)

  const init = useApp((s) => s.init)
  const setView = useApp((s) => s.setView)
  const setCursor = useApp((s) => s.setCursor)
  const step = useApp((s) => s.step)
  const goToday = useApp((s) => s.goToday)
  const openNew = useApp((s) => s.openNew)
  const openEdit = useApp((s) => s.openEdit)
  const closeEditor = useApp((s) => s.closeEditor)
  const saveEvent = useApp((s) => s.saveEvent)
  const rescheduleEvent = useApp((s) => s.rescheduleEvent)
  const removeEvent = useApp((s) => s.removeEvent)
  const setSettingsOpen = useApp((s) => s.setSettingsOpen)
  const setQuickAddOpen = useApp((s) => s.setQuickAddOpen)
  const setSearchOpen = useApp((s) => s.setSearchOpen)
  const addTodo = useApp((s) => s.addTodo)
  const toggleTodo = useApp((s) => s.toggleTodo)
  const deleteTodo = useApp((s) => s.deleteTodo)
  const updateTodo = useApp((s) => s.updateTodo)
  const updateCategory = useApp((s) => s.updateCategory)
  const editingTodo = useApp((s) => s.editingTodo)
  const openTodoEditor = useApp((s) => s.openTodoEditor)
  const closeTodoEditor = useApp((s) => s.closeTodoEditor)
  const saveTodoDraft = useApp((s) => s.saveTodoDraft)
  const patchSettings = useApp((s) => s.patchSettings)

  useEffect(() => {
    void init()
  }, [init])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      const tag = (e.target as HTMLElement | null)?.tagName
      const typing = tag === 'INPUT' || tag === 'TEXTAREA'

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setQuickAddOpen(true)
        return
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
        e.preventDefault()
        setSearchOpen(true)
        return
      }
      if (typing || editing) return

      switch (e.key) {
        case 'n':
        case 'N':
          e.preventDefault()
          openNew()
          break
        case 't':
        case 'T':
          e.preventDefault()
          goToday()
          break
        case '1':
          setView('month')
          break
        case '2':
          setView('week')
          break
        case '3':
          setView('day')
          break
        case 'ArrowLeft':
          e.preventDefault()
          step(-1)
          break
        case 'ArrowRight':
          e.preventDefault()
          step(1)
          break
        default:
          break
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [editing, goToday, openNew, setQuickAddOpen, setSearchOpen, setView, step])

  const openDay = (d: Date): void => {
    setCursor(d)
    setView('day')
  }

  /** 待办的截止日映射成全天事件，和真实事件一起参与渲染 */
  const todoEvents = useMemo(() => todosAsEvents(todos), [todos])

  /** 各分类的事件条数；隐藏的分类也要能看到数量，所以统计原始 events */
  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {}
    for (const e of events) {
      if (!e.categoryId) continue
      counts[e.categoryId] = (counts[e.categoryId] ?? 0) + 1
    }
    return counts
  }, [events])

  /** 未展开的原始集合：先按分类显隐过滤，再合并待办伪事件 */
  const rawEvents = useMemo(
    () => [...filterVisibleEvents(events, categories), ...todoEvents],
    [events, todoEvents, categories]
  )

  /** 当前视图的可见时间范围，用于展开重复事件 */
  const viewEvents = useMemo(() => {
    let from: Date
    let to: Date
    if (view === 'month') {
      const days = monthMatrix(cursor, settings.weekStartsOn)
      from = startOfDay(days[0])
      to = endOfDay(days[41])
    } else if (view === 'week') {
      const days = weekDays(cursor, settings.weekStartsOn)
      from = startOfDay(days[0])
      to = endOfDay(days[6])
    } else {
      from = startOfDay(cursor)
      to = endOfDay(cursor)
    }
    return expandRecurring(rawEvents, from, to)
  }, [rawEvents, view, cursor, settings.weekStartsOn])

  /** 点开某条：待办映射出来的事件要回到待办编辑，不能进事件编辑 */
  const handleEdit = (ev: CalendarEvent): void => {
    if (ev.todoId) {
      openTodoEditor(ev.todoId)
      return
    }
    openEdit(ev)
  }

  const dayEvents = useMemo(
    () => (view === 'day' ? eventsOnDay(viewEvents, cursor) : []),
    [view, viewEvents, cursor]
  )

  // 空日历 + 没看过引导 → 弹一次；老用户升级时迁移里已标记为看过
  const showGuide = ready && !settings.onboarded && events.length === 0 && todos.length === 0

  const dismissGuide = (): void => {
    void patchSettings({ onboarded: true })
  }

  if (!ready) {
    return <div style={{ display: 'grid', placeItems: 'center', height: '100vh', color: '#8b93a1' }}>加载中…</div>
  }

  return (
    <div className="app-shell">
      <Sidebar
        events={rawEvents}
        todos={todos}
        categories={categories}
        categoryCounts={categoryCounts}
        cursor={cursor}
        weekStartsOn={settings.weekStartsOn}
        hour24={settings.hour24}
        onJump={openDay}
        onEdit={handleEdit}
        onNew={() => openNew()}
        onOpenSettings={() => setSettingsOpen(true)}
        onToggleWidget={() => void window.api.toggleWidget()}
        onToggleCategory={(id, visible) => void updateCategory(id, { visible })}
        onAddTodo={(title) => void addTodo(title)}
        onToggleTodo={(id, done) => void toggleTodo(id, done)}
        onDeleteTodo={(id) => void deleteTodo(id)}
        onSetTodoDue={(id, due) => void updateTodo(id, { dueAt: due })}
      />

      <main className="main">
        <div className="toolbar">
          <div className="toolbar-title">{viewTitle(cursor, view)}</div>

          <div className="nav-group">
            <button className="icon-btn" onClick={() => step(-1)} title="上一页">
              <Icon name="chevronLeft" size={14} />
            </button>
            <button className="btn ghost" style={{ height: 24 }} onClick={goToday} title="回到今天 (T)">
              今天
            </button>
            <button className="icon-btn" onClick={() => step(1)} title="下一页">
              <Icon name="chevronRight" size={14} />
            </button>
          </div>

          <div className="spacer" />

          <button className="icon-btn" onClick={() => setSearchOpen(true)} title="搜索 (Ctrl+F)">
            <Icon name="search" size={15} />
          </button>

          <div className="segmented">
            {VIEWS.map((v) => (
              <button
                key={v.key}
                className={view === v.key ? 'active' : ''}
                onClick={() => setView(v.key)}
                title={`${v.label}视图 (${VIEWS.indexOf(v) + 1})`}
              >
                {v.label}
              </button>
            ))}
          </div>

          <button className="btn" onClick={() => setQuickAddOpen(true)} title="快速添加 (Ctrl+K)">
            <Icon name="clock" size={13} />
            快速添加
          </button>

          <button className="btn primary" onClick={() => openNew()} title="新建事件 (N)">
            <Icon name="plus" size={14} strokeWidth={2.4} />
            新建
          </button>
        </div>

        <div className="view-area">
          {view === 'month' && (
            <MonthView
              events={viewEvents}
              categories={categories}
              cursor={cursor}
              weekStartsOn={settings.weekStartsOn}
              hour24={settings.hour24}
              onNew={openNew}
              onEdit={handleEdit}
              onOpenDay={openDay}
            />
          )}

          {view === 'week' && (
            <TimeGrid
              events={viewEvents}
              categories={categories}
              days={weekDays(cursor, settings.weekStartsOn)}
              hour24={settings.hour24}
              onNew={openNew}
              onEdit={handleEdit}
              onOpenDay={openDay}
              onReschedule={(ev, s, e) => void rescheduleEvent(ev, s, e)}
            />
          )}

          {view === 'day' && (
            <div className="day-layout">
              <TimeGrid
                events={viewEvents}
                categories={categories}
                days={[startOfDay(cursor)]}
                hour24={settings.hour24}
                bare
                onNew={openNew}
                onEdit={handleEdit}
                onOpenDay={openDay}
                onReschedule={(ev, s, e) => void rescheduleEvent(ev, s, e)}
              />

              <div className="day-panel">
                <h3>{fmtDayLabel(cursor)}</h3>
                <div className="muted">
                  {dayEvents.length === 0 ? '这一天还是空的。' : `共 ${dayEvents.length} 项安排`}
                </div>

                <div className="detail-list">
                  {dayEvents.map((ev) => {
                    const c = colorOfEvent(ev, categories)
                    return (
                      <div key={ev.id} className="detail-item" onClick={() => openEdit(ev)}>
                        <div className="detail-time">
                          {ev.allDay ? '全天' : fmtTime(new Date(ev.start), settings.hour24)}
                        </div>
                        <div style={{ minWidth: 0, flex: 1 }}>
                          <div style={{ fontWeight: 550, wordBreak: 'break-word' }}>{ev.title}</div>
                          <div style={{ fontSize: 11.5, color: 'var(--text-3)', marginTop: 1 }}>
                            {ev.allDay ? '' : durationLabel(new Date(ev.start), new Date(ev.end))}
                            {ev.notes ? ` · ${ev.notes.slice(0, 24)}` : ''}
                          </div>
                        </div>
                        <span
                          style={{
                            width: 6,
                            height: 6,
                            borderRadius: '50%',
                            background: c.dot,
                            marginTop: 6,
                            flex: 'none'
                          }}
                        />
                      </div>
                    )
                  })}
                </div>

                <button
                  className="btn"
                  style={{ marginTop: 14, width: '100%', justifyContent: 'center' }}
                  onClick={() => openNew(startOfDay(cursor))}
                >
                  <Icon name="plus" size={13} />
                  在这天新建
                </button>
              </div>
            </div>
          )}
        </div>
      </main>

      {editing && (
        <EventEditor
          draft={editing}
          onSave={saveEvent}
          onDelete={removeEvent}
          onClose={closeEditor}
        />
      )}
      {editingTodo && (
        <TodoEditor
          todo={editingTodo}
          onSave={saveTodoDraft}
          onDelete={(id) => {
            void deleteTodo(id)
            closeTodoEditor()
          }}
          onClose={closeTodoEditor}
        />
      )}
      {quickAddOpen && <QuickAdd />}
      {searchOpen && <SearchPanel />}
      {settingsOpen && <SettingsPanel />}
      {showGuide && (
        <WelcomeGuide
          onDismiss={dismissGuide}
          onNewEvent={() => {
            dismissGuide()
            openNew()
          }}
          onOpenSettings={() => {
            dismissGuide()
            setSettingsOpen(true)
          }}
        />
      )}
      {toast && <div className="toast">{toast}</div>}
    </div>
  )
}
