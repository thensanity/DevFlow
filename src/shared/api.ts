import {
  AppConfig,
  ApprovalRequest,
  BackendConnectionStatus,
  BackendAuditEntry,
  BackendJob,
  BackendServerEvent,
  BackendStats,
  CICDDeployResult,
  CICDWorkflowInfo,
  CreateTicketInput,
  GitStatus,
  HealthReport,
  JiraIssue,
  PipelineAnalytics,
  PipelineHistoryEntry,
  PipelineProgress,
  PipelineRunResult,
  PipelineStageLog,
  QueueStatus,
  SchedulerStatus,
  SecretWireResult,
  TrayStatus,
  UpdateStatus,
  WebhookStatus
} from '../shared/types'

export interface DevFlowAPI {
  config: {
    get: () => Promise<AppConfig>
    save: (partial: Partial<AppConfig>) => Promise<AppConfig>
    validate: () => Promise<{ valid: boolean; missing: string[] }>
    export: () => Promise<string | null>
    import: () => Promise<AppConfig | null>
  }
  jira: {
    test: () => Promise<boolean>
    fetch: () => Promise<JiraIssue[]>
    create: (input: CreateTicketInput) => Promise<JiraIssue>
    createFromSpec: (spec: string) => Promise<JiraIssue>
  }
  git: {
    status: () => Promise<GitStatus>
  }
  cicd: {
    info: () => Promise<CICDWorkflowInfo>
    install: () => Promise<CICDWorkflowInfo>
    deploy: () => Promise<CICDDeployResult>
    wireSecrets: () => Promise<SecretWireResult | undefined>
    testProvider: () => Promise<{ ok: boolean; message: string }>
  }
  pipeline: {
    run: (issueKey: string) => Promise<PipelineRunResult>
    runNext: () => Promise<PipelineRunResult | null>
    runBatch: () => Promise<{ enqueued: number }>
    isRunning: () => Promise<boolean>
    onProgress: (callback: (log: PipelineStageLog) => void) => () => void
    onProgressBar: (callback: (progress: PipelineProgress) => void) => () => void
  }
  approval: {
    resolve: (approved: boolean) => Promise<void>
    pending: () => Promise<ApprovalRequest | null>
    cancel: () => Promise<void>
    onRequested: (callback: (req: ApprovalRequest) => void) => () => void
  }
  history: {
    list: (limit?: number) => Promise<PipelineHistoryEntry[]>
    clear: () => Promise<void>
    delete: (id: string) => Promise<void>
  }
  analytics: {
    get: () => Promise<PipelineAnalytics>
  }
  health: {
    check: () => Promise<HealthReport>
  }
  webhook: {
    status: () => Promise<WebhookStatus>
  }
  scheduler: {
    status: () => Promise<SchedulerStatus>
  }
  queue: {
    status: () => Promise<QueueStatus>
    clear: () => Promise<void>
  }
  tray: {
    status: () => Promise<TrayStatus>
  }
  backend: {
    test: () => Promise<BackendConnectionStatus>
    stats: () => Promise<BackendStats | null>
    jobs: () => Promise<BackendJob[]>
    trigger: (issueKey: string) => Promise<BackendJob>
    retry: (jobId: string) => Promise<BackendJob>
    cancel: (jobId: string) => Promise<BackendJob>
    releaseStuck: () => Promise<{ released: number }>
    cleanup: () => Promise<{ removed: number }>
    audit: (limit?: number) => Promise<BackendAuditEntry[]>
    workerStatus: () => Promise<{ registered: boolean; busy: boolean }>
    onEvent: (callback: (event: BackendServerEvent) => void) => () => void
  }
  dialog: {
    selectFolder: () => Promise<string | null>
  }
  setup: {
    complete: () => Promise<void>
  }
  update: {
    status: () => Promise<UpdateStatus>
    check: () => Promise<UpdateStatus>
    download: () => Promise<UpdateStatus>
    install: () => Promise<void>
    onStatus: (callback: (status: UpdateStatus) => void) => () => void
  }
}

declare global {
  interface Window {
    devflow: DevFlowAPI
  }
}

export {}
