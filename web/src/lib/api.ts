export interface TechStack {
  id: number;
  name: string;
  icon: string | null;
}

export interface JobType {
  id: number;
  name: string;
  description: string;
  icon: string | null;
}

export interface JobTypeCard extends JobType {
  stack_count: number;
  total_chapters: number;
  mastered_chapters: number;
  progress: number;
  has_material: boolean;
}

export interface TemplateGroup {
  name: string;
  stacks: string[];
}

export interface JobTypeTemplate {
  key: string;
  name: string;
  groups: TemplateGroup[];
  added: boolean;
}

export interface JobTypeDetail {
  job_type: JobType;
  stacks: TechStack[];
  template_groups: TemplateGroup[];
}

export interface MaterialAnalysis {
  char_count: number;
  block_count: number;
  page_count: number;
  toc_count: number;
  token_count: number;
  has_text_layer: boolean;
  garbled_ratio: number;
  source_url: string | null;
  hostname: string | null;
  core_terms: string[];
  missing_terms: string[];
  relevance_warning: string | null;
  injection_hits: { block_index: number; page: number | null; kind: string; excerpt: string }[];
  duplicate_hits: { block_index: number; matched_material_id: number; score: number; excerpt: string }[];
  warnings: string[];
}

export interface Material {
  id: number;
  tech_stack_id: number;
  source_type: string;
  title: string;
  url: string | null;
  status: string;
  error: string | null;
  analysis: MaterialAnalysis | null;
}

export interface Block {
  index: number;
  text: string;
  page: number | null;
  heading_path: string[];
}

export interface Chapter {
  id: number;
  title: string;
  order_index: number;
  block_start: number;
  block_end: number;
}

export interface ChapterEdit {
  title: string;
  block_start: number;
  block_end: number;
}

export interface ChapterProgress {
  id: number;
  title: string;
  order_index: number;
  status: string;
  answered: number;
  correct: number;
  threshold: number;
}

export interface StackProgress {
  total_chapters: number;
  mastered: number;
  learning: number;
  unstarted: number;
  skipped: number;
  progress: number;
  chapters: ChapterProgress[];
}

export interface Conversation {
  id: number;
  tech_stack_id: number;
  title: string;
  pinned: boolean;
  locked: boolean;
  status: string;
  scope_chapter_ids: number[] | null;
  preview?: string;
  created_at: string;
}

export interface Message {
  id: number;
  role: string;
  kind: string;
  content: string;
  question_id: number | null;
  created_at: string;
}

export interface CitationSource {
  label: string;
  material_title: string;
  page: number | null;
  heading_path: string;
  text: string;
}

export interface Answer {
  id: number;
  question_id: number;
  content: string;
  verdict: string | null;
  comment: string | null;
  reference_answer: string | null;
  citations: string[];
  citation_sources: CitationSource[];
  unlock_level: number;
}

export interface Question {
  id: number;
  chapter_id: number | null;
  chapter_title: string | null;
  stem: string;
  points: string[];
  difficulty: string;
  skipped: boolean;
  created_at: string;
}

export interface QuestionDetail extends Question {
  answers: Answer[];
}

export interface ConversationDetail {
  conversation: Conversation;
  messages: Message[];
  questions: QuestionDetail[];
}

export interface Dimension {
  key: string;
  name: string;
  weight: number;
  score: number;
  note: string;
}

export interface Evidence {
  question_id: number;
  chapter_id: number | null;
  stem: string;
  answer: string;
  verdict: string;
  comment: string;
}

export interface Evaluation {
  id: number;
  tech_stack_id: number;
  title: string;
  scope: string;
  chapter_id: number | null;
  total: number;
  label: string;
  dimensions: Dimension[];
  evidence: Evidence[];
  advice: {
    weak_points?: string;
    review?: string;
  };
  created_at: string;
}

export interface Usage {
  today: {
    questions: number;
    messages: number;
    question_limit: number;
    message_limit: number;
  };
  week: {
    streak_days: number;
    questions: number;
    answers: number;
    conversations: number;
  };
  month: {
    in_tokens: number;
    out_tokens: number;
  };
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path, init);
  if (response.status === 401) {
    window.location.href = "/login";
    throw new Error("未登录");
  }
  if (!response.ok) {
    const body = await response.json().catch(() => null);
    throw new Error(body?.detail ?? `请求失败（${response.status}）`);
  }
  if (response.status === 204) return undefined as T;
  return response.json();
}

export interface CurrentUser {
  id: number;
  login: string;
  name: string;
  bio: string;
  avatar: string | null;
  avatar_version: number;
}

export interface ProfileStats {
  streak_days: number;
  active_days: number;
  contributions: number;
  questions: number;
  answers: number;
}

export interface ProfileActivity {
  date: string;
  count: number;
}

export interface Profile extends CurrentUser {
  cover: string | null;
  cover_version: number;
  joined_at: string;
  stats: ProfileStats;
  activity: ProfileActivity[];
}

export async function currentUser(): Promise<CurrentUser | null> {
  const response = await fetch("/api/auth/me");
  if (response.status === 401) return null;
  if (!response.ok) throw new Error(`请求失败（${response.status}）`);
  return response.json();
}

export async function logout(): Promise<void> {
  await fetch("/api/auth/logout", { method: "POST" });
}

function json(body: unknown): RequestInit {
  return {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  };
}

export const api = {
  listJobTypeTemplates: () => request<JobTypeTemplate[]>("/api/job-type-templates"),
  listJobTypes: () => request<JobTypeCard[]>("/api/job-types"),
  createJobType: (payload: { template_key?: string; name?: string; description?: string }) =>
    request<JobType>("/api/job-types", json(payload)),
  getJobType: (id: number) => request<JobTypeDetail>(`/api/job-types/${id}`),
  removeJobType: (id: number) =>
    request<void>(`/api/job-types/${id}`, { method: "DELETE" }),
  addStackToJobType: (id: number, name: string) =>
    request<TechStack>(`/api/job-types/${id}/tech-stacks`, json({ name })),
  removeStackFromJobType: (id: number, stackId: number) =>
    request<void>(`/api/job-types/${id}/tech-stacks/${stackId}`, { method: "DELETE" }),
  uploadJobTypeIcon: (id: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<JobType>(`/api/job-types/${id}/icon`, { method: "POST", body: form });
  },
  clearJobTypeIcon: (id: number) =>
    request<JobType>(`/api/job-types/${id}/icon`, { method: "DELETE" }),

  listStacks: () => request<TechStack[]>("/api/tech-stacks"),
  uploadIcon: (stackId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<TechStack>(`/api/tech-stacks/${stackId}/icon`, { method: "POST", body: form });
  },
  clearIcon: (stackId: number) =>
    request<TechStack>(`/api/tech-stacks/${stackId}/icon`, { method: "DELETE" }),
  getStackJobTypes: (stackId: number) =>
    request<JobType[]>(`/api/tech-stacks/${stackId}/job-types`),
  createStack: (name: string) => request<TechStack>("/api/tech-stacks", json({ name })),
  deleteStack: (stackId: number) =>
    request<void>(`/api/tech-stacks/${stackId}`, { method: "DELETE" }),

  listMaterials: (stackId: number) => request<Material[]>(`/api/tech-stacks/${stackId}/materials`),
  uploadFile: (stackId: number, file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<Material>(`/api/tech-stacks/${stackId}/materials/file`, {
      method: "POST",
      body: form,
    });
  },
  addUrl: (stackId: number, url: string) =>
    request<Material>(`/api/tech-stacks/${stackId}/materials/url`, json({ url })),
  getMaterial: (id: number) => request<Material>(`/api/materials/${id}`),
  deleteMaterial: (id: number) =>
    request<void>(`/api/materials/${id}`, { method: "DELETE" }),
  setMaterialStatus: (id: number, status: string) =>
    request<Material>(`/api/materials/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ status }),
    }),
  listChapters: (materialId: number) => request<Chapter[]>(`/api/materials/${materialId}/chapters`),
  listBlocks: (materialId: number) => request<Block[]>(`/api/materials/${materialId}/blocks`),
  saveChapters: (materialId: number, chapters: ChapterEdit[]) =>
    request<Chapter[]>(`/api/materials/${materialId}/chapters`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chapters }),
    }),
  startIndex: (materialId: number) =>
    request<Material>(`/api/materials/${materialId}/index`, { method: "POST" }),

  getProgress: (stackId: number) => request<StackProgress>(`/api/tech-stacks/${stackId}/progress`),

  listConversations: (stackId?: number, q?: string) => {
    const params = new URLSearchParams();
    if (stackId) params.set("tech_stack_id", String(stackId));
    if (q) params.set("q", q);
    const query = params.toString();
    return request<Conversation[]>(query ? `/api/conversations?${query}` : "/api/conversations");
  },
  createConversation: (stackId: number, title: string, style: "chat" | "call" = "chat") =>
    request<Conversation>("/api/conversations", json({ tech_stack_id: stackId, title, style })),
  getConversation: (id: number) => request<ConversationDetail>(`/api/conversations/${id}`),
  setConversationPinned: (id: number, pinned: boolean) =>
    request<Conversation>(`/api/conversations/${id}/pin`, json({ pinned })),
  setConversationLocked: (id: number, locked: boolean) =>
    request<Conversation>(`/api/conversations/${id}/lock`, json({ locked })),
  renameConversation: (id: number, title: string) =>
    request<Conversation>(`/api/conversations/${id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title }),
    }),
  deleteConversation: (id: number) =>
    request<void>(`/api/conversations/${id}`, { method: "DELETE" }),
  deleteRecords: (conversationIds: number[], evaluationIds: number[]) =>
    request<{ conversations: number; evaluations: number }>(
      "/api/records/delete",
      json({ conversation_ids: conversationIds, evaluation_ids: evaluationIds }),
    ),
  skipQuestion: (questionId: number) =>
    request<Question>(`/api/questions/${questionId}/skip`, { method: "POST" }),

  listEvaluations: (stackId: number) =>
    request<Evaluation[]>(`/api/tech-stacks/${stackId}/evaluations`),
  getEvaluation: (id: number) => request<Evaluation>(`/api/evaluations/${id}`),
  deleteEvaluation: (id: number) =>
    request<void>(`/api/evaluations/${id}`, { method: "DELETE" }),
  createEvaluation: async (stackId: number, chapterId?: number) => {
    const query = chapterId === undefined ? "" : `?chapter_id=${chapterId}`;
    const final = await streamEvents(
      `/api/tech-stacks/${stackId}/evaluations${query}`,
      undefined,
      () => {},
    );
    return final.evaluation as Evaluation;
  },
  getUsage: () => request<Usage>("/api/usage"),

  getProfile: () => request<Profile>("/api/profile"),
  updateProfile: (payload: { name?: string; bio?: string }) =>
    request<Profile>("/api/profile", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  uploadAvatar: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ avatar: string; avatar_version: number }>("/api/profile/avatar", {
      method: "POST",
      body: form,
    });
  },
  uploadCover: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ cover: string; cover_version: number }>("/api/profile/cover", {
      method: "POST",
      body: form,
    });
  },
  removeCover: () =>
    request<{ cover: null; cover_version: number }>("/api/profile/cover", {
      method: "DELETE",
    }),
};

export type StreamEvent = Record<string, unknown>;

export async function streamEvents(
  path: string,
  body: unknown,
  onDelta: (text: string) => void,
  signal?: AbortSignal,
): Promise<StreamEvent> {
  const init: RequestInit = { method: "POST", signal };
  if (body !== undefined) {
    init.headers = { "Content-Type": "application/json" };
    init.body = JSON.stringify(body);
  }
  const response = await fetch(path, init);
  if (response.status === 401) {
    window.location.href = "/login";
    throw new Error("未登录");
  }
  if (!response.ok) {
    const payload = await response.json().catch(() => null);
    throw new Error(payload?.detail ?? `请求失败（${response.status}）`);
  }
  const reader = response.body?.getReader();
  if (!reader) throw new Error("响应不支持流式读取");

  const decoder = new TextDecoder();
  let buffer = "";
  let final: StreamEvent = {};
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const chunks = buffer.split("\n\n");
    buffer = chunks.pop() ?? "";
    for (const chunk of chunks) {
      const line = chunk.trim();
      if (!line.startsWith("data: ")) continue;
      const event = JSON.parse(line.slice(6)) as StreamEvent;
      if (typeof event.delta === "string") {
        onDelta(event.delta);
      } else if (!("usage" in event)) {
        final = event;
      }
    }
  }
  if (typeof final.error === "string") throw new Error(final.error);
  return final;
}

export function extractPartialField(text: string, field: string): string | null {
  const match = new RegExp(`"${field}"\\s*:\\s*"((?:[^"\\\\]|\\\\.)*)`).exec(text);
  if (!match) return null;
  return match[1]
    .replace(/\\n/g, "\n")
    .replace(/\\"/g, '"')
    .replace(/\\\\/g, "\\");
}
