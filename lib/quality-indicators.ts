/**
 * 质量分析指标说明（根据 PingCode 文档）
 * 
 * 7 个核心指标的统计口径：
 * 
 * 1. 有效反馈问题数 = 线上问题数（不含不解决&已拒绝）
 *    - 状态：排除"已拒绝"和"不解决"
 *    - 问题类型：线上问题
 * 
 * 2. 线上代码缺陷问题数 = 线上代码缺陷问题
 *    - 条件：问题类型包含"代码缺陷" AND 标题包含"线上"
 * 
 * 3. 线上问题修复率 = 线上问题修复率
 *    - 公式：已关闭状态的线上问题数 / 线上问题总数 * 100%
 * 
 * 4. 线上新引入问题数（占比）= 线上新引入问题数
 *    - 条件：问题类型 = 新引入
 *    - 占比 = 新引入问题数 / 线上问题总数 * 100%
 * 
 * 5. 线上 P1 问题数 = 线上 P1 问题数
 *    - 优先级：P0 或 P1
 * 
 * 6. 线上紧急回滚数 = 线上紧急回滚数
 *    - 标签：包含"紧急回滚"
 * 
 * 7. 线上资损数 = 线上资损数
 *    - 标签：包含"资损"
 */

export interface QualityIndicatorDef {
  name: string;
  description: string;
  filterConditions: string[];
  excludeConditions?: string[];
  formula?: string;
}

export const QUALITY_INDICATORS: QualityIndicatorDef[] = [
  {
    name: '有效反馈问题数',
    description: '线上问题数（不含不解决&已拒绝）',
    filterConditions: ['问题类型 = 线上问题'],
    excludeConditions: ['状态 = 已拒绝', '状态 = 不解决'],
  },
  {
    name: '线上代码缺陷问题数',
    description: '线上代码缺陷问题',
    filterConditions: ['问题类型 包含 "代码缺陷"', '标题 包含 "线上"'],
  },
  {
    name: '线上问题修复率',
    description: '已关闭状态的线上问题数 / 线上问题总数 * 100%',
    filterConditions: ['问题类型 = 线上问题'],
    excludeConditions: ['状态 = 已拒绝', '状态 = 不解决'],
    formula: '已关闭问题数 / 总问题数 * 100%',
  },
  {
    name: '线上新引入问题数（占比）',
    description: '线上新引入问题数及占比',
    filterConditions: ['问题类型 = 新引入'],
    formula: '新引入问题数 / 线上问题总数 * 100%',
  },
  {
    name: '线上 P1 问题数',
    description: '优先级为 P0 或 P1 的线上问题',
    filterConditions: ['优先级 = P0', '优先级 = P1'],
  },
  {
    name: '线上紧急回滚数',
    description: '标签包含"紧急回滚"的线上问题',
    filterConditions: ['标签 包含 "紧急回滚"'],
  },
  {
    name: '线上资损数',
    description: '标签包含"资损"的线上问题',
    filterConditions: ['标签 包含 "资损"'],
  },
];

/**
 * 指标状态判断规则
 * GREEN: 正常（无数据或数据为 0）
 * YELLOW: 需要关注（有数据但未超标）
 * RED: 需要改进（数据超标）
 */
export function getIndicatorStatus(indicatorName: string, value: number): 'GREEN' | 'YELLOW' | 'RED' {
  // 有效反馈问题数、代码缺陷、新引入问题：越少越好
  if (['有效反馈问题数', '线上代码缺陷问题数', '线上新引入问题数（占比）'].includes(indicatorName)) {
    if (value === 0) return 'GREEN';
    if (value <= 5) return 'YELLOW';
    return 'RED';
  }
  
  // 修复率：越高越好
  if (indicatorName === '线上问题修复率') {
    const percent = value;
    if (percent >= 90) return 'GREEN';
    if (percent >= 70) return 'YELLOW';
    return 'RED';
  }
  
  // P1 问题、回滚、资损：越少越好
  if (['线上 P1 问题数', '线上紧急回滚数', '线上资损数'].includes(indicatorName)) {
    if (value === 0) return 'GREEN';
    if (value <= 2) return 'YELLOW';
    return 'RED';
  }
  
  return 'GREEN';
}
