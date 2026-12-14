import { ArrowLeft, Plus, X } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Button, Card, EmptyState, Input } from "../components/ui";
import { api, type JobTypeDetail, type StackProgress } from "../lib/api";

export function JobTypePage() {
  const { jobTypeId } = useParams();
  const id = Number(jobTypeId);
  const [detail, setDetail] = useState<JobTypeDetail | null>(null);
  const [progress, setProgress] = useState<Record<number, StackProgress>>({});
  const [customName, setCustomName] = useState("");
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

  async function add(name: string) {
    if (!name.trim()) return;
    try {
      await api.addStackToJobType(id, name.trim());
      setCustomName("");
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "添加失败");
    }
  }

  async function remove(stackId: number) {
    try {
      await api.removeStackFromJobType(id, stackId);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "移除失败");
    }
  }

  const added = new Set(detail?.stacks.map((stack) => stack.name) ?? []);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        返回学习方向
      </Link>

      <header className="flex items-center gap-3">
        {detail ? <TechIcon name={detail.job_type.name} /> : null}
        <div>
          <h1 className="text-xl font-semibold">{detail?.job_type.name ?? "工种"}</h1>
          <p className="text-sm text-slate-500">{detail?.stacks.length ?? 0} 个技术栈</p>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">已添加的技术栈</h2>
        {detail && detail.stacks.length > 0 ? (
          <Card className="divide-y divide-slate-100 p-0">
            {detail.stacks.map((stack) => (
              <div key={stack.id} className="flex items-center gap-3 px-5 py-3">
                <TechIcon name={stack.name} size="sm" />
                <Link to={`/stacks/${stack.id}`} className="flex-1 text-sm font-medium">
                  {stack.name}
                </Link>
                <span className="text-xs text-slate-500">
                  {progress[stack.id]
                    ? `${progress[stack.id].mastered} / ${progress[stack.id].total_chapters} 章`
                    : "—"}
                </span>
                <button
                  className="text-slate-400 hover:text-rose-600"
                  onClick={() => void remove(stack.id)}
                  aria-label={`从工种移除 ${stack.name}`}
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState title="还没有技术栈" hint="从下面的预置清单里勾选，或自建一个" />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">添加技术栈</h2>
        <Card className="space-y-4">
          <div className="flex items-center gap-2">
            <Input
              placeholder="自建技术栈名称"
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void add(customName)}
            />
            <Button variant="secondary" onClick={() => void add(customName)}>
              <Plus className="h-4 w-4" />
              自建
            </Button>
          </div>
          {detail?.template_groups.map((group) => (
            <div key={group.name} className="space-y-2">
              <p className="text-xs text-slate-500">{group.name}</p>
              <div className="flex flex-wrap gap-2">
                {group.stacks.map((name) => (
                  <button
                    key={name}
                    disabled={added.has(name)}
                    onClick={() => void add(name)}
                    className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                  >
                    {name}
                  </button>
                ))}
              </div>
            </div>
          ))}
        </Card>
      </section>
    </div>
  );
}
