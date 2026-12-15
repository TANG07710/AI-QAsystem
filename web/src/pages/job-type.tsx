import { ArrowLeft, ArrowRight } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Card, EmptyState, Progress } from "../components/ui";
import { api, type JobTypeDetail, type StackProgress } from "../lib/api";

export function JobTypePage() {
  const { jobTypeId } = useParams();
  const id = Number(jobTypeId);
  const [detail, setDetail] = useState<JobTypeDetail | null>(null);
  const [progress, setProgress] = useState<Record<number, StackProgress>>({});
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const data = await api.getJobType(id);
      setDetail(data);
      const entries = await Promise.all(
        data.stacks.map(async (stack) => [stack.id, await api.getProgress(stack.id)] as const),
      );
      setProgress(Object.fromEntries(entries));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        返回学习方向
      </Link>

      <header className="flex items-center gap-3">
        {detail ? <TechIcon name={detail.job_type.name} icon={detail.job_type.icon} /> : null}
        <div>
          <h1 className="text-xl font-semibold">{detail?.job_type.name ?? "工种"}</h1>
          <p className="text-sm text-slate-500">
            {detail?.stacks.length ?? 0} 个技术栈，点进去看资料、开始对话
          </p>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      {detail && detail.stacks.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {detail.stacks.map((stack) => (
            <Link key={stack.id} to={`/stacks/${stack.id}`}>
              <Card className="flex h-full flex-col gap-4 transition hover:border-slate-400">
                <div className="flex items-center gap-3">
                  <TechIcon name={stack.name} icon={stack.icon} />
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-medium">{stack.name}</p>
                    <p className="text-xs text-slate-500">
                      {progress[stack.id]
                        ? `${progress[stack.id].total_chapters} 章 · 已掌握 ${progress[stack.id].mastered}`
                        : "暂无章节"}
                    </p>
                  </div>
                  <ArrowRight className="h-4 w-4 text-slate-300" />
                </div>
                {progress[stack.id] ? <Progress value={progress[stack.id].progress} /> : null}
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <div className="space-y-3">
          <EmptyState
            title="这个工种还没有技术栈"
            hint="到技术栈库，在某个技术栈下把它加入这个工种"
          />
          <Link
            to="/stacks"
            className="inline-flex items-center gap-1 text-sm font-medium text-slate-700 hover:underline"
          >
            去技术栈库
            <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      )}
    </div>
  );
}
