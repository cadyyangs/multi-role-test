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

  // 执行次数统计图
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

  return (
    <div className="p-8">
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold">📈 测试趋势分析</h1>
        
        {/* 时间范围选择 */}
        <div className="flex gap-2">
          {[7, 14, 30, 90].map(days => (
            <button
              key={days}
              onClick={() => setTimeRange(days)}
              className={`px-4 py-2 rounded text-sm ${
                timeRange === days
                  ? 'bg-blue-500 text-white'
                  : 'bg-gray-200 hover:bg-gray-300'
              }`}
            >
              最近{days}天
            </button>
          ))}
        </div>
      </div>

      {/* 统计卡片 */}
      {stats && (
        <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4 mb-6">
          <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
            <div className="text-xs text-gray-500 mb-1">总执行次数</div>
            <div className="text-xl font-bold text-gray-800">{stats.totalRuns}</div>
            <div className="text-xs text-gray-400 mt-1">
              <span className="text-green-600">✓ {stats.successRuns}</span> / 
              <span className="text-red-600 ml-1">✗ {stats.failureRuns}</span>
            </div>
          </div>
          
          <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
            <div className="text-xs text-gray-500 mb-1">平均通过率</div>
            <div className={`text-xl font-bold ${
              stats.avgPassRate >= 90 ? 'text-green-600' : 
              stats.avgPassRate >= 70 ? 'text-yellow-600' : 'text-red-600'
            }`}>
              {stats.avgPassRate.toFixed(1)}%
            </div>
            <div className={`text-xs mt-1 flex items-center ${
              stats.passRateTrend >= 0 ? 'text-green-600' : 'text-red-600'
            }`}>
              <span className="mr-1">{stats.passRateTrend >= 0 ? '↑' : '↓'}</span>
              {Math.abs(stats.passRateTrend).toFixed(1)}%
            </div>
          </div>
          
          <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
            <div className="text-xs text-gray-500 mb-1">成功率</div>
            <div className={`text-xl font-bold ${
              stats.successRate >= 90 ? 'text-green-600' : 
              stats.successRate >= 70 ? 'text-yellow-600' : 'text-red-600'
            }`}>
              {stats.successRate.toFixed(1)}%
            </div>
          </div>
          
          <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
            <div className="text-xs text-gray-500 mb-1">平均耗时</div>
            <div className="text-xl font-bold text-gray-800">
              {(stats.avgDuration / 1000).toFixed(2)}s
            </div>
          </div>
          
          <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-4">
            <div className="text-xs text-gray-500 mb-1">测试类型</div>
            <div className="text-sm font-semibold text-gray-700">UI + API</div>
            <div className="text-xs text-gray-400">联合测试</div>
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
          <h2 className="text-base font-semibold mb-3">📝 最近执行记录</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-xs">
              <thead className="bg-gray-50">
                <tr>
                  <th className="p-2 text-left font-medium text-gray-600">日期</th>
                  <th className="p-2 text-left font-medium text-gray-600">执行次数</th>
                  <th className="p-2 text-left font-medium text-gray-600">成功/失败</th>
                  <th className="p-2 text-left font-medium text-gray-600">平均通过率</th>
                  <th className="p-2 text-left font-medium text-gray-600">平均耗时</th>
                </tr>
              </thead>
              <tbody>
                {dailyData.slice(-7).reverse().map((day: any) => (
                  <tr key={day.date} className="border-t border-gray-50 hover:bg-gray-50">
                    <td className="p-2 text-gray-700">{day.date}</td>
                    <td className="p-2 text-gray-600">{day.total}</td>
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
