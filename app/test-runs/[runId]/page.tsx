'use client';

import { useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';

export default function TestRunDetailPage() {
  const params = useParams();
  const [testRun, setTestRun] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [expandedErrors, setExpandedErrors] = useState<{[key: string]: boolean}>({});

  useEffect(() => {
    fetch(`/api/test-runs/${params.runId}`)
      .then((res) => res.json())
      .then((data) => {
        setTestRun(data.testRun);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Failed to load test run:', err);
        setLoading(false);
      });
  }, [params.runId]);

  const toggleError = (id: string) => {
    setExpandedErrors(prev => ({
      ...prev,
      [id]: !prev[id]
    }));
  };

  if (loading) {
    return (
      <div className="p-8">
        <div className="text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-500 mx-auto"></div>
          <p className="mt-4 text-gray-600">加载中...</p>
        </div>
      </div>
    );
  }

  if (!testRun) {
    return (
      <div className="p-8">
        <div className="text-center text-red-600">测试记录不存在</div>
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

  return (
    <div className="p-8">
      {/* 面包屑 */}
      <div className="mb-6">
        <Link href="/test-runs" className="text-blue-600 hover:underline">
          ← 返回测试列表
        </Link>
      </div>

      <h1 className="text-2xl font-bold mb-6">测试执行详情</h1>
      
      {/* 基本信息 */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">基本信息</h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <div className="text-xs text-gray-500">运行 ID</div>
            <div className="font-mono text-sm mt-1">{testRun.runId}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">平台</div>
            <div className="mt-1">
              {testRun.platform ? (
                <span className={`px-2 py-1 rounded text-xs font-medium ${
                  testRun.platform === 'douyin' ? 'bg-pink-100 text-pink-700' :
                  testRun.platform === 'jd' ? 'bg-red-100 text-red-700' :
                  testRun.platform === 'wechat' ? 'bg-green-100 text-green-700' :
                  'bg-gray-100 text-gray-700'
                }`}>
                  {platformNames[testRun.platform] || testRun.platform}
                </span>
              ) : (
                <span className="text-gray-400">-</span>
              )}
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">任务名称</div>
            <div className="mt-1 text-gray-700">{testRun.taskName || '-'}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">状态</div>
            <div className="mt-1">
              <span className={`px-2 py-1 rounded text-xs font-semibold ${
                testRun.status === 'success' 
                  ? 'bg-green-100 text-green-800' 
                  : testRun.status === 'failure'
                  ? 'bg-red-100 text-red-800'
                  : 'bg-yellow-100 text-yellow-800'
              }`}>
                {testRun.status === 'success' ? '✅ 通过' : 
                 testRun.status === 'failure' ? '❌ 失败' : '⏳ 执行中'}
              </span>
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">环境</div>
            <div className="mt-1">{testRun.environment}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">类型</div>
            <div className="mt-1">{testRun.testType}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">触发方式</div>
            <div className="mt-1">{testRun.triggerType}</div>
          </div>
          <div>
            <div className="text-xs text-gray-500">通过率</div>
            <div className={`mt-1 font-bold ${
              testRun.passRate >= 90 ? 'text-green-600' : 
              testRun.passRate >= 70 ? 'text-yellow-600' : 'text-red-600'
            }`}>
              {testRun.passRate.toFixed(1)}%
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">开始时间</div>
            <div className="mt-1 text-sm">
              {new Date(testRun.startTime).toLocaleString('zh-CN')}
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">耗时</div>
            <div className="mt-1">
              {testRun.durationMs ? `${(testRun.durationMs / 1000).toFixed(2)}s` : '-'}
            </div>
          </div>
          <div>
            <div className="text-xs text-gray-500">用例统计</div>
            <div className="mt-1 text-sm">
              总计：{testRun.totalCases} | 
              <span className="text-green-600"> 通过：{testRun.passedCases}</span> | 
              <span className="text-red-600"> 失败：{testRun.failedCases}</span>
            </div>
          </div>
        </div>
      </div>

      {/* 测试结果 */}
      <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-6">
        <h2 className="text-lg font-semibold mb-4">测试结果 ({testRun.results?.length || 0})</h2>
        
        {testRun.results?.length === 0 ? (
          <div className="text-center text-gray-500 py-8">暂无测试结果</div>
        ) : (
          <table className="w-full text-xs">
            <thead className="bg-gray-50">
              <tr>
                <th className="p-2 text-left font-medium text-gray-600">用例 ID</th>
                <th className="p-2 text-left font-medium text-gray-600">用例名称</th>
                <th className="p-2 text-left font-medium text-gray-600">模块</th>
                <th className="p-2 text-left font-medium text-gray-600">状态</th>
                <th className="p-2 text-left font-medium text-gray-600">耗时</th>
                <th className="p-2 text-left font-medium text-gray-600">错误信息</th>
              </tr>
            </thead>
            <tbody>
              {testRun.results.map((result: any) => {
                const hasError = result.errorMessage && result.status !== 'passed';
                const isExpanded = expandedErrors[result.id];
                
                return (
                  <tr key={result.id} className="border-t border-gray-50 hover:bg-gray-50">
                    <td className="p-2 font-mono text-gray-700">{result.caseId}</td>
                    <td className="p-2 text-gray-700 max-w-xs truncate" title={result.caseName}>
                      {result.caseName}
                    </td>
                    <td className="p-2 text-gray-600">{result.module}</td>
                    <td className="p-2">
                      <span className={`px-2 py-1 rounded text-xs font-semibold ${
                        result.status === 'passed' 
                          ? 'bg-green-100 text-green-800' 
                          : result.status === 'failed'
                          ? 'bg-red-100 text-red-800'
                          : 'bg-gray-100 text-gray-800'
                      }`}>
                        {result.status === 'passed' ? '✅' : 
                         result.status === 'failed' ? '❌' : '⏭️'} {result.status}
                      </span>
                    </td>
                    <td className="p-2 text-gray-600">
                      {result.durationMs ? `${result.durationMs}ms` : '-'}
                    </td>
                    <td className="p-2">
                      {hasError ? (
                        <div className="max-w-md">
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
                        <span className="text-gray-400">-</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
