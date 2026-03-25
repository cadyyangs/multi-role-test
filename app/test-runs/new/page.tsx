'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

const platforms = [
  { value: '', label: '全部平台' },
  { value: 'douyin', label: '抖音' },
  { value: 'jd', label: '京东' },
  { value: 'jd-micro', label: '京东微应用' },
  { value: 'wechat', label: '微信小店' },
  { value: 'kuaishou', label: '快手' },
  { value: 'pinduoduo', label: '拼多多' },
];

const environments = [
  { value: 'dev', label: '开发环境 (dev)' },
  { value: 'stage', label: '预发环境 (stage)' },
  { value: 'pro', label: '生产环境 (pro)' },
];

const testTypes = [
  { value: 'ui', label: 'UI 测试' },
  { value: 'api', label: 'API 测试' },
  { value: 'all', label: '全量测试' },
];

export default function NewTestRunPage() {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  const [formData, setFormData] = useState({
    platform: '',
    taskName: '',
    environment: 'dev',
    testType: 'ui',
  });

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);

    try {
      const runId = new Date().toISOString().replace(/[-:]/g, '').slice(0, 15);
      
      const res = await fetch('/api/test-runs', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          runId,
          platform: formData.platform || null,
          taskName: formData.taskName || null,
          environment: formData.environment,
          testType: formData.testType,
          triggerType: 'manual',
        }),
      });

      if (!res.ok) {
        throw new Error('创建失败');
      }

      const data = await res.json();
      
      // 创建成功后，自动开始执行测试
      await fetch(`/api/test-runs/${runId}/start`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          platform: formData.platform,
          taskName: formData.taskName,
        }),
      });

      router.push(`/test-runs/${runId}`);
    } catch (error) {
      console.error('Failed to create test run:', error);
      alert('创建测试失败，请重试');
      setSubmitting(false);
    }
  };

  return (
    <div className="p-8">
      <div className="mb-6">
        <Link href="/test-runs" className="text-blue-600 hover:underline">
          ← 返回测试列表
        </Link>
      </div>

      <h1 className="text-2xl font-bold mb-6">新建测试</h1>

      <form onSubmit={handleSubmit} className="max-w-2xl">
        <div className="bg-white rounded-lg shadow-sm border border-gray-100 p-6 mb-6">
          <h2 className="text-lg font-semibold mb-4">测试配置</h2>
          
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                平台
              </label>
              <select
                value={formData.platform}
                onChange={(e) => setFormData({ ...formData, platform: e.target.value })}
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {platforms.map((p) => (
                  <option key={p.value} value={p.value}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                任务名称
              </label>
              <input
                type="text"
                value={formData.taskName}
                onChange={(e) => setFormData({ ...formData, taskName: e.target.value })}
                placeholder="例如：批量改标题、批量改价"
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              />
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                环境
              </label>
              <select
                value={formData.environment}
                onChange={(e) => setFormData({ ...formData, environment: e.target.value })}
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {environments.map((env) => (
                  <option key={env.value} value={env.value}>
                    {env.label}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-sm font-medium text-gray-700 mb-1">
                测试类型
              </label>
              <select
                value={formData.testType}
                onChange={(e) => setFormData({ ...formData, testType: e.target.value })}
                className="w-full border rounded-md px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                {testTypes.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="flex gap-3">
          <button
            type="submit"
            disabled={submitting}
            className="px-6 py-2 bg-blue-500 text-white rounded-md text-sm font-medium hover:bg-blue-600 transition disabled:opacity-50 disabled:cursor-not-allowed"
          >
            {submitting ? '创建中...' : '开始测试'}
          </button>
          <button
            type="button"
            onClick={() => router.back()}
            className="px-6 py-2 bg-gray-100 text-gray-700 rounded-md text-sm font-medium hover:bg-gray-200 transition"
          >
            取消
          </button>
        </div>
      </form>
    </div>
  );
}
