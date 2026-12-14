import { useEffect, useState } from 'react'
import type { UpdateState } from '../../../shared/types'
import { useApp } from '../store'
import { Icon } from './Icon'
import { SubscriptionPanel } from './SubscriptionPanel'
import { SyncPanel } from './SyncPanel'
import { CategoryPanel } from './CategoryPanel'

function updateLabel(s: UpdateState | null): string {
  if (!s) return '启动后会自动检查更新'
  switch (s.status) {
    case 'dev':
      return '开发模式下不检查更新'
    case 'checking':
      return '正在检查…'
    case 'available':
      return `发现 ${s.version}，准备下载`
    case 'downloading':
      return `正在下载 ${s.version ?? ''} · ${s.percent ?? 0}%`
    case 'downloaded':
      return `${s.version} 已下载，重启后生效`
    case 'not-available':
      return '已是最新版本'
    case 'error':
      return `检查失败：${s.message ?? '未知错误'}`
    default:
      return '启动后会自动检查更新'
  }
}

function Row({
  label,
  desc,
  children
}: {
  label: string
  desc?: string
  children: React.ReactNode
}): React.ReactElement {
  return (
    <div className="setting-row">
      <div>
        <div className="setting-label">{label}</div>
        {desc && <div className="setting-desc">{desc}</div>}
      </div>
      {children}
    </div>
  )
}

function Switch({ on, onClick }: { on: boolean; onClick: () => void }): React.ReactElement {
  return <button className={`switch${on ? ' on' : ''}`} onClick={onClick} aria-pressed={on} />
}

export function SettingsPanel(): React.ReactElement {
  const settings = useApp((s) => s.settings)
  const patch = useApp((s) => s.patchSettings)
  const close = useApp((s) => s.setSettingsOpen)
  const [update, setUpdate] = useState<UpdateState | null>(null)

  useEffect(() => {
    void window.api.getUpdateState().then(setUpdate)
    return window.api.onUpdateState(setUpdate)
  }, [])

  useEffect(() => {
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') close(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [close])

  return (
    <div
      className="overlay"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close(false)
      }}
    >
      <div className="modal settings-sheet">
        <div className="modal-head">
          <h2>设置</h2>
          <button className="icon-btn plain" onClick={() => close(false)}>
            <Icon name="x" size={15} />
          </button>
        </div>

        <div className="modal-body" style={{ paddingBottom: 14 }}>
          <div className="sidebar-title" style={{ padding: '4px 0 0' }}>
            窗口行为
          </div>

          <Row label="关闭窗口时隐藏到托盘" desc="应用继续在后台运行，事件提醒不受影响">
            <Switch on={settings.closeToTray} onClick={() => patch({ closeToTray: !settings.closeToTray })} />
          </Row>

          <Row label="最小化时隐藏到托盘" desc="关闭后最小化按钮会把窗口收进托盘，而不是任务栏">
            <Switch
              on={settings.minimizeToTray}
              onClick={() => patch({ minimizeToTray: !settings.minimizeToTray })}
            />
          </Row>

          <Row label="开机自动启动" desc="登录 Windows 后自动在托盘运行">
            <Switch
              on={settings.launchAtLogin}
              onClick={() => patch({ launchAtLogin: !settings.launchAtLogin })}
            />
          </Row>

          <div className="sidebar-title" style={{ padding: '10px 0 0' }}>
            桌面悬浮窗
          </div>

          <Row
            label="置顶显示"
            desc="开启后会一直压在其他窗口上方；关闭时和普通窗口同级，切到别的应用会被遮挡"
          >
            <Switch
              on={settings.widgetAlwaysOnTop}
              onClick={() => patch({ widgetAlwaysOnTop: !settings.widgetAlwaysOnTop })}
            />
          </Row>

          <Row
            label="贴到桌面层"
            desc="窗口始终排在所有窗口之下：不会挡住任何应用，但任何窗口都会挡住它，需要「显示桌面」才看得到"
          >
            <Switch
              on={settings.widgetDesktopLayer}
              onClick={() =>
                patch(
                  settings.widgetDesktopLayer
                    ? { widgetDesktopLayer: false }
                    : { widgetDesktopLayer: true, widgetAlwaysOnTop: false }
                )
              }
            />
          </Row>

          <Row label="启动时显示" desc="应用启动后自动把悬浮窗贴到桌面">
            <Switch
              on={settings.showWidgetOnStart}
              onClick={() => patch({ showWidgetOnStart: !settings.showWidgetOnStart })}
            />
          </Row>

          <Row label="背景不透明度">
            <input
              type="range"
              className="range"
              min={0.35}
              max={1}
              step={0.01}
              value={settings.widgetOpacity}
              onChange={(e) => patch({ widgetOpacity: Number(e.target.value) })}
            />
          </Row>

          <div className="sidebar-title" style={{ padding: '10px 0 0' }}>
            日历
          </div>

          <Row label="每周起始日">
            <div className="segmented">
              <button
                className={settings.weekStartsOn === 1 ? 'active' : ''}
                onClick={() => patch({ weekStartsOn: 1 })}
              >
                周一
              </button>
              <button
                className={settings.weekStartsOn === 0 ? 'active' : ''}
                onClick={() => patch({ weekStartsOn: 0 })}
              >
                周日
              </button>
            </div>
          </Row>

          <Row label="时间格式">
            <div className="segmented">
              <button className={settings.hour24 ? 'active' : ''} onClick={() => patch({ hour24: true })}>
                24 小时
              </button>
              <button className={!settings.hour24 ? 'active' : ''} onClick={() => patch({ hour24: false })}>
                12 小时
              </button>
            </div>
          </Row>

          <CategoryPanel />

          <div className="sidebar-title" style={{ padding: '10px 0 0' }}>
            提醒
          </div>

          <Row label="事件开始前提醒" desc="通过 Windows 系统通知弹出；点通知可直接打开该事件">
            <Switch
              on={settings.reminderEnabled}
              onClick={() => patch({ reminderEnabled: !settings.reminderEnabled })}
            />
          </Row>

          <Row label="提前时间">
            <div className="segmented">
              {[5, 10, 15, 30].map((m) => (
                <button
                  key={m}
                  className={settings.reminderLeadMinutes === m ? 'active' : ''}
                  onClick={() => patch({ reminderLeadMinutes: m })}
                  disabled={!settings.reminderEnabled}
                >
                  {m} 分
                </button>
              ))}
            </div>
          </Row>

          <Row
            label="稍后提醒卡"
            desc="提醒触发时在右下角弹出置顶卡片，可延后 5 / 15 / 60 分钟；同一事件最多延后 3 次"
          >
            <Switch
              on={settings.snoozeEnabled}
              onClick={() => patch({ snoozeEnabled: !settings.snoozeEnabled })}
            />
          </Row>

          <Row label="测试通知" desc="点一下确认系统通知能正常弹出">
            <button className="btn" onClick={() => void window.api.testNotification()}>
              发送测试通知
            </button>
          </Row>

          <SubscriptionPanel />

          <SyncPanel />

          <div className="sidebar-title" style={{ padding: '10px 0 0' }}>
            更新
          </div>

          <Row
            label={`当前版本 ${update?.currentVersion ?? '—'}`}
            desc={updateLabel(update)}
          >
            {update?.status === 'downloaded' ? (
              <button className="btn primary" onClick={() => void window.api.installUpdate()}>
                重启安装
              </button>
            ) : (
              <button
                className="btn"
                disabled={update?.status === 'checking' || update?.status === 'downloading'}
                onClick={() => void window.api.checkForUpdates()}
              >
                {update?.status === 'checking' ? '检查中…' : '检查更新'}
              </button>
            )}
          </Row>

          <Row label="数据" desc="默认只存在本机；开启云同步后会发送到你自己的同步服务">
            <button className="btn" onClick={() => window.api.openDataFolder()}>
              打开数据文件夹
            </button>
          </Row>
        </div>
      </div>
    </div>
  )
}
