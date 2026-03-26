import { QualityAnalysisClient } from './QualityAnalysisClient';
import { QUALITY_INDICATORS } from '@/lib/quality-indicators';

export const metadata = {
    title: '质量分析 | QA 工作室',
    description: 'PingCode 缺陷与质量指标：季度/年度与同比',
};

export default function QualityAnalysisPage() {
    return (
        <div className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8">
            {/* 页面标题 */}
            <div className="mb-6">
                <h1 className="text-2xl font-bold text-slate-900">质量分析</h1>
                <p className="mt-1 text-sm text-slate-500">以下数据来自 PingCode 缺陷工单</p>
            </div>

            {/* 质量分析客户端组件 */}
            <QualityAnalysisClient />

            {/* 数据来源说明 */}
            <div className="mt-6 text-xs text-slate-500 text-center">
                数据来源：PingCode 缺陷管理系统
            </div>
        </div>
    );
}
