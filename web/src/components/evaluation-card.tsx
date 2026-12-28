import { AlertTriangle, ArrowRight, Lightbulb } from "lucide-react";
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import type { Evaluation } from "../lib/api";
import { Badge, Card, Progress } from "./ui";

function verdictTone(verdict: string): "success" | "warning" | "danger" {
  if (verdict === "基本正确") return "success";
  if (verdict === "部分正确") return "warning";
  return "danger";
}

export function EvaluationCard({
  evaluation,
  chapterTitles = {},
  meta,
  hideTitle = false,
  flat = false,
}: {
  evaluation: Evaluation;
  chapterTitles?: Record<number, string>;
  meta?: ReactNode;
  hideTitle?: boolean;
  flat?: boolean;
}) {
  const content = (
    <>
      {meta}
      {!hideTitle ? (
        <div className="flex items-baseline gap-3">
          <h2 className="text-base font-semibold">
            {evaluation.title || (evaluation.scope === "chapter" ? "章节评估" : "学习评估")}
          </h2>
          <span className="text-2xl font-semibold text-sky-700">{evaluation.label}</span>
        </div>
      ) : null}

      {evaluation.dimensions.length > 0 ? (
        <div className="grid gap-3 sm:grid-cols-2">
          {evaluation.dimensions.map((item) => (
            <div key={item.key} className="rounded-xl bg-slate-50/80 p-3">
              <span className="text-xs font-medium text-slate-600">{item.name}</span>
              <div className="mt-2">
                <Progress value={item.score / 100} />
              </div>
              {item.note ? (
                <p className="mt-1.5 text-[11px] text-slate-500">{item.note}</p>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {evaluation.advice.weak_points ? (
        <div className="flex gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-rose-50 text-rose-500 ring-1 ring-rose-100">
            <AlertTriangle className="h-3.5 w-3.5" />
          </span>
          <p className="text-sm leading-relaxed text-slate-600">
            <span className="font-medium text-slate-800">薄弱点：</span>
            {evaluation.advice.weak_points}
          </p>
        </div>
      ) : null}

      {evaluation.advice.next_steps?.length ? (
        <div className="space-y-1.5">
          <p className="text-xs font-medium text-slate-500">下一步</p>
          {evaluation.advice.next_steps.map((step, index) => (
            <Link
              key={index}
              to={`/stacks/${evaluation.tech_stack_id}#chapter-${step.chapter_id}`}
              className="flex items-center gap-2 rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800 transition hover:bg-sky-100"
            >
              <span className="min-w-0 flex-1">
                {chapterTitles[step.chapter_id] ?? `章节 ${step.chapter_id}`}：{step.reason}
              </span>
              <ArrowRight className="h-4 w-4 shrink-0" />
            </Link>
          ))}
        </div>
      ) : null}

      {evaluation.advice.review ? (
        <div className="flex gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 ring-1 ring-emerald-100">
            <Lightbulb className="h-3.5 w-3.5" />
          </span>
          <p className="text-sm leading-relaxed text-slate-600">
            <span className="font-medium text-slate-800">复习建议：</span>
            {evaluation.advice.review}
          </p>
        </div>
      ) : null}

      {evaluation.evidence.length > 0 ? (
        <details className="text-sm">
          <summary className="cursor-pointer text-slate-500">
            作答回顾（{evaluation.evidence.length} 题）
          </summary>
          <div className="mt-2 space-y-2">
            {evaluation.evidence.map((item) => (
              <div key={item.question_id} className="rounded-lg bg-slate-50 p-3">
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-medium text-slate-800">{item.stem}</p>
                  <Badge tone={verdictTone(item.verdict)}>{item.verdict}</Badge>
                </div>
                <p className="mt-1.5 text-xs text-slate-500">你的作答：{item.answer}</p>
                <p className="mt-1 text-xs text-slate-500">点评：{item.comment}</p>
              </div>
            ))}
          </div>
        </details>
      ) : null}
    </>
  );

  if (flat) return <div className="space-y-4">{content}</div>;
  return <Card className="space-y-4">{content}</Card>;
}
