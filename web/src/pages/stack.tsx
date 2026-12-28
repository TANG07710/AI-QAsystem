import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Combine,
  FileUp,
  Link2,
  Loader2,
  Plus,
  RefreshCw,
  Scissors,
  Trash2,
  X,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { EvaluationCard } from "../components/evaluation-card";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, Card, EmptyState, Input, Progress } from "../components/ui";
import { cn } from "../lib/cn";
import {
  api,
  type Block,
  type Chapter,
  type ChapterEdit,
  type Evaluation,
  type JobType,
  type JobTypeCard,
  type Material,
  type MaterialAnalysis,
  type StackProgress,
  type TechStack,
} from "../lib/api";

const MATERIAL_STATUS: Record<string, { label: string; tone: "neutral" | "info" | "warning" | "success" | "danger" }> = {
  pending: { label: "解析中", tone: "info" },
  awaiting_confirm: { label: "待确认章节", tone: "warning" },
  indexing: { label: "建立索引中", tone: "info" },
  ready: { label: "已就绪", tone: "success" },
  invalid: { label: "来源已失效", tone: "warning" },
  failed: { label: "失败", tone: "danger" },
};

const CHAPTER_TONES: Record<string, "neutral" | "info" | "success" | "warning"> = {
  未学习: "neutral",
  学习中: "info",
  已学习: "success",
};

function ChapterEditor({
  materialId,
  chapters,
  onChange,
}: {
  materialId: number;
  chapters: ChapterEdit[];
  onChange: (next: ChapterEdit[]) => void;
}) {
  const [blocks, setBlocks] = useState<Block[] | null>(null);
  const [splitting, setSplitting] = useState<number | null>(null);

  async function toggleSplit(index: number) {
    if (splitting === index) {
      setSplitting(null);
      return;
    }
    if (blocks === null) setBlocks(await api.listBlocks(materialId));
    setSplitting(index);
  }

  function replace(index: number, next: ChapterEdit) {
    onChange(chapters.map((item, position) => (position === index ? next : item)));
  }

  function move(index: number, delta: number) {
    const target = index + delta;
    const next = [...chapters];
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next);
  }

  function mergeWithNext(index: number) {
    const merged = { ...chapters[index], block_end: chapters[index + 1].block_end };
    onChange([...chapters.slice(0, index), merged, ...chapters.slice(index + 2)]);
  }

  function splitAt(index: number, boundary: number) {
    const chapter = chapters[index];
    const next = [
      ...chapters.slice(0, index),
      { ...chapter, block_end: boundary },
      { title: "新章节", block_start: boundary, block_end: chapter.block_end },
      ...chapters.slice(index + 1),
    ];
    onChange(next);
    setSplitting(null);
  }

  return (
    <div className="space-y-2">
      {chapters.map((chapter, index) => (
        <div key={index} className="space-y-1">
          <div className="space-y-1">
            <div className="flex items-center gap-1.5">
              <span className="w-5 shrink-0 text-xs text-slate-400">{index + 1}</span>
              <Input
                className="h-8 flex-1"
                value={chapter.title}
                onChange={(event) => replace(index, { ...chapter, title: event.target.value })}
              />
            </div>
            <div className="flex items-center justify-between pl-6">
              <span className="shrink-0 text-xs whitespace-nowrap text-slate-400">
                段 {chapter.block_start + 1}–{chapter.block_end}
              </span>
              <div className="flex items-center gap-1">
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={index === 0}
                  onClick={() => move(index, -1)}
                  aria-label="上移"
                >
                  <ArrowUp className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={index === chapters.length - 1}
                  onClick={() => move(index, 1)}
                  aria-label="下移"
                >
                  <ArrowDown className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={index === chapters.length - 1}
                  onClick={() => mergeWithNext(index)}
                  aria-label="与下一章合并"
                >
                  <Combine className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={chapter.block_end - chapter.block_start < 2}
                  onClick={() => void toggleSplit(index)}
                  aria-label="拆分"
                >
                  <Scissors className="h-3.5 w-3.5" />
                </Button>
                <Button
                  size="sm"
                  variant="ghost"
                  disabled={chapters.length === 1}
                  onClick={() => onChange(chapters.filter((_, position) => position !== index))}
                  aria-label="删除"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
          {splitting === index && blocks ? (
            <div className="space-y-1 pl-6">
              {blocks.slice(chapter.block_start, chapter.block_end).map((block, offset) => (
                <div key={block.index} className="flex items-start gap-2 rounded bg-white p-2 text-xs">
                  <span className="flex-1 text-slate-600">{block.text.slice(0, 120)}</span>
                  <Button
                    size="sm"
                    variant="secondary"
                    disabled={offset === 0}
                    onClick={() => splitAt(index, block.index)}
                  >
                    从这里拆分
                  </Button>
                </div>
              ))}
            </div>
          ) : null}
        </div>
      ))}
    </div>
  );
}

function AnalysisPanel({ analysis }: { analysis: MaterialAnalysis }) {
  const [open, setOpen] = useState(false);
  const stats = [
    analysis.hostname ? `来源 ${analysis.hostname}` : null,
    `${analysis.char_count} 字符`,
    `${analysis.block_count} 段`,
    analysis.page_count ? `${analysis.page_count} 页` : null,
    `目录 ${analysis.toc_count} 项`,
    `${analysis.token_count} token`,
  ].filter(Boolean);
  const details = analysis.injection_hits.length + analysis.duplicate_hits.length;

  return (
    <div className="rounded-lg bg-slate-50 p-3 text-xs">
      <div className="flex items-center gap-2">
        <span className="flex-1 text-slate-500">{stats.join(" · ")}</span>
        {details ? (
          <button className="text-slate-500 underline" onClick={() => setOpen(!open)}>
            {open ? "收起" : `查看 ${details} 处详情`}
          </button>
        ) : null}
      </div>
      {analysis.warnings.map((warning, index) => (
        <p key={index} className="mt-2 flex gap-1.5 text-amber-700">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
          {warning}
        </p>
      ))}
      {open ? (
        <div className="mt-2 space-y-1.5 border-t border-slate-200 pt-2">
          {analysis.injection_hits.map((hit, index) => (
            <p key={`i${index}`} className="text-rose-700">
              第 {hit.block_index + 1} 段「{hit.kind}」：{hit.excerpt}
            </p>
          ))}
          {analysis.duplicate_hits.map((hit, index) => (
            <p key={`d${index}`} className="text-slate-600">
              第 {hit.block_index + 1} 段与已有资料重复（相似度 {hit.score}）：{hit.excerpt}
            </p>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function StackPage() {
  const { stackId } = useParams();
  const location = useLocation();
  const id = Number(stackId);
  const fileInput = useRef<HTMLInputElement>(null);
  const iconInput = useRef<HTMLInputElement>(null);

  const [stack, setStack] = useState<TechStack | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [progress, setProgress] = useState<StackProgress | null>(null);
  const [drafts, setDrafts] = useState<Record<number, ChapterEdit[]>>({});
  const [url, setUrl] = useState("");
  const [evaluation] = useState<Evaluation | null>(
    () => (location.state as { evaluation?: Evaluation } | null)?.evaluation ?? null,
  );
  const [evaluations, setEvaluations] = useState<Evaluation[]>([]);
  const [jobTypes, setJobTypes] = useState<JobType[]>([]);
  const [jobTypeChoices, setJobTypeChoices] = useState<JobTypeCard[]>([]);
  const [joinOpen, setJoinOpen] = useState(false);
  const [joinSelected, setJoinSelected] = useState<number[]>([]);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [materialDrawerOpen, setMaterialDrawerOpen] = useState(false);
  const [materialSelecting, setMaterialSelecting] = useState(false);
  const [selectedMaterials, setSelectedMaterials] = useState<Set<number>>(new Set());
  const [pendingDelete, setPendingDelete] = useState<{
    kind: "selected" | "all";
    ids: number[];
  } | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [stacks, materialList, progressData, evalList, linked, jobTypeCards] = await Promise.all([
        api.listStacks(),
        api.listMaterials(id),
        api.getProgress(id),
        api.listEvaluations(id),
        api.getStackJobTypes(id),
        api.listJobTypes(),
      ]);
      setStack(stacks.find((item) => item.id === id) ?? null);
      setMaterials(materialList);
      setProgress(progressData);
      setEvaluations(evalList);
      setJobTypes(linked);
      setJobTypeChoices(jobTypeCards.filter((card) => !linked.some((jt) => jt.id === card.id)));
      const pending = materialList.filter((item) => item.status === "awaiting_confirm");
      const chapterLists = await Promise.all(pending.map((item) => api.listChapters(item.id)));
      const next: Record<number, ChapterEdit[]> = {};
      pending.forEach((item, index) => {
        next[item.id] = chapterLists[index].map((chapter: Chapter) => ({
          title: chapter.title,
          block_start: chapter.block_start,
          block_end: chapter.block_end,
        }));
      });
      setDrafts(next);
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "加载失败");
    }
  }, [id]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const busy = materials.some((item) => item.status === "pending" || item.status === "indexing");
    if (!busy) return;
    const timer = setInterval(() => void load(), 1500);
    return () => clearInterval(timer);
  }, [materials, load]);

  // 评估建议里的「下一步」带着 #chapter-N 跳过来，章节列表是异步加载的，所以等它渲染完再滚。
  useEffect(() => {
    if (!progress || !location.hash) return;
    document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: "center" });
  }, [progress, location.hash]);

  async function upload(file: File) {
    try {
      await api.uploadFile(id, file);
      if (fileInput.current) fileInput.current.value = "";
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "上传失败");
    }
  }

  async function addUrl() {
    if (!url.trim()) return;
    try {
      await api.addUrl(id, url.trim());
      setUrl("");
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "添加失败");
    }
  }

  async function confirmChapters(materialId: number) {
    try {
      await api.saveChapters(materialId, drafts[materialId] ?? []);
      await api.startIndex(materialId);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "确认失败");
    }
  }

  async function toggleMaterial(material: Material) {
    try {
      await api.setMaterialStatus(material.id, material.status === "invalid" ? "ready" : "invalid");
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "操作失败");
    }
  }

  function exitMaterialSelection() {
    setSelectedMaterials(new Set());
    setMaterialSelecting(false);
  }

  function closeMaterialDrawer() {
    if (deleting) return;
    setMaterialDrawerOpen(false);
    exitMaterialSelection();
  }

  function toggleMaterialChecked(materialId: number) {
    setSelectedMaterials((current) => {
      const next = new Set(current);
      if (next.has(materialId)) next.delete(materialId);
      else next.add(materialId);
      return next;
    });
  }

  async function confirmDeleteMaterials() {
    if (!pendingDelete) return;
    setDeleting(true);
    setDeleteError(null);
    try {
      for (const materialId of pendingDelete.ids) await api.deleteMaterial(materialId);
      const removed = new Set(pendingDelete.ids);
      setMaterials((items) => items.filter((item) => !removed.has(item.id)));
      setDrafts((current) => {
        const next = { ...current };
        for (const materialId of pendingDelete.ids) delete next[materialId];
        return next;
      });
      setPendingDelete(null);
      exitMaterialSelection();
    } catch (exc) {
      setDeleteError(exc instanceof Error ? exc.message : "删除失败");
      await load();
    } finally {
      setDeleting(false);
    }
  }

  function openJoin() {
    setJoinSelected([]);
    setJoinError(null);
    setJoinOpen(true);
  }

  function toggleJoin(jobTypeId: number) {
    setJoinSelected((list) =>
      list.includes(jobTypeId) ? list.filter((item) => item !== jobTypeId) : [...list, jobTypeId],
    );
  }

  async function joinJobType() {
    if (!stack || joinSelected.length === 0) return;
    setJoining(true);
    setJoinError(null);
    try {
      for (const jobTypeId of joinSelected) {
        await api.addStackToJobType(jobTypeId, stack.name);
      }
      setJoinOpen(false);
      setJoinSelected([]);
      await load();
    } catch (exc) {
      setJoinError(exc instanceof Error ? exc.message : "添加失败");
    } finally {
      setJoining(false);
    }
  }

  async function leaveJobType(jobTypeId: number) {
    try {
      await api.removeStackFromJobType(jobTypeId, id);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "移除失败");
    }
  }

  async function changeIcon(file: File) {
    try {
      setStack(await api.uploadIcon(id, file));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "图标上传失败");
    } finally {
      if (iconInput.current) iconInput.current.value = "";
    }
  }

  async function resetIcon() {
    try {
      setStack(await api.clearIcon(id));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "恢复默认图标失败");
    }
  }

  const chapterTitles = Object.fromEntries(
    (progress?.chapters ?? []).map((chapter) => [chapter.id, chapter.title]),
  );
  const transientMaterials = materials.filter(
    (material) => material.status !== "ready" && material.status !== "invalid",
  );
  const managedMaterials = materials.filter(
    (material) => material.status === "ready" || material.status === "invalid",
  );
  const selectedMaterialIds = managedMaterials
    .filter((material) => selectedMaterials.has(material.id))
    .map((material) => material.id);
  const selectedMaterialCount = selectedMaterialIds.length;
  const allMaterialsSelected =
    managedMaterials.length > 0 && selectedMaterialCount === managedMaterials.length;

  function toggleSelectAllMaterials() {
    if (allMaterialsSelected) setSelectedMaterials(new Set());
    else setSelectedMaterials(new Set(managedMaterials.map((material) => material.id)));
  }

  function renderMaterialCard(material: Material, selectable = false) {
    const fallback = { label: material.status, tone: "neutral" as const };
    const status = MATERIAL_STATUS[material.status] ?? fallback;
    const draft = drafts[material.id];
    const selecting = selectable && materialSelecting;
    const checked = selectable && selectedMaterials.has(material.id);
    return (
      <Card
        key={material.id}
        className={cn("space-y-3", checked ? "ring-2 ring-slate-900/10" : undefined)}
      >
        <div className="flex items-center gap-3">
          {selecting ? (
            <input
              type="checkbox"
              checked={checked}
              aria-label={`选择资料：${material.title}`}
              className="h-4 w-4 shrink-0 cursor-pointer accent-slate-900"
              onChange={() => toggleMaterialChecked(material.id)}
            />
          ) : null}
          <span className="flex-1 truncate text-sm font-medium">{material.title}</span>
          <Badge tone={status.tone}>{status.label}</Badge>
          {selecting ? null : (
            <>
              {material.status === "failed" ? (
                <Button size="sm" variant="ghost" onClick={() => void load()}>
                  <RefreshCw className="h-3.5 w-3.5" />
                </Button>
              ) : null}
              {material.status === "ready" || material.status === "invalid" ? (
                <Button size="sm" variant="ghost" onClick={() => void toggleMaterial(material)}>
                  {material.status === "invalid" ? "恢复" : "标记失效"}
                </Button>
              ) : null}
            </>
          )}
        </div>
        {material.error ? <p className="text-sm text-rose-600">{material.error}</p> : null}
        {material.analysis ? <AnalysisPanel analysis={material.analysis} /> : null}

        {draft ? (
          <div className="space-y-2 rounded-lg bg-slate-50 p-3">
            <ChapterEditor
              materialId={material.id}
              chapters={draft}
              onChange={(next) => setDrafts((current) => ({ ...current, [material.id]: next }))}
            />
            <Button size="sm" onClick={() => void confirmChapters(material.id)}>
              确认并建立索引
            </Button>
          </div>
        ) : null}
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/stacks" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        返回技术栈库
      </Link>

      <header className="flex items-center">
        <div className="flex items-center gap-3">
          {stack ? (
            <div className="flex shrink-0 flex-col items-center gap-1">
              <TechIcon name={stack.name} icon={stack.icon} />
              <div className="flex items-center gap-1.5">
                <button
                  className="text-[10px] text-slate-400 hover:text-slate-700"
                  onClick={() => iconInput.current?.click()}
                >
                  换图标
                </button>
                {stack.icon ? (
                  <button
                    className="text-[10px] text-slate-400 hover:text-slate-700"
                    onClick={() => void resetIcon()}
                  >
                    默认
                  </button>
                ) : null}
              </div>
              <input
                ref={iconInput}
                type="file"
                accept=".svg,.png,.jpg,.jpeg,.webp"
                className="hidden"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) void changeIcon(file);
                }}
              />
            </div>
          ) : null}
          <div>
            <h1 className="text-xl font-semibold">{stack?.name ?? "技术栈"}</h1>
            {progress ? (
              <p className="text-sm text-slate-500">
                已学习 {progress.mastered} / {progress.total_chapters} 章
              </p>
            ) : null}
          </div>
        </div>
      </header>

      {progress && progress.total_chapters > 0 ? <Progress value={progress.progress} /> : null}
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span className="font-medium">所属工种</span>
        {jobTypes.length === 0 ? null : (
          jobTypes.map((jobType) => (
            <span
              key={jobType.id}
              className="inline-flex items-center gap-1 rounded-full bg-slate-100 py-1 pr-1 pl-2.5 text-xs font-medium text-slate-700"
            >
              <Link to={`/job-types/${jobType.id}`} className="hover:underline">
                {jobType.name}
              </Link>
              <button
                className="rounded-full p-0.5 text-slate-400 hover:bg-slate-200 hover:text-rose-600"
                aria-label={`从${jobType.name}移除`}
                onClick={() => void leaveJobType(jobType.id)}
              >
                <X className="h-3 w-3" />
              </button>
            </span>
          ))
        )}
        {jobTypeChoices.length > 0 ? (
          <Button size="sm" variant="secondary" className="ml-auto" onClick={openJoin}>
            <Plus className="h-3.5 w-3.5" />
            添加
          </Button>
        ) : (
          <Link to="/" className="ml-auto text-xs text-slate-500 hover:underline">
            去学习方向新建工种
          </Link>
        )}
      </div>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">章节与进度</h2>
        {progress && progress.chapters.length > 0 ? (
          <Card className="divide-y divide-slate-100 p-0">
            {progress.chapters.map((chapter) => (
              <div
                key={chapter.id}
                id={`chapter-${chapter.id}`}
                className="flex items-center gap-3 px-5 py-3"
              >
                <span className="w-6 text-sm text-slate-400">{chapter.order_index + 1}</span>
                <span className="flex-1 text-sm font-medium">{chapter.title}</span>
                <span className="text-xs text-slate-500">
                  答对 {chapter.correct} / {chapter.threshold} 题
                </span>
                <Badge tone={CHAPTER_TONES[chapter.status] ?? "neutral"}>{chapter.status}</Badge>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState title="还没有章节" />
        )}
      </section>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-semibold">添加资料</h2>
          {managedMaterials.length > 0 ? (
            <Button variant="secondary" size="sm" onClick={() => setMaterialDrawerOpen(true)}>
              管理资料（{managedMaterials.length}）
            </Button>
          ) : null}
        </div>
        <Card className="flex flex-wrap items-center gap-3">
          <label className="inline-flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-medium text-slate-700 transition hover:bg-slate-50">
            <FileUp className="h-4 w-4" />
            上传 PDF / Markdown / TXT
            <input
              ref={fileInput}
              type="file"
              accept=".pdf,.md,.markdown,.txt"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                if (file) void upload(file);
              }}
            />
          </label>
          <div className="flex flex-1 items-center gap-2">
            <Input
              placeholder="或粘贴网页链接"
              value={url}
              onChange={(event) => setUrl(event.target.value)}
              onKeyDown={(event) => event.key === "Enter" && void addUrl()}
            />
            <Button variant="secondary" onClick={() => void addUrl()}>
              <Link2 className="h-4 w-4" />
              抓取
            </Button>
          </div>
        </Card>
        {transientMaterials.map((material) => renderMaterialCard(material))}
      </section>

      {evaluation ? (
        <EvaluationCard evaluation={evaluation} chapterTitles={chapterTitles} />
      ) : null}

      {evaluations.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-500">
            历史评估（{evaluations.length} 次）
          </summary>
          <div className="mt-3 space-y-3">
            {evaluations.map((item) => (
              <Card key={item.id} className="space-y-2">
                <div className="flex items-center gap-3">
                  <span className="text-base font-semibold text-sky-700">{item.label}</span>
                  <span className="flex-1 text-xs text-slate-500">
                    {item.scope === "chapter"
                      ? chapterTitles[item.chapter_id ?? 0] ?? `章节 ${item.chapter_id}`
                      : "技术栈级"}
                  </span>
                  <span className="text-xs text-slate-400">
                    {new Date(item.created_at).toLocaleString("zh-CN")}
                  </span>
                </div>
              </Card>
            ))}
          </div>
        </details>
      ) : null}

      {materialDrawerOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="material-drawer-title"
          className="fixed inset-0 z-40 flex justify-end bg-slate-900/40"
          onClick={closeMaterialDrawer}
        >
          <div
            className="flex h-full w-full max-w-xl flex-col bg-slate-50 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-white px-5 py-4">
              <h2 id="material-drawer-title" className="text-base font-semibold">
                资料管理（{managedMaterials.length}）
              </h2>
              <button
                type="button"
                className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="关闭"
                disabled={deleting}
                onClick={closeMaterialDrawer}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            {managedMaterials.length > 0 ? (
              <div className="flex flex-wrap items-center justify-end gap-2 border-b border-slate-200 bg-white px-5 py-3">
                {materialSelecting ? (
                  <>
                    <Button variant="secondary" size="sm" onClick={toggleSelectAllMaterials}>
                      {allMaterialsSelected
                        ? "取消全选"
                        : `全选（${managedMaterials.length}）`}
                    </Button>
                    {selectedMaterialCount > 0 ? (
                      <Button
                        variant="danger"
                        size="sm"
                        onClick={() => {
                          setDeleteError(null);
                          setPendingDelete({ kind: "selected", ids: selectedMaterialIds });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                        删除所选（{selectedMaterialCount}）
                      </Button>
                    ) : null}
                    <Button
                      variant="secondary"
                      size="sm"
                      className="text-rose-600 hover:border-rose-200 hover:bg-rose-50"
                      onClick={() => {
                        setDeleteError(null);
                        setPendingDelete({
                          kind: "all",
                          ids: managedMaterials.map((material) => material.id),
                        });
                      }}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      清空全部
                    </Button>
                    <Button variant="secondary" size="sm" onClick={exitMaterialSelection}>
                      完成
                    </Button>
                  </>
                ) : (
                  <Button variant="secondary" size="sm" onClick={() => setMaterialSelecting(true)}>
                    选择
                  </Button>
                )}
              </div>
            ) : null}
            <div className="flex-1 space-y-3 overflow-y-auto p-4 sm:p-5">
              {managedMaterials.length === 0 ? (
                <EmptyState title="还没有资料" />
              ) : (
                managedMaterials.map((material) => renderMaterialCard(material, true))
              )}
            </div>
          </div>
        </div>
      ) : null}

      {joinOpen ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="join-job-type-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => {
            if (!joining) setJoinOpen(false);
          }}
        >
          <div
            className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h2 id="join-job-type-title" className="text-base font-semibold">
                添加到工种
              </h2>
              <button
                type="button"
                className="rounded-full p-1 text-slate-400 transition hover:bg-slate-100 hover:text-slate-600 disabled:opacity-50"
                aria-label="关闭"
                disabled={joining}
                onClick={() => setJoinOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 max-h-64 space-y-1 overflow-y-auto">
              {jobTypeChoices.map((jobType) => {
                const checked = joinSelected.includes(jobType.id);
                return (
                  <button
                    key={jobType.id}
                    type="button"
                    disabled={joining}
                    onClick={() => toggleJoin(jobType.id)}
                    className={`flex w-full items-center gap-3 rounded-xl border px-3 py-2 text-left text-sm transition disabled:opacity-60 ${
                      checked
                        ? "border-sky-300 bg-sky-50"
                        : "border-slate-200 hover:bg-slate-50"
                    }`}
                  >
                    <span
                      className={`flex h-4 w-4 shrink-0 items-center justify-center rounded border ${
                        checked
                          ? "border-sky-500 bg-sky-500 text-white"
                          : "border-slate-300 bg-white"
                      }`}
                    >
                      {checked ? <Check className="h-3 w-3" /> : null}
                    </span>
                    <span className="min-w-0 flex-1 truncate font-medium text-slate-700">
                      {jobType.name}
                    </span>
                    <span className="text-xs text-slate-400">{jobType.stack_count} 个技术栈</span>
                  </button>
                );
              })}
            </div>
            {joinError ? <p className="mt-3 text-sm text-rose-600">{joinError}</p> : null}
            <div className="mt-5 flex justify-end gap-2">
              <Button
                variant="secondary"
                size="sm"
                disabled={joining}
                onClick={() => setJoinOpen(false)}
              >
                取消
              </Button>
              <Button
                size="sm"
                disabled={joining || joinSelected.length === 0}
                onClick={() => void joinJobType()}
              >
                {joining ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Plus className="h-4 w-4" />
                )}
                添加{joinSelected.length > 0 ? `（${joinSelected.length}）` : ""}
              </Button>
            </div>
          </div>
        </div>
      ) : null}

      {pendingDelete ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="delete-material-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
        >
          <div className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-xl">
            <div className="flex items-start gap-3">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-rose-50 text-rose-600 ring-1 ring-rose-100">
                <Trash2 className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 id="delete-material-title" className="text-base font-semibold">
                  {pendingDelete.kind === "all"
                    ? "清空全部资料？"
                    : `删除选中的 ${pendingDelete.ids.length} 份资料？`}
                </h2>
                <p className="mt-1 text-sm leading-relaxed text-slate-500">
                  资料的章节、检索索引和原始文件会一并删除，且无法恢复。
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
              <Button variant="danger" size="sm" disabled={deleting} onClick={() => void confirmDeleteMaterials()}>
                {deleting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
                {pendingDelete.kind === "all" ? "清空" : "删除"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
