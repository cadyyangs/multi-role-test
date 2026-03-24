/**
 * 我的 skill：展示本机 Skill 文件（支持 .skill 文件和 SKILL.md）
 */
import { listSkillsGrouped, type SkillEntry } from '@/lib/skills';

export const dynamic = 'force-dynamic';

export default async function MySkillsPage() {
    const { workspace, cursor } = await listSkillsGrouped();
    const total = workspace.length + cursor.length;

    return (
        <div>
            <div className="mb-8">
                <h1 className="text-2xl font-bold tracking-tight text-slate-900">我的 skill</h1>
                <p className="mt-1 text-slate-600">
                    展示当前工作区与 Cursor 下的 Skill 文件。支持 .skill 文件和包含 SKILL.md 的目录。
                </p>
            </div>

            {total === 0 ? (
                <div className="card p-8 text-center text-slate-600">
                    <p className="mb-2">未找到任何 skill 文件。</p>
                    <p className="text-sm">
                        可在工作区创建{' '}
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-800">
                            *.skill
                        </code>{' '}
                        文件或{' '}
                        <code className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-800">
                            */SKILL.md
                        </code>
                        。文件需包含 <code className="rounded bg-slate-100 px-1.5">name</code> 与{' '}
                        <code className="rounded bg-slate-100 px-1.5">description</code> 等信息。
                    </p>
                </div>
            ) : (
                <div className="space-y-10">
                    <SkillSection title="工作区 Skills" skills={workspace} emptyHint="工作区下暂无 skill 文件" />
                    <SkillSection title="Cursor Skills" skills={cursor} emptyHint="Cursor 下暂无 skill 文件" />
                </div>
            )}
        </div>
    );
}

function SkillSection({
    title,
    skills,
    emptyHint,
}: {
    title: string;
    skills: SkillEntry[];
    emptyHint: string;
}) {
    if (skills.length === 0) {
        return (
            <section>
                <h2 className="mb-3 text-lg font-semibold text-slate-900">{title}</h2>
                <p className="text-sm text-slate-500">{emptyHint}</p>
            </section>
        );
    }

    return (
        <section>
            <h2 className="mb-4 text-lg font-semibold text-slate-900">{title}</h2>
            <div className="rounded-lg border border-slate-200 overflow-hidden">
                <table className="w-full text-sm">
                    <thead className="bg-slate-50">
                        <tr>
                            <th className="p-3 text-left font-medium text-slate-600">项目名称</th>
                            <th className="p-3 text-left font-medium text-slate-600">Skill 名称</th>
                            <th className="p-3 text-left font-medium text-slate-600">简介</th>
                            <th className="p-3 text-left font-medium text-slate-600">文件地址</th>
                        </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                        {skills.map((skill) => (
                            <tr key={`${skill.project}-${skill.id}`} className="hover:bg-slate-50">
                                <td className="p-3">
                                    <span className="px-2 py-1 bg-blue-50 text-blue-700 rounded text-xs font-medium">
                                        {skill.project}
                                    </span>
                                </td>
                                <td className="p-3 font-medium text-slate-900">{skill.name}</td>
                                <td className="p-3 text-slate-600 max-w-md truncate" title={skill.description}>
                                    {skill.description}
                                </td>
                                <td className="p-3">
                                    <code className="text-xs bg-slate-100 px-2 py-1 rounded text-slate-700">
                                        {skill.filePath.replace(process.env.HOME || '', '~')}
                                    </code>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            </div>
            <p className="mt-2 text-xs text-slate-500">共 {skills.length} 个 skill</p>
        </section>
    );
}
