import { LogOut } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet } from "react-router-dom";
import { api, currentUser, logout, type CurrentUser, type Usage } from "../lib/api";
import { cn } from "../lib/cn";
import { CompassSolid, HistorySolid, LayersSolid, UserSolid } from "./nav-icons";

const NAV = [
  { to: "/", label: "学习方向", icon: CompassSolid, end: true, tone: "#4f7cff" },
  { to: "/stacks", label: "技术栈库", icon: LayersSolid, end: false, tone: "#7c5cf5" },
  { to: "/records", label: "学习记录", icon: HistorySolid, end: false, tone: "#0d9488" },
  { to: "/profile", label: "个人主页", icon: UserSolid, end: false, tone: "#f59e0b" },
];

export function DuckMark() {
  return (
    <svg viewBox="0 0 24 24" className="h-[30px] w-[30px]" aria-hidden="true">
      <defs>
        <linearGradient id="yaya-duck-body" x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffdf85" />
          <stop offset="1" stopColor="#ffbf4d" />
        </linearGradient>
        <linearGradient id="yaya-duck-beak" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#ff9f43" />
          <stop offset="1" stopColor="#f97316" />
        </linearGradient>
      </defs>
      <circle cx="10.6" cy="11.6" r="7.1" fill="url(#yaya-duck-body)" />
      <path
        d="M16.6 10.85c2.1-.42 4.5-.44 5.6.06.97.44 1.02 1.62.15 2.18-1.2.77-3.5 1.3-5.6 1.24-.66-.02-1.15-.57-1.15-1.23v-1c0-.6.4-1.1.99-1.25z"
        fill="url(#yaya-duck-beak)"
      />
      <ellipse cx="8.2" cy="7.3" rx="2.6" ry="1.5" fill="#ffffff" opacity="0.5" transform="rotate(-24 8.2 7.3)" />
      <circle cx="13.4" cy="9.3" r="1.25" fill="#26314a" />
      <circle cx="13.8" cy="8.85" r="0.42" fill="#ffffff" />
      <path
        d="M17.2 13.15c1.5-.05 3.1-.25 4.4-.62"
        stroke="#e26a12"
        strokeWidth="0.8"
        strokeLinecap="round"
        opacity="0.45"
        fill="none"
      />
    </svg>
  );
}

export function Layout() {
  const [user, setUser] = useState<CurrentUser | null>(null);
  const [usage, setUsage] = useState<Usage | null>(null);

  useEffect(() => {
    void currentUser().then(setUser);
    void api.getUsage().then(setUsage).catch(() => {});
    const refresh = () => {
      void currentUser().then(setUser);
    };
    window.addEventListener("yaya:profile", refresh);
    return () => window.removeEventListener("yaya:profile", refresh);
  }, []);

  return (
    <div className="flex min-h-screen">
      <aside className="flex w-64 shrink-0 flex-col border-r border-white/70 bg-white/65 p-5 backdrop-blur-xl">
        <div className="mb-6 flex items-center gap-2.5 px-1">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-gradient-to-br from-[#5b8cff] to-[#8b5cf6] shadow-[0_12px_22px_-12px_rgba(91,140,255,0.9)]">
            <DuckMark />
          </span>
          <div className="min-w-0">
            <p className="truncate text-[15px] font-semibold text-slate-900">鸭鸭学习助手</p>
            <p className="text-xs text-slate-500">AI 技术问答学习</p>
          </div>
        </div>
        <nav className="space-y-1.5">
          {NAV.map(({ to, label, icon: Icon, end, tone }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  "flex items-center gap-2.5 rounded-xl px-3.5 py-2.5 text-[15px] font-medium transition",
                  isActive
                    ? "bg-gradient-to-br from-slate-900 to-blue-900 text-white shadow-[0_12px_22px_-14px_rgba(30,58,138,0.9)]"
                    : "text-slate-600 hover:bg-white/80 hover:text-slate-900",
                )
              }
            >
              {({ isActive }) => (
                <>
                  <Icon
                    className="h-5 w-5 shrink-0 transition-colors"
                    style={{ color: isActive ? "#ffffff" : tone }}
                  />
                  {label}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        {usage ? (
          <div className="mt-5 rounded-xl border border-white bg-white/80 p-3.5 shadow-[0_16px_30px_-26px_rgba(64,84,150,0.6)]">
            <p className="text-[13px] font-medium text-slate-700">本周</p>
            <div className="mt-3 grid grid-cols-3 text-center">
              <div>
                <p className="text-lg font-semibold leading-none tabular-nums text-slate-900">
                  {usage.week.streak_days}
                  <span className="ml-0.5 text-[11px] font-normal text-slate-400">天</span>
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500">连续学习</p>
              </div>
              <div className="border-l border-slate-100">
                <p className="text-lg font-semibold leading-none tabular-nums text-slate-900">
                  {usage.week.answers}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500">答题</p>
              </div>
              <div className="border-l border-slate-100">
                <p className="text-lg font-semibold leading-none tabular-nums text-slate-900">
                  {usage.week.questions}
                </p>
                <p className="mt-1.5 text-[11px] text-slate-500">出题</p>
              </div>
            </div>
          </div>
        ) : null}
        {usage ? (
          <div className="mt-3 space-y-2.5 rounded-xl border border-white bg-white/80 p-3.5 text-[13px] shadow-[0_16px_30px_-26px_rgba(64,84,150,0.6)]">
            <p className="font-medium text-slate-700">今日用量</p>
            <div className="space-y-1">
              <div className="flex justify-between text-slate-500">
                <span>出题</span>
                <span>{usage.today.questions} / {usage.today.question_limit}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-600"
                  style={{ width: `${Math.min(100, (usage.today.questions / usage.today.question_limit) * 100)}%` }}
                />
              </div>
              <div className="flex justify-between text-slate-500">
                <span>对话</span>
                <span>{usage.today.messages} / {usage.today.message_limit}</span>
              </div>
              <div className="h-1.5 overflow-hidden rounded-full bg-slate-200/80">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-sky-400 to-indigo-600"
                  style={{ width: `${Math.min(100, (usage.today.messages / usage.today.message_limit) * 100)}%` }}
                />
              </div>
            </div>
            <p className="text-slate-400">
              本月 {(usage.month.in_tokens + usage.month.out_tokens).toLocaleString()} tokens
            </p>
          </div>
        ) : null}
        <div className="mt-auto rounded-xl border border-white bg-white/80 p-3">
          {user ? (
            <div className="flex items-center gap-1">
              <Link
                to="/profile"
                className="flex min-w-0 flex-1 items-center gap-2 rounded-lg px-1 py-1 transition hover:bg-white"
              >
                {user.avatar ? (
                  <img
                    src={`${user.avatar}?v=${user.avatar_version}`}
                    alt=""
                    className="h-9 w-9 shrink-0 rounded-full border border-white object-cover shadow-[0_4px_10px_-6px_rgba(30,58,138,0.6)]"
                  />
                ) : (
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-sky-400 to-indigo-600 text-[13px] font-semibold uppercase text-white">
                    {(user.name || user.login).slice(0, 1)}
                  </span>
                )}
                <span className="truncate text-[13px] font-medium text-slate-700">
                  {user.name || user.login}
                </span>
              </Link>
              <button
                className="rounded-lg p-1.5 text-slate-400 transition hover:bg-white hover:text-rose-600"
                onClick={() => void logout().then(() => window.location.assign("/login"))}
                aria-label="退出登录"
              >
                <LogOut className="h-[18px] w-[18px]" />
              </button>
            </div>
          ) : (
            <a href="/login" className="text-[13px] font-medium text-slate-700 hover:underline">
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
