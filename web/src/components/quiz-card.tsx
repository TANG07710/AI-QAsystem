import { Check, Loader2, X } from "lucide-react";
import { useState } from "react";
import { ChatInline, ChatText } from "./chat-text";

const QUIZ_MARKER = "【小测】";
const QUIZ_TAG = /^\s*\[(选择题|单选题|判断题)\]\s*/;
const OPTION_MARKER = /(?:^|\s)([A-D])[.、．:：)]\s*/g;

export type ParsedQuiz =
  | { kind: "choice"; stem: string; options: { key: string; text: string }[] }
  | { kind: "judge"; stem: string };

export function splitQuiz(content: string): { body: string; quiz: ParsedQuiz | null } {
  const index = content.indexOf(QUIZ_MARKER);
  if (index < 0) return { body: content, quiz: null };
  const body = content.slice(0, index).replace(/\s+$/, "");
  let rest = content.slice(index + QUIZ_MARKER.length).replace(/^[\s：:]+/, "");
  const tag = QUIZ_TAG.exec(rest);
  if (!tag) return { body: content, quiz: null };
  const type = tag[1];
  rest = rest.slice(tag[0].length).trim();
  if (!rest) return { body: content, quiz: null };
  if (type === "判断题") {
    const stem = rest.replace(/\s+/g, " ").trim();
    return stem ? { body, quiz: { kind: "judge", stem } } : { body: content, quiz: null };
  }
  const matches: { key: string; start: number; textStart: number }[] = [];
  OPTION_MARKER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = OPTION_MARKER.exec(rest)) !== null) {
    matches.push({ key: match[1], start: match.index, textStart: match.index + match[0].length });
  }
  if (matches.length < 2 || matches[0].key !== "A") return { body: content, quiz: null };
  const stem = rest.slice(0, matches[0].start).trim();
  const options = matches.map((item, idx) => ({
    key: item.key,
    text: rest
      .slice(item.textStart, idx + 1 < matches.length ? matches[idx + 1].start : rest.length)
      .replace(/\s+/g, " ")
      .trim(),
  }));
  if (!stem || options.some((option) => !option.text)) return { body: content, quiz: null };
  return { body, quiz: { kind: "choice", stem, options } };
}

export function QuizCard({
  quiz,
  interactive,
  busy,
  onAnswer,
}: {
  quiz: ParsedQuiz;
  interactive: boolean;
  busy: boolean;
  onAnswer: (text: string) => void;
}) {
  const [detailOpen, setDetailOpen] = useState(false);
  const [detail, setDetail] = useState("");
  const disabled = !interactive || busy;

  const optionClass =
    "flex w-full items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-left text-sm text-slate-700 transition enabled:hover:border-sky-200 enabled:hover:bg-sky-50/60 disabled:cursor-default disabled:opacity-70";

  return (
    <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-3.5">
      <span className="inline-flex items-center rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700 ring-1 ring-sky-100">
        {quiz.kind === "choice" ? "选择题" : "判断题"}
      </span>
      <ChatText text={quiz.stem} className="mt-2 text-sm leading-6 text-slate-800" />

      {quiz.kind === "choice" ? (
        <div className="mt-3 space-y-1.5">
          {quiz.options.map((option) => (
            <button
              key={option.key}
              type="button"
              disabled={disabled}
              onClick={() => onAnswer(`我选 ${option.key}`)}
              className={optionClass}
            >
              <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-500">
                {option.key}
              </span>
              <ChatInline text={option.text} className="min-w-0 flex-1" />
            </button>
          ))}
        </div>
      ) : detailOpen && interactive ? (
        <div className="mt-3 space-y-2">
          <textarea
            autoFocus
            rows={2}
            value={detail}
            disabled={busy}
            placeholder="请指出错在哪里…"
            aria-label="指出错误"
            onChange={(event) => setDetail(event.target.value)}
            className="w-full resize-none rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm leading-6 text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-200 focus:ring-2 focus:ring-sky-100 disabled:opacity-70"
          />
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={disabled || !detail.trim()}
              onClick={() => onAnswer(`我认为错误，错在：${detail.trim()}`)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-slate-900 px-3 text-xs font-medium text-white transition hover:bg-slate-700 disabled:bg-slate-200 disabled:text-slate-400"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
              提交
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setDetailOpen(false);
                setDetail("");
              }}
              className="h-8 rounded-lg px-2.5 text-xs text-slate-400 transition hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50"
            >
              取消
            </button>
          </div>
        </div>
      ) : (
        <div className="mt-3 flex gap-2">
          <button
            type="button"
            disabled={disabled}
            onClick={() => onAnswer("我认为正确")}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 transition enabled:hover:border-emerald-200 enabled:hover:bg-emerald-50 enabled:hover:text-emerald-700 disabled:cursor-default disabled:opacity-70"
          >
            <Check className="h-4 w-4 text-emerald-500" />
            正确
          </button>
          <button
            type="button"
            disabled={disabled}
            onClick={() => setDetailOpen(true)}
            className="inline-flex h-9 flex-1 items-center justify-center gap-1.5 rounded-xl border border-slate-200 bg-white text-sm text-slate-700 transition enabled:hover:border-rose-200 enabled:hover:bg-rose-50 enabled:hover:text-rose-700 disabled:cursor-default disabled:opacity-70"
          >
            <X className="h-4 w-4 text-rose-500" />
            错误
          </button>
        </div>
      )}
    </div>
  );
}
