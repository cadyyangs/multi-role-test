'use client';

import { Fragment, useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { normalizeRunIdFromRouteParam } from '@/lib/test-run-id';
import { parseTaskDescriptionStorage } from '@/lib/task-description';
import { parseBuiltinFullSuiteFromSummary } from '@/lib/test-run-summary-flags';
import { MULTI_ROLE_TEST_TYPE_VALUE } from '@/lib/test-run-options';
import { buildPingCodeDefectBoardUrl, buildPingCodeItemUrl } from '@/lib/pingcode-links';

export default function TestRunDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [testRun, setTestRun] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [expandedErrors, setExpandedErrors] = useState<{[key: string]: boolean}>({});
  const [expandedExecutions, setExpandedExecutions] = useState<{[key: string]: boolean}>({});
  const [actingExecutionId, setActingExecutionId] = useState<string | null>(null);

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
    } catch (error) {
      console.error('Failed to copy text:', error);
    }
  }

  useEffect(() => {
    const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
    // 与 /test-runs/create 区分：历史链接 /test-runs/new 曾被 [runId] 误匹配为 runId=new
    if (id === 'new') {
      router.replace('/test-runs/create');
      return;
    }
    if (!id) {
      setLoading(false);
      return;
    }
    fetch(`/api/test-runs/${encodeURIComponent(id)}`)
      .then((res) => res.json())
      .then((data) => {
        setTestRun(data.testRun ?? null);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load test run:', err);
        setLoading(false);
      });
  }, [params.runId, router]);

  const toggleError = (id: string) => {
    setExpandedErrors(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  const toggleExecution = (id: string) => {
    setExpandedExecutions((prev) => ({
      ...prev,
      [id]: !prev[id],
    }));
  };

  async function handleExecutionReview(
    executionId: string,
    reviewStatus: 'bug_confirmed' | 'false_positive' | 'ignored'
  ) {
    const reviewNote =
      reviewStatus === 'bug_confirmed'
        ? 'QA 确认该执行结果需要跟进缺陷'
        : reviewStatus === 'false_positive'
          ? 'QA 标记为误报'
          : 'QA 忽略本次执行结果';

    setActingExecutionId(executionId);
    try {
      const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
      await fetch(`/api/quality-contract-executions/${executionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reviewStatus, reviewNote }),
      });
      const res = await fetch(`/api/test-runs/${encodeURIComponent(id || '')}`);
      const data = await res.json();
      setTestRun(data.testRun ?? null);
    } finally {
      setActingExecutionId(null);
    }
  }

  async function handleGenerateBugDraft(executionId: string) {
    setActingExecutionId(executionId);
    try {
      const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
      await fetch(`/api/quality-contract-executions/${executionId}/draft-bug`, {
        method: 'POST',
      });
      const res = await fetch(`/api/test-runs/${encodeURIComponent(id || '')}`);
      const data = await res.json();
      setTestRun(data.testRun ?? null);
    } finally {
      setActingExecutionId(null);
    }
  }

  async function handlePreparePingCodeDraft(executionId: string) {
    setActingExecutionId(executionId);
    try {
      const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
      await fetch(`/api/quality-contract-executions/${executionId}/prepare-pingcode`, {
        method: 'POST',
      });
      const res = await fetch(`/api/test-runs/${encodeURIComponent(id || '')}`);
      const data = await res.json();
      setTestRun(data.testRun ?? null);
    } finally {
      setActingExecutionId(null);
    }
  }

  async function handleLinkDefect(executionId: string, currentKey?: string | null) {
    const externalDefectKey = window.prompt('请输入缺陷单号，例如 BUG-2026-001', currentKey || '');
    if (externalDefectKey === null) {
      return;
    }

    setActingExecutionId(executionId);
    try {
      const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
      await fetch(`/api/quality-contract-executions/${executionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ externalDefectKey }),
      });
      const res = await fetch(`/api/test-runs/${encodeURIComponent(id || '')}`);
      const data = await res.json();
      setTestRun(data.testRun ?? null);
    } finally {
      setActingExecutionId(null);
    }
  }

  async function handleDefectStatusSync(
    executionId: string,
    currentStatus?: string | null,
    currentNote?: string | null
  ) {
    const defectStatus = window.prompt(
      '请输入缺陷状态：open / in_progress / fixed / closed / rejected',
      currentStatus || 'open'
    );
    if (defectStatus === null) {
      return;
    }

    const defectStatusNote = window.prompt('可选：补充缺陷状态说明', currentNote || '');

    setActingExecutionId(executionId);
    try {
      const id = normalizeRunIdFromRouteParam(params.runId as string | string[] | undefined);
      await fetch(`/api/quality-contract-executions/${executionId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ defectStatus, defectStatusNote: defectStatusNote || null }),
      });
      const res = await fetch(`/api/test-runs/${encodeURIComponent(id || '')}`);
      const data = await res.json();
      setTestRun(data.testRun ?? null);
    } finally {
      setActingExecutionId(null);
    }
  }

  if (loading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto"></div>
          <p className="mt-4 text-gray-600 text-sm">加载中...</p>
        </div>
      </div>
    );
  }

  if (!testRun) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="text-center text-red-600">
          <p className="text-lg font-semibold">测试记录不存在</p>
        </div>
      </div>
    );
  }

  // 平台名称映射
  const platformNames: any = {
    'douyin': '抖音',
    'xhs': '小红书',
    'jd': '京东',
    'jd-micro': '京东微应用',
    'wechat': '微信小店',
    'kuaishou': '快手',
    'pinduoduo': '拼多多',
  };

  const getStatusDisplay = (status: string) => {
    if (status === 'success') return { bg: 'bg-green-100', text: 'text-green-800', label: '✅ 通过' };
    if (status === 'failure') return { bg: 'bg-red-100', text: 'text-red-800', label: '❌ 失败' };
    return { bg: 'bg-yellow-100', text: 'text-yellow-800', label: '⏳ 执行中' };
  };

  const statusDisplay = getStatusDisplay(testRun.status);
  const contractExecutions = Array.isArray(testRun.contractExecutions) ? testRun.contractExecutions : [];
  const contractPlanner = parseContractPlannerSummary(testRun.summary);

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      {/* 面包屑 */}
      <div className="mb-4">
        <Link href="/test-runs" className="text-blue-600 hover:underline text-sm">
          ← 返回测试列表
        </Link>
      </div>

      {/* 标题 */}
      <div className="mb-6">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">测试执行详情</h1>
      </div>

      {testRun.testType === MULTI_ROLE_TEST_TYPE_VALUE ? (
        <div className="mb-6 rounded-xl border border-violet-200 bg-violet-50/70 p-4 text-sm text-slate-700 leading-relaxed">
          本任务类型由本机 OpenClaw 工作区中的 <strong>multi-role-test</strong> 编排执行（
          <code className="text-xs bg-white/80 px-1 rounded">scripts/orchestrate.js</code>
          ）。工作区路径由环境变量{' '}
          <code className="text-xs bg-white/80 px-1 rounded">MULTI_ROLE_TEST_DIR</code> 指定，默认{' '}
          <code className="text-xs bg-white/80 px-1 rounded">~/.openclaw/workspace/multi-role-test</code>。
        </div>
      ) : null}

      {/* 基本信息卡片 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">基本信息</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <InfoItem label="运行 ID" value={testRun.runId} mono />
          <InfoItem
            label="需求"
            value={testRun.requirement ? (
              <Link
                href={`/requirements/${encodeURIComponent(testRun.requirement.id)}`}
                className="inline-flex max-w-full items-center gap-2 rounded bg-violet-50 px-2 py-1 text-xs font-medium text-violet-700 hover:bg-violet-100"
              >
                <span className="font-mono">{testRun.requirement.key}</span>
                <span className="truncate">{testRun.requirement.title}</span>
              </Link>
            ) : '-'}
          />
          <InfoItem 
            label="平台" 
            value={testRun.platform ? (
              <span className={`px-2 py-1 rounded text-xs font-medium ${
                testRun.platform === 'douyin' ? 'bg-pink-100 text-pink-700' :
                testRun.platform === 'xhs' ? 'bg-rose-100 text-rose-800' :
                testRun.platform === 'jd' ? 'bg-red-100 text-red-700' :
                testRun.platform === 'wechat' ? 'bg-green-100 text-green-700' :
                testRun.platform === 'kuaishou' ? 'bg-blue-100 text-blue-700' :
                testRun.platform === 'pinduoduo' ? 'bg-purple-100 text-purple-700' :
                'bg-gray-100 text-gray-700'
              }`}>
                {platformNames[testRun.platform] || testRun.platform}
              </span>
            ) : '-'}
          />
          <InfoItem label="任务名称" value={testRun.taskName || '-'} />
          <InfoItem
            label="任务描述"
            value={<TaskDescriptionBlock raw={testRun.taskDescription} />}
          />
          <InfoItem 
            label="状态" 
            value={<span className={`px-2 py-1 rounded text-xs font-semibold ${statusDisplay.bg} ${statusDisplay.text}`}>{statusDisplay.label}</span>}
          />
          <InfoItem label="环境" value={<span className="px-2 py-1 bg-slate-100 rounded text-xs">{testRun.environment || '-'}</span>} />
          <InfoItem
            label="类型"
            value={
              <span className="flex flex-wrap items-center gap-2">
                <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs">{testRun.testType || '-'}</span>
                {testRun.testType === MULTI_ROLE_TEST_TYPE_VALUE ? (
                  <span
                    className="px-2 py-0.5 rounded text-xs bg-violet-100 text-violet-900"
                    title="由 OpenClaw multi-role-test 编排（orchestrate.js）执行"
                  >
                    multi-role-test
                  </span>
                ) : null}
                {parseBuiltinFullSuiteFromSummary(testRun.summary) && (
                  <span
                    className="px-2 py-0.5 rounded text-xs bg-indigo-100 text-indigo-800"
                    title="本机 Playwright 内置用例全量，非 Cursor multi-role-test 技能"
                  >
                    内置全量
                  </span>
                )}
              </span>
            }
          />
          <InfoItem label="触发方式" value={testRun.triggerType === 'manual' ? '手动' : testRun.triggerType} />
          <InfoItem
            label="通过率"
            value={
              <span className={`font-bold ${testRun.passRate >= 90 ? 'text-green-600' : testRun.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>{testRun.passRate?.toFixed(1) || 0}%</span>
            }
          />
          <InfoItem label="开始时间" value={testRun.startTime ? new Date(testRun.startTime).toLocaleString('zh-CN') : '-'} />
          <InfoItem label="耗时" value={testRun.durationMs ? `${(testRun.durationMs / 1000).toFixed(2)}s` : '-'} />
          <InfoItem 
            label="用例统计" 
            value={
              <div className="text-sm">
                <span className="text-slate-600">总计：{testRun.totalCases || 0}</span>
                <span className="mx-2 text-slate-300">|</span>
                <span className="text-green-600">通过：{testRun.passedCases || 0}</span>
                <span className="mx-2 text-slate-300">|</span>
                <span className="text-red-600">失败：{testRun.failedCases || 0}</span>
              </div>
            }
          />
        </div>
      </div>

      {contractPlanner && (
        <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div>
              <h2 className="text-base sm:text-lg font-semibold text-slate-900">契约规划</h2>
              <p className="mt-1 text-sm text-slate-500">
                {formatPlannerMode(contractPlanner.mode)}
                {contractPlanner.note ? `：${contractPlanner.note}` : ''}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <span className="rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700">
                契约 {contractPlanner.plannedContracts.length}
              </span>
              <span className="rounded-full bg-sky-50 px-3 py-1 text-xs font-medium text-sky-700">
                用例 {contractPlanner.selectedCaseIds.length}
              </span>
            </div>
          </div>

          {contractPlanner.plannedContracts.length > 0 && (
            <div className="mt-4 grid gap-3">
              {contractPlanner.plannedContracts.map((contract) => (
                <div key={contract.id || contract.code} className="rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-semibold text-indigo-700">{contract.code}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">{contract.level}</span>
                        <span className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600">
                          分数 {contract.score}
                        </span>
                      </div>
                      <div className="mt-1 truncate text-sm font-medium text-slate-800" title={contract.title}>
                        {contract.title}
                      </div>
                      {contract.reasons.length > 0 && (
                        <div className="mt-2 flex flex-wrap gap-1.5">
                          {contract.reasons.slice(0, 4).map((reason, index) => (
                            <span
                              key={`${contract.code}-${reason}-${index}`}
                              className="rounded-full bg-white px-2 py-0.5 text-xs text-slate-600"
                            >
                              {reason}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                    <div className="flex max-w-xl flex-wrap gap-1.5">
                      {contract.caseIds.slice(0, 8).map((caseId) => (
                        <span key={`${contract.code}-${caseId}`} className="rounded bg-white px-2 py-1 font-mono text-xs text-slate-600">
                          {caseId}
                        </span>
                      ))}
                      {contract.caseIds.length > 8 && (
                        <span className="rounded bg-white px-2 py-1 text-xs text-slate-500">
                          +{contract.caseIds.length - 8}
                        </span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          {contractPlanner.selectedCaseIds.length > 0 && contractPlanner.plannedContracts.length === 0 && (
            <div className="mt-4 flex flex-wrap gap-2">
              {contractPlanner.selectedCaseIds.slice(0, 20).map((caseId) => (
                <span key={caseId} className="rounded bg-slate-50 px-2 py-1 font-mono text-xs text-slate-600">
                  {caseId}
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">
          契约执行结果 ({contractExecutions.length})
        </h2>

        {contractExecutions.length === 0 ? (
          <div className="text-center text-slate-500 py-8">
            <p className="text-sm">本次运行还没有关联的契约执行记录</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="p-3 text-left font-medium text-slate-600">契约</th>
                  <th className="p-3 text-left font-medium text-slate-600">模块</th>
                  <th className="p-3 text-left font-medium text-slate-600">验证方式</th>
                  <th className="p-3 text-left font-medium text-slate-600">结论</th>
                  <th className="p-3 text-left font-medium text-slate-600">置信度</th>
                  <th className="p-3 text-left font-medium text-slate-600">摘要</th>
                  <th className="p-3 text-left font-medium text-slate-600">操作</th>
                </tr>
              </thead>
              <tbody>
                {contractExecutions.map((execution: any) => {
                  const details = parseExecutionDetails(execution.details);
                  const isExpanded = expandedExecutions[execution.id];
                  const reviewClass =
                    execution.reviewStatus === 'bug_confirmed'
                      ? 'bg-red-100 text-red-700'
                      : execution.reviewStatus === 'false_positive'
                        ? 'bg-sky-100 text-sky-700'
                        : execution.reviewStatus === 'ignored'
                          ? 'bg-slate-200 text-slate-700'
                          : 'bg-amber-100 text-amber-700';
                  const conclusionStyle =
                    execution.conclusion === 'pass'
                      ? 'bg-green-100 text-green-800'
                      : execution.conclusion === 'fail'
                        ? 'bg-red-100 text-red-800'
                        : execution.conclusion === 'error'
                          ? 'bg-rose-100 text-rose-800'
                          : 'bg-amber-100 text-amber-800';

                  return (
                    <Fragment key={execution.id}>
                      <tr className="border-t border-slate-100 hover:bg-slate-50">
                        <td className="p-3">
                          <div className="font-medium text-slate-800">
                            {execution.contract?.code || '-'}
                          </div>
                          <div className="text-slate-500">{execution.contract?.title || '-'}</div>
                        </td>
                        <td className="p-3 text-slate-600">{execution.contract?.module || '-'}</td>
                        <td className="p-3 text-slate-600">{formatVerificationMethod(execution.verificationMethod)}</td>
                        <td className="p-3">
                          <div className="flex flex-wrap gap-2">
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${conclusionStyle}`}>
                              {execution.conclusion}
                            </span>
                            <span className={`px-2 py-1 rounded text-xs font-semibold ${reviewClass}`}>
                              {formatReviewStatus(execution.reviewStatus)}
                            </span>
                          </div>
                        </td>
                        <td className="p-3 text-slate-600">
                          {execution.confidence === null || execution.confidence === undefined
                            ? '-'
                            : `${execution.confidence}%`}
                        </td>
                        <td className="p-3 max-w-xl whitespace-pre-wrap break-words text-slate-600">
                          {execution.evidence || '-'}
                          {typeof details.matchScore === 'number' && (
                            <div className="mt-1 text-xs text-slate-500">
                              匹配分数：{details.matchScore}
                            </div>
                          )}
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            onClick={() => toggleExecution(execution.id)}
                            className="text-xs font-medium text-blue-600 hover:underline"
                          >
                            {isExpanded ? '收起细节' : '查看细节'}
                          </button>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr className="border-t border-slate-100 bg-slate-50/70">
                          <td colSpan={7} className="p-4">
                            <ExecutionDetailsCard
                              details={details}
                              reviewNote={execution.reviewNote}
                              defectDraftTitle={execution.defectDraftTitle}
                              defectPriority={execution.defectPriority}
                              defectDraftBody={execution.defectDraftBody}
                              defectDraftCreatedAt={execution.defectDraftCreatedAt}
                              externalDefectKey={execution.externalDefectKey}
                              defectStatus={execution.defectStatus}
                              defectStatusNote={execution.defectStatusNote}
                              defectStatusUpdatedAt={execution.defectStatusUpdatedAt}
                              pingcodePreparedAt={execution.pingcodePreparedAt}
                              pingcodeDraftPayload={execution.pingcodeDraftPayload}
                            />
                            <div className="mt-4 flex flex-wrap gap-2">
                              <button
                                type="button"
                                disabled={actingExecutionId === execution.id}
                                onClick={() => handleExecutionReview(execution.id, 'bug_confirmed')}
                                className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50"
                              >
                                确认 Bug
                              </button>
                              <button
                                type="button"
                                disabled={actingExecutionId === execution.id}
                                onClick={() => handleExecutionReview(execution.id, 'false_positive')}
                                className="rounded-lg border border-sky-200 px-3 py-1.5 text-xs font-medium text-sky-700 hover:bg-sky-50 disabled:opacity-50"
                              >
                                标记误报
                              </button>
                              <button
                                type="button"
                                disabled={actingExecutionId === execution.id}
                                onClick={() => handleExecutionReview(execution.id, 'ignored')}
                                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50"
                              >
                                忽略本次
                              </button>
                              {execution.reviewStatus === 'bug_confirmed' && (
                                <>
                                  <button
                                    type="button"
                                    disabled={actingExecutionId === execution.id}
                                    onClick={() => handleGenerateBugDraft(execution.id)}
                                    className="rounded-lg border border-violet-200 px-3 py-1.5 text-xs font-medium text-violet-700 hover:bg-violet-50 disabled:opacity-50"
                                  >
                                    {execution.defectDraftTitle ? '刷新缺陷草稿' : '生成缺陷草稿'}
                                  </button>
                                  <a
                                    href={buildPingCodeDefectBoardUrl()}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50"
                                  >
                                    打开 PingCode 缺陷列表
                                  </a>
                                  <button
                                    type="button"
                                    disabled={actingExecutionId === execution.id}
                                    onClick={() => handlePreparePingCodeDraft(execution.id)}
                                    className="rounded-lg border border-indigo-200 px-3 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                                  >
                                    {execution.pingcodePreparedAt ? '刷新创建载荷' : '准备创建载荷'}
                                  </button>
                                  <button
                                    type="button"
                                    disabled={actingExecutionId === execution.id}
                                    onClick={() => handleLinkDefect(execution.id, execution.externalDefectKey)}
                                    className="rounded-lg border border-fuchsia-200 px-3 py-1.5 text-xs font-medium text-fuchsia-700 hover:bg-fuchsia-50 disabled:opacity-50"
                                  >
                                    {execution.externalDefectKey ? '更新缺陷单号' : '关联缺陷单'}
                                  </button>
                                  {execution.externalDefectKey && (
                                    <button
                                      type="button"
                                      disabled={actingExecutionId === execution.id}
                                      onClick={() =>
                                        handleDefectStatusSync(
                                          execution.id,
                                          execution.defectStatus,
                                          execution.defectStatusNote
                                        )
                                      }
                                      className="rounded-lg border border-emerald-200 px-3 py-1.5 text-xs font-medium text-emerald-700 hover:bg-emerald-50 disabled:opacity-50"
                                    >
                                      回流缺陷状态
                                    </button>
                                  )}
                                </>
                              )}
                            </div>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* 测试结果 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">
          测试结果 ({testRun.results?.length || 0})
        </h2>
        
        {(!testRun.results || testRun.results.length === 0) ? (
          <div className="text-center text-slate-500 py-12">
            <p className="text-sm">暂无测试结果</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="p-3 text-left font-medium text-slate-600">用例 ID</th>
                  <th className="p-3 text-left font-medium text-slate-600">用例名称</th>
                  <th className="p-3 text-left font-medium text-slate-600">模块</th>
                  <th className="p-3 text-left font-medium text-slate-600">质量契约</th>
                  <th className="p-3 text-left font-medium text-slate-600">状态</th>
                  <th className="p-3 text-left font-medium text-slate-600">耗时</th>
                  <th className="p-3 text-left font-medium text-slate-600">错误信息</th>
                </tr>
              </thead>
              <tbody>
                {testRun.results.map((result: any) => {
                  const hasError = result.errorMessage && result.status !== 'passed';
                  const isExpanded = expandedErrors[result.id];
                  const resultStatus = result.status === 'passed' 
                    ? { bg: 'bg-green-100', text: 'text-green-800', label: '✅ 通过' }
                    : result.status === 'failed'
                    ? { bg: 'bg-red-100', text: 'text-red-800', label: '❌ 失败' }
                    : { bg: 'bg-gray-100', text: 'text-gray-800', label: '⏭️ 跳过' };

                  return (
                    <tr key={result.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="p-3 font-mono text-slate-700">{result.caseId}</td>
                      <td className="p-3 text-slate-700 max-w-xs truncate" title={result.caseName}>{result.caseName}</td>
                      <td className="p-3 text-slate-600">{result.module}</td>
                      <td className="p-3 text-slate-600">
                        {result.testCase?.qualityContract ? (
                          <div className="max-w-[220px]">
                            <div className="font-mono text-xs text-indigo-700">
                              {result.testCase.qualityContract.code}
                            </div>
                            <div className="truncate text-xs" title={result.testCase.qualityContract.title}>
                              {result.testCase.qualityContract.title}
                            </div>
                          </div>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs font-semibold ${resultStatus.bg} ${resultStatus.text}`}>
                          {resultStatus.label}
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">{result.durationMs ? `${result.durationMs}ms` : '-'}</td>
                      <td className="p-3 max-w-md">
                        {hasError ? (
                          <div>
                            <div className={`text-red-600 break-all ${!isExpanded ? 'line-clamp-2' : ''}`}>
                              {result.errorMessage}
                            </div>
                            {result.errorMessage!.length > 200 && (
                              <button
                                onClick={() => toggleError(result.id)}
                                className="text-blue-600 hover:underline text-xs mt-1"
                              >
                                {isExpanded ? '收起' : '查看全部'}
                              </button>
                            )}
                          </div>
                        ) : (
                          <span className="text-slate-400">-</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}

function TaskDescriptionBlock({ raw }: { raw: string | null | undefined }) {
  const { text, files } = parseTaskDescriptionStorage(raw);
  if (!text && !files.length) {
    return '-';
  }
  return (
    <div className="space-y-3">
      {text ? (
        <p className="whitespace-pre-wrap text-sm text-slate-700 leading-relaxed">{text}</p>
      ) : null}
      {files.length > 0 ? (
        <ul className="flex flex-wrap gap-3">
          {files.map((f) => {
            const isImg =
              f.kind === 'image' ||
              /\.(png|jpe?g|gif|webp|svg)(\?|$)/i.test(f.url);
            return (
              <li key={f.url} className="text-sm max-w-[220px]">
                {isImg ? (
                  <a
                    href={f.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="block"
                  >
                    <img
                      src={f.url}
                      alt={f.name}
                      className="max-h-40 rounded border border-slate-200 object-contain bg-white"
                    />
                    <span className="text-xs text-slate-500 mt-1 block truncate" title={f.name}>
                      {f.name}
                    </span>
                  </a>
                ) : (
                  <a
                    href={f.url}
                    className="text-blue-600 hover:underline break-all"
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    📎 {f.name}
                  </a>
                )}
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

function parseExecutionDetails(raw: string | null | undefined): Record<string, any> {
  if (!raw) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

type ContractPlannerSummary = {
  planner?: string;
  mode?: string;
  note?: string;
  selectedCaseIds: string[];
  plannedContracts: Array<{
    id: string;
    code: string;
    title: string;
    module?: string;
    level?: string;
    score?: number;
    reasons: string[];
    caseIds: string[];
  }>;
};

function parseContractPlannerSummary(raw: string | null | undefined): ContractPlannerSummary | null {
  if (!raw) return null;
  try {
    const summary = JSON.parse(raw) as { contractPlanner?: unknown };
    const planner = summary.contractPlanner;
    if (!planner || typeof planner !== 'object') return null;
    const obj = planner as Record<string, unknown>;
    const selectedCaseIds = Array.isArray(obj.selectedCaseIds)
      ? obj.selectedCaseIds.map((item) => String(item)).filter(Boolean)
      : [];
    const plannedContracts = Array.isArray(obj.plannedContracts)
      ? obj.plannedContracts
          .filter((item): item is Record<string, unknown> => !!item && typeof item === 'object')
          .map((item) => ({
            id: String(item.id || item.code || ''),
            code: String(item.code || ''),
            title: String(item.title || ''),
            module: item.module ? String(item.module) : undefined,
            level: item.level ? String(item.level) : undefined,
            score: typeof item.score === 'number' ? item.score : undefined,
            reasons: Array.isArray(item.reasons)
              ? item.reasons.map((reason) => String(reason)).filter(Boolean)
              : [],
            caseIds: Array.isArray(item.caseIds)
              ? item.caseIds.map((caseId) => String(caseId)).filter(Boolean)
              : [],
          }))
          .filter((item) => item.code || item.title || item.caseIds.length > 0)
      : [];

    if (selectedCaseIds.length === 0 && plannedContracts.length === 0 && !obj.note) {
      return null;
    }

    return {
      planner: obj.planner ? String(obj.planner) : undefined,
      mode: obj.mode ? String(obj.mode) : undefined,
      note: obj.note ? String(obj.note) : undefined,
      selectedCaseIds,
      plannedContracts,
    };
  } catch {
    return null;
  }
}

function formatPlannerMode(mode?: string) {
  if (mode === 'explicit_cases') return '显式选择用例';
  if (mode === 'contract_linked_cases') return '契约关联用例';
  if (mode === 'fallback_builtin') return '回退内置用例';
  if (mode === 'multi_role_passthrough') return '多角色编排透传';
  return mode || '契约规划';
}

function formatVerificationMethod(method: string) {
  if (method === 'code_review') return '代码走查';
  if (method === 'api_test') return '接口测试';
  if (method === 'ui_test') return 'UI测试';
  return method;
}

function formatReviewStatus(status: string) {
  if (status === 'bug_confirmed') return '已确认 Bug';
  if (status === 'false_positive') return '已标记误报';
  if (status === 'ignored') return '已忽略';
  return '待处理';
}

function formatDefectStatus(status?: string | null) {
  if (status === 'open') return '已打开';
  if (status === 'in_progress') return '处理中';
  if (status === 'fixed') return '已修复';
  if (status === 'closed') return '已关闭';
  if (status === 'rejected') return '已拒绝';
  return '未回流';
}

function defectStatusClass(status?: string | null) {
  if (status === 'open') return 'bg-rose-100 text-rose-700';
  if (status === 'in_progress') return 'bg-amber-100 text-amber-700';
  if (status === 'fixed') return 'bg-emerald-100 text-emerald-700';
  if (status === 'closed') return 'bg-slate-200 text-slate-700';
  if (status === 'rejected') return 'bg-sky-100 text-sky-700';
  return 'bg-slate-100 text-slate-500';
}

function ExecutionDetailsCard({
  details,
  reviewNote,
  defectDraftTitle,
  defectPriority,
  defectDraftBody,
  defectDraftCreatedAt,
  externalDefectKey,
  defectStatus,
  defectStatusNote,
  defectStatusUpdatedAt,
  pingcodePreparedAt,
  pingcodeDraftPayload,
}: {
  details: Record<string, any>;
  reviewNote?: string | null;
  defectDraftTitle?: string | null;
  defectPriority?: string | null;
  defectDraftBody?: string | null;
  defectDraftCreatedAt?: string | null;
  externalDefectKey?: string | null;
  defectStatus?: string | null;
  defectStatusNote?: string | null;
  defectStatusUpdatedAt?: string | null;
  pingcodePreparedAt?: string | null;
  pingcodeDraftPayload?: string | null;
}) {
  const matchedBy = Array.isArray(details.matchedBy) ? details.matchedBy : [];
  const matchedTokens = Array.isArray(details.matchedTokens) ? details.matchedTokens : [];
  const fileHits = Array.isArray(details.fileHits) ? details.fileHits : [];
  const tokenHits = Array.isArray(details.tokenHits) ? details.tokenHits : [];
  const codeSnippets = Array.isArray(details.codeSnippets) ? details.codeSnippets : [];
  const failedCaseIds = Array.isArray(details.failedCaseIds) ? details.failedCaseIds : [];
  const passedCaseIds = Array.isArray(details.passedCaseIds) ? details.passedCaseIds : [];

  return (
    <div className="space-y-3 text-sm">
      {reviewNote && (
        <div className="rounded-lg border border-slate-200 bg-white p-3 text-slate-600">
          <span className="font-medium text-slate-700">审核备注：</span>
          {reviewNote}
        </div>
      )}
      {defectDraftTitle && (
        <div className="rounded-lg border border-violet-200 bg-violet-50 p-3 text-violet-900">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-medium">缺陷草稿</span>
            <span className="rounded-full bg-violet-100 px-2 py-0.5 text-xs font-medium text-violet-800">
              {defectPriority || 'P2'}
            </span>
            {defectDraftCreatedAt && (
              <span className="text-xs text-violet-700">
                {new Date(defectDraftCreatedAt).toLocaleString('zh-CN')}
              </span>
            )}
            {externalDefectKey && (
              <a
                href={buildPingCodeItemUrl(externalDefectKey) || '#'}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs text-violet-700 underline underline-offset-2"
              >
                外部单号：{externalDefectKey}
              </a>
            )}
            {externalDefectKey && (
              <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${defectStatusClass(defectStatus)}`}>
                {formatDefectStatus(defectStatus)}
              </span>
            )}
          </div>
          {defectStatusUpdatedAt && (
            <div className="mt-2 text-xs text-violet-700">
              状态更新时间：{new Date(defectStatusUpdatedAt).toLocaleString('zh-CN')}
            </div>
          )}
          {defectStatusNote && (
            <div className="mt-2 text-xs text-violet-700">
              状态说明：{defectStatusNote}
            </div>
          )}
          {pingcodePreparedAt && (
            <div className="mt-2 text-xs text-violet-700">
              PingCode 载荷准备时间：{new Date(pingcodePreparedAt).toLocaleString('zh-CN')}
            </div>
          )}
          {pingcodeDraftPayload && (
            <div className="mt-3 rounded-lg border border-indigo-200 bg-white/80 p-3">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-indigo-800">PingCode 创建载荷</span>
                <button
                  type="button"
                  onClick={() => navigator.clipboard.writeText(pingcodeDraftPayload)}
                  className="text-xs font-medium text-indigo-700 underline underline-offset-2"
                >
                  复制载荷
                </button>
              </div>
              <pre className="mt-2 max-h-56 overflow-auto whitespace-pre-wrap text-[11px] leading-5 text-slate-700">
                {pingcodeDraftPayload}
              </pre>
            </div>
          )}
          <div className="mt-2 font-medium">{defectDraftTitle}</div>
          {defectDraftBody && (
            <pre className="mt-2 whitespace-pre-wrap rounded-lg bg-white/80 p-3 text-xs leading-6 text-slate-700">
              {defectDraftBody}
            </pre>
          )}
        </div>
      )}
      <div className="flex flex-wrap gap-4 text-slate-600">
        {details.executor && (
          <span>
            <span className="font-medium text-slate-700">执行器：</span>
            {String(details.executor)}
          </span>
        )}
        {typeof details.matchScore === 'number' && (
          <span>
            <span className="font-medium text-slate-700">匹配分数：</span>
            {details.matchScore}
          </span>
        )}
        {typeof details.matchedResultCount === 'number' && (
          <span>
            <span className="font-medium text-slate-700">命中结果数：</span>
            {details.matchedResultCount}
          </span>
        )}
      </div>

      {matchedBy.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">命中原因</div>
          <div className="flex flex-wrap gap-2">
            {matchedBy.map((item: string, index: number) => (
              <span key={`${item}-${index}`} className="rounded-full bg-slate-200 px-3 py-1 text-xs text-slate-700">
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {matchedTokens.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">命中关键词</div>
          <div className="flex flex-wrap gap-2">
            {matchedTokens.map((item: string, index: number) => (
              <span key={`${item}-${index}`} className="rounded-full bg-primary-50 px-3 py-1 text-xs text-primary-700">
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {fileHits.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">命中文件</div>
          <div className="space-y-1">
            {fileHits.map((item: string, index: number) => (
              <div key={`${item}-${index}`} className="font-mono text-xs text-slate-600">
                {item}
              </div>
            ))}
          </div>
        </div>
      )}

      {tokenHits.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">代码关键词命中</div>
          <div className="flex flex-wrap gap-2">
            {tokenHits.map((item: string, index: number) => (
              <span key={`${item}-${index}`} className="rounded-full bg-emerald-50 px-3 py-1 text-xs text-emerald-700">
                {item}
              </span>
            ))}
          </div>
        </div>
      )}

      {codeSnippets.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">代码证据片段</div>
          <div className="space-y-2">
            {codeSnippets.map((item: any, index: number) => {
              const tokens = Array.isArray(item?.tokens) ? item.tokens : [];
              return (
                <div key={`${item?.file || 'snippet'}-${item?.line || index}`} className="rounded-lg border border-slate-200 bg-white p-3">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className="font-mono font-medium text-slate-700">
                      {String(item?.file || '-')}:{String(item?.line || '-')}
                    </span>
                    {tokens.slice(0, 6).map((token: string, tokenIndex: number) => (
                      <span
                        key={`${token}-${tokenIndex}`}
                        className="rounded-full bg-emerald-50 px-2 py-0.5 text-emerald-700"
                      >
                        {token}
                      </span>
                    ))}
                  </div>
                  <pre className="mt-2 overflow-auto whitespace-pre-wrap break-words rounded bg-slate-50 p-2 text-xs leading-5 text-slate-700">
                    {String(item?.snippet || '')}
                  </pre>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {failedCaseIds.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">失败用例</div>
          <div className="space-y-1">
            {failedCaseIds.map((item: string, index: number) => (
              <div key={`${item}-${index}`} className="font-mono text-xs text-red-600">
                {item}
              </div>
            ))}
          </div>
        </div>
      )}

      {passedCaseIds.length > 0 && (
        <div>
          <div className="mb-1 font-medium text-slate-700">通过用例</div>
          <div className="space-y-1">
            {passedCaseIds.map((item: string, index: number) => (
              <div key={`${item}-${index}`} className="font-mono text-xs text-emerald-700">
                {item}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

// 信息项组件
function InfoItem({ label, value, mono = false }: { label: string; value: any; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs text-slate-500 mb-1">{label}</div>
      <div className={`text-sm text-slate-900 ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  );
}
