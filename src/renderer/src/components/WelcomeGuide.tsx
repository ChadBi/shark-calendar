import { useEffect } from 'react'
import { Icon } from './Icon'

interface Props {
  onDismiss: () => void
  onNewEvent: () => void
  onOpenSettings: () => void
}

const STEPS: Array<{ title: string; desc: string; hint: string }> = [
  {
    title: '记下第一条安排',
    desc: '按 Ctrl + K，直接输入「明天下午3点 和设计对需求 1小时」，回车就存好了。',
    hint: '不用挑日期、不用点表单'
  },
  {
    title: '没有日期的事，记成待办',
    desc: '买菜、还书、回电话这类事写在左侧「待办」里，不占日历格子；补个截止日它才会进日历。',
    hint: '想到什么先记下来'
  },
  {
    title: '把别的日历接进来',
    desc: '设置里可以粘贴 Google、Outlook 的 ICS 链接；多设备同步也在同一个地方配置。',
    hint: '可选，不影响本地使用'
  }
]

/**
 * 首次使用引导。
 *
 * 只在「没有事件、没有待办、也没看过」时出现——老用户升级上来
 * 已经在迁移里标记为看过了，不会突然弹一个欢迎页。
 */
export function WelcomeGuide({ onDismiss, onNewEvent, onOpenSettings }: Props): React.ReactElement {
  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') onDismiss()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onDismiss])

  return (
    <div className="overlay">
      <div className="modal guide-modal">
        <div className="guide-head">
          <div className="brand-mark guide-mark">鲨</div>
          <div>
            <h2>欢迎使用鲨鱼日程</h2>
            <p>三步就能上手，随时可以跳过</p>
          </div>
        </div>

        <div className="guide-steps">
          {STEPS.map((s, i) => (
            <div className="guide-step" key={s.title}>
              <span className="guide-num">{i + 1}</span>
              <div style={{ minWidth: 0 }}>
                <div className="guide-title">{s.title}</div>
                <div className="guide-desc">{s.desc}</div>
                <div className="guide-hint">{s.hint}</div>
              </div>
            </div>
          ))}
        </div>

        <div className="modal-foot">
          <button className="btn ghost" onClick={onOpenSettings}>
            <Icon name="settings" size={13} />
            打开设置
          </button>
          <span className="spacer" />
          <button className="btn" onClick={onDismiss}>
            先随便看看
          </button>
          <button className="btn primary" onClick={onNewEvent}>
            <Icon name="plus" size={13} strokeWidth={2.4} />
            新建第一个事件
          </button>
        </div>
      </div>
    </div>
  )
}
