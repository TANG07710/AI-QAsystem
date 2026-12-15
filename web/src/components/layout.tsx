import { Compass, History, Layers, LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import { api, currentUser, logout, type CurrentUser, type Usage } from "../lib/api";
import { cn } from "../lib/cn";

const NAV = [
  { to: "/", label: "学习方向", icon: Compass, end: true },
  { to: "/stacks", label: "技术栈库", icon: Layers, end: false },
  { to: "/records", label: "学习记录", icon: History, end: false },
];

export function Layout() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    void currentUser().then(setUser);
    void api.getUsage().then(setUsage).catch(() => {});
  }, []);

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-56 shrink-0 flex-col border-r border-slate-200 bg-white p-4">
        <div className="mb-6 px-2">
          <p className="text-base font-semibold text-slate-900">鸭鸭学习助手</p>
          <p className="text-xs text-slate-500">AI 技术问答学习</p>
        </div>
        <nav className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-medium transition",
                  isActive ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100",
                )
              }
            >
              <Icon className="h-4 w-4" />
              {label}
            </NavLink>
          ))}
        </nav>
        {usage ? (
          <div className="mt-4 space-y-2 rounded-lg bg-slate-50 p-3 text-xs">
            <p className="font-medium text-slate-700">今日用量</p>
            <div className="space-y-1">
              <div className="flex justify-between text-slate-500">
                <span>出题</span>
                <span>{usage.today.questions} / {usage.today.question_limit}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-slate-700"
                  style={{ width: `${Math.min(100, (usage.today.questions / usage.today.question_limit) * 100)}%` }}
                />
              </div>
              <div className="flex justify-between text-slate-500">
                <span>对话</span>
                <span>{usage.today.messages} / {usage.today.message_limit}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200">
                <div
                  className="h-full rounded-full bg-slate-700"
                  style={{ width: `${Math.min(100, (usage.today.messages / usage.today.message_limit) * 100)}%` }}
                />
              </div>
            </div>
            <p className="text-slate-400">
              本月 {(usage.month.in_tokens + usage.month.out_tokens).toLocaleString()} tokens
            </p>
          </div>
        ) : null}
        <div className="mt-auto rounded-lg bg-slate-50 p-3">
          {user ? (
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700">{user.login}</span>
              <button
                className="text-slate-400 hover:text-rose-600"
                onClick={() => void logout().then(() => window.location.reload())}
                aria-label="退出登录"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <a href="/api/auth/login" className="text-xs font-medium text-slate-700 hover:underline">
              GitHub 登录
            </a>
          )}
        </div>
      </aside>
      <main className="flex-1 overflow-y-auto p-8">
        <Outlet />
      </main>
    </div>
  );
}
