import { useEffect, useState } from "react";
import { cn } from "../lib/cn";

const FADE_START_MS = 3070;
const FADE_MS = 420;

export function WelcomeScreen() {
  const [phase, setPhase] = useState<"enter" | "leaving" | "done">("enter");

  useEffect(() => {
    let removeTimer = 0;
    const fadeTimer = window.setTimeout(() => {
      setPhase("leaving");
      removeTimer = window.setTimeout(() => setPhase("done"), FADE_MS);
    }, FADE_START_MS);
    return () => {
      window.clearTimeout(fadeTimer);
      window.clearTimeout(removeTimer);
    };
  }, []);

  if (phase === "done") return null;

  return (
    <div
      role="status"
      aria-label="猫猫学习助手，即将进入"
      className={cn("welcome-screen", phase === "leaving" && "is-leaving")}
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
        <span className="welcome-hint">即将进入</span>
      </div>
    </div>
  );
}
