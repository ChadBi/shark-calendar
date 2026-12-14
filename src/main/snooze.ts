import type { SnoozeEntry } from '../shared/types'

/**
 * 稍后提醒队列的纯函数实现。
 *
 * 刻意不依赖 electron / 文件系统，原因有两个：
 * 1. scripts/test-snooze.mjs 可以直接 require 构建后的 out/main/snooze.js 做断言；
 * 2. 队列的所有边界（覆盖、次数上限、过期）都能脱离窗口单测。
 *
 * 队列语义：
 * - key 是 `eventId@instanceStartISO`，重复日程的每个实例各自独立；
 * - 同一 key 只有一条，重复入队以最后一次为准，但延后次数保留；
 * - 同一实例最多延后 MAX_SNOOZE_COUNT 次，到顶后 applySnooze 不再改变队列；
 * - triggerAt 超过 SNOOZE_EXPIRE_MS 的条目视为过期直接丢弃。
 */

/** 固定档位，不做自定义 */
export const SNOOZE_OPTIONS = [5, 15, 60] as const
export type SnoozeMinutes = (typeof SNOOZE_OPTIONS)[number]

/** 同一实例最多延后 3 次，第 3 次后只保留关闭 */
export const MAX_SNOOZE_COUNT = 3

/** 超过触发点 10 分钟以上丢弃；休眠唤醒在 10 分钟内补弹一次 */
export const SNOOZE_EXPIRE_MS = 10 * 60 * 1000

export function snoozeKey(eventId: string, instanceStartIso: string): string {
  return `${eventId}@${instanceStartIso}`
}

export function makeSnoozeEntry(
  eventId: string,
  instanceStart: string,
  triggerAtMs: number
): SnoozeEntry {
  return {
    key: snoozeKey(eventId, instanceStart),
    eventId,
    instanceStart,
    triggerAt: new Date(triggerAtMs).toISOString(),
    snoozeCount: 0
  }
}

/** 按触发时间排序；同一时刻保持传入顺序，保证串行展示稳定 */
function sortQueue(queue: SnoozeEntry[]): SnoozeEntry[] {
  return [...queue].sort(
    (a, b) => new Date(a.triggerAt).getTime() - new Date(b.triggerAt).getTime()
  )
}

/**
 * 入队 / 覆盖。
 * 同一实例再次触发时以新触发时间为准，但不重置已经用掉的延后次数，
 * 否则用户可以通过反复触发绕过 3 次上限。
 */
export function enqueueSnooze(queue: SnoozeEntry[], entry: SnoozeEntry): SnoozeEntry[] {
  const existing = queue.find((q) => q.key === entry.key)
  const merged: SnoozeEntry = existing
    ? { ...entry, snoozeCount: Math.max(existing.snoozeCount, entry.snoozeCount) }
    : entry
  return sortQueue([...queue.filter((q) => q.key !== entry.key), merged])
}

/**
 * 延后一次。
 * 「重复点延后以最后一次为准，次数累加」：每调用一次就 +1，并把触发时间改成
 * now + minutes；到次数上限后原样返回，界面只应再提供关闭。
 */
export function applySnooze(
  queue: SnoozeEntry[],
  key: string,
  minutes: number,
  nowMs: number
): SnoozeEntry[] {
  if (!SNOOZE_OPTIONS.includes(minutes as SnoozeMinutes)) return queue
  const current = queue.find((q) => q.key === key)
  if (!current || current.snoozeCount >= MAX_SNOOZE_COUNT) return queue

  const next: SnoozeEntry = {
    ...current,
    snoozeCount: current.snoozeCount + 1,
    triggerAt: new Date(nowMs + minutes * 60_000).toISOString()
  }
  return sortQueue([...queue.filter((q) => q.key !== key), next])
}

export function dismissSnooze(queue: SnoozeEntry[], key: string): SnoozeEntry[] {
  return queue.filter((q) => q.key !== key)
}

/** 丢弃超过触发点 10 分钟以上的条目；时间非法的条目一并丢弃 */
export function pruneExpiredSnooze(queue: SnoozeEntry[], nowMs: number): SnoozeEntry[] {
  return queue.filter((q) => {
    const at = new Date(q.triggerAt).getTime()
    if (Number.isNaN(at)) return false
    return at >= nowMs - SNOOZE_EXPIRE_MS
  })
}

/** 到点且最早的一条；没有到点条目时返回 null */
export function dueSnooze(queue: SnoozeEntry[], nowMs: number): SnoozeEntry | null {
  let due: SnoozeEntry | null = null
  for (const q of queue) {
    const at = new Date(q.triggerAt).getTime()
    if (Number.isNaN(at) || at > nowMs) continue
    if (!due || at < new Date(due.triggerAt).getTime()) due = q
  }
  return due
}

export function canSnooze(entry: SnoozeEntry): boolean {
  return entry.snoozeCount < MAX_SNOOZE_COUNT
}
