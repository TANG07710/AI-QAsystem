import {
  Award,
  BadgeCheck,
  BookOpenCheck,
  CalendarDays,
  Camera,
  CircleHelp,
  ClipboardCheck,
  Flame,
  ImagePlus,
  Loader2,
  Medal,
  MessagesSquare,
  Pencil,
  Sprout,
  Trash2,
  Trophy,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { NavIconTile, UserSolid } from "../components/nav-icons";
import { Button, Card, Input, Progress, Textarea } from "../components/ui";
import { api, type Achievement, type Profile, type ProfileActivity } from "../lib/api";
import { cn } from "../lib/cn";

const LEVEL_CLASSES = [
  "bg-slate-200/70",
  "bg-sky-100",
  "bg-sky-300",
  "bg-sky-500",
  "bg-blue-900",
];

function levelOf(count: number) {
  if (count <= 0) return 0;
  if (count < 5) return 1;
  if (count < 10) return 2;
  if (count < 20) return 3;
  return 4;
}

function isoDate(date: Date) {
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${date.getFullYear()}-${month}-${day}`;
}

interface Cell {
  date: string;
  count: number;
  future: boolean;
}

function buildCalendar(activity: ProfileActivity[]): Cell[][] {
  const counts = new Map(activity.map((item) => [item.date, item.count]));
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const todayIso = isoDate(today);
  const start = new Date(today);
  start.setDate(start.getDate() - 364);
  start.setDate(start.getDate() - ((start.getDay() + 6) % 7));

  const weeks: Cell[][] = [];
  const cursor = new Date(start);
  while (cursor <= today) {
    const week: Cell[] = [];
    for (let index = 0; index < 7; index += 1) {
      const date = isoDate(cursor);
      week.push({ date, count: counts.get(date) ?? 0, future: date > todayIso });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push(week);
  }
  return weeks;
}

function monthLabel(week: Cell[], index: number) {
  if (index === 0) return `${Number(week[0].date.slice(5, 7))}月`;
  const first = week.find((cell) => cell.date.slice(8) === "01");
  return first ? `${Number(first.date.slice(5, 7))}月` : "";
}

function formatJoined(value: string) {
  return new Date(value).toLocaleDateString("zh-CN", {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

const ACHIEVEMENT_ICONS: Record<string, LucideIcon> = {
  first_answer: Sprout,
  answers_10: MessagesSquare,
  answers_50: Trophy,
  first_chapter: BookOpenCheck,
  complete_stack: Award,
  first_evaluation: ClipboardCheck,
  solid_mastery: Medal,
  streak_3: Flame,
};

function AchievementTile({ achievement }: { achievement: Achievement }) {
  const Icon = ACHIEVEMENT_ICONS[achievement.key] ?? Award;
  const showProgress = achievement.target > 1 && !achievement.unlocked;
  return (
    <div
      className={cn(
        "flex flex-col items-center rounded-xl border px-3 py-4 text-center",
        achievement.unlocked
          ? "border-amber-100 bg-amber-50/40"
          : "border-slate-100 bg-slate-50/60",
      )}
    >
      <span
        className={cn(
          "flex h-12 w-12 items-center justify-center rounded-full border",
          achievement.unlocked
            ? "border-amber-200/80 bg-gradient-to-br from-amber-50 to-amber-100 text-amber-500 shadow-[0_10px_18px_-12px_rgba(217,119,6,0.7)]"
            : "border-slate-200 bg-white text-slate-300",
        )}
      >
        <Icon className="h-6 w-6" />
      </span>
      <p
        className={cn(
          "mt-2.5 text-sm font-semibold",
          achievement.unlocked ? "text-slate-900" : "text-slate-500",
        )}
      >
        {achievement.name}
      </p>
      <p className="mt-0.5 text-xs text-slate-500">{achievement.requirement}</p>
      {achievement.unlocked ? (
        <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-amber-100/70 px-2 py-0.5 text-[11px] font-medium text-amber-700">
          <BadgeCheck className="h-3 w-3" />
          已获得
        </span>
      ) : showProgress ? (
        <div className="mt-2 w-full max-w-28 space-y-1">
          <Progress value={achievement.progress / achievement.target} />
          <p className="text-[11px] tabular-nums text-slate-400">
            {achievement.progress} / {achievement.target}
          </p>
        </div>
      ) : (
        <span className="mt-2 inline-flex items-center rounded-full bg-slate-100 px-2 py-0.5 text-[11px] text-slate-400">
          未获得
        </span>
      )}
    </div>
  );
}

export function ProfilePage() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [editingName, setEditingName] = useState(false);
  const [nameDraft, setNameDraft] = useState("");
  const [savingName, setSavingName] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState("");
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);
  const [uploadingCover, setUploadingCover] = useState(false);
  const [removingCover, setRemovingCover] = useState(false);
  const coverRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    void api
      .getProfile()
      .then((next) => {
        setProfile(next);
        setDraft(next.bio);
      })
      .catch((exc) => setError(exc instanceof Error ? exc.message : "加载失败"));
  }, []);

  const weeks = useMemo(
    () => buildCalendar(profile?.activity ?? []),
    [profile?.activity],
  );

  function notifySidebar() {
    window.dispatchEvent(new Event("yaya:profile"));
  }

  async function handleFile(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setError(null);
    try {
      const result = await api.uploadAvatar(file);
      setProfile((prev) => (prev ? { ...prev, ...result } : prev));
      notifySidebar();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "头像上传失败");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  async function handleCoverFile(file: File | undefined) {
    if (!file) return;
    setUploadingCover(true);
    setError(null);
    try {
      const result = await api.uploadCover(file);
      setProfile((prev) => (prev ? { ...prev, ...result } : prev));
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "封面上传失败");
    } finally {
      setUploadingCover(false);
      if (coverRef.current) coverRef.current.value = "";
    }
  }

  async function removeCover() {
    setRemovingCover(true);
    setError(null);
    try {
      const result = await api.removeCover();
      setProfile((prev) => (prev ? { ...prev, ...result } : prev));
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "移除封面失败");
    } finally {
      setRemovingCover(false);
    }
  }

  async function saveName() {
    setSavingName(true);
    setError(null);
    try {
      const next = await api.updateProfile({ name: nameDraft.trim() });
      setProfile(next);
      setNameDraft(next.name);
      setEditingName(false);
      notifySidebar();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "保存失败");
    } finally {
      setSavingName(false);
    }
  }

  async function saveBio() {
    setSaving(true);
    setError(null);
    try {
      const next = await api.updateProfile({ bio: draft });
      setProfile(next);
      setDraft(next.bio);
      setEditing(false);
      notifySidebar();
    } catch (exc) {
      setError(exc instanceof Error ? exc.message : "保存失败");
    } finally {
      setSaving(false);
    }
  }

  if (!profile) {
    return (
      <div className="mx-auto max-w-5xl">
        {error ? (
          <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>
        ) : (
          <p className="text-sm text-slate-500">加载中…</p>
        )}
      </div>
    );
  }

  const stats = [
    { icon: Flame, label: "连续学习", value: profile.stats.streak_days, unit: "天", tone: "text-amber-500" },
    { icon: CalendarDays, label: "过去一年学习", value: profile.stats.active_days, unit: "天", tone: "text-sky-600" },
    { icon: ClipboardCheck, label: "累计答题", value: profile.stats.answers, unit: "道", tone: "text-sky-600" },
    { icon: CircleHelp, label: "累计出题", value: profile.stats.questions, unit: "道", tone: "text-sky-600" },
  ];

  const avatarBlock = (
    <div className="relative shrink-0">
      {profile.avatar ? (
        <img
          src={`${profile.avatar}?v=${profile.avatar_version}`}
          alt=""
          className="h-28 w-28 rounded-full border-[3px] border-white object-cover shadow-[0_18px_32px_-18px_rgba(30,58,138,0.7)]"
        />
      ) : (
        <span className="flex h-28 w-28 items-center justify-center rounded-full border-[3px] border-white bg-gradient-to-br from-sky-400 to-indigo-600 text-4xl font-semibold uppercase text-white shadow-[0_18px_32px_-18px_rgba(30,58,138,0.7)]">
          {(profile.name || profile.login).slice(0, 1)}
        </span>
      )}
      {uploading ? (
        <span className="absolute inset-0 flex items-center justify-center rounded-full bg-slate-900/40 text-white">
          <Loader2 className="h-5 w-5 animate-spin" />
        </span>
      ) : null}
      <button
        className="absolute right-0 -bottom-1 flex h-8 w-8 items-center justify-center rounded-full border border-white bg-white text-slate-600 shadow-[0_8px_16px_-8px_rgba(30,58,138,0.6)] transition hover:text-slate-900"
        onClick={() => fileRef.current?.click()}
        aria-label="更换头像"
        disabled={uploading}
      >
        <Camera className="h-4 w-4" />
      </button>
      <input
        ref={fileRef}
        type="file"
        accept=".png,.jpg,.jpeg,.webp"
        className="hidden"
        onChange={(event) => void handleFile(event.target.files?.[0])}
      />
    </div>
  );

  const nameBlock = (
    <div className="min-w-0">
      {editingName ? (
        <div className="w-56 max-w-full space-y-2">
          <Input
            autoFocus
            maxLength={32}
            placeholder="昵称"
            value={nameDraft}
            onChange={(event) => setNameDraft(event.target.value)}
            className="h-9 text-[15px]"
          />
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400">{nameDraft.length} / 32</span>
            <div className="flex gap-2">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setNameDraft(profile.name);
                  setEditingName(false);
                }}
              >
                取消
              </Button>
              <Button size="sm" onClick={() => void saveName()} disabled={savingName}>
                {savingName ? "保存中…" : "保存"}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-1.5">
          <h2 className="truncate text-lg font-semibold text-slate-900">
            {profile.name || profile.login}
          </h2>
          <button
            className="rounded-full p-1 text-slate-300 transition hover:bg-white hover:text-slate-600"
            onClick={() => {
              setNameDraft(profile.name);
              setEditingName(true);
            }}
            aria-label="修改昵称"
            title="修改昵称"
          >
            <Pencil className="h-3.5 w-3.5" />
          </button>
        </div>
      )}
      <p className="mt-0.5 text-sm text-slate-500">@{profile.login}</p>
      <p className="mt-0.5 text-sm text-slate-500">
        {formatJoined(profile.joined_at)} 加入
      </p>
    </div>
  );

  const statsBlock = (
    <div className="grid flex-1 grid-cols-2 gap-3 lg:grid-cols-4">
      {stats.map(({ icon: Icon, label, value, unit, tone }) => (
        <div
          key={label}
          className="rounded-xl border border-white bg-white/70 px-3 py-2.5"
        >
          <div className="flex items-center gap-1.5">
            <Icon className={cn("h-3.5 w-3.5", tone)} />
            <span className="text-[11px] text-slate-500">{label}</span>
          </div>
          <p className="mt-1 text-xl leading-none font-semibold tabular-nums text-slate-900">
            {value.toLocaleString()}
            <span className="ml-0.5 text-xs font-normal text-slate-400">{unit}</span>
          </p>
        </div>
      ))}
    </div>
  );

  const busyCover = uploadingCover || removingCover;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <header className="flex items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <NavIconTile icon={UserSolid} tone="#f59e0b" />
          <h1 className="text-xl font-semibold">个人主页</h1>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => coverRef.current?.click()}
          disabled={busyCover}
        >
          {uploadingCover ? (
            <Loader2 className="h-4 w-4 animate-spin" />
          ) : (
            <ImagePlus className="h-4 w-4" />
          )}
          {profile.cover ? "更换封面" : "设置封面"}
        </Button>
        <input
          ref={coverRef}
          type="file"
          accept=".png,.jpg,.jpeg,.webp"
          className="hidden"
          onChange={(event) => void handleCoverFile(event.target.files?.[0])}
        />
      </header>

      {error ? (
        <p className="rounded-xl bg-rose-50 px-3 py-2 text-sm text-rose-600">{error}</p>
      ) : null}

      <Card className="overflow-hidden p-0">
        {profile.cover ? (
          <div className="relative h-36 w-full sm:h-44">
            <img
              src={`${profile.cover}?v=${profile.cover_version}`}
              alt=""
              className="h-full w-full object-cover"
            />
            <div className="absolute right-4 bottom-3 flex items-center gap-2">
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-600 shadow-[0_8px_16px_-8px_rgba(30,58,138,0.6)] transition hover:bg-white hover:text-slate-900 disabled:opacity-60"
                onClick={() => coverRef.current?.click()}
                aria-label="更换封面"
                title="更换封面"
                disabled={busyCover}
              >
                {uploadingCover ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Camera className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-full bg-white/95 text-slate-500 shadow-[0_8px_16px_-8px_rgba(30,58,138,0.6)] transition hover:bg-white hover:text-rose-600 disabled:opacity-60"
                onClick={() => void removeCover()}
                aria-label="移除封面"
                title="移除封面"
                disabled={busyCover}
              >
                {removingCover ? (
                  <Loader2 className="h-4 w-4 animate-spin" />
                ) : (
                  <Trash2 className="h-4 w-4" />
                )}
              </button>
            </div>
          </div>
        ) : null}

        <div className={profile.cover ? "px-6 pb-6" : "p-6"}>
          {profile.cover ? (
            <>
              <div className="relative -mt-16 w-fit">{avatarBlock}</div>
              <div className="mt-2 flex flex-col gap-6 md:flex-row md:items-center">
                {nameBlock}
                {statsBlock}
              </div>
            </>
          ) : (
            <div className="flex flex-col gap-6 md:flex-row md:items-center">
              <div className="flex items-center gap-5">
                {avatarBlock}
                {nameBlock}
              </div>
              {statsBlock}
            </div>
          )}

          <div className="mt-6 border-t border-slate-100 pt-5">
          {editing ? (
            <div className="space-y-2">
              <Textarea
                autoFocus
                rows={2}
                maxLength={160}
                value={draft}
                onChange={(event) => setDraft(event.target.value)}
                placeholder="写一句学习标语，介绍一下自己"
              />
              <div className="flex items-center justify-between">
                <span className="text-xs text-slate-400">{draft.length} / 160</span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDraft(profile.bio);
                      setEditing(false);
                    }}
                  >
                    取消
                  </Button>
                  <Button size="sm" onClick={() => void saveBio()} disabled={saving}>
                    {saving ? "保存中…" : "保存"}
                  </Button>
                </div>
              </div>
            </div>
          ) : (
            <button
              className="group flex w-full items-start gap-2 rounded-xl px-1 py-1 text-left transition hover:bg-white/70"
              onClick={() => {
                setDraft(profile.bio);
                setEditing(true);
              }}
            >
              <Pencil className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 transition group-hover:text-slate-600" />
              <span
                className={cn(
                  "text-sm whitespace-pre-wrap",
                  profile.bio ? "text-slate-700" : "text-slate-400",
                )}
              >
                {profile.bio || "写一句学习标语，介绍一下自己"}
              </span>
            </button>
          )}
          </div>
        </div>
      </Card>

      <Card>
        <div className="flex items-end justify-between gap-4">
          <div className="flex items-center gap-2">
            <h2 className="text-base font-semibold">成就奖牌</h2>
            <span className="text-xs text-slate-400">
              已获得 {profile.achievements.filter((item) => item.unlocked).length} /{" "}
              {profile.achievements.length}
            </span>
          </div>
        </div>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {profile.achievements.map((achievement) => (
            <AchievementTile key={achievement.key} achievement={achievement} />
          ))}
        </div>
      </Card>

      <Card>
        <div className="flex items-end justify-between gap-4">
          <div>
            <h2 className="text-base font-semibold">学习日历</h2>
            <p className="mt-0.5 text-sm text-slate-500">
              过去一年学习 {profile.stats.active_days} 天，累计 {profile.stats.contributions.toLocaleString()} 次贡献
            </p>
          </div>
        </div>

        <div className="mt-5 flex gap-2 overflow-x-auto pb-1">
          <div className="grid shrink-0 grid-rows-7 gap-[3px] pt-[15px] text-[9px] leading-[11px] text-slate-400">
            {["一", "", "三", "", "五", "", ""].map((label, index) => (
              <span key={index} className="h-[11px] w-3 text-right">
                {label}
              </span>
            ))}
          </div>
          <div>
            <div className="flex gap-[3px] text-[10px] leading-[11px] text-slate-400">
              {weeks.map((week, index) => {
                const label = monthLabel(week, index);
                return (
                  <span key={week[0].date} className="relative h-[11px] w-[11px] shrink-0">
                    {label ? <span className="absolute top-0 left-0 whitespace-nowrap">{label}</span> : null}
                  </span>
                );
              })}
            </div>
            <div className="mt-1 grid grid-flow-col grid-rows-7 gap-[3px]">
              {weeks.map((week) =>
                week.map((cell) => (
                  <span
                    key={cell.date}
                    title={
                      cell.future
                        ? undefined
                        : `${cell.date} · ${cell.count > 0 ? `${cell.count} 次学习` : "未学习"}`
                    }
                    className={cn(
                      "h-[11px] w-[11px] rounded-[3px]",
                      cell.future ? "opacity-0" : LEVEL_CLASSES[levelOf(cell.count)],
                    )}
                  />
                )),
              )}
            </div>
          </div>
        </div>

        <div className="mt-4 flex items-center justify-end gap-1.5 text-[11px] text-slate-400">
          <span>更少</span>
          {LEVEL_CLASSES.map((level) => (
            <span key={level} className={cn("h-[11px] w-[11px] rounded-[3px]", level)} />
          ))}
          <span>更多</span>
        </div>
      </Card>
    </div>
  );
}
