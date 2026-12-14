import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Combine,
  FileUp,
  Link2,
  MessageSquare,
  RefreshCw,
  Scissors,
  Trash2,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Badge, Button, Card, EmptyState, Input, Progress } from "../components/ui";
import {
  api,
  type Block,
  type Chapter,
  type ChapterEdit,
  type ChapterProgress,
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
  failed: { label: "失败", tone: "danger" },
};

const CHAPTER_TONES: Record<string, "neutral" | "info" | "success" | "warning"> = {
  未学: "neutral",
  学习中: "info",
  已掌握: "success",
  跳过: "warning",
};

const CHAPTER_STATUSES = ["未学", "学习中", "已掌握", "跳过"];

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
  const navigate = useNavigate();
  const id = Number(stackId);
  const fileInput = useRef<HTMLInputElement>(null);

  const [stack, setStack] = useState<TechStack | null>(null);
  const [materials, setMaterials] = useState<Material[]>([]);
  const [progress, setProgress] = useState<StackProgress | null>(null);
  const [drafts, setDrafts] = useState<Record<number, ChapterEdit[]>>({});
  const [url, setUrl] = useState("");
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [stacks, materialList, progressData] = await Promise.all([
        api.listStacks(),
        api.listMaterials(id),
        api.getProgress(id),
      ]);
      setStack(stacks.find((item) => item.id === id) ?? null);
      setMaterials(materialList);
      setProgress(progressData);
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

  async function mark(chapter: ChapterProgress, status: string) {
    try {
      await api.markChapter(chapter.id, status);
      await load();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "标记失败");
    }
  }

  async function startConversation() {
    const conversation = await api.createConversation(id, `${stack?.name ?? ""} 学习`);
    navigate(`/conversations/${conversation.id}`);
  }

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/stacks" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        返回技术栈库
      </Link>

      <header className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          {stack ? <TechIcon name={stack.name} /> : null}
          <div>
            <h1 className="text-xl font-semibold">{stack?.name ?? "技术栈"}</h1>
            {progress ? (
              <p className="text-sm text-slate-500">
                已掌握 {progress.mastered} / {progress.total_chapters} 章
              </p>
            ) : null}
          </div>
        </div>
        <Button onClick={() => void startConversation()} disabled={!progress?.total_chapters}>
          <MessageSquare className="h-4 w-4" />
          开始对话
        </Button>
      </header>

      {progress && progress.total_chapters > 0 ? <Progress value={progress.progress} /> : null}
      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      <section className="space-y-3">
        <h2 className="text-base font-semibold">资料</h2>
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

        {materials.length === 0 ? (
          <EmptyState title="还没有资料" hint="上传一份资料，系统会自动划分章节" />
        ) : (
          materials.map((material) => {
            const status = MATERIAL_STATUS[material.status] ?? { label: material.status, tone: "neutral" };
            const draft = drafts[material.id];
            return (
              <Card key={material.id} className="space-y-3">
                <div className="flex items-center gap-3">
                  <span className="flex-1 truncate text-sm font-medium">{material.title}</span>
                  <Badge tone={status.tone}>{status.label}</Badge>
                  {material.status === "failed" ? (
                    <Button size="sm" variant="ghost" onClick={() => void load()}>
                      <RefreshCw className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>
                {material.error ? <p className="text-sm text-rose-600">{material.error}</p> : null}
                {material.analysis ? <AnalysisPanel analysis={material.analysis} /> : null}

                {draft ? (
                  <div className="space-y-2 rounded-lg bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">
                      自动划分的章节，可以改名、排序、合并、拆分后确认
                    </p>
                    <ChapterEditor
                      materialId={material.id}
                      chapters={draft}
                      onChange={(next) =>
                        setDrafts((current) => ({ ...current, [material.id]: next }))
                      }
                    />
                    <Button size="sm" onClick={() => void confirmChapters(material.id)}>
                      确认并建立索引
                    </Button>
                  </div>
                ) : null}
              </Card>
            );
          })
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-semibold">章节与进度</h2>
        {progress && progress.chapters.length > 0 ? (
          <Card className="divide-y divide-slate-100 p-0">
            {progress.chapters.map((chapter) => (
              <div key={chapter.id} className="flex items-center gap-3 px-5 py-3">
                <span className="w-6 text-sm text-slate-400">{chapter.order_index + 1}</span>
                <span className="flex-1 text-sm font-medium">{chapter.title}</span>
                <span className="text-xs text-slate-500">
                  答对 {chapter.correct} / {chapter.threshold} 题
                </span>
                <Badge tone={CHAPTER_TONES[chapter.status] ?? "neutral"}>{chapter.status}</Badge>
                <select
                  className="rounded-md border border-slate-200 px-2 py-1 text-xs"
                  value={chapter.status}
                  onChange={(event) => void mark(chapter, event.target.value)}
                >
                  {CHAPTER_STATUSES.map((status) => (
                    <option key={status} value={status}>
                      {status}
                    </option>
                  ))}
                </select>
              </div>
            ))}
          </Card>
        ) : (
          <EmptyState title="还没有章节" hint="资料建立索引后会自动生成章节" />
        )}
      </section>
    </div>
  );
}
