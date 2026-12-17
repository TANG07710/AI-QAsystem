import { LayoutGrid, Layers, List, Loader2, Plus, Search, Trash2 } from "lucide-react";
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
  const [pendingDelete, setPendingDelete] = useState<TechStack | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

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

  async function confirmDelete() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      await api.deleteStack(pendingDelete.id);
      setItems((list) => list.filter((item) => item.stack.id !== pendingDelete.id));
      setPendingDelete(null);
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
    } finally {
      setDeleting(false);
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
            <div key={stack.id} className="group relative">
              <Link to={`/stacks/${stack.id}`} className="block h-full">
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
              <button
                type="button"
                aria-label="删除技术栈"
                title="删除技术栈"
                className="absolute top-3 right-3 flex h-8 w-8 items-center justify-center rounded-full bg-white/95 text-slate-400 opacity-0 shadow-sm ring-1 ring-slate-200 transition hover:bg-rose-50 hover:text-rose-600 group-hover:opacity-100 focus-visible:opacity-100"
                onClick={() => {
                  setDeleteError(null);
                  setPendingDelete(stack);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </div>
      ) : (
        <Card className="divide-y divide-slate-100 p-0">
          {filtered.map(({ stack, progress }) => (
            <div
              key={stack.id}
              className="group flex items-center gap-2 px-5 py-3 hover:bg-slate-50"
            >
              <Link
                to={`/stacks/${stack.id}`}
                className="flex min-w-0 flex-1 items-center gap-3"
              >
                <TechIcon name={stack.name} icon={stack.icon} size="sm" />
                <span className="flex-1 text-sm font-medium">{stack.name}</span>
                {progress ? (
                  <Badge tone={progress.mastered > 0 ? "success" : "neutral"}>
                    {progress.mastered} / {progress.total_chapters} 章
                  </Badge>
                ) : null}
              </Link>
              <button
                type="button"
                aria-label="删除技术栈"
                title="删除技术栈"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-slate-300 transition hover:bg-rose-50 hover:text-rose-600 group-hover:text-slate-400 focus-visible:text-slate-400"
                onClick={() => {
                  setDeleteError(null);
                  setPendingDelete(stack);
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ))}
        </Card>
      )}

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-stack-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-stack-title" className="text-base font-semibold">
                  删除技术栈「{pendingDelete.name}」？
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  它的资料、章节、对话记录、评估和学习进度会一并删除，且无法恢复。
                </p>
              </div>
            </div>
            {deleteError ? <p className="mt-3 text-sm text-rose-600">{deleteError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={deleting}
                onClick={() => setPendingDelete(null)}
              >
                取消
              </Button>
              <Button
                variant="danger"
                size="sm"
                disabled={deleting}
                onClick={() => void confirmDelete()}
              >
                {deleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
                删除
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
