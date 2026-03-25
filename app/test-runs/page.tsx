'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

interface TestRun {
  id: string;
  runId: string;
  platform: string | null;
  taskName: string | null;
  environment: string;
  testType: string;
  status: string;
  passRate: number;
  startTime: string;
  durationMs: number | null;
  totalCases: number;
  passedCases: number;
  failedCases: number;
  _count: {
    results: number;
  };
}

const platforms = [
  { value: '', label: '全部平台' },
  { value: 'douyin', label: '抖音' },
  { value: 'jd', label: '京东' },
  { value: 'jd-micro', label: '京东微应用' },
  { value: 'wechat', label: '微信小店' },
  { value: 'kuaishou', label: '快手' },
  { value: 'pinduoduo', label: '拼多多' },
];

export default function TestRunsPage() {
  const [runs, setRuns] = useState<TestRun[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState({ environment: '', status: '', platform: '' });

  useEffect(() => {
    loadRuns();
  }, [filter]);

  async function loadRuns() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      if (filter.environment) params.append('environment', filter.environment);
      if (filter.status) params.append('status', filter.status);
      if (filter.platform) params.append('platform', filter.platform);
      
      const res = await fetch(`/api/test-runs?limit=50&${params.toString()}`);
      const data = await res.json();
      setRuns(data.runs);
    } catch (error) {
      console.error('Failed to load test runs:', error);
    } finally {
      setLoading(false);
    }
  }

  // 平台名称映射
  function getPlatformName(platform: string | null) {
    if (!platform) return '-';
    const p = platforms.find(p => p.value === platform);
    return p ? p.label : platform;
  }

  // 平台颜色
  function getPlatformColor(platform: string | null) {
    const colors: any = {
      'douyin': 'bg-pink-100 text-pink-700',
      'jd': 'bg-red-100 text-red-700',
      'jd-micro': 'bg-orange-100 text-orange-700',
      'wechat': 'bg-green-100 text-green-700',
      'kuaishou': 'bg-blue-100 text-blue-700',
      'pinduoduo': 'bg-purple-100 text-purple-700',
    };
    return platform ? (colors[platform] || 'bg-gray-100 text-gray-700') : 'bg-gray-50 text-gray-400';
  }

  const getStatusDisplay = (status: string) => {
    if (status === 'success') return { bg: 'bg-green-100', text: 'text-green-800', label: '✅ 通过' };
    if (status === 'failure') return { bg: 'bg-red-100', text: 'text-red-800', label: '❌ 失败' };
    return { bg: 'bg-yellow-100', text: 'text-yellow-800', label: '⏳ 执行中' };
  };

  return (
    <div className="p-4 sm:p-6 lg:p-8">
      {/* 标题和操作按钮 */}
      <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-4 mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">🤖 AI-test</h1>
          <p className="text-sm text-slate-500 mt-1">自动化回归测试执行记录</p>
        </div>
        <Link 
          href="/test-runs/new"
          className="w-full sm:w-auto bg-blue-500 text-white px-4 py-2 rounded-lg text-sm font-medium hover:bg-blue-600 transition text-center"
        >
          + 新建测试
        </Link>
      </div>

      {/* 筛选器 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 mb-6">
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs text-slate-600 mb-1">平台</label>
            <select 
              value={filter.platform}
              onChange={(e) => setFilter({ ...filter, platform: e.target.value })}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              {platforms.map((p) => (
                <option key={p.value} value={p.value}>{p.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">环境</label>
            <select 
              value={filter.environment}
              onChange={(e) => setFilter({ ...filter, environment: e.target.value })}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">全部</option>
              <option value="dev">开发环境 (dev)</option>
              <option value="stage">预发环境 (stage)</option>
              <option value="pro">生产环境 (pro)</option>
            </select>
          </div>
          <div>
            <label className="block text-xs text-slate-600 mb-1">状态</label>
            <select 
              value={filter.status}
              onChange={(e) => setFilter({ ...filter, status: e.target.value })}
              className="w-full border border-slate-300 rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
            >
              <option value="">全部</option>
              <option value="running">执行中</option>
              <option value="success">成功</option>
              <option value="failure">失败</option>
            </select>
          </div>
        </div>
      </div>

      {/* 统计卡片 */}
      {runs.length > 0 && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
            <div className="text-xs text-slate-500 mb-1">总执行次数</div>
            <div className="text-xl font-bold text-slate-800">{runs.length}</div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
            <div className="text-xs text-slate-500 mb-1">成功</div>
            <div className="text-xl font-bold text-green-600">{runs.filter((r: TestRun) => r.status === 'success').length}</div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
            <div className="text-xs text-slate-500 mb-1">失败</div>
            <div className="text-xl font-bold text-red-600">{runs.filter((r: TestRun) => r.status === 'failure').length}</div>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4">
            <div className="text-xs text-slate-500 mb-1">平均通过率</div>
            <div className="text-xl font-bold text-blue-600">
              {runs.length > 0 
                ? (runs.reduce((sum: number, r: TestRun) => sum + r.passRate, 0) / runs.length).toFixed(1) 
                : 0}%
            </div>
          </div>
        </div>
      )}

      {/* 表格 */}
      <div className="bg-white rounded-xl shadow-sm border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-xs sm:text-sm">
            <thead className="bg-slate-50">
              <tr>
                <th className="p-3 text-left font-medium text-slate-600">运行 ID</th>
                <th className="p-3 text-left font-medium text-slate-600">平台</th>
                <th className="p-3 text-left font-medium text-slate-600">任务名称</th>
                <th className="p-3 text-left font-medium text-slate-600">时间</th>
                <th className="p-3 text-left font-medium text-slate-600">环境</th>
                <th className="p-3 text-left font-medium text-slate-600">类型</th>
                <th className="p-3 text-left font-medium text-slate-600">状态</th>
                <th className="p-3 text-left font-medium text-slate-600">通过率</th>
                <th className="p-3 text-left font-medium text-slate-600">用例数</th>
                <th className="p-3 text-left font-medium text-slate-600">耗时</th>
                <th className="p-3 text-left font-medium text-slate-600">操作</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-slate-500">加载中...</td>
                </tr>
              ) : runs.length === 0 ? (
                <tr>
                  <td colSpan={11} className="p-8 text-center text-slate-500">暂无测试记录</td>
                </tr>
              ) : (
                runs.map((run: TestRun) => {
                  const statusDisplay = getStatusDisplay(run.status);
                  return (
                    <tr key={run.id} className="border-t border-slate-100 hover:bg-slate-50">
                      <td className="p-3 font-mono text-slate-700">{run.runId}</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs font-medium ${getPlatformColor(run.platform)}`}>
                          {getPlatformName(run.platform)}
                        </span>
                      </td>
                      <td className="p-3 text-slate-700">{run.taskName || '-'}</td>
                      <td className="p-3 text-slate-600 whitespace-nowrap">{new Date(run.startTime).toLocaleString('zh-CN')}</td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs ${
                          run.environment === 'dev' ? 'bg-green-100 text-green-700' :
                          run.environment === 'stage' ? 'bg-purple-100 text-purple-700' :
                          run.environment === 'pro' ? 'bg-red-100 text-red-700' :
                          'bg-gray-100 text-gray-700'
                        }`}>
                          {run.environment}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs">{run.testType}</span>
                      </td>
                      <td className="p-3">
                        <span className={`px-2 py-1 rounded text-xs font-semibold ${statusDisplay.bg} ${statusDisplay.text}`}>
                          {statusDisplay.label}
                        </span>
                      </td>
                      <td className="p-3">
                        <span className={`font-bold ${run.passRate >= 90 ? 'text-green-600' : run.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'}`}>
                          {run.passRate.toFixed(1)}%
                        </span>
                      </td>
                      <td className="p-3 text-slate-600">
                        {run.totalCases > 0 ? (
                          <div>
                            <span className="text-green-600">{run.passedCases}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span className="text-red-600">{run.failedCases}</span>
                            <span className="text-slate-400 mx-1">/</span>
                            <span>{run.totalCases}</span>
                          </div>
                        ) : '0'}
                      </td>
                      <td className="p-3 text-slate-600">
                        {run.durationMs ? `${(run.durationMs / 1000).toFixed(2)}s` : '-'}
                      </td>
                      <td className="p-3">
                        <Link
                          href={`/test-runs/${run.runId}`}
                          className="text-blue-600 hover:underline text-xs"
                        >
                          详情
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
