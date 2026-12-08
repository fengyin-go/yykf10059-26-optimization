<template>
  <section class="page transfer-page" data-testid="transfer-page">
    <header class="page-head">
      <div>
        <h2>草稿转投详情</h2>
        <p class="page-desc">
          草稿 #{{ draftId }} 的续做办理：旧简称保留原文，接收目标由本人确认；失败后可凭缺陷受理号接着核对。
        </p>
      </div>
      <div class="page-actions">
        <RouterLink class="btn" to="/draft" data-testid="back-draft">返回草稿台账</RouterLink>
      </div>
    </header>

    <div v-if="loading" class="empty-state">正在加载转投详情…</div>
    <template v-else-if="detail">
      <!-- 草稿原文与台账信息 -->
      <article class="panel" data-testid="draft-summary">
        <h3>草稿原文（任何简称都不覆盖原文）</h3>
        <dl class="detail-grid">
          <dt>草稿标题</dt><dd>{{ detail.draft['草稿标题'] }}</dd>
          <dt>创建时间</dt><dd>{{ detail.draft['创建时间'] }}</dd>
          <dt>完整文字</dt><dd class="raw-text">{{ detail.rawText }}</dd>
          <dt>原类别简称</dt>
          <dd>
            <span v-if="detail.resolution.alias">{{ detail.resolution.alias }}</span>
            <span v-else class="muted">未识别到注册简称</span>
            <span v-if="detail.draft['原类别简称']" class="tag">已留存：{{ detail.draft['原类别简称'] }}</span>
          </dd>
          <dt>草稿编号</dt><dd>{{ detail.draft['登记编号'] || `草稿#${detail.draft.id}` }}</dd>
        </dl>
      </article>

      <!-- 简称解析结论：停用/歧义/无匹配分别说明 -->
      <article class="panel" :class="resolutionClass" data-testid="resolution-panel">
        <h3>简称识别与可选目标</h3>
        <p class="reason-text" :data-testid="`resolution-${detail.resolution.kind}`">{{ resolutionText }}</p>
        <ul v-if="detail.resolution.candidates.length" class="candidate-list">
          <li v-for="candidate in detail.resolution.candidates" :key="`${candidate.alias}-${candidate.moduleKey}`">
            「{{ candidate.alias }}」→ {{ candidate.moduleName }}
            <span v-if="candidate.disabled" class="tag tag-danger">简称已停用</span>
            <span v-if="candidate.note" class="muted">（{{ candidate.note }}）</span>
          </li>
        </ul>
      </article>

      <!-- 三类失败原因横幅：无可选目标 / 必填值为空 / 接收失败 -->
      <div v-if="banner" class="banner" :class="banner.cls" :data-testid="`banner-${banner.code}`">
        <strong>{{ banner.title }}</strong>
        <span>{{ banner.message }}</span>
      </div>

      <!-- 接收目标与补字段表单 -->
      <article class="panel" data-testid="transfer-form">
        <h3>接收目标与必填字段</h3>
        <label class="create-field">
          <span>接收目标（停用/歧义简称不替巡检员选择，由本人补选）</span>
          <select v-model="targetKey" :disabled="detail.closed" data-testid="target-select">
            <option value="" disabled>请选择接收模块…</option>
            <option v-for="target in detail.targets" :key="target.moduleKey" :value="target.moduleKey">
              {{ target.moduleName }}（{{ target.reason }}）
            </option>
          </select>
        </label>

        <label v-for="item in currentRequiredFields" :key="item.field" class="create-field">
          <span>{{ item.field }}<em class="required-mark">*</em></span>
          <input
            v-model="extraValues[item.field]"
            :data-testid="`extra-${item.field}`"
            :placeholder="`请补全${item.field}`"
            :disabled="detail.closed"
          />
        </label>
        <p v-if="!currentRequiredFields.length" class="muted">选定接收目标后显示该模块的必填字段。</p>

        <div class="page-actions">
          <button
            class="btn primary"
            type="button"
            data-testid="submit-transfer"
            :disabled="detail.closed || submitting || !canRetry"
            @click="submit"
          >
            {{ submitLabel }}
          </button>
          <button
            class="btn"
            type="button"
            data-testid="reconcile"
            :disabled="submitting || detail.closed"
            @click="reconcile"
          >
            凭草稿编号核对受理回执
          </button>
          <label class="fault-switch">
            <input type="checkbox" :checked="detail.faultSwitchOn" data-testid="fault-switch" @change="toggleFault" />
            接收端故障演练（开启后模拟接收失败，旧稿不落入其他模块）
          </label>
        </div>
        <p v-if="!canRetry && !detail.closed" class="muted" data-testid="retry-hint">
          恢复本人已选的接收目标后，才可重试原次投递。
        </p>
      </article>

      <!-- 转投台账：与缺陷待办对账 -->
      <article class="panel" data-testid="transfer-ledger">
        <h3>转投台账</h3>
        <dl class="detail-grid">
          <dt>转投状态</dt><dd><span class="tag" data-testid="state-tag">{{ detail.transferState }}</span></dd>
          <dt>已选目标</dt><dd>{{ targetName || '未选择' }}</dd>
          <dt>缺陷受理号</dt>
          <dd>
            <span v-if="detail.receipt" data-testid="receipt-no">{{ detail.receipt }}</span>
            <span v-else class="muted">尚未获得受理号，重开后仍可继续办理</span>
          </dd>
          <dt>原次投递尝试</dt><dd>第 {{ detail.attempts }} 次</dd>
          <dt>上次失败原因</dt><dd>{{ detail.lastFailReason || '—' }}</dd>
        </dl>

        <div v-if="detail.receivedRow" class="panel inner" data-testid="received-row">
          <h4>接收端实际登记（重开旧稿时按幂等键查回，同名新稿不受影响）</h4>
          <p>登记编号：{{ detail.receivedRow['登记编号'] }} · 当前状态：{{ detail.receivedRow.status }} · 负责人：{{ detail.receivedRow['负责人'] || '待分配' }}</p>
          <RouterLink v-if="detail.targetKey === 'defect'" class="btn small" :to="`/defect`">前往缺陷待办核对</RouterLink>
        </div>
      </article>
    </template>

    <footer class="page-foot">
      <span v-if="resultMessage" :class="lastOk ? 'success-text' : 'error-text'" data-testid="transfer-result">
        {{ resultMessage }}
      </span>
    </footer>
  </section>
</template>

<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import {
  getDraftTransferDetail,
  submitDraftTransfer,
  reconcileDraftReceipt,
  getReceiverFaultSwitch,
  setReceiverFaultSwitch,
} from '@/api/local-service'
import { MODULE_BY_KEY } from '@/data/modules'
import type { DraftTransferDetail } from '@/api/local-service'
import { TRANSFER_STATE } from '@/domain/draft'

const route = useRoute()
const draftId = Number(route.params.draftId)
const loading = ref(true)
const detail = ref<DraftTransferDetail | null>(null)
const targetKey = ref('')
const extraValues = ref<Record<string, string>>({})
const submitting = ref(false)
const resultMessage = ref('')
const lastOk = ref(true)

const targetName = computed(() => MODULE_BY_KEY.get(targetKey.value)?.name ?? '')

/** 必填字段随本人当前所选接收目标动态变化，切换目标后立即刷新。 */
const currentRequiredFields = computed(() => {
  if (!detail.value) return []
  const meta = MODULE_BY_KEY.get(targetKey.value)
  if (!meta) return detail.value.requiredFields
  return meta.fields.slice(0, 3).map((field) => ({
    field,
    value: String(extraValues.value[field] ?? detail.value!.draft[field] ?? ''),
  }))
})

const resolutionText = computed(() => {
  const r = detail.value?.resolution
  if (!r) return ''
  switch (r.kind) {
    case 'unique':
      return `简称「${r.alias}」当前唯一指向 ${r.candidates[0].moduleName}，可直接转投。`
    case 'disabled':
      return `简称「${r.alias}」已停用，原文与原类别保留；值班员已明确改投方向，但系统不替巡检员选择，请本人在下方补选接收目标。`
    case 'ambiguous':
      return `简称「${r.alias}」同时像 ${r.candidates.map((c) => c.moduleName).join('、')} 两个模块，不替巡检员选择，保留原类别和完整文字，请本人补选。`
    default:
      return '草稿中未识别到注册简称，暂无可自动匹配的目标，请由本人从全部在用模块中补选接收目标。'
  }
})

const resolutionClass = computed(() => {
  const kind = detail.value?.resolution.kind
  if (kind === 'disabled') return 'panel-warn'
  if (kind === 'ambiguous') return 'panel-warn'
  if (kind === 'none') return 'panel-muted'
  return ''
})

type Banner = { code: string; cls: string; title: string; message: string }
const banner = computed<Banner | null>(() => {
  if (!detail.value) return null
  if (detail.value.resolution.kind === 'none' && detail.value.targets.length === 0) {
    return {
      code: 'no-target',
      cls: 'banner-danger',
      title: '暂无可选目标',
      message: '简称未匹配到任何在用接收模块，原文已保留，请联系值班员维护简称后由本人补选。',
    }
  }
  if (detail.value.transferState === TRANSFER_STATE.FAILED) {
    return {
      code: 'receive-failed',
      cls: 'banner-danger',
      title: '接收失败',
      message: detail.value.lastFailReason || '接收端未受理，旧稿保留在离线草稿模块，未落入不相干模块。',
    }
  }
  const emptyRequired = currentRequiredFields.value.filter((item) => !extraValues.value[item.field]?.trim() && !String(detail.value!.draft[item.field] ?? '').trim())
  if (emptyRequired.length > 0) {
    return {
      code: 'required-empty',
      cls: 'banner-warn',
      title: '必填值为空',
      message: `补全 ${emptyRequired.map((item) => item.field).join('、')} 后才能提交转投。`,
    }
  }
  if (detail.value.transferState === TRANSFER_STATE.PENDING_RECEIPT) {
    return {
      code: 'pending-receipt',
      cls: 'banner-warn',
      title: '受理回执迟到',
      message: '接收登记已送达但受理号尚未回写，草稿保持原态；可点击「凭草稿编号核对受理回执」续做。',
    }
  }
  return null
})

/** 现场中断后再试：必须恢复本人已选目标，才能重试原次投递。 */
const canRetry = computed(() => targetKey.value.trim() !== '')

const submitLabel = computed(() => {
  if (detail.value?.closed) return '转投已受理'
  if (detail.value?.transferState === TRANSFER_STATE.FAILED) return '重试原次投递'
  if (detail.value?.transferState === TRANSFER_STATE.PENDING_RECEIPT) return '继续办理原次投递'
  return '提交转投'
})

watch(
  () => detail.value?.targetKey,
  (saved) => {
    if (saved) targetKey.value = saved
  },
)

watch(targetKey, async (key) => {
  if (!key || !detail.value) return
  // 切换目标后刷新该模块必填字段，已填内容保留
  const meta = MODULE_BY_KEY.get(key)
  if (!meta) return
  const next = { ...extraValues.value }
  for (const field of meta.fields.slice(0, 3)) {
    if (next[field] === undefined) next[field] = String(detail.value.draft[field] ?? '')
  }
  extraValues.value = next
})

async function load() {
  loading.value = true
  const result = await getDraftTransferDetail(draftId)
  loading.value = false
  if (!result.ok || !result.detail) {
    resultMessage.value = result.message
    lastOk.value = false
    return
  }
  detail.value = result.detail
  targetKey.value = result.detail.targetKey
  const initial: Record<string, string> = {}
  for (const item of result.detail.requiredFields) initial[item.field] = item.value
  extraValues.value = initial
}

async function submit() {
  if (!canRetry.value) {
    resultMessage.value = '请先恢复本人已选的接收目标，再重试原次投递。'
    lastOk.value = false
    return
  }
  submitting.value = true
  try {
    const result = await submitDraftTransfer(draftId, targetKey.value, extraValues.value)
    resultMessage.value = result.message
    lastOk.value = result.ok
  } finally {
    submitting.value = false
    await load()
  }
}

async function reconcile() {
  submitting.value = true
  try {
    const result = await reconcileDraftReceipt(draftId)
    resultMessage.value = result.message
    lastOk.value = result.ok
  } finally {
    submitting.value = false
    await load()
  }
}

function toggleFault(event: Event) {
  const checked = (event.target as HTMLInputElement).checked
  setReceiverFaultSwitch(checked)
  if (detail.value) detail.value.faultSwitchOn = checked
  resultMessage.value = checked
    ? '已开启接收端故障演练，下次提交将模拟接收失败。'
    : '已关闭故障演练，接收端恢复正常（' + (getReceiverFaultSwitch() ? '仍为故障态' : '可正常受理') + '）。'
  lastOk.value = true
}

void load()
</script>

<style scoped>
.transfer-page { padding: 24px; max-width: 980px; }
.panel {
  background: #fff;
  border: 1px solid var(--border, #e5e7eb);
  border-radius: 10px;
  padding: 16px 18px;
  margin-bottom: 16px;
}
.panel.inner { background: #f8fafc; margin-top: 12px; }
.panel-warn { border-color: #f59e0b; background: #fffbeb; }
.panel-muted { border-style: dashed; }
.detail-grid { display: grid; grid-template-columns: 120px 1fr; gap: 8px 12px; margin: 0; }
.detail-grid dt { color: #6b7280; font-size: 13px; }
.detail-grid dd { margin: 0; font-size: 14px; }
.raw-text { white-space: pre-wrap; word-break: break-all; }
.muted { color: #9ca3af; }
.tag {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 12px;
  background: #e0e7ff;
  color: #3730a3;
  font-size: 12px;
  margin-left: 6px;
}
.tag-danger { background: #fee2e2; color: #991b1b; }
.candidate-list { margin: 8px 0 0; padding-left: 18px; font-size: 14px; }
.candidate-list li { margin-bottom: 4px; }
.reason-text { font-size: 14px; margin: 8px 0; }
.banner {
  border-radius: 10px;
  padding: 12px 16px;
  margin-bottom: 16px;
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}
.banner-danger { background: #fef2f2; border: 1px solid #fecaca; color: #991b1b; }
.banner-warn { background: #fffbeb; border: 1px solid #fde68a; color: #92400e; }
.create-field { display: block; margin-bottom: 12px; }
.create-field span { display: block; font-size: 12px; color: #6b7280; margin-bottom: 4px; }
.create-field input,
.create-field select {
  width: 100%;
  box-sizing: border-box;
  border: 1px solid var(--border, #d1d5db);
  border-radius: 6px;
  padding: 8px 10px;
  font-size: 14px;
}
.required-mark { color: #dc2626; font-style: normal; }
.btn.small { padding: 4px 10px; font-size: 12px; }
.fault-switch { display: inline-flex; align-items: center; gap: 6px; font-size: 13px; color: #6b7280; margin-left: 8px; }
.success-text { color: #15803d; }
.error-text { color: #b42318; }
</style>
