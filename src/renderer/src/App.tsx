import { useCallback, useEffect, useState } from 'react'
import { AppConfig, ApprovalRequest, GitStatus, JiraIssue, PipelineProgress, PipelineStageLog } from '../../shared/types'
import Dashboard from './components/Dashboard'
import Settings from './components/Settings'
import CreateTicket from './components/CreateTicket'
import Advanced from './components/Advanced'
import ApprovalGate from './components/ApprovalGate'
import Onboarding from './components/Onboarding'
import './App.css'

type Tab = 'dashboard' | 'tickets' | 'advanced' | 'settings'

export default function App(): JSX.Element {
  const [tab, setTab] = useState<Tab>('dashboard')
  const [config, setConfig] = useState<AppConfig | null>(null)
  const [issues, setIssues] = useState<JiraIssue[]>([])
  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null)
  const [logs, setLogs] = useState<PipelineStageLog[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [configValid, setConfigValid] = useState(false)
  const [approval, setApproval] = useState<ApprovalRequest | null>(null)
  const [showOnboarding, setShowOnboarding] = useState(false)

  const refresh = useCallback(async () => {
    try {
      const cfg = await window.devflow.config.get()
      setConfig(cfg)
      setShowOnboarding(!cfg.setupComplete)
      const validation = await window.devflow.config.validate()
      setConfigValid(validation.valid)

      if (validation.valid) {
        const [fetched, status] = await Promise.all([
          window.devflow.jira.fetch(),
          window.devflow.git.status()
        ])
        setIssues(fetched)
        setGitStatus(status)
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    }
  }, [])

  useEffect(() => {
    refresh()
    const unsubProgress = window.devflow.pipeline.onProgress((log) => {
      setLogs((prev) => [...prev, log])
    })
    const unsubApproval = window.devflow.approval.onRequested(setApproval)
    void window.devflow.approval.pending().then((p) => p && setApproval(p))
    return () => {
      unsubProgress()
      unsubApproval()
    }
  }, [refresh])

  const runPipeline = async (issueKey: string): Promise<void> => {
    setLoading(true)
    setError(null)
    setLogs([])
    try {
      await window.devflow.pipeline.run(issueKey)
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const runNext = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    setLogs([])
    try {
      await window.devflow.pipeline.runNext()
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const runBatch = async (): Promise<void> => {
    setLoading(true)
    setError(null)
    setLogs([])
    try {
      const result = await window.devflow.pipeline.runBatch()
      if (result.enqueued === 0) setError('No tickets to run')
      await refresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err))
    } finally {
      setLoading(false)
    }
  }

  const saveConfig = async (partial: Partial<AppConfig>): Promise<void> => {
    const saved = await window.devflow.config.save(partial)
    setConfig(saved)
    if (saved.setupComplete) setShowOnboarding(false)
    const validation = await window.devflow.config.validate()
    setConfigValid(validation.valid)
    await refresh()
  }

  if (showOnboarding && config) {
    return (
      <Onboarding
        config={config}
        onSave={saveConfig}
        onComplete={() => {
          setShowOnboarding(false)
          void refresh()
        }}
      />
    )
  }

  return (
    <div className="app">
      <header className="app-header">
        <div className="brand">
          <span className="brand-icon">⚡</span>
          <div>
            <h1>DevFlow Agent</h1>
            <p>Jira → AI Code → Review → Git CI/CD</p>
          </div>
        </div>
        <nav className="tabs">
          <button className={tab === 'dashboard' ? 'tab active' : 'tab'} onClick={() => setTab('dashboard')}>Dashboard</button>
          <button className={tab === 'tickets' ? 'tab active' : 'tab'} onClick={() => setTab('tickets')}>Create Ticket</button>
          <button className={tab === 'advanced' ? 'tab active' : 'tab'} onClick={() => setTab('advanced')}>Advanced</button>
          <button className={tab === 'settings' ? 'tab active' : 'tab'} onClick={() => setTab('settings')}>Settings</button>
        </nav>
      </header>

      {config?.dryRunMode && tab !== 'settings' && (
        <div className="banner banner-warning">Dry run mode — no commits or pushes.</div>
      )}

      {!configValid && tab !== 'settings' && tab !== 'advanced' && (
        <div className="banner banner-warning">Complete setup in Settings to run pipelines.</div>
      )}

      {error && <div className="banner banner-error">{error}</div>}

      <main className="app-main">
        {tab === 'dashboard' && (
          <Dashboard
            issues={issues}
            gitStatus={gitStatus}
            logs={logs}
            loading={loading}
            configValid={configValid}
            onRefresh={refresh}
            onRun={runPipeline}
            onRunNext={runNext}
            onRunBatch={runBatch}
          />
        )}
        {tab === 'tickets' && <CreateTicket configValid={configValid} onCreated={refresh} />}
        {tab === 'advanced' && config && <Advanced config={config} onSave={saveConfig} />}
        {tab === 'settings' && config && <Settings config={config} onSave={saveConfig} />}
      </main>

      {approval && (
        <ApprovalGate
          request={approval}
          onApprove={() => void window.devflow.approval.resolve(true).then(() => setApproval(null))}
          onReject={() => void window.devflow.approval.resolve(false).then(() => setApproval(null))}
        />
      )}
    </div>
  )
}
