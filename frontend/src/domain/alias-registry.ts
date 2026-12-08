/**
 * 草稿简称注册表。
 *
 * 现场草稿里常写历史简称（如 G4）。简称可能已停用，也可能同时指向两个
 * 模块（歧义）。解析规则集中在这一处，转投页面与本地服务都不自行猜测。
 */
export type ModuleAlias = {
  /** 现场使用的简称原文，匹配时按文本整体出现判断，不做前两个字猜测 */
  alias: string
  /** 指向的业务模块 key（见 data/modules.ts） */
  moduleKey: string
  /** 模块中文名，展示用 */
  moduleName: string
  /** true 表示该简称已停用，巡检员不能凭它直接转投，必须本人补选目标 */
  disabled: boolean
  /** 停用备注，例如停用后的去向说明 */
  note?: string
}

/**
 * 内置简称表。
 * - G4：值班员已明确改投缺陷登记的停用简称，保留原文但不自动选择。
 * - 巡检：同时像两个模块，保留原类别与完整文字，由本人补选。
 */
export const MODULE_ALIASES: ModuleAlias[] = [
  { alias: '缺陷', moduleKey: 'defect', moduleName: '缺陷登记', disabled: false },
  { alias: '隐患', moduleKey: 'defect', moduleName: '缺陷登记', disabled: false },
  { alias: '读数', moduleKey: 'reading', moduleName: '读数抄表', disabled: false },
  { alias: '抄表', moduleKey: 'reading', moduleName: '读数抄表', disabled: false },
  { alias: '温度', moduleKey: 'temp', moduleName: '温度记录', disabled: false },
  { alias: '振动', moduleKey: 'vibration', moduleName: '振动检测', disabled: false },
  {
    alias: 'G4',
    moduleKey: 'defect',
    moduleName: '缺陷登记',
    disabled: true,
    note: 'G4 简称已停用，值班员已明确改投缺陷登记，需巡检员本人确认目标后转投',
  },
  {
    alias: '巡检',
    moduleKey: 'reading',
    moduleName: '读数抄表',
    disabled: false,
    note: '同一简称同时对应读数抄表与巡检日报，需要本人补选',
  },
  {
    alias: '巡检',
    moduleKey: 'report',
    moduleName: '巡检日报',
    disabled: false,
    note: '同一简称同时对应读数抄表与巡检日报，需要本人补选',
  },
]

/** 解析结果类别，转投详情页据此分别说明原因。 */
export type AliasResolution =
  | { kind: 'unique'; alias: string; candidates: ModuleAlias[] }
  | { kind: 'ambiguous'; alias: string; candidates: ModuleAlias[] }
  | { kind: 'disabled'; alias: string; candidates: ModuleAlias[] }
  | { kind: 'none'; alias: ''; candidates: ModuleAlias[] }

/**
 * 从草稿原文中解析简称。
 * - 精确匹配注册表里出现的简称（取最长匹配，避免短词覆盖长词）；
 * - 停用简称保留原文返回 disabled，绝不替巡检员选择；
 * - 同一简称像两个模块时返回 ambiguous；
 * - 识别不到任何注册简称时返回 none，原文与原类别保持不动。
 */
export function resolveAlias(rawText: string): AliasResolution {
  const text = String(rawText ?? '')
  const matched = MODULE_ALIASES.filter((entry) => text.includes(entry.alias))
  if (matched.length === 0) return { kind: 'none', alias: '', candidates: [] }

  // 同一草稿可能含多个简称，按最长简称收敛，避免无关简称干扰判断
  const longest = matched.reduce((max, entry) => Math.max(max, entry.alias.length), 0)
  const focused = matched.filter((entry) => entry.alias.length === longest)
  const alias = focused[0].alias
  const uniqueKeys = new Set(focused.map((entry) => entry.moduleKey))

  if (focused.some((entry) => entry.disabled)) {
    return { kind: 'disabled', alias, candidates: focused }
  }
  if (uniqueKeys.size > 1) {
    return { kind: 'ambiguous', alias, candidates: focused }
  }
  return { kind: 'unique', alias, candidates: focused }
}

/** 可选接收目标：已停用简称指向的模块仍可由本人手动补选，但标注停用来源。 */
export function selectableTargets(
  resolution: AliasResolution,
  allModules: { key: string; name: string }[],
): { moduleKey: string; moduleName: string; reason: string }[] {
  if (resolution.kind === 'ambiguous' || resolution.kind === 'disabled') {
    // 歧义/停用时把候选模块与全部业务模块都交给本人，不预选、不剔除
    const candidateKeys = new Set(resolution.candidates.map((entry) => entry.moduleKey))
    return allModules
      .filter((module) => module.key !== 'draft' && module.key !== 'bundle')
      .map((module) => ({
        moduleKey: module.key,
        moduleName: module.name,
        reason: candidateKeys.has(module.key) ? '简称候选' : '本人补选',
      }))
  }
  if (resolution.kind === 'unique') {
    return resolution.candidates.map((entry) => ({
      moduleKey: entry.moduleKey,
      moduleName: entry.moduleName,
      reason: '简称匹配',
    }))
  }
  return allModules
    .filter((module) => module.key !== 'draft' && module.key !== 'bundle')
    .map((module) => ({ moduleKey: module.key, moduleName: module.name, reason: '本人补选' }))
}
