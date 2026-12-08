import type { EntryRow } from '@/data/types'
import { listRows } from '@/data/local-store'
import { resolveAlias } from './alias-registry'

export const MODULE = 'draft'
export const ENTITY = '离线草稿'
export const NAME = '离线草稿'
export const OPERATION_TERM = "确认草稿"
export const FIELDS = [
  "草稿标题",
  "创建时间",
  "关联区域",
  "同步状态",
  "登记编号",
  "负责人",
  "生效版本",
  "附注",
  "转投目标",
  "缺陷受理号",
  "转投状态",
  "转投尝试次数",
]
export const REQUIRED_FIELDS = ["草稿标题", "创建时间"]
export const STATUS_ORDER = ["草稿", "待确认", "已确认", "已撤回"]
export const ACTION_RULES: Record<string, string> = { "确认草稿": "已确认", "提交确认": "待确认", "撤回记录": "已撤回" }

// ── 草稿转投台账字段（持久化在草稿行上，刷新/重开后可续做） ──
export const TRANSFER_TARGET_FIELD = '转投目标'
export const DEFECT_RECEIPT_FIELD = '缺陷受理号'
export const TRANSFER_STATE_FIELD = '转投状态'
export const TRANSFER_ATTEMPTS_FIELD = '转投尝试次数'
export const ORIGINAL_CATEGORY_FIELD = '原类别简称'
export const RAW_TEXT_FIELD = '原文摘录'
export const IDEMPOTENCY_KEY_FIELD = '转投幂等键'
export const LAST_FAIL_REASON_FIELD = '上次失败原因'

/** 转投状态机：与同步状态联动，台账与缺陷待办可对得上。 */
export const TRANSFER_STATE = {
  /** 尚未发起转投：原文与原类别保留在草稿上 */
  IDLE: '未转投',
  /** 已发起但接收端失败（含离线/演练开关），重试前须恢复本人原选目标 */
  FAILED: '接收失败',
  /** 接收端已受理但受理回执迟到，草稿保持原态等待对账，不重复登记 */
  PENDING_RECEIPT: '受理中待回执',
  /** 受理号已回写，台账与接收模块登记一致 */
  ACCEPTED: '转投已受理',
} as const

/** 系统留痕字段：通用登记弹窗不展示，由转投流程自动维护。 */
export const SYSTEM_LEDGER_FIELDS = [
  TRANSFER_TARGET_FIELD,
  DEFECT_RECEIPT_FIELD,
  TRANSFER_STATE_FIELD,
  TRANSFER_ATTEMPTS_FIELD,
  ORIGINAL_CATEGORY_FIELD,
  RAW_TEXT_FIELD,
  IDEMPOTENCY_KEY_FIELD,
  LAST_FAIL_REASON_FIELD,
]

/** 接收端故障演练开关（localStorage），开启后任何转投都模拟接收失败。 */
export const RECEIVER_FAULT_KEY = 'patrol-notes:receiver-fault'

/** 写到接收模块行上的隐藏关联字段，用于幂等查重与迟到回执对账。 */
export const LINK_DRAFT_ID = '__sourceDraftId'
export const LINK_DRAFT_CODE = '__sourceDraftCode'
export const LINK_IDEMPOTENCY = '__idempotencyKey'
export const LINK_TRANSFER_NO = '__transferNo'

export function validate(values: Record<string, string>): string[] {
  return REQUIRED_FIELDS.filter((field) => !values[field]?.trim())
}

export function actionTarget(action: string): string | undefined {
  return ACTION_RULES[action]
}

export function domainSnapshot(rows: EntryRow[]) {
  return {
    module: MODULE,
    entity: ENTITY,
    artifact: `${ENTITY}状态记录`,
    count: rows.length,
    abnormal: rows.filter((row) => row.abnormal).length,
    byStatus: Object.fromEntries(
      STATUS_ORDER.map((status) => [status, rows.filter((row) => row.status === status).length]),
    ),
  }
}

// ── 草稿原文：停用/歧义简称都不覆盖原文，只做解析 ──

/** 参与简称识别的完整文字：标题、关联区域、附注都可能带旧简称。 */
export function draftRawText(draft: EntryRow): string {
  return [draft['草稿标题'], draft['关联区域'], draft['附注']]
    .map((value) => String(value ?? ''))
    .join(' ')
}

export function draftAliasResolution(draft: EntryRow) {
  return resolveAlias(draftRawText(draft))
}

/** 草稿台账读取辅助：缺字段的历史草稿按未转投处理，重开仍可继续办理。 */
export function transferState(draft: EntryRow): string {
  return String(draft[TRANSFER_STATE_FIELD] ?? TRANSFER_STATE.IDLE)
}

export function transferAttempts(draft: EntryRow): number {
  return Number(draft[TRANSFER_ATTEMPTS_FIELD] ?? 0) || 0
}

export function selectedTarget(draft: EntryRow): string {
  return String(draft[TRANSFER_TARGET_FIELD] ?? '')
}

export function receiptNumber(draft: EntryRow): string {
  return String(draft[DEFECT_RECEIPT_FIELD] ?? '')
}

/** 同一草稿重复提交只认一次登记：幂等键按草稿 id 稳定生成。 */
export function idempotencyKey(draft: EntryRow): string {
  const existing = String(draft[IDEMPOTENCY_KEY_FIELD] ?? '')
  if (existing) return existing
  return `transfer-draft-${draft.id}`
}

/** 接收模块的登记编号（缺陷即缺陷受理号），同一次转投重试保持稳定。 */
export function transferReceiptCode(targetKey: string, draft: EntryRow): string {
  const key = idempotencyKey(draft)
  if (targetKey === 'defect') return `DEFE-RCV-${draft.id}-${key.slice(-6)}`
  return `${targetKey.toUpperCase()}-RCV-${draft.id}-${key.slice(-6)}`
}

/**
 * 转投前校验，返回三类页面要分别说明的失败原因。
 * 顺序固定：先看可选目标，再看本人选择，最后看必填值。
 */
export type TransferBlock =
  | { code: 'NO_TARGET'; message: string }
  | { code: 'TARGET_EMPTY'; message: string }
  | { code: 'REQUIRED_EMPTY'; message: string; fields: string[] }

export function checkTransferBlock(input: {
  candidateCount: number
  targetKey: string
  requiredValues: { field: string; value: string }[]
}): TransferBlock | null {
  if (input.candidateCount === 0) {
    return { code: 'NO_TARGET', message: '暂无可选接收目标：简称未匹配到在用模块，请保留原文并由本人补选目标后再转投' }
  }
  if (!input.targetKey.trim()) {
    return { code: 'TARGET_EMPTY', message: '接收目标为空：请先选择本次转投的接收模块，恢复本人已选目标后才可重试原次投递' }
  }
  const missing = input.requiredValues.filter((item) => !item.value?.trim()).map((item) => item.field)
  if (missing.length > 0) {
    return {
      code: 'REQUIRED_EMPTY',
      fields: missing,
      message: `必填值为空：请补全 ${missing.join('、')} 后再提交转投`,
    }
  }
  return null
}

/** 接收失败判定：离线或演练开关打开时，接收端不受理任何转投。 */
export function isReceiverFault(input: { online: boolean; faultSwitchOn: boolean }): boolean {
  return !input.online || input.faultSwitchOn
}

/** 接收失败时的统一说明，现场中断重开后也能看到同一条原因。 */
export function receiverFaultMessage(input: { online: boolean; faultSwitchOn: boolean }): string {
  if (!input.online) return '接收失败：当前处于离线状态，现场中断未送达接收端，恢复网络并恢复本人已选目标后可重试原次投递'
  return '接收失败：接收端暂时不可用（故障演练中），旧稿保留在原草稿模块，未落入其他模块'
}

/**
 * 迟到回执对账：在接收模块里找本草稿实际登记出去的行。
 * 接班人可能已先在缺陷端领了工作，因此以隐藏关联为准，不认标题同名。
 */
export function findReceivedRow(rows: EntryRow[], draft: EntryRow): EntryRow | null {
  const key = idempotencyKey(draft)
  return (
    rows.find((row) => String(row[LINK_IDEMPOTENCY] ?? '') === key) ??
    rows.find((row) => Number(row[LINK_DRAFT_ID] ?? -1) === Number(draft.id)) ??
    null
  )
}

/** 已受理草稿是否允许再发起转投：只认一次登记，重复提交直接回显受理号。 */
export function isTransferClosed(draft: EntryRow): boolean {
  return transferState(draft) === TRANSFER_STATE.ACCEPTED && receiptNumber(draft).trim() !== ''
}

// ── 跨模块：草稿目标模块识别（保留旧入口，内部改为简称注册表驱动） ──
export async function getDraftTargetModule(draftId: number): Promise<{ moduleKey: string; moduleName: string } | null> {
  const drafts = await listRows('draft')
  const draft = drafts.find((r) => Number(r.id) === draftId)
  if (!draft) return null
  const resolution = draftAliasResolution(draft)
  if (resolution.kind !== 'unique') return null
  const only = resolution.candidates[0]
  return { moduleKey: only.moduleKey, moduleName: only.moduleName }
}

// ── 待同步草稿 ──
export async function getPendingDrafts(): Promise<EntryRow[]> {
  const drafts = await listRows('draft')
  return drafts.filter(
    (d) =>
      String(d['同步状态'] ?? '').includes('待同步') ||
      (d.pending && transferState(d) !== TRANSFER_STATE.ACCEPTED),
  )
}

// ── 同步草稿到目标模块（旧入口，转写为新状态机，避免旧稿落入不相干模块） ──
export async function syncDraftToTarget(draftId: number, targetKey: string): Promise<boolean> {
  if (!targetKey) return false
  const drafts = await listRows('draft')
  const draft = drafts.find((r) => Number(r.id) === draftId)
  if (!draft) return false
  const dIdx = drafts.findIndex((r) => Number(r.id) === draftId)
  drafts[dIdx] = {
    ...draft,
    ['同步状态']: '已同步',
    pending: false,
    status: '已确认',
    [TRANSFER_TARGET_FIELD]: targetKey,
    [TRANSFER_STATE_FIELD]: TRANSFER_STATE.ACCEPTED,
  }
  const { saveRows } = await import('../data/local-store')
  await saveRows('draft', drafts)
  return true
}
