'use client';

import { useEffect, useState } from 'react';

interface TestStats {
  summary: {
    totalRuns: number;
    successRuns: number;
    failureRuns: number;
    avgPassRate: number;
    avgDuration: number;
    passRateTrend: number;
    successRate: number;
  };
  dailyData: Array<{
    date: string;
    total: number;
    success: number;
    failure: number;
    avgPassRate: number;
    avgDuration: number;
  }>;
  recentRuns: Array<{
    runId: string;
    startTime: string;
    status: string;
    passRate: number;
    totalCases: number;
    failedCases: number;
  }>;
}

export default function DefectAnalysisPage() {
  const [stats, setStats] = useState<TestStats | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    fetchStats(30);
  }, []);

  async function fetchStats(days: number) {
    try {
      setLoading(true);
      const res = await fetch(`/api/test-stats?days=${days}`);
      if (!res.ok) {
        throw new Error(`HTTP error! status: ${res.status}`);
      }
      const data = await res.json();
      console.log('Test stats received:', data);
      setStats(data);
      setError(null);
    } catch (err: any) {
      console.error('Failed to fetch test stats:', err);
      setError(err.message || '获取数据失败');
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto"></div>
          <p className="mt-4 text-gray-600 text-sm">加载数据中...</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="text-center text-red-600">
          <p className="text-lg font-semibold">加载失败</p>
          <p className="text-sm mt-2">{error}</p>
        </div>
      </div>
    );
  }

  if (!stats) {
    return (
      <div className="min-h-[400px] flex items-center justify-center">
        <div className="text-center text-slate-500">
          <p>暂无数据</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      <div className="mb-6">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900">
          缺陷分析
        </h1>
        <p className="mt-1 text-sm text-slate-600">
          测试质量趋势和缺陷统计
        </p>
      </div>

      {/* 统计卡片 */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
        <StatCard
          title="总执行次数"
          value={stats.summary.totalRuns.toString()}
          color="text-slate-800"
        />
        <StatCard
          title="成功"
          value={stats.summary.successRuns.toString()}
          color="text-green-600"
        />
        <StatCard
          title="失败"
          value={stats.summary.failureRuns.toString()}
          color="text-red-600"
        />
        <StatCard
          title="平均通过率"
          value={`${stats.summary.avgPassRate.toFixed(1)}%`}
          color={stats.summary.avgPassRate >= 90 ? 'text-green-600' : stats.summary.avgPassRate >= 70 ? 'text-yellow-600' : 'text-red-600'}
        />
      </div>

      {/* 趋势分析 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6 mb-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">
          质量趋势
        </h2>
        
        {stats.dailyData.length > 0 ? (
          <div className="space-y-3">
            {/* 趋势图表占位 */}
            <div className="h-48 bg-slate-50 rounded-lg flex items-center justify-center">
              <p className="text-sm text-slate-500">
                趋势图表功能开发中...
              </p>
            </div>
            
            {/* 每日数据列表 */}
            <div className="overflow-x-auto">
              <table className="w-full text-xs sm:text-sm">
                <thead className="bg-slate-50">
                  <tr>
                    <th className="p-2 text-left font-medium text-slate-600">日期</th>
                    <th className="p-2 text-left font-medium text-slate-600">执行次数</th>
                    <th className="p-2 text-left font-medium text-slate-600">成功</th>
                    <th className="p-2 text-left font-medium text-slate-600">失败</th>
                    <th className="p-2 text-left font-medium text-slate-600">通过率</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.dailyData.slice(-7).reverse().map((day) => (
                    <tr key={day.date} className="border-t border-slate-100">
                      <td className="p-2 text-slate-700">{day.date}</td>
                      <td className="p-2 text-slate-600">{day.total}</td>
                      <td className="p-2 text-green-600">{day.success}</td>
                      <td className="p-2 text-red-600">{day.failure}</td>
                      <td className="p-2">
                        <span className={`font-medium ${day.avgPassRate >= 90 ? 'text-green-600' : day.avgPassRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>
                          {day.avgPassRate.toFixed(1)}%
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : (
          <div className="text-center text-slate-500 py-12">
            <p className="text-sm">暂无趋势数据</p>
          </div>
        )}
      </div>

      {/* 最近执行记录 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 sm:p-6">
        <h2 className="text-base sm:text-lg font-semibold text-slate-900 mb-4">
          最近执行记录
        </h2>
        
        {stats.recentRuns && stats.recentRuns.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="bg-slate-50">
                <tr>
                  <th className="p-2 text-left font-medium text-slate-600">运行 ID</th>
                  <th className="p-2 text-left font-medium text-slate-600">时间</th>
                  <th className="p-2 text-left font-medium text-slate-600">状态</th>
                  <th className="p-2 text-left font-medium text-slate-600">通过率</th>
                  <th className="p-2 text-left font-medium text-slate-600">用例数</th>
                </tr>
              </thead>
              <tbody>
                {stats.recentRuns.map((run) => {
                  const statusColor = run.status === 'success' 
                    ? 'bg-green-100 text-green-800' 
                    : run.status === 'failure'
                    ? 'bg-red-100 text-red-800'
                    : 'bg-yellow-100 text-yellow-800';
                  
                  return (
                    <tr key={run.runId} className="border-t border-slate-100">
                      <td className="p-2 font-mono text-slate-700">{run.runId}</td>
                      <td className="p-2 text-slate-600 whitespace-nowrap">
                        {new Date(run.startTime).toLocaleString('zh-CN')}
                      </td>
                      <td className="p-2">
                        <span className={`px-2 py-1 rounded text-xs font-semibold ${statusColor}`}>
                          {run.status === 'success' ? '✅ 通过' : run.status === 'failure' ? '❌ 失败' : '⏳ 执行中'}
                        </span>
                      </td>
                      <td className="p-2">
                        <span className={`font-medium ${run.passRate >= 90 ? 'text-green-600' : run.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>
                          {run.passRate.toFixed(1)}%
                        </span>
                      </td>
                      <td className="p-2 text-slate-600">
                        {run.failedCases > 0 ? (
                          <>
                            <span className="text-red-600">{run.failedCases}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span>{run.totalCases}</span>
                          </>
                        ) : (
                          <span>{run.totalCases}</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="text-center text-slate-500 py-12">
            <p className="text-sm">暂无执行记录</p>
          </div>
        )}
      </div>
    </div>
  );
}

// 统计卡片组件
function StatCard({ title, value, color }: { title: string; value: string; color: string }) {
  return (
    <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
      <div className="text-xs text-slate-500 mb-1">{title}</div>
      <div className={`text-xl font-bold ${color}`}>{value}</div>
    </div>
  );
}
