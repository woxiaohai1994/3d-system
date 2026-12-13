'use client'

import { useSidebarStore } from '@pascal-app/editor/ui/sidebar'
import { AIChatPanel } from '@pascal-app/editor/ai/ui'
import { bindAIProject, setAIConnection, useAIChat } from '@pascal-app/editor/ai/host'
import { type MessageId, useI18n } from '@pascal-app/editor/i18n'
import { Settings } from 'lucide-react'
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react'
import {
  chatModelOptions,
  type ChatSelection,
  readChatSelection,
  resolveChatSelection,
} from './ai-chat-selection'
import { FloorPlanImport } from './ai-reference'
import { useHarnessWeb } from './harness-web-panel'
import { readModelCache, replaceModelCache } from './ai-model-cache'
import { type AIPreferences, preferencesRequest } from './ai-preferences-client'
import { AISettings, type ProfileList } from './ai-settings'
import { ModelLibraryProvider } from './model-library-provider'

const AIContext = createContext<ReturnType<typeof useConfiguration> | null>(null)
export function useAIConfiguration() {
  return useContext(AIContext)
}
function useConfiguration(projectId: string) {
  const { locale } = useI18n()
  const [data, setData] = useState<ProfileList>({ revision: 0, profiles: [] })
  const [selection, setSelection] = useState<ChatSelection>({
    profileId: '',
    model: '',
    thinking: 'auto',
  })
  const [catalogs, setCatalogs] = useState(readModelCache)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<MessageId | null>(null)
  const [settings, setSettings] = useState(false)
  const [opened, setOpened] = useState(false)
  const [shared, setShared] = useState(false)
  useEffect(() => {
    setShared(/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(window.location.hostname))
  }, [])
  const harness = useHarnessWeb(projectId, selection, opened && !loading && !shared, data.revision)
  const revision = useRef(0)
  const lifetime = useRef<AbortController | null>(null)
  const savingRef = useRef(false)
  const apply = useCallback((result: AIPreferences) => {
    revision.current = result.preference.revision
    replaceModelCache(result.catalogs)
    setCatalogs(result.catalogs)
    setData(result)
    const next = resolveChatSelection(result.profiles, result.catalogs, result.preference.selection)
    setSelection(next)
  }, [])
  async function reload() {
    const active = lifetime.current
    if (!active || active.signal.aborted || savingRef.current) return
    setLoading(true)
    setError(null)
    try {
      const result = await preferencesRequest({ action: 'read', projectId }, active.signal)
      if (!active.signal.aborted) apply(result)
    } catch {
      if (!active.signal.aborted) setError('Settings are unavailable. Please try again.')
    } finally {
      if (!active.signal.aborted) setLoading(false)
    }
  }
  async function select(next: ChatSelection) {
    const active = lifetime.current
    if (!active || active.signal.aborted || savingRef.current || !next.profileId) return
    savingRef.current = true
    setSaving(true)
    setError(null)
    try {
      const result = await preferencesRequest(
        { action: 'save', projectId, revision: revision.current, selection: next },
        active.signal,
      )
      if (!active.signal.aborted) apply(result)
    } catch (cause) {
      if (!active.signal.aborted)
        setError(
          cause instanceof Error && cause.message === 'SETTINGS_CONFLICT'
            ? 'Another window changed the settings. Reload the list before saving again.'
            : 'Settings are unavailable. Please try again.',
        )
    } finally {
      if (!active.signal.aborted) {
        savingRef.current = false
        setSaving(false)
      }
    }
  }
  useEffect(() => {
    setLoading(true)
    setSaving(false)
    savingRef.current = false
    setError(null)
    setAIConnection({ profileId: '', locale: 'zh-CN' })
    const cleanup = bindAIProject(projectId)
    useAIChat.getState().setProjectContext(projectId)
    const load = new AbortController()
    lifetime.current = load
    void (async () => {
      let result = await preferencesRequest({ action: 'read', projectId }, load.signal)
      // Import the old browser choice only once; an existing server choice always wins.
      if (!result.preference.selection && result.profiles.length > 0) {
        const legacy = readChatSelection(`pascal-ai-chat-choice:${projectId}`)
        if (legacy) {
          const next = resolveChatSelection(result.profiles, result.catalogs, legacy)
          try {
            result = await preferencesRequest(
              { action: 'save', projectId, revision: result.preference.revision, selection: next },
              load.signal,
            )
          } catch (cause) {
            if (!(cause instanceof Error) || cause.message !== 'SETTINGS_CONFLICT') throw cause
            result = await preferencesRequest({ action: 'read', projectId }, load.signal)
          }
        }
      }
      if (!load.signal.aborted) apply(result)
    })()
      .catch(() => {
        if (!load.signal.aborted) setError('Settings are unavailable. Please try again.')
      })
      .finally(() => {
        if (!load.signal.aborted) setLoading(false)
      })
    return () => {
      load.abort()
      cleanup()
    }
  }, [projectId, apply])
  useEffect(() => {
    if (!loading) setAIConnection({ ...selection, locale })
  }, [selection, locale, loading])
  return {
    data,
    harness,
    shared,
    setOpened,
    selection,
    catalogs,
    loading,
    saving,
    error,
    reload,
    settings,
    setSettings,
    select,
    onCloseSettings: () => {
      const cache = readModelCache()
      setCatalogs(cache)
      const next = resolveChatSelection(data.profiles, cache, selection)
      if (next.model !== selection.model || next.thinking !== selection.thinking) void select(next)
      setSettings(false)
    },
    onProfiles: (next: ProfileList, selected?: string) => {
      setData(next)
      const cache = readModelCache()
      setCatalogs(cache)
      const resolved = resolveChatSelection(
        next.profiles,
        cache,
        selected ? { profileId: selected } : selection,
      )
      setSelection(resolved)
      setAIConnection({ ...resolved, locale })
      if (selected || resolved.profileId !== selection.profileId) void select(resolved)
    },
  }
}
export function AIProvider({ projectId, children }: { projectId: string; children: ReactNode }) {
  const state = useConfiguration(projectId)
  return (
    <AIContext.Provider value={state}>
      <ModelLibraryProvider>{children}</ModelLibraryProvider>
    </AIContext.Provider>
  )
}
export function AIPanel() {
  const ai = useContext(AIContext)
  const { t } = useI18n()
  const setOpened = ai?.setOpened
  useEffect(() => {
    setOpened?.(true)
    const sidebar = useSidebarStore.getState()
    if (window.matchMedia('(min-width: 768px)').matches && sidebar.width < 480)
      sidebar.setWidth(480)
  }, [setOpened])
  if (!ai) return null
  if (!ai.shared && (ai.settings || (!ai.loading && !ai.error && !ai.selection.profileId)))
    return <AISettings data={ai.data} onChange={ai.onProfiles} onClose={ai.onCloseSettings} />
  return (
    <section aria-label={t('AI Assistant')} className="flex h-full min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 items-center justify-between border-b border-border/50 px-3 py-1">
        <span className="mr-auto text-xs font-medium text-muted-foreground">{ai.shared ? t('AI Assistant') : 'DeepSeek Harness'}</span>
        <FloorPlanImport
          models={chatModelOptions(ai.data.profiles, ai.catalogs)}
          selected={JSON.stringify([ai.selection.profileId, ai.selection.model])}
          disabled={ai.loading || ai.saving}
        />
        {!ai.shared && <button
          type="button"
          aria-label={t('API settings')}
          title={t('API settings')}
          className="rounded p-1.5 hover:bg-accent"
          onClick={() => ai.setSettings(true)}
        >
          <Settings className="h-4 w-4" />
        </button>}
      </div>
      {ai.error || ai.harness.error ? (
        <div role="alert" className="p-4 text-sm">
          {ai.error ? t(ai.error) : ai.harness.error}
          <button
            type="button"
            className="ml-2 underline"
            onClick={() => (ai.error ? void ai.reload() : ai.harness.retry())}
          >
            重试
          </button>
        </div>
      ) : ai.shared ? (
        ai.loading ? <p className="p-4 text-sm">{t('Loading…')}</p> :
        ai.selection.profileId ? <AIChatPanel useSharedProvider /> :
        <p className="p-4 text-sm">{t('Configure a model on the host computer, then refresh this page.')}</p>
      ) : ai.harness.url ? (
        <iframe
          title="DeepSeek Harness"
          src={ai.harness.url}
          allow="clipboard-write"
          referrerPolicy="no-referrer"
          className="min-h-0 w-full flex-1 border-0"
        />
      ) : (
        <p role="status" className="p-4 text-sm text-muted-foreground">
          正在连接 Harness…
        </p>
      )}
    </section>
  )
}
