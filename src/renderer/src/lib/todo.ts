import type { CalendarEvent, Todo } from '../../../shared/types'

/**
 * 把待办的截止日映射成一条「全天事件」，让它能出现在日历里。
 *
 * 为什么用伪事件而不是真的写一条 CalendarEvent：
 * - 待办改期只需要改 todo.dueAt 一处，不会出现"日历上有、待办里没有"的漂移
 * - 伪事件带 `todoId`，点击时能准确回到待办编辑
 *
 * 已完成的待办不进日历：日历回答的是"还要做什么"。
 */
export function todoAsEvent(t: Todo): CalendarEvent | null {
  if (!t.dueAt || t.done) return null

  const [y, m, d] = t.dueAt.split('-').map(Number)
  if (!y || !m || !d) return null

  const start = new Date(y, m - 1, d, 0, 0, 0, 0)
  if (Number.isNaN(start.getTime())) return null

  return {
    id: `todo:${t.id}`,
    todoId: t.id,
    title: t.title,
    start: start.toISOString(),
    end: new Date(start.getTime() + 86_400_000).toISOString(),
    allDay: true,
    color: 'amber',
    notes: t.notes,
    createdAt: t.createdAt,
    updatedAt: t.updatedAt,
    rev: t.rev,
    // 伪事件本身不可编辑，所有修改都落到待办上
    readOnly: true
  }
}

/** 批量转换，过滤掉没有截止日或已完成的 */
export function todosAsEvents(todos: Todo[]): CalendarEvent[] {
  const out: CalendarEvent[] = []
  for (const t of todos) {
    const ev = todoAsEvent(t)
    if (ev) out.push(ev)
  }
  return out
}
