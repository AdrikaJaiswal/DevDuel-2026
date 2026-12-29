/**
 * One typed function per contract route.
 *
 * Paths are relative and carry no trailing slash. Intent names are the stable
 * identity of a deliberate action: reuse the name for a retry of the same
 * action, give a different action a different name.
 */

import * as valid from './validate'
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
    health: () => client.get<{ ok: true }>('/health', { validate: valid.health }),

    session: () => client.get<Session>('/auth/session', { validate: valid.session }),

    /** Auth is exempt from Idempotency-Key. A failed login is a plain error. */
    login: (body: LoginBody) => client.post<Session>('/auth/login', body, { validate: valid.session }),

    logout: () => client.post<Session>('/auth/logout', {}, { validate: valid.session }),

    locations: () => client.get<Location[]>('/locations', { validate: valid.list(valid.location) }),

    runsFor: (locationId: string) =>
      client.get<Run[]>('/runs', {
        validate: valid.list(valid.run),
        query: { locationId },
      }),

    myRuns: () => client.get<Run[]>('/runs/mine', { validate: valid.list(valid.run) }),

    createRun: (body: CreateRunBody) =>
      client.post<Run>('/runs', body, {
        validate: valid.run,
        intent: 'runs.create',
      }),

    candidates: (runId: string) => client.get<Quest[]>(`/runs/${runId}/candidates`, { validate: valid.list(valid.quest) }),

    lockRun: (runId: string) =>
      client.post<Run>(`/runs/${runId}/lock`, {}, {
        validate: valid.run,
        intent: `runs.${runId}.lock`,
      }),

    abortRun: (runId: string) =>
      client.post<Run>(`/runs/${runId}/abort`, {}, {
        validate: valid.run,
        intent: `runs.${runId}.abort`,
      }),

    createQuest: (body: CreateQuestBody) =>
      client.post<Quest>('/quests', body, {
        validate: valid.quest,
        intent: 'quests.create',
      }),

    myQuests: (as: QuestsMineFilter) =>
      client.get<Quest[]>('/quests/mine', {
        validate: valid.list(valid.quest),
        query: { as },
      }),

    questDetail: (questId: string) => client.get<Detail>(`/quests/${questId}`, { validate: valid.detail }),

    accept: (questId: string, body: AcceptBody) =>
      client.post<Quest>(`/quests/${questId}/accept`, body, {
        validate: valid.quest,
        intent: `quests.${questId}.accept`,
      }),

    skip: (questId: string, body: SkipBody) =>
      client.post<Quest>(`/quests/${questId}/skip`, body, {
        validate: valid.quest,
        intent: `quests.${questId}.skip`,
      }),

    cancel: (questId: string) =>
      client.post<Quest>(`/quests/${questId}/cancel`, {}, {
        validate: valid.quest,
        intent: `quests.${questId}.cancel`,
      }),

    collect: (questId: string, body: CollectBody) =>
      client.post<Quest>(`/quests/${questId}/collect`, body, {
        validate: valid.quest,
        intent: `quests.${questId}.collect`,
      }),

    /**
     * Issues the handover code. Never call this on mount, on refresh or from a
     * poll: replay cannot recover the secret, it only reports CODE_ALREADY_ISSUED.
     */
    requestCode: (questId: string) =>
      client.post<HandoverCode>(`/quests/${questId}/code`, {}, {
        validate: valid.handover,
        intent: `quests.${questId}.code`,
      }),

    verify: (questId: string, body: VerifyBody) =>
      client.post<Quest>(`/quests/${questId}/verify`, body, {
        validate: valid.quest,
        intent: `quests.${questId}.verify`,
      }),

    messages: (questId: string, assignmentId: string, before?: string) =>
      client.get<Page<Message>>(`/quests/${questId}/messages`, {
        validate: valid.page(valid.message(assignmentId)),
        query: { assignmentId, before },
      }),

    sendMessage: (questId: string, body: MessageBody) =>
      client.post<Message>(`/quests/${questId}/messages`, body, {
        validate: valid.message(body.assignmentId),
        intent: `quests.${questId}.messages`,
      }),

    notifications: (before?: string) =>
      client.get<Page<Notice>>('/notifications', {
        validate: valid.page(valid.notice),
        query: { before },
      }),

    markNoticeRead: (noticeId: string) =>
      client.post<Notice>(`/notifications/${noticeId}/read`, {}, {
        validate: valid.notice,
        intent: `notifications.${noticeId}.read`,
      }),

    report: (questId: string, body: ReportBody) =>
      client.post<ReportReceipt>(`/quests/${questId}/report`, body, {
        validate: valid.report,
        intent: `quests.${questId}.report`,
      }),
  }
}

export type Endpoints = ReturnType<typeof createEndpoints>
