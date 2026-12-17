const JOB_COLORS: Record<string, string> = {
  backend: "#5b7cfa",
  client: "#8b5cf6",
  qa: "#14b8a6",
  sre: "#f59e0b",
  cloud: "#0ea5e9",
  ai: "#d946ef",
  infra: "#64748b",
  data: "#16a34a",
  frontend: "#fb7185",
  security: "#ef4444",
  algorithm: "#6366f1",
  game: "#f97316",
};

const NAME_KEYS: Record<string, string> = {
  后端开发: "backend",
  客户端开发: "client",
  测试开发: "qa",
  "运维 / SRE": "sre",
  云原生开发: "cloud",
  "AI 应用开发": "ai",
  "Infra / 基础架构": "infra",
  数据工程: "data",
  前端开发: "frontend",
  安全: "security",
  算法: "algorithm",
  游戏开发: "game",
};

const FALLBACKS = ["#5b7cfa", "#8b5cf6", "#14b8a6", "#f59e0b", "#0ea5e9", "#d946ef"];

export function jobColor(name: string, icon?: string | null): string {
  const fromIcon = icon?.match(/\/icons\/jobs\/([a-z]+)\.svg$/)?.[1];
  if (fromIcon && JOB_COLORS[fromIcon]) return JOB_COLORS[fromIcon];
  const key = NAME_KEYS[name.trim()];
  if (key) return JOB_COLORS[key];
  let hash = 0;
  for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) >>> 0;
  return FALLBACKS[hash % FALLBACKS.length];
}
