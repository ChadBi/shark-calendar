import type { CalendarCategory, CalendarEvent } from '../../../shared/types'
import { colorOf } from '../../../shared/defaults'

export function findCategory(
  categories: CalendarCategory[],
  id: string | undefined
): CalendarCategory | undefined {
  if (!id) return undefined
  return categories.find((c) => c.id === id)
}

/**
 * 事件最终显示的颜色：分类颜色优先，未分类时回退到事件自身的颜色。
 * 分类被删掉但事件还残留 categoryId 时同样回退，避免界面出现无色事件。
 */
export function colorOfEvent(event: CalendarEvent, categories: CalendarCategory[]) {
  const category = findCategory(categories, event.categoryId)
  return colorOf(category?.color ?? event.color)
}

/** 隐藏分类里的日程不进入视图；未分类事件始终可见 */
export function filterVisibleEvents(
  events: CalendarEvent[],
  categories: CalendarCategory[]
): CalendarEvent[] {
  const hidden = new Set(categories.filter((c) => !c.visible).map((c) => c.id))
  if (hidden.size === 0) return events
  return events.filter((e) => !e.categoryId || !hidden.has(e.categoryId))
}
