import { ArrowLeft, ArrowRight, Loader2, MessageSquareText, PhoneCall, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { TechIcon } from "../components/tech-icon";
import { Card, EmptyState, Progress } from "../components/ui";
import { api, type JobTypeDetail, type StackProgress, type TechStack } from "../lib/api";

export function JobTypePage() {
  const { jobTypeId } = useParams();
  const navigate = useNavigate();
  const id = Number(jobTypeId);
  const iconInput = useRef<HTMLInputElement>(null);
  const [detail, setDetail] = useState<JobTypeDetail | null>(null);
  const [progress, setProgress] = useState<Record<number, StackProgress>>({});
  const [error, setError] = useState<string | null>(null);
  const [choiceStack, setChoiceStack] = useState<TechStack | null>(null);
  const [creating, setCreating] = useState<"call" | "text" | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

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

  async function changeIcon(file: File) {
    try {
      const jobType = await api.uploadJobTypeIcon(id, file);
      setDetail((prev) => (prev ? { ...prev, job_type: jobType } : prev));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "图标上传失败");
    } finally {
      if (iconInput.current) iconInput.current.value = "";
    }
  }

  async function resetIcon() {
    try {
      const jobType = await api.clearJobTypeIcon(id);
      setDetail((prev) => (prev ? { ...prev, job_type: jobType } : prev));
      setError(null);
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "恢复默认图标失败");
    }
  }

  useEffect(() => {
    if (!choiceStack) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setChoiceStack(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choiceStack]);

  async function choosePractice(style: "call" | "text") {
    if (!choiceStack || creating) return;
    setCreating(style);
    setCreateError(null);
    try {
      const conversation = await api.createConversation(
        choiceStack.id,
        `${choiceStack.name} 学习`,
        style === "call" ? "call" : "chat",
      );
      navigate(`/conversations/${conversation.id}`, {
        state: {
          from: `/job-types/${id}`,
          ...(style === "call" ? { autoCall: true } : {}),
        },
      });
    } catch (exc) {
      setCreateError(exc instanceof Error ? exc.message : "创建对话失败");
      setCreating(null);
    }
  }

  const choices = choiceStack ? progress[choiceStack.id] : undefined;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <Link to="/" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" />
        返回学习方向
      </Link>

      <header className="flex items-center gap-3">
        {detail ? (
          <div className="flex flex-col items-center gap-1">
            <TechIcon name={detail.job_type.name} icon={detail.job_type.icon} />
            <div className="flex items-center gap-1.5">
              <button
                className="text-[10px] text-slate-400 hover:text-slate-700"
                onClick={() => iconInput.current?.click()}
              >
                换图标
              </button>
              {detail.job_type.icon ? (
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
          <h1 className="text-xl font-semibold">{detail?.job_type.name ?? "工种"}</h1>
          <p className="text-sm text-slate-500">
            {detail?.stacks.length ?? 0} 个技术栈，点击选择练习方式
          </p>
        </div>
      </header>

      {error ? <p className="text-sm text-rose-600">{error}</p> : null}

      {detail && detail.stacks.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {detail.stacks.map((stack) => (
            <button
              key={stack.id}
              type="button"
              className="group text-left"
              onClick={() => {
                setCreateError(null);
                setChoiceStack(stack);
              }}
            >
              <Card className="flex h-full flex-col gap-4 transition group-hover:-translate-y-0.5 group-hover:shadow-[0_24px_40px_-30px_rgba(64,84,150,0.62)]">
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
                  <ArrowRight className="h-4 w-4 text-slate-300 transition group-hover:text-slate-500" />
                </div>
                {progress[stack.id] ? <Progress value={progress[stack.id].progress} /> : null}
              </Card>
            </button>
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

      {choiceStack ? (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="practice-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/40 p-4"
          onClick={() => setChoiceStack(null)}
        >
          <div
            className="w-full max-w-lg rounded-3xl bg-white p-6 shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <h2 id="practice-title" className="text-lg font-semibold">
                  你想怎么练习？
                </h2>
                <p className="mt-1 text-sm text-slate-500">
                  {choiceStack.name}
                  {choices ? ` · ${choices.total_chapters} 章 · 已掌握 ${choices.mastered}` : ""}
                </p>
              </div>
              <button
                type="button"
                aria-label="关闭"
                className="shrink-0 rounded-full p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
                onClick={() => setChoiceStack(null)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="mt-5 space-y-3">
              <button
                type="button"
                disabled={creating !== null}
                className="flex w-full items-start gap-3 rounded-2xl border-2 border-orange-300 bg-orange-50/50 p-4 text-left transition hover:border-orange-400 disabled:cursor-wait disabled:opacity-60"
                onClick={() => void choosePractice("call")}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-orange-100 text-orange-500">
                  {creating === "call" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <PhoneCall className="h-5 w-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-2">
                    <span className="text-base font-semibold text-slate-900">会话式</span>
                    <span className="rounded-full bg-orange-100 px-2 py-0.5 text-[11px] font-medium text-orange-600">
                      推荐
                    </span>
                  </span>
                  <span className="mt-1 block text-sm leading-relaxed text-slate-500">
                    通话练习：说出你这次学了什么，鸭鸭老师现场提问、倾听并追问，像一次真实的面试。
                  </span>
                </span>
                <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-orange-400" />
              </button>

              <button
                type="button"
                disabled={creating !== null}
                className="flex w-full items-start gap-3 rounded-2xl border-2 border-slate-200 bg-white p-4 text-left transition hover:border-orange-200 hover:bg-orange-50/30 disabled:cursor-wait disabled:opacity-60"
                onClick={() => void choosePractice("text")}
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-slate-100 text-slate-500">
                  {creating === "text" ? (
                    <Loader2 className="h-5 w-5 animate-spin" />
                  ) : (
                    <MessageSquareText className="h-5 w-5" />
                  )}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-base font-semibold text-slate-900">文字对话</span>
                  <span className="mt-1 block text-sm leading-relaxed text-slate-500">
                    文字练习：同样是面试式问答，只是改用打字聊天。鸭鸭老师随时追问、点评，方便慢慢组织思路。
                  </span>
                </span>
                <ArrowRight className="mt-2 h-4 w-4 shrink-0 text-slate-300" />
              </button>
            </div>

            {createError ? <p className="mt-3 text-sm text-rose-600">{createError}</p> : null}

            <div className="mt-4 flex items-center justify-between gap-3 text-xs text-slate-400">
              <Link
                to={`/stacks/${choiceStack.id}`}
                className="hover:text-slate-700 hover:underline"
              >
                查看资料与章节
              </Link>
              {choices && choices.total_chapters === 0 ? (
                <span>还没有章节，导入资料后即可出题</span>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
