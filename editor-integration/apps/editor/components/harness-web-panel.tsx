'use client'

import { getLocale } from '@pascal-app/editor/i18n'
import { useScene } from '@pascal-app/core'
import { executeWebSceneTool, hasScenePresets, type WebSceneCall } from '@pascal-app/editor/ai/host'
import { useEffect, useState } from 'react'
import type { ChatSelection } from './ai-chat-selection'

const endpoint = '/api/ai/harness/web'
type Reply = {
  reconnect?: boolean
  url?: string
  lease?: string
  call?: { id: string; payload: WebSceneCall }
  active?: boolean
  error?: string
}
async function rpc(body: object, signal: AbortSignal): Promise<Reply> {
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal,
  })
  const data = await response.json()
  if (!response.ok) throw Error(data.error || 'Harness 连接失败')
  return data
}

export function useHarnessWeb(
  project: string,
  selection: ChatSelection,
  enabled: boolean,
  revision: number,
) {
  const root = useScene((s) => s.rootNodeIds[0])
  const [attempt, setAttempt] = useState(0)
  const [url, setUrl] = useState('')
  const [error, setError] = useState('')
  const [owner] = useState(() =>
    typeof window === 'undefined' ? '' : (window.crypto.randomUUID?.() ?? ''),
  )
  useEffect(() => {
    setUrl('')
    setError('')
    if (!enabled || !root || !selection.model || !selection.profileId) return
    if (!['127.0.0.1', 'localhost'].includes(window.location.hostname)) {
      setError('当前 Harness 服务使用本机回环连接，请在运行编辑器的电脑上打开本地地址。')
      return
    }
    const scene = project === 'local-editor' ? project + ':' + root : project
    const abort = new AbortController()
    const { signal } = abort
    let lease: string | undefined
    const release = () => {
      abort.abort()
      if (lease)
        navigator.sendBeacon(
          endpoint,
          new Blob([JSON.stringify({ action: 'release', lease })], { type: 'application/json' }),
        )
    }
    const guard = () => {
      signal.throwIfAborted()
      if (useScene.getState().rootNodeIds[0] !== root) throw Error('场景已经切换')
    }
    async function run() {
      const start = await rpc(
        {
          action: 'attach',
          locale: getLocale(),
          owner,
          scene,
          profileId: selection.profileId,
          model: selection.model,
          presets: hasScenePresets(),
        },
        signal,
      )
      guard()
      if (!start.lease || !start.url) throw Error('Harness 启动响应不完整')
      lease = start.lease
      const address = new URL(start.url)
      address.hostname = window.location.hostname
      setUrl(address.href)
      while (!signal.aborted) {
        const { call, reconnect } = await rpc({ action: 'poll', lease, locale: getLocale() }, signal)
        if (reconnect) {
          setAttempt((n) => n + 1)
          return
        }
        if (!call) continue
        guard()
        if (!(await rpc({ action: 'check', lease, id: call.id }, signal)).active) continue
        let value: unknown
        try {
          value = await executeWebSceneTool(project, scene, call.payload, guard)
        } catch (e) {
          value = { error: e instanceof Error ? e.message : '编辑器操作失败' }
        }
        guard()
        await rpc({ action: 'reply', lease, id: call.id, value }, signal)
      }
    }
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) setAttempt((n) => n + 1)
    }
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('pagehide', release)
    void run().catch((e) => {
      if (!signal.aborted) {
        setUrl('')
        setError(e instanceof Error ? e.message : '无法连接 Harness')
      }
    })
    return () => {
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('pagehide', release)
      release()
    }
  }, [project, root, selection.model, selection.profileId, enabled, attempt, owner, revision])
  return { url, error, retry: () => setAttempt((n) => n + 1) }
}
