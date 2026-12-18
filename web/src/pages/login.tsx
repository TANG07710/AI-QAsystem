import { LogIn } from "lucide-react";
import { useEffect } from "react";
import { useNavigate } from "react-router-dom";
import { DuckMark } from "../components/layout";
import { currentUser } from "../lib/api";

export function LoginPage() {
  const navigate = useNavigate();

  useEffect(() => {
    void currentUser().then((user) => {
      if (user) navigate("/", { replace: true });
    });
  }, [navigate]);

  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <div className="w-full max-w-sm rounded-3xl border border-white/80 bg-white/85 p-8 text-center shadow-[0_30px_60px_-40px_rgba(64,84,150,0.7)] backdrop-blur-xl">
        <span className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-gradient-to-br from-[#5b8cff] to-[#8b5cf6] shadow-[0_12px_22px_-12px_rgba(91,140,255,0.9)]">
          <DuckMark />
        </span>
        <h1 className="mt-4 text-xl font-semibold text-slate-900">鸭鸭学习助手</h1>
        <p className="mt-1 text-sm text-slate-500">AI 技术问答学习 · 登录后继续</p>
        <a
          href="/api/auth/login"
          className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-slate-900 px-4 py-2.5 text-sm font-medium text-white transition hover:bg-slate-700"
        >
          <LogIn className="h-4 w-4" />
          使用 GitHub 登录
        </a>
        <p className="mt-3 text-xs text-slate-400">仅白名单内的 GitHub 账号可以进入</p>
      </div>
    </div>
  );
}
