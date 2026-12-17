import { Compass, LayoutGrid, List, Plus, Search } from "lucide-react";
import type { CSSProperties, ReactNode } from "react";
import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Button, Card, EmptyState, Input, Progress } from "../components/ui";
import { api, type JobTypeCard, type JobTypeTemplate } from "../lib/api";
import { jobColor } from "../lib/job-tone";

function TonePill({ tone, children }: { tone: string; children: ReactNode }) {
  return (
    <span
      className="inline-flex shrink-0 items-center rounded-full border px-2.5 py-1 text-xs font-medium whitespace-nowrap"
      style={{
        background: `color-mix(in srgb, ${tone} 10%, #ffffff)`,
        borderColor: `color-mix(in srgb, ${tone} 24%, #ffffff)`,
        color: `color-mix(in srgb, ${tone} 68%, #0f172a)`,
      }}
    >
      {children}
    </span>
  );
}

const FILTERS = [
  { key: "all", label: "全部" },
  { key: "active", label: "进行中" },
  { key: "done", label: "已完成" },
  { key: "empty", label: "未添加资料" },
] as const;

type FilterKey = (typeof FILTERS)[number]["key"];

function matches(card: JobTypeCard, filter: FilterKey) {
  if (filter === "all") return true;
  if (filter === "empty") return !card.has_material;
  if (filter === "done") return card.total_chapters > 0 && card.mastered_chapters === card.total_chapters;
  return card.has_material && card.mastered_chapters < card.total_chapters;
}

export function WorkbenchPage() {
  const [cards, setCards] = useState<JobTypeCard[]>([]);
  const [templates, setTemplates] = useState<JobTypeTemplate[]>([]);
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<FilterKey>("all");
  const [view, setView] = useState<"grid" | "list">("grid");
  const [adding, setAdding] = useState(false);
  const [customName, setCustomName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [jobTypes, templateList] = await Promise.all([
        api.listJobTypes(),
        api.listJobTypeTemplates(),
      ]);
      setCards(jobTypes);
      setTemplates(templateList);
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(
    () =>
      cards.filter(
        (card) =>
          matches(card, filter) && card.name.toLowerCase().includes(query.trim().toLowerCase()),
      ),
    [cards, filter, query],
  );

  async function add(payload: { template_key?: string; name?: string }) {
    try {
      await api.createJobType(payload);
      setCustomName("");
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "添加失败");
    }
  }

  async function remove(id: number) {
    try {
      await api.removeJobType(id);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "移除失败");
    }
  }

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-br from-sky-400 to-violet-500 text-white shadow-[0_12px_22px_-14px_rgba(96,165,250,0.95)]">
            <Compass className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold">学习方向</h1>
            <p className="text-sm text-slate-500">勾选你感兴趣的工种，技术栈可以跨工种共享</p>
          </div>
        </div>
        <Button onClick={() => setAdding((value) => !value)}>
          <Plus className="h-4 w-4" />
          添加工种
        </Button>
      </header>

      {adding ? (
        <Card className="space-y-4">
          <div>
            <p className="mb-2 text-sm font-medium">预置工种</p>
            <div className="flex flex-wrap gap-2">
              {templates.map((template) => (
                <button
                  key={template.key}
                  disabled={template.added}
                  onClick={() => void add({ template_key: template.key })}
                  className="rounded-lg border border-slate-200 px-3 py-1.5 text-sm transition hover:bg-slate-50 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-400"
                >
                  {template.name}
                  {template.added ? "（已添加）" : ""}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Input
              placeholder="或自建工种名称"
              value={customName}
              onChange={(event) => setCustomName(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void add({ name: customName })}
            />
            <Button variant="secondary" onClick={() => void add({ name: customName })}>
              自建
            </Button>
          </div>
        </Card>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="relative min-w-48 flex-1">
          <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-slate-400" />
          <Input
            className="pl-9"
            placeholder="搜索工种"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </div>
        <div className="flex rounded-lg border border-slate-200 bg-white p-1">
          {FILTERS.map((item) => (
            <button
              key={item.key}
              onClick={() => setFilter(item.key)}
              className={`rounded-md px-3 py-1 text-sm ${
                filter === item.key ? "bg-slate-900 text-white" : "text-slate-600"
              }`}
            >
              {item.label}
            </button>
          ))}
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
        <EmptyState
          title={cards.length === 0 ? "还没有工种" : "没有匹配的工种"}
          hint={cards.length === 0 ? "点右上角添加，从 12 个预置方向里挑" : "换个筛选条件试试"}
        />
      ) : view === "grid" ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {filtered.map((card) => {
            const tone = jobColor(card.name, card.icon);
            const done = card.total_chapters > 0 && card.mastered_chapters === card.total_chapters;
            return (
              <Card
                key={card.id}
                className="job-card flex h-full flex-col justify-between"
                style={{ "--tone": tone } as CSSProperties}
              >
                <Link to={`/job-types/${card.id}`} className="block">
                  <div className="flex items-center gap-3">
                    <TechIcon name={card.name} icon={card.icon} />
                    <div className="min-w-0">
                      <p className="truncate font-medium">{card.name}</p>
                      <p className="text-xs text-slate-500">{card.stack_count} 个技术栈</p>
                    </div>
                  </div>
                  <div className="mt-4 space-y-1.5">
                    <Progress value={card.progress} tone={tone} />
                    <div className="flex items-center justify-between text-xs text-slate-500">
                      <span>
                        已掌握 {card.mastered_chapters} / {card.total_chapters} 章
                      </span>
                      <span className="font-medium" style={{ color: tone }}>
                        {Math.round(card.progress * 100)}%
                      </span>
                    </div>
                  </div>
                </Link>
                <div className="mt-4 flex items-center justify-between">
                  <TonePill tone={tone}>
                    {done ? "已完成" : card.has_material ? "已添加资料" : "未添加资料"}
                  </TonePill>
                  <button
                    className="text-xs text-slate-400 hover:text-rose-600"
                    onClick={() => void remove(card.id)}
                  >
                    移除
                  </button>
                </div>
              </Card>
            );
          })}
        </div>
      ) : (
        <Card className="divide-y divide-slate-100 p-0">
          {filtered.map((card) => {
            const tone = jobColor(card.name, card.icon);
            return (
              <div key={card.id} className="flex items-center gap-3 px-5 py-3 transition hover:bg-white/60">
                <TechIcon name={card.name} icon={card.icon} size="sm" />
                <Link to={`/job-types/${card.id}`} className="flex-1 text-sm font-medium">
                  {card.name}
                </Link>
                <span className="text-xs text-slate-500">{card.stack_count} 个技术栈</span>
                <TonePill tone={tone}>
                  已掌握 {card.mastered_chapters} / {card.total_chapters}
                </TonePill>
                <button
                  className="text-xs text-slate-400 hover:text-rose-600"
                  onClick={() => void remove(card.id)}
                >
                  移除
                </button>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
