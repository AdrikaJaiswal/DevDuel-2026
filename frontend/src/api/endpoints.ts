/**
 * One typed function per contract route.
 *
 * Paths are relative and carry no trailing slash. Intent names are the stable
 * identity of a deliberate action: reuse the name for a retry of the same
 * action, give a different action a different name.
 */

import type { ApiClient } from './client'
import type {
  AcceptBody,
  CollectBody,
  CreateQuestBody,
  CreateRunBody,
  Detail,
  HandoverCode,
  Location,
  LoginBody,
  Message,
  MessageBody,
  Notice,
  Page,
  Quest,
  QuestsMineFilter,
  ReportBody,
  ReportReceipt,
  Run,
  Session,
  SkipBody,
  VerifyBody,
} from './types'

export function createEndpoints(client: ApiClient) {
  return {
    health: () => client.get<{ ok: true }>('/health'),

    session: () => client.get<Session>('/auth/session'),

    /** Auth is exempt from Idempotency-Key. A failed login is a plain error. */
    login: (body: LoginBody) => client.post<Session>('/auth/login', body, { intent: 'auth.login' }),

    logout: () => client.post<Session>('/auth/logout', {}, { intent: 'auth.logout' }),

    locations: () => client.get<Location[]>('/locations'),

    runsFor: (locationId: string) =>
      client.get<Run[]>('/runs', { query: { locationId } }),

    myRuns: () => client.get<Run[]>('/runs/mine'),

    createRun: (body: CreateRunBody) =>
      client.post<Run>('/runs', body, { intent: 'runs.create' }),

    candidates: (runId: string) => client.get<Quest[]>(`/runs/${runId}/candidates`),

    lockRun: (runId: string) =>
      client.post<Run>(`/runs/${runId}/lock`, {}, { intent: `runs.${runId}.lock` }),

    abortRun: (runId: string) =>
      client.post<Run>(`/runs/${runId}/abort`, {}, { intent: `runs.${runId}.abort` }),

    createQuest: (body: CreateQuestBody) =>
      client.post<Quest>('/quests', body, { intent: 'quests.create' }),

    myQuests: (as: QuestsMineFilter) => client.get<Quest[]>('/quests/mine', { query: { as } }),

    questDetail: (questId: string) => client.get<Detail>(`/quests/${questId}`),

    accept: (questId: string, body: AcceptBody) =>
      client.post<Quest>(`/quests/${questId}/accept`, body, {
        intent: `quests.${questId}.accept`,
      }),

    skip: (questId: string, body: SkipBody) =>
      client.post<Quest>(`/quests/${questId}/skip`, body, {
        intent: `quests.${questId}.skip`,
      }),

    cancel: (questId: string) =>
      client.post<Quest>(`/quests/${questId}/cancel`, {}, { intent: `quests.${questId}.cancel` }),

    collect: (questId: string, body: CollectBody) =>
      client.post<Quest>(`/quests/${questId}/collect`, body, {
        intent: `quests.${questId}.collect`,
      }),

    /**
     * Issues the handover code. Never call this on mount, on refresh or from a
     * poll: replay cannot recover the secret, it only reports CODE_ALREADY_ISSUED.
     */
    requestCode: (questId: string) =>
      client.post<HandoverCode>(`/quests/${questId}/code`, {}, {
        intent: `quests.${questId}.code`,
      }),

    verify: (questId: string, body: VerifyBody) =>
      client.post<Quest>(`/quests/${questId}/verify`, body, {
        intent: `quests.${questId}.verify`,
      }),

    messages: (questId: string, assignmentId: string, before?: string) =>
      client.get<Page<Message>>(`/quests/${questId}/messages`, {
        query: { assignmentId, before },
      }),

    sendMessage: (questId: string, body: MessageBody) =>
      client.post<Message>(`/quests/${questId}/messages`, body, {
        intent: `quests.${questId}.messages`,
      }),

    notifications: (before?: string) =>
      client.get<Page<Notice>>('/notifications', { query: { before } }),

    markNoticeRead: (noticeId: string) =>
      client.post<Notice>(`/notifications/${noticeId}/read`, {}, {
        intent: `notifications.${noticeId}.read`,
      }),

    report: (questId: string, body: ReportBody) =>
      client.post<ReportReceipt>(`/quests/${questId}/report`, body, {
        intent: `quests.${questId}.report`,
      }),
  }
}

export type Endpoints = ReturnType<typeof createEndpoints>