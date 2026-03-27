'use client';

import { useEffect, useState } from 'react';
import { Line, Bar, Doughnut } from 'react-chartjs-2';
import {
  Chart as ChartJS,
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
} from 'chart.js';

ChartJS.register(
  CategoryScale,
  LinearScale,
  PointElement,
  LineElement,
  BarElement,
  ArcElement,
  Title,
  Tooltip,
  Legend,
  Filler
);

interface Stats {
  totalRuns: number;
  successRuns: number;
  failureRuns: number;
  runningRuns?: number;
  /** 含用例库勾选（非内置 caseId）的任务数 */
  libraryRuns: number;
  /** 仅内置 Playwright 用例 */
  builtinRuns: number;
  /** 无结果行（执行中或未完成） */
  emptyRuns: number;
  avgPassRate: number;
  avgDuration: number;
  passRateTrend: number;
  successRate: number;
}

interface DailyData {
  date: string;
  total: number;
  success: number;
  failure: number;
  library: number;
  builtin: number;
  empty: number;
  avgPassRate: number;
  avgDuration: number;
}

export default function TestTrendsPage() {
  const [loading, setLoading] = useState(true);
  const [stats, setStats] = useState<Stats | null>(null);
  const [dailyData, setDailyData] = useState<DailyData[]>([]);
  const [timeRange, setTimeRange] = useState(30);

  useEffect(() => {
    loadStats(timeRange);
  }, [timeRange]);

  async function loadStats(days: number) {
    setLoading(true);
    try {
      const res = await fetch(`/api/test-stats?days=${days}`);
      const data = await res.json();
      setStats(data.summary);
      setDailyData(data.dailyData);
    } catch (error) {
      console.error('Failed to load stats:', error);
    } finally {
      setLoading(false);
    }
  }

  if (loading) {
    return (
      <div className="p-8 text-center">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto"></div>
        <p className="mt-4 text-gray-600">加载数据中...</p>
      </div>
    );
  }

  // 通过率趋势图数据
  const passRateChartData = {
    labels: dailyData.map(d => d.date.slice(5)), // MM-DD
    datasets: [
      {
        label: '通过率 (%)',
        data: dailyData.map(d => d.avgPassRate),
        borderColor: 'rgb(59, 130, 246)',
        backgroundColor: 'rgba(59, 130, 246, 0.1)',
        fill: true,
        tension: 0.4
      }
    ]
  };

  // 执行次数统计图（成功/失败）
  const executionChartData = {
    labels: dailyData.map(d => d.date.slice(5)),
    datasets: [
      {
        label: '成功',
        data: dailyData.map(d => d.success),
        backgroundColor: 'rgb(34, 197, 94)',
        stack: 'Stack 0'
      },
      {
        label: '失败',
        data: dailyData.map(d => d.failure),
        backgroundColor: 'rgb(239, 68, 68)',
        stack: 'Stack 0'
      }
    ]
  };

  // 库内用例任务（按日）— 与内置用例拆分，便于核对「从用例选择执行」是否纳入趋势
  const libraryDailyChartData = {
    labels: dailyData.map(d => d.date.slice(5)),
    datasets: [
      {
        label: '库内用例任务',
        data: dailyData.map(d => d.library ?? 0),
        backgroundColor: 'rgba(59, 130, 246, 0.75)',
        borderRadius: 4
      },
      {
        label: '仅内置用例',
        data: dailyData.map(d => d.builtin ?? 0),
        backgroundColor: 'rgba(148, 163, 184, 0.75)',
        borderRadius: 4
      }
    ]
  };

  // 平均耗时趋势
  const durationChartData = {
    labels: dailyData.map(d => d.date.slice(5)),
    datasets: [
      {
        label: '平均耗时 (秒)',
        data: dailyData.map(d => (d.avgDuration / 1000).toFixed(2)),
        borderColor: 'rgb(168, 85, 247)',
        backgroundColor: 'rgba(168, 85, 247, 0.1)',
        fill: true,
        tension: 0.4
      }
    ]
  };

  // 成功/失败分布（stats 为空时用 0 占位，保证 Chart 类型非 null）
  const distributionData = {
    labels: ['成功', '失败'],
    datasets: [
      {
        data: stats ? [stats.successRuns, stats.failureRuns] : [0, 0],
        backgroundColor: ['rgb(34, 197, 94)', 'rgb(239, 68, 68)']
      }
    ]
  };

  const statCardBase =
    'flex flex-col min-h-[124px] rounded-xl border border-slate-200/90 bg-white p-4 shadow-sm transition hover:border-slate-300 hover:shadow';
  const statLabel = 'text-[11px] font-medium uppercase tracking-wide text-slate-500';
  const statValue = 'mt-1 text-2xl font-bold tabular-nums tracking-tight text-slate-900';
  const statHint = 'mt-auto pt-2 text-[11px] leading-snug text-slate-400 min-h-[2.25rem] flex items-end';

  return (
    <div className="p-4 sm:p-6 lg:p-8 max-w-[1600px] mx-auto">
      <div className="flex flex-col gap-4 sm:flex-row sm:justify-between sm:items-center mb-6">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900">测试趋势分析</h1>
          <p className="text-xs text-slate-500 mt-1">自动化执行汇总 · 库内 / 内置用例拆分</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {[7, 14, 30, 90].map((days) => (
            <button
              key={days}
              type="button"
              onClick={() => setTimeRange(days)}
              className={`px-3 py-1.5 rounded-lg text-sm font-medium transition ${
                timeRange === days
                  ? 'bg-blue-600 text-white shadow-sm'
                  : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
              }`}
            >
              最近{days}天
            </button>
          ))}
        </div>
      </div>

      {/* 统计卡片：两行 × 四列，统一高度与底部说明区 */}
      {stats && (
        <div className="space-y-3 mb-8">
          <p className="text-xs font-medium text-slate-500">执行与来源</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={statCardBase}>
              <div className={statLabel}>总执行次数</div>
              <div className={statValue}>{stats.totalRuns}</div>
              <div className={statHint}>
                <span className="text-emerald-600">✓ {stats.successRuns}</span>
                <span className="text-slate-300 mx-1">·</span>
                <span className="text-red-600">✗ {stats.failureRuns}</span>
                {stats.runningRuns != null && stats.runningRuns > 0 && (
                  <>
                    <span className="text-slate-300 mx-1">·</span>
                    <span className="text-amber-600">⏳ {stats.runningRuns}</span>
                  </>
                )}
              </div>
            </div>
            <div className={`${statCardBase} border-blue-200/80 bg-blue-50/40 ring-1 ring-blue-100`}>
              <div className={statLabel}>库内用例任务</div>
              <div className={`${statValue} text-blue-700`}>{stats.libraryRuns ?? 0}</div>
              <div className={statHint}>用例库勾选执行</div>
            </div>
            <div className={statCardBase}>
              <div className={statLabel}>仅内置用例</div>
              <div className={`${statValue} text-slate-800`}>{stats.builtinRuns ?? 0}</div>
              <div className={statHint}>内置 HOME / PRODUCT / BATCH 等</div>
            </div>
            <div className={statCardBase}>
              <div className={statLabel}>无结果行</div>
              <div className={`${statValue} text-slate-700`}>{stats.emptyRuns ?? 0}</div>
              <div className={statHint}>执行中或未写入结果</div>
            </div>
          </div>

          <p className="text-xs font-medium text-slate-500 pt-2">质量与耗时</p>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <div className={statCardBase}>
              <div className={statLabel}>平均通过率</div>
              <div
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  stats.avgPassRate >= 90
                    ? 'text-emerald-600'
                    : stats.avgPassRate >= 70
                      ? 'text-amber-600'
                      : 'text-red-600'
                }`}
              >
                {stats.avgPassRate.toFixed(1)}%
              </div>
              <div
                className={`${statHint} ${
                  stats.passRateTrend >= 0 ? 'text-emerald-600' : 'text-red-600'
                }`}
              >
                近7日环比 {stats.passRateTrend >= 0 ? '↑' : '↓'}
                {Math.abs(stats.passRateTrend).toFixed(1)}%
              </div>
            </div>
            <div className={statCardBase}>
              <div className={statLabel}>成功率</div>
              <div
                className={`mt-1 text-2xl font-bold tabular-nums ${
                  stats.successRate >= 90
                    ? 'text-emerald-600'
                    : stats.successRate >= 70
                      ? 'text-amber-600'
                      : 'text-red-600'
                }`}
              >
                {stats.successRate.toFixed(1)}%
              </div>
              <div className={statHint}>成功任务 / 总任务</div>
            </div>
            <div className={statCardBase}>
              <div className={statLabel}>平均耗时</div>
              <div className={statValue}>{(stats.avgDuration / 1000).toFixed(2)}s</div>
              <div className={statHint}>单次任务平均</div>
            </div>
            <div className={statCardBase}>
              <div className={statLabel}>测试类型</div>
              <div className="mt-1 text-lg font-semibold text-slate-800">UI + API</div>
              <div className={statHint}>联合回归</div>
            </div>
          </div>
        </div>
      )}

      {/* 图表 */}
      {dailyData.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-6">
          {/* 通过率趋势 */}
          <div className="bg-white rounded-lg shadow p-4">
            <h2 className="text-base font-semibold mb-3">📊 通过率趋势</h2>
            <div className="h-48">
              <Line
                data={passRateChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 500 },
                  plugins: {
                    legend: { display: false },
                    tooltip: {
                      mode: 'index',
                      intersect: false
                    }
                  },
                  scales: {
                    y: {
                      beginAtZero: true,
                      min: 0,
                      max: 100,
                      ticks: {
                        callback: (value) => `${value}%`,
                        stepSize: 20
                      },
                      grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                      }
                    },
                    x: {
                      grid: {
                        display: false
                      }
                    }
                  }
                }}
              />
            </div>
          </div>

          {/* 执行次数统计 */}
          <div className="bg-white rounded-lg shadow p-4">
            <h2 className="text-base font-semibold mb-3">📋 执行次数统计</h2>
            <div className="h-48">
              <Bar
                data={executionChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 500 },
                  plugins: {
                    legend: { 
                      position: 'top',
                      labels: { boxWidth: 12, padding: 10, font: { size: 11 } }
                    },
                    tooltip: {
                      mode: 'index',
                      intersect: false
                    }
                  },
                  scales: {
                    y: {
                      beginAtZero: true,
                      ticks: {
                        stepSize: 1
                      },
                      grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                      }
                    },
                    x: {
                      grid: {
                        display: false
                      }
                    }
                  }
                }}
              />
            </div>
          </div>

          {/* 库内用例任务 vs 内置（按日） */}
          <div className="bg-white rounded-lg shadow p-4 md:col-span-2">
            <h2 className="text-base font-semibold mb-3">📚 库内用例 vs 内置用例（按日）</h2>
            <p className="text-xs text-gray-500 mb-2">
              库内：含用例库勾选执行（非 HOME/PRODUCT/BATCH 等内置 ID）；内置：仅 Playwright 内置用例任务
            </p>
            <div className="h-48">
              <Bar
                data={libraryDailyChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 500 },
                  plugins: {
                    legend: {
                      position: 'top',
                      labels: { boxWidth: 12, padding: 10, font: { size: 11 } }
                    },
                    tooltip: {
                      mode: 'index',
                      intersect: false
                    }
                  },
                  scales: {
                    y: {
                      beginAtZero: true,
                      ticks: { stepSize: 1 },
                      grid: { color: 'rgba(0, 0, 0, 0.05)' }
                    },
                    x: {
                      grid: { display: false }
                    }
                  }
                }}
              />
            </div>
          </div>

          {/* 平均耗时趋势 */}
          <div className="bg-white rounded-lg shadow p-4">
            <h2 className="text-base font-semibold mb-3">⏱️ 平均耗时趋势</h2>
            <div className="h-48">
              <Line
                data={durationChartData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 500 },
                  plugins: {
                    legend: { display: false },
                    tooltip: {
                      mode: 'index',
                      intersect: false
                    }
                  },
                  scales: {
                    y: {
                      beginAtZero: true,
                      ticks: {
                        callback: (value) => `${value}s`
                      },
                      grid: {
                        color: 'rgba(0, 0, 0, 0.05)'
                      }
                    },
                    x: {
                      grid: {
                        display: false
                      }
                    }
                  }
                }}
              />
            </div>
          </div>

          {/* 成功/失败分布 */}
          <div className="bg-white rounded-lg shadow p-4">
            <h2 className="text-base font-semibold mb-3">🎯 成功/失败分布</h2>
            <div className="h-48 flex items-center justify-center">
              <Doughnut
                data={distributionData}
                options={{
                  responsive: true,
                  maintainAspectRatio: false,
                  animation: { duration: 500 },
                  plugins: {
                    legend: { 
                      position: 'bottom',
                      labels: { boxWidth: 12, padding: 10, font: { size: 11 } }
                    },
                    tooltip: {
                      callbacks: {
                        label: (context) => {
                          const value = context.raw as number;
                          const total = (distributionData.datasets[0].data as number[]).reduce((a, b) => a + b, 0);
                          const percentage = total === 0 ? '0' : ((value / total) * 100).toFixed(1);
                          return `${context.label}: ${value} (${percentage}%)`;
                        }
                      }
                    }
                  }
                }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white rounded-lg shadow p-12 text-center mb-6">
          <div className="text-6xl mb-4">📊</div>
          <h3 className="text-xl font-semibold text-gray-700 mb-2">暂无测试数据</h3>
          <p className="text-gray-500 mb-6">执行一些测试后，趋势图表将在这里显示</p>
          <a
            href="/test-runs/create"
            className="inline-block bg-blue-500 text-white px-6 py-2 rounded-lg hover:bg-blue-600 transition"
          >
            执行第一次测试
          </a>
        </div>
      )}

      {/* 最近执行记录 */}
      {dailyData.length > 0 && (
        <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
          <h2 className="text-base font-semibold mb-1">最近执行记录</h2>
          <p className="text-[11px] text-slate-500 mb-3">
            按自然日汇总；「库内」为从用例库勾选发起的任务（含仅勾选内置用例 ID）。平均通过率为当日全部任务的 passRate 算术平均，与成功/失败任务数（整任务维度）可能不完全同向。
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-2 text-left font-medium text-gray-600">日期</th>
                  <th className="p-2 text-left font-medium text-gray-600">执行次数</th>
                  <th className="p-2 text-left font-medium text-gray-600">库内</th>
                  <th className="p-2 text-left font-medium text-gray-600">内置</th>
                  <th className="p-2 text-left font-medium text-gray-600">成功/失败</th>
                  <th className="p-2 text-left font-medium text-gray-600">平均通过率</th>
                  <th className="p-2 text-left font-medium text-gray-600">平均耗时</th>
                </tr>
              </thead>
              <tbody>
                {dailyData.slice(-7).reverse().map((day: DailyData) => (
                  <tr key={day.date} className="border-t border-gray-50 hover:bg-gray-50">
                    <td className="p-2 text-gray-700">{day.date}</td>
                    <td className="p-2 text-gray-600">{day.total}</td>
                    <td className="p-2 text-blue-700 font-medium">{day.library ?? 0}</td>
                    <td className="p-2 text-slate-600">{day.builtin ?? 0}</td>
                    <td className="p-2">
                      <span className="text-green-600">{day.success}</span>
                      <span className="text-gray-400 mx-1">/</span>
                      <span className="text-red-600">{day.failure}</span>
                    </td>
                    <td className="p-2">
                      <span className={`px-2 py-1 rounded-full text-xs font-medium ${
                        day.avgPassRate >= 90
                          ? 'bg-green-100 text-green-700'
                          : day.avgPassRate >= 70
                          ? 'bg-yellow-100 text-yellow-700'
                          : 'bg-red-100 text-red-700'
                      }`}>
                        {day.avgPassRate.toFixed(1)}%
                      </span>
                    </td>
                    <td className="p-2 text-gray-600">
                      {(day.avgDuration / 1000).toFixed(2)}s
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
