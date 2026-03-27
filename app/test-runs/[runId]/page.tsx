'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { normalizeRunIdFromRouteParam } from '@/lib/test-run-id';

export default function TestRunDetailPage() {
  const params = useParams();
  const router = useRouter();
  const [testRun, setTestRun] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [expandedErrors, setExpandedErrors] = useState<{[key: string]: boolean}>({});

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
      
      {/* 基本信息卡片 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">基本信息</h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          <InfoItem label="运行 ID" value={testRun.runId} mono />
          <InfoItem 
            label="平台" 
            value={testRun.platform ? (
              <span className={`px-2 py-1 rounded text-xs font-medium ${
                testRun.platform === 'douyin' ? 'bg-pink-100 text-pink-700' :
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
            label="状态" 
            value={<span className={`px-2 py-1 rounded text-xs font-semibold ${statusDisplay.bg} ${statusDisplay.text}`}>{statusDisplay.label}</span>}
          />
          <InfoItem label="环境" value={<span className="px-2 py-1 bg-slate-100 rounded text-xs">{testRun.environment || '-'}</span>} />
          <InfoItem label="类型" value={<span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs">{testRun.testType || '-'}</span>} />
          <InfoItem label="触发方式" value={testRun.triggerType === 'manual' ? '手动' : testRun.triggerType} />
          <InfoItem label="通过率" value={<span className={`font-bold ${testRun.passRate >= 90 ? 'text-green-600' : testRun.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>{testRun.passRate?.toFixed(1) || 0}%</span>} />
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

// 信息项组件
function InfoItem({ label, value, mono = false }: { label: string; value: any; mono?: boolean }) {
  return (
    <div>
      <div className="text-xs text-slate-500 mb-1">{label}</div>
      <div className={`text-sm text-slate-900 ${mono ? 'font-mono' : ''}`}>{value}</div>
    </div>
  );
}
