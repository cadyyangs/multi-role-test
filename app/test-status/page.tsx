'use client';

import { useEffect, useState } from 'react';

export default function TestStatusPage() {
  const [data, setData] = useState<any>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    fetch('/api/test-runs')
      .then((res) => res.json())
      .then((data) => {
        setData(data);
        setLoading(false);
      })
      .catch((err) => {
        console.error('Error:', err);
        setLoading(false);
      });
  }, []);

  if (loading) {
    return <div className="p-8">加载中...</div>;
  }

  return (
    <div className="p-8">
      <h1 className="text-2xl font-bold mb-6">📊 测试结果状态</h1>
      
      <div className="bg-white rounded-lg shadow p-6 mb-6">
        <h2 className="text-lg font-semibold mb-4">API 响应</h2>
        <pre className="bg-gray-100 p-4 rounded text-sm overflow-auto">
          {JSON.stringify(data, null, 2)}
        </pre>
      </div>

      <div className="bg-white rounded-lg shadow p-6">
        <h2 className="text-lg font-semibold mb-4">测试记录列表</h2>
        <table className="w-full text-sm">
          <thead className="bg-gray-50">
            <tr>
              <th className="p-3 text-left">运行 ID</th>
              <th className="p-3 text-left">状态</th>
              <th className="p-3 text-left">通过率</th>
              <th className="p-3 text-left">用例数</th>
            </tr>
          </thead>
          <tbody>
            {data?.runs?.map((run: any) => (
              <tr key={run.runId} className="border-t">
                <td className="p-3 font-mono">{run.runId}</td>
                <td className="p-3">
                  <span className={`px-2 py-1 rounded text-xs ${
                    run.status === 'success' 
                      ? 'bg-green-100 text-green-800'
                      : 'bg-red-100 text-red-800'
                  }`}>
                    {run.status}
                  </span>
                </td>
                <td className="p-3">{run.passRate}%</td>
                <td className="p-3">{run.totalCases}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
