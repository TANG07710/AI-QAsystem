import { LayoutGrid, Layers, List, Plus, Search } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, Card, EmptyState, Input, Progress } from "../components/ui";
import { api, type StackProgress, type TechStack } from "../lib/api";

interface StackItem {
  stack: TechStack;
  progress: StackProgress | null;
}

export function StacksPage() {
  const [items, setItems] = useState<StackItem[]>([]);
  const [query, setQuery] = useState("");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  async function load() {
    setLoading(true);
    try {
      const stacks = await api.listStacks();
      const progress = await Promise.all(
        stacks.map((stack) => api.getProgress(stack.id).catch(() => null)),
      );
      setItems(stacks.map((stack, index) => ({ stack, progress: progress[index] })));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  const filtered = useMemo(
    () =>
      items.filter((item) => item.stack.name.toLowerCase().includes(query.trim().toLowerCase())),
    [items, query],
  );

  async function create() {
    if (!name.trim()) return;
    try {
      await api.createStack(name.trim());
      setName("");
      setCreating(false);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "创建失败");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-[0_12px_22px_-14px_rgba(96,165,250,0.95)]">
            <Layers className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold">技术栈库</h1>
            <p className="text-sm text-slate-500">每个技术栈挂自己的资料，章节由资料划分</p>
          </div>
        </div>
        <Button onClick={() => setCreating((value) => !value)}>
          <Plus className="h-4 w-4" />
          新建技术栈
        </Button>
      </header>

      {creating ? (
        <Card className="flex items-center gap-3">
          <Input
            autoFocus
            placeholder="技术栈名称，例如 Go、MySQL、Kubernetes"
            value={name}
            onChange={(event) => setName(event.target.value)}
            onKeyDown={(event) => event.key === "Enter" && void create()}
          />
          <Button onClick={() => void create()}>添加</Button>
          <Button variant="ghost" onClick={() => setCreating(false)}>
            取消
          </Button>
        </Card>
      ) : null}

      <div className="flex items-center gap-3">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="搜索技术栈"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1">
          <button
            className={`rounded-md p-1.5 ${view === "grid" ? "bg-slate-900 text-white" : "text-slate-500"}`}
            onClick={() => setView("grid")}
            aria-label="网格视图"
          >
            <LayoutGrid className="h-4 w-4" />
          </button>
          <button
            className={`rounded-md p-1.5 ${view === "list" ? "bg-slate-900 text-white" : "text-slate-500"}`}
            onClick={() => setView("list")}
            aria-label="列表视图"
          >
            <List className="h-4 w-4" />
          </button>
        </div>
      </div>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      {loading ? (
        <p className="text-sm text-slate-500">加载中…</p>
      ) : filtered.length === 0 ? (
        <EmptyState title="还没有技术栈" hint="点右上角新建一个，然后上传资料开始学" />
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map(({ stack, progress }) => (
            <Link key={stack.id} to={`/stacks/${stack.id}`}>
              <Card className="h-full transition hover:-translate-y-0.5 hover:shadow-[0_24px_40px_-30px_rgba(64,84,150,0.62)]">
                <div className="flex items-center gap-3">
                  <TechIcon name={stack.name} icon={stack.icon} />
                  <div className="min-w-0">
                    <p className="truncate font-medium">{stack.name}</p>
                    <p className="text-xs text-slate-500">
                      {progress ? `${progress.total_chapters} 章` : "暂无章节"}
                    </p>
                  </div>
                </div>
                {progress ? (
                  <div className="mt-4 space-y-1.5">
                    <Progress value={progress.progress} />
                    <p className="text-xs text-slate-500">
                      已掌握 {progress.mastered} / {progress.total_chapters} 章
                    </p>
                  </div>
                ) : null}
              </Card>
            </Link>
          ))}
        </div>
      ) : (
        <Card className="divide-y divide-slate-100 p-0">
          {filtered.map(({ stack, progress }) => (
            <Link
              key={stack.id}
              to={`/stacks/${stack.id}`}
              className="flex items-center gap-3 px-5 py-3 hover:bg-slate-50"
            >
              <TechIcon name={stack.name} icon={stack.icon} size="sm" />
              <span className="flex-1 text-sm font-medium">{stack.name}</span>
              {progress ? (
                <>
                  <Badge tone={progress.mastered > 0 ? "success" : "neutral"}>
                    {progress.mastered} / {progress.total_chapters} 章
                  </Badge>
                </>
              ) : null}
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
