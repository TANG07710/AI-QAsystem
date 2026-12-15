import { Link } from "react-router-dom";
import type { Evaluation } from "../lib/api";
import { Card } from "./ui";

export function EvaluationCard({
  evaluation,
  chapterTitles = {},
}: {
  evaluation: Evaluation;
  chapterTitles?: Record<number, string>;
}) {
  return (
    <Card className="space-y-4">
      <div className="flex items-baseline gap-3">
        <h2 className="text-base font-semibold">
          {evaluation.scope === "chapter" ? "章节评估" : "学习评估"}
        </h2>
        <span className="text-3xl font-semibold">{evaluation.total}</span>
        <span className="text-sm text-slate-500">分</span>
      </div>
      <div className="grid grid-cols-2 gap-3">
        {evaluation.dimensions.map((dimension) => (
          <div key={dimension.key} className="rounded-lg bg-slate-50 p-3">
            <p className="text-xs text-slate-500">
              {dimension.name}（{dimension.weight}%）
            </p>
            <p className="text-lg font-semibold">{dimension.score}</p>
            <p className="text-xs text-slate-500">{dimension.note}</p>
          </div>
        ))}
      </div>
      {evaluation.advice.weak_points ? (
        <p className="text-sm text-slate-700">薄弱点：{evaluation.advice.weak_points}</p>
      ) : null}
      {evaluation.advice.next_steps?.length ? (
        <div className="space-y-1">
          <p className="text-xs text-slate-500">下一步</p>
          {evaluation.advice.next_steps.map((step, index) => (
            <Link
              key={index}
              to={`/stacks/${evaluation.tech_stack_id}#chapter-${step.chapter_id}`}
              className="block rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-800 hover:bg-sky-100"
            >
              {chapterTitles[step.chapter_id] ?? `章节 ${step.chapter_id}`}：{step.reason}
            </Link>
          ))}
        </div>
      ) : null}
      {evaluation.advice.review ? (
        <p className="text-sm text-slate-600">复习建议：{evaluation.advice.review}</p>
      ) : null}
      <details className="text-sm">
        <summary className="cursor-pointer text-slate-500">
          评分依据（{evaluation.evidence.length} 题）
        </summary>
        <div className="mt-2 space-y-2">
          {evaluation.evidence.map((item) => (
            <div key={item.question_id} className="rounded-lg bg-slate-50 p-3">
              <p className="font-medium">{item.stem}</p>
              <p className="text-xs text-slate-500">你的作答：{item.answer}</p>
              <p className="text-xs text-slate-500">点评：{item.comment}</p>
            </div>
          ))}
        </div>
      </details>
    </Card>
  );
}
