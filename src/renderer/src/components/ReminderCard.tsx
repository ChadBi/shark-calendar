import { useEffect, useState } from 'react'
import type { ReminderCardPayload } from '../../../shared/types'
import { Icon } from './Icon'

function fmtClock(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '--:--'
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/**
 * 右下角稍后提醒卡。
 *
 * 数据完全由主进程推过来（当前活动的一条），渲染层不自己维护队列：
 * 串行、次数上限、过期都发生在主进程，卡片只是「当前这一条」的视图。
 */
export function ReminderCard(): React.ReactElement {
  const [payload, setPayload] = useState<ReminderCardPayload | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    // 窗口可能先于 / 晚于 show 事件加载，挂载时主动拉一次当前活动提醒
    void window.api.getActiveReminder().then((p) => {
      if (p) {
        setPayload(p)
        setBusy(false)
      }
    })

    const offShow = window.api.onReminderShow((p) => {
      setPayload(p)
      setBusy(false)
    })
    const offHide = window.api.onReminderHide(() => {
      setPayload(null)
      setBusy(false)
    })
    return () => {
      offShow()
      offHide()
    }
  }, [])

  if (!payload) return <div className="rc-empty" />

  const exhausted = payload.snoozeCount >= payload.maxSnoozeCount

  const act = (fn: () => Promise<void>): void => {
    if (busy) return
    setBusy(true)
    void fn()
  }

  return (
    <div className="rc-card">
      <div className="rc-accent" />

      <div className="rc-head">
        <span className="rc-badge">
          <Icon name="clock" size={12} />
          日程提醒
        </span>
        <span className="rc-time">{fmtClock(payload.start)}</span>
        <button
          className="rc-close-icon"
          title="关闭"
          aria-label="关闭提醒"
          onClick={() => act(() => window.api.dismissReminder(payload.key))}
        >
          <Icon name="x" size={13} />
        </button>
      </div>

      <div className="rc-title" title={payload.title}>
        {payload.title}
      </div>
      {payload.notes && <div className="rc-notes">{payload.notes}</div>}

      <div className="rc-foot">
        {exhausted ? (
          <span className="rc-exhausted">
            已延后 {payload.snoozeCount} 次，本次只能关闭
          </span>
        ) : (
          <>
            <div className="rc-options">
              {payload.options.map((m) => (
                <button
                  key={m}
                  className="rc-snooze"
                  data-minutes={m}
                  disabled={busy}
                  onClick={() => act(() => window.api.snoozeReminder(payload.key, m))}
                >
                  {m} 分钟
                </button>
              ))}
            </div>
            {payload.snoozeCount > 0 && (
              <span className="rc-count">已延后 {payload.snoozeCount} 次</span>
            )}
          </>
        )}

        <button
          className="rc-dismiss"
          disabled={busy}
          onClick={() => act(() => window.api.dismissReminder(payload.key))}
        >
          关闭
        </button>
      </div>
    </div>
  )
}
