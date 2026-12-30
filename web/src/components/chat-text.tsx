import { Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { cn } from "../lib/cn";

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(`[^`\n]+`|\*\*[^*\n]+\*\*|\[[^\]\n]+\]\(https?:\/\/[^\s)]+\))/g;
  let last = 0;
  let match: RegExpExecArray | null;
  let index = 0;
  while ((match = pattern.exec(text)) !== null) {
    if (match.index > last) nodes.push(text.slice(last, match.index));
    const token = match[0];
    if (token.startsWith("`")) {
      nodes.push(
        <code
          key={`${keyPrefix}-${index}`}
          className="rounded-md bg-slate-100 px-1.5 py-0.5 font-mono text-[0.88em] text-slate-800"
        >
          {token.slice(1, -1)}
        </code>,
      );
    } else if (token.startsWith("**")) {
      nodes.push(
        <strong key={`${keyPrefix}-${index}`} className="font-semibold text-slate-900">
          {token.slice(2, -2)}
        </strong>,
      );
    } else {
      const label = token.slice(1, token.indexOf("]("));
      const href = /\((https?:\/\/[^\s)]+)\)$/.exec(token)?.[1] ?? "";
      nodes.push(
        <a
          key={`${keyPrefix}-${index}`}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="text-sky-600 underline underline-offset-2"
        >
          {label}
        </a>,
      );
    }
    last = match.index + token.length;
    index += 1;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function CodeBlock({ lang, code }: { lang: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="overflow-hidden rounded-2xl border border-slate-200 bg-slate-50/90">
      <div className="flex items-center justify-between border-b border-slate-200/80 px-3.5 py-1.5 text-xs text-slate-500">
        <span className="font-medium">{lang || "代码"}</span>
        <button
          type="button"
          aria-label="复制代码"
          title="复制代码"
          className="flex items-center gap-1 rounded-md px-1.5 py-0.5 text-slate-400 transition hover:bg-white hover:text-slate-700"
          onClick={() => {
            void navigator.clipboard?.writeText(code).then(() => {
              setCopied(true);
              window.setTimeout(() => setCopied(false), 1500);
            });
          }}
        >
          {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
          {copied ? "已复制" : "复制"}
        </button>
      </div>
      <pre className="overflow-x-auto px-3.5 py-3 text-[13px] leading-6 text-slate-800">
        <code className="font-mono">{code}</code>
      </pre>
    </div>
  );
}

const LIST_ITEM = /^\s*[-*]\s+/;
const ORDERED_ITEM = /^\s*\d+[.、)]\s+/;
const HEADING = /^(#{1,4})\s+(.*)$/;
const QUOTE = /^>\s?/;

function TextBlocks({ text }: { text: string }) {
  const lines = text.split("\n");
  const blocks: ReactNode[] = [];
  let i = 0;
  let key = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) {
      i += 1;
      continue;
    }
    if (LIST_ITEM.test(line)) {
      const items: string[] = [];
      while (i < lines.length && LIST_ITEM.test(lines[i])) {
        items.push(lines[i].replace(LIST_ITEM, ""));
        i += 1;
      }
      blocks.push(
        <ul key={key++} className="list-disc space-y-1 pl-5 marker:text-slate-400">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ul-${key}-${idx}`)}</li>
          ))}
        </ul>,
      );
      continue;
    }
    if (ORDERED_ITEM.test(line)) {
      const items: string[] = [];
      while (i < lines.length && ORDERED_ITEM.test(lines[i])) {
        items.push(lines[i].replace(ORDERED_ITEM, ""));
        i += 1;
      }
      blocks.push(
        <ol key={key++} className="list-decimal space-y-1 pl-5 marker:text-slate-400">
          {items.map((item, idx) => (
            <li key={idx}>{renderInline(item, `ol-${key}-${idx}`)}</li>
          ))}
        </ol>,
      );
      continue;
    }
    const heading = HEADING.exec(line);
    if (heading) {
      blocks.push(
        <p key={key++} className="text-[1.05em] font-semibold text-slate-900">
          {renderInline(heading[2], `h-${key}`)}
        </p>,
      );
      i += 1;
      continue;
    }
    if (QUOTE.test(line)) {
      const quoted: string[] = [];
      while (i < lines.length && QUOTE.test(lines[i])) {
        quoted.push(lines[i].replace(QUOTE, ""));
        i += 1;
      }
      blocks.push(
        <blockquote
          key={key++}
          className="border-l-2 border-slate-200 pl-3 text-slate-600"
        >
          {quoted.map((row, idx) => (
            <p key={idx}>{renderInline(row, `q-${key}-${idx}`)}</p>
          ))}
        </blockquote>,
      );
      continue;
    }
    const paragraph: string[] = [];
    while (
      i < lines.length &&
      lines[i].trim() &&
      !LIST_ITEM.test(lines[i]) &&
      !ORDERED_ITEM.test(lines[i]) &&
      !HEADING.test(lines[i]) &&
      !QUOTE.test(lines[i])
    ) {
      paragraph.push(lines[i]);
      i += 1;
    }
    blocks.push(
      <p key={key++}>
        {paragraph.map((row, idx) => (
          <span key={idx}>
            {idx > 0 ? <br /> : null}
            {renderInline(row, `p-${key}-${idx}`)}
          </span>
        ))}
      </p>,
    );
  }
  return <>{blocks}</>;
}

export function ChatInline({ text, className }: { text: string; className?: string }) {
  return <span className={className}>{renderInline(text, "inline")}</span>;
}

export function ChatText({ text, className }: { text: string; className?: string }) {
  const segments = text.split(/```([^\n`]*)\n?([\s\S]*?)```/g);
  const content: ReactNode[] = [];
  for (let i = 0; i < segments.length; i += 1) {
    if (i % 3 === 0) {
      const chunk = segments[i];
      if (chunk.trim()) content.push(<TextBlocks key={`text-${i}`} text={chunk.trim()} />);
    } else if (i % 3 === 1) {
      const lang = segments[i].trim();
      const code = (segments[i + 1] ?? "").replace(/\n$/, "");
      content.push(<CodeBlock key={`code-${i}`} lang={lang} code={code} />);
      i += 1;
    }
  }
  return <div className={cn("space-y-2 break-words", className)}>{content}</div>;
}
