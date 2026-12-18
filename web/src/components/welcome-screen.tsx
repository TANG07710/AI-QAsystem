import { useEffect, useRef, useState } from "react";
import { cn } from "../lib/cn";

const HOLD_MS = 2050;
const FADE_MS = 420;

export function WelcomeScreen() {
  const [phase, setPhase] = useState<"enter" | "leaving" | "done">("enter");
  const dismissRef = useRef<() => void>(() => {});

  useEffect(() => {
    let fadeTimer = 0;
    let removeTimer = 0;
    let dismissed = false;
    const dismiss = () => {
      if (dismissed) return;
      dismissed = true;
      window.clearTimeout(fadeTimer);
      window.removeEventListener("keydown", onKey);
      setPhase("leaving");
      removeTimer = window.setTimeout(() => setPhase("done"), FADE_MS);
    };
    const onKey = () => dismiss();
    dismissRef.current = dismiss;
    fadeTimer = window.setTimeout(dismiss, HOLD_MS);
    window.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
      window.removeEventListener("keydown", onKey);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      role="status"
      aria-label="猫猫学习助手，即将进入，点击或按任意键跳过"
      className={cn("welcome-screen", phase === "leaving" && "is-leaving")}
      onClick={() => dismissRef.current()}
    >
      <div className="welcome-content">
        <div className="welcome-hello-wrap">
          <span className="welcome-hello">Hello</span>
          <i className="welcome-pen" aria-hidden="true" />
          <svg className="welcome-swash" viewBox="0 0 200 18" aria-hidden="true">
            <path d="M4 11 C 56 3, 120 18, 196 6" />
          </svg>
          <img className="welcome-cat" src="/favicon.svg" alt="" aria-hidden="true" />
        </div>
        <p className="welcome-brand">猫猫学习助手</p>
        <p className="welcome-sub">把学过的东西，讲给我听</p>
      </div>
      <div className="welcome-bottom">
        <span className="welcome-track">
          <i />
        </span>
        <span className="welcome-hint">即将进入 · 点击或按键可跳过</span>
      </div>
    </div>
  );
}
