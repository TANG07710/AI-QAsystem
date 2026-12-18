import type { CurrentUser } from "../lib/api";
import { cn } from "../lib/cn";

export function UserAvatar({
  user,
  className,
}: {
  user: CurrentUser | null;
  className?: string;
}) {
  const label = (user?.name || user?.login || "我").trim().slice(0, 1).toUpperCase();
  return (
    <span
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full bg-slate-200 text-xs font-semibold text-slate-600 ring-1 ring-slate-200",
        className,
      )}
    >
      {user?.avatar ? (
        <img
          src={`${user.avatar}?v=${user.avatar_version}`}
          alt={label}
          className="h-full w-full object-cover"
        />
      ) : (
        label
      )}
    </span>
  );
}
