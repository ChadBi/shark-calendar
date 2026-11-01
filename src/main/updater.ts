import { app, BrowserWindow } from 'electron'
import electronUpdater from 'electron-updater'
import type { UpdateState, UpdateStatus } from '../shared/types'

const { autoUpdater } = electronUpdater

/**
 * 自动更新（GitHub Releases）。
 *
 * 设计要点：
 * - 只在打包后生效：开发模式没有 latest.yml，检查必然失败，直接给一个明确的 dev 状态
 * - 启动后延迟 8 秒检查，不和窗口初始化抢网络；之后每 6 小时查一次
 * - 发现新版本自动下载（安装包 ~90MB，用户不用盯着），下完由用户点「重启安装」
 * - 状态统一存一份并广播给所有窗口，设置页只做展示
 */

export type { UpdateState, UpdateStatus }

let state: UpdateState = { status: 'idle', currentVersion: '0.0.0' }

function snapshot(): UpdateState {
  return { ...state, currentVersion: app.getVersion() }
}

function broadcast(): void {
  const payload = snapshot()
  for (const w of BrowserWindow.getAllWindows()) {
    if (!w.isDestroyed()) w.webContents.send('update:state', payload)
  }
}

function set(next: Partial<UpdateState> & { status: UpdateStatus }): void {
  state = { ...state, ...next, currentVersion: app.getVersion() }
  broadcast()
}

export function getUpdateState(): UpdateState {
  return snapshot()
}

export async function checkForUpdates(): Promise<UpdateState> {
  if (!app.isPackaged) {
    set({ status: 'dev', message: '开发模式下不检查更新' })
    return snapshot()
  }
  if (state.status === 'checking' || state.status === 'downloading') return snapshot()

  set({ status: 'checking', message: undefined, checkedAt: new Date().toISOString() })
  try {
    await autoUpdater.checkForUpdates()
  } catch (err) {
    set({ status: 'error', message: err instanceof Error ? err.message : String(err) })
  }
  return snapshot()
}

/** 已下载完成时重启并安装 */
export function quitAndInstall(): void {
  if (state.status !== 'downloaded') return
  // isSilent=false, isForceRunAfter=true：装完自动把应用拉起来
  autoUpdater.quitAndInstall(false, true)
}

export function initUpdater(): void {
  state = { status: app.isPackaged ? 'idle' : 'dev', currentVersion: app.getVersion() }

  if (!app.isPackaged) return

  autoUpdater.autoDownload = true
  autoUpdater.autoInstallOnAppQuit = true

  autoUpdater.on('checking-for-update', () => set({ status: 'checking' }))

  autoUpdater.on('update-available', (info) => {
    set({ status: 'available', version: info.version, message: '发现新版本，正在下载…' })
  })

  autoUpdater.on('update-not-available', () => {
    set({ status: 'not-available', checkedAt: new Date().toISOString() })
  })

  autoUpdater.on('download-progress', (p) => {
    set({ status: 'downloading', percent: Math.round(p.percent) })
  })

  autoUpdater.on('update-downloaded', (info) => {
    set({
      status: 'downloaded',
      version: info.version,
      percent: 100,
      message: '新版本已下载，重启后生效'
    })
  })

  autoUpdater.on('error', (err) => {
    // 网络问题很常见（代理、离线），不要把原始堆栈甩给用户
    set({ status: 'error', message: err?.message ?? '检查更新失败' })
  })

  // 启动后延迟检查；之后每 6 小时
  const kickoff = setTimeout(() => void checkForUpdates(), 8000)
  kickoff.unref?.()
  const timer = setInterval(() => void checkForUpdates(), 6 * 60 * 60 * 1000)
  timer.unref?.()
}
