import { contextBridge, ipcRenderer } from 'electron'
import type {
  AppApi,
  AppData,
  CalendarEvent,
  ReminderCardPayload,
  Settings,
  UpdateState
} from '../shared/types'

const api: AppApi = {
  getData: () => ipcRenderer.invoke('data:get'),
  upsertEvent: (input) => ipcRenderer.invoke('events:upsert', input),
  deleteEvent: (id) => ipcRenderer.invoke('events:delete', id),
  importEvents: (events: CalendarEvent[]) => ipcRenderer.invoke('events:import', events),
  patchSettings: (patch: Partial<Settings>) => ipcRenderer.invoke('settings:patch', patch),
  toggleWidget: (force?: boolean) => ipcRenderer.invoke('widget:toggle', force),
  setWidgetOpacity: (value: number) => ipcRenderer.invoke('widget:opacity', value),
  setWidgetPinned: (pinned: boolean) => ipcRenderer.invoke('widget:pin', pinned),
  setWidgetHeight: (height: number) => ipcRenderer.invoke('widget:height', height),
  openMain: () => ipcRenderer.invoke('app:openMain'),
  openEvent: (id: string) => ipcRenderer.invoke('app:openEvent', id),
  quit: () => ipcRenderer.invoke('app:quit'),
  openDataFolder: () => ipcRenderer.invoke('app:dataFolder'),

  addSource: (input) => ipcRenderer.invoke('sources:add', input),
  removeSource: (id: string) => ipcRenderer.invoke('sources:remove', id),
  syncSources: (id?: string) => ipcRenderer.invoke('sources:sync', id),
  hideInstance: (sourceId: string, key: string) =>
    ipcRenderer.invoke('sources:hideInstance', sourceId, key),

  syncNow: () => ipcRenderer.invoke('sync:now'),
  getSyncStatus: () => ipcRenderer.invoke('sync:status'),
  setSyncToken: (token: string) => ipcRenderer.invoke('sync:setToken', token),

  addTodo: (input) => ipcRenderer.invoke('todos:add', input),
  updateTodo: (id, patch) => ipcRenderer.invoke('todos:update', id, patch),
  deleteTodo: (id) => ipcRenderer.invoke('todos:delete', id),
  reorderTodos: (ids) => ipcRenderer.invoke('todos:reorder', ids),

  addCategory: (input) => ipcRenderer.invoke('categories:add', input),
  updateCategory: (id, patch) => ipcRenderer.invoke('categories:update', id, patch),
  deleteCategory: (id) => ipcRenderer.invoke('categories:delete', id),

  testNotification: () => ipcRenderer.invoke('reminders:test'),

  getActiveReminder: () => ipcRenderer.invoke('reminder:active'),
  snoozeReminder: (key: string, minutes: number) =>
    ipcRenderer.invoke('reminder:snooze', key, minutes),
  dismissReminder: (key: string) => ipcRenderer.invoke('reminder:dismiss', key),

  onReminderShow: (cb: (payload: ReminderCardPayload) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, payload: ReminderCardPayload): void =>
      cb(payload)
    ipcRenderer.on('reminder:show', listener)
    return () => ipcRenderer.removeListener('reminder:show', listener)
  },

  onReminderHide: (cb: () => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('reminder:hide', listener)
    return () => ipcRenderer.removeListener('reminder:hide', listener)
  },

  getUpdateState: () => ipcRenderer.invoke('update:state'),
  checkForUpdates: () => ipcRenderer.invoke('update:check'),
  installUpdate: () => ipcRenderer.invoke('update:install'),

  onUpdateState: (cb: (s: UpdateState) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, s: UpdateState): void => cb(s)
    ipcRenderer.on('update:state', listener)
    return () => ipcRenderer.removeListener('update:state', listener)
  },

  onDataChanged: (cb: (data: AppData) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, data: AppData): void => cb(data)
    ipcRenderer.on('data:changed', listener)
    return () => ipcRenderer.removeListener('data:changed', listener)
  },

  onQuickAdd: (cb: () => void) => {
    const listener = (): void => cb()
    ipcRenderer.on('app:quick-add', listener)
    return () => ipcRenderer.removeListener('app:quick-add', listener)
  },

  onOpenEvent: (cb: (id: string) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, id: string): void => cb(id)
    ipcRenderer.on('app:open-event', listener)
    return () => ipcRenderer.removeListener('app:open-event', listener)
  },

  onMigrated: (cb: (fromVersion: number) => void) => {
    const listener = (_e: Electron.IpcRendererEvent, v: number): void => cb(v)
    ipcRenderer.on('app:migrated', listener)
    return () => ipcRenderer.removeListener('app:migrated', listener)
  }
}

contextBridge.exposeInMainWorld('api', api)
