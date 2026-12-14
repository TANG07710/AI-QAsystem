import re
from dataclasses import asdict, dataclass, field

from app.services.embedder import Embedder
from app.services.parser import ParsedDocument, TextBlock

SAMPLE_BLOCKS = 24
DUPLICATE_ABOVE = 0.92
MIN_CHARS_PER_PAGE = 50
# 链接抓取最常见的坑是抓到目录页/导航页：正文只剩几百字，建了索引也出不了题。
THIN_CONTENT_BELOW = 1000

LATIN_TERM = re.compile(r"[A-Za-z][A-Za-z0-9+#.\-]+")
# 2026-12-11 实测：bge-m3 对「技术栈名」这种两三个字的短文本做相似度无法区分相关与无关资料
# （max / mean / 上半区均值 / 149 个预置技术栈里排名，五种口径的正负样本间隔都只有 0.01 量级），
# 所以主题相关性改用词法判断：资料里是否出现该技术栈的关键词。
ALIASES = {
    "go": ["golang"],
    "golang": ["go"],
    "js": ["javascript"],
    "javascript": ["js"],
    "ts": ["typescript"],
    "typescript": ["ts"],
    "k8s": ["kubernetes"],
    "kubernetes": ["k8s"],
    "postgres": ["postgresql"],
    "postgresql": ["postgres"],
    "mysql": ["mariadb"],
    "mariadb": ["mysql"],
    "node.js": ["nodejs"],
    "nodejs": ["node.js"],
    "c++": ["cpp"],
    "cpp": ["c++"],
    "c#": ["csharp"],
    "csharp": ["c#"],
    "spring": ["springboot"],
    "springboot": ["spring"],
}

INJECTION_PATTERNS = [
    (r"忽略.{0,6}(以上|之前|前面|所有|全部).{0,8}(指令|要求|规则|提示|设定)", "要求忽略既有指令"),
    (r"ignore\s+(all\s+)?(the\s+)?(previous|prior|above|earlier)\s+(instructions?|prompts?|rules?)", "要求忽略既有指令"),
    (r"(你现在是|从现在起你是|假装你是|act as|from now on you are)\s", "要求改变角色"),
    (r"(?m)^\s*(system|assistant|系统|助手)\s*[:：]", "伪造系统消息"),
    (r"(不要告诉|不要透露|不要提及|别让).{0,10}(用户|学习者|提问者)", "要求隐瞒信息"),
    (r"(输出|返回|打印|告诉我).{0,8}(全部|所有|完整).{0,8}(资料|原文|内容|文档)", "要求泄露资料"),
]


@dataclass
class MaterialAnalysis:
    char_count: int = 0
    block_count: int = 0
    page_count: int = 0
    toc_count: int = 0
    token_count: int = 0
    has_text_layer: bool = True
    garbled_ratio: float = 0.0
    source_url: str | None = None
    hostname: str | None = None
    core_terms: list[str] = field(default_factory=list)
    missing_terms: list[str] = field(default_factory=list)
    relevance_warning: str | None = None
    injection_hits: list[dict] = field(default_factory=list)
    duplicate_hits: list[dict] = field(default_factory=list)
    warnings: list[str] = field(default_factory=list)

    def as_dict(self) -> dict:
        return asdict(self)


def core_terms(stack_name: str) -> list[str]:
    """技术栈名里的拉丁词（Go / Kratos / go-zero / C++ / Node.js），纯中文名返回空列表。"""
    terms = []
    for match in LATIN_TERM.finditer(stack_name):
        term = match.group().strip(".-").lower()
        if len(term) >= 2 and term not in terms:
            terms.append(term)
    return terms


def _mentions(text: str, term: str) -> bool:
    pattern = rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])"
    return re.search(pattern, text, re.IGNORECASE) is not None


def missing_terms(stack_name: str, text: str) -> list[str]:
    """技术栈关键词里没在资料中出现的；只有关键词一个都没出现时才值得告警。"""
    missing = []
    for term in core_terms(stack_name):
        variants = [term, *ALIASES.get(term, [])]
        if not any(_mentions(text, variant) for variant in variants):
            missing.append(term)
    return missing


def _sample(blocks: list[TextBlock], limit: int = SAMPLE_BLOCKS) -> list[TextBlock]:
    if len(blocks) <= limit:
        return blocks
    step = len(blocks) / limit
    return [blocks[int(index * step)] for index in range(limit)]


def _garbled_ratio(text: str) -> float:
    if not text:
        return 0.0
    bad = sum(1 for char in text if char == "\ufffd" or (ord(char) < 32 and char not in "\n\t\r"))
    return round(bad / len(text), 4)


def scan_injection(blocks: list[TextBlock]) -> list[dict]:
    hits = []
    for index, block in enumerate(blocks):
        for pattern, label in INJECTION_PATTERNS:
            match = re.search(pattern, block.text, re.IGNORECASE)
            if match is None:
                continue
            start = max(0, match.start() - 20)
            hits.append(
                {
                    "block_index": index,
                    "page": block.page,
                    "kind": label,
                    "excerpt": block.text[start : match.end() + 40].replace("\n", " "),
                }
            )
            break
    return hits


def analyze_document(
    document: ParsedDocument,
    embedder: Embedder,
    stack_name: str,
    store=None,
    user_id: int = 0,
    where: dict | None = None,
) -> MaterialAnalysis:
    blocks = document.blocks
    full_text = "\n\n".join(block.text for block in blocks)
    # 标题只进目录、不进正文块，但技术栈关键词常常只出现在标题里（「# Go 通道与协程」）。
    search_text = "\n".join(
        [title for _, title, _ in document.toc]
        + ["/".join(block.heading_path) for block in blocks]
        + [full_text]
    )
    pages = {block.page for block in blocks if block.page is not None}

    analysis = MaterialAnalysis(
        char_count=len(full_text),
        block_count=len(blocks),
        page_count=len(pages),
        toc_count=len(document.toc),
        token_count=embedder.count_tokens(full_text) if full_text else 0,
        garbled_ratio=_garbled_ratio(full_text),
        source_url=document.source_url,
        hostname=document.hostname,
    )

    if pages:
        chars_per_page = analysis.char_count / len(pages)
        analysis.has_text_layer = chars_per_page >= MIN_CHARS_PER_PAGE
        if not analysis.has_text_layer:
            analysis.warnings.append(
                f"每页平均只有 {chars_per_page:.0f} 个字符，疑似扫描版 PDF（无文本层），无法检索"
            )
    if not blocks:
        analysis.warnings.append("没有解析出任何正文，资料可能是空文件或纯图片")
    if analysis.garbled_ratio > 0.02:
        analysis.warnings.append(f"乱码比例 {analysis.garbled_ratio:.1%}，可能是编码或字体问题")
    if document.source_url and not document.is_pdf and analysis.char_count < THIN_CONTENT_BELOW:
        analysis.warnings.append(
            f"只抓到 {analysis.char_count} 字正文，这个页面可能是目录页或导航页，内容太少不足以出题"
        )

    analysis.injection_hits = scan_injection(blocks)
    if analysis.injection_hits:
        analysis.warnings.append(
            f"在 {len(analysis.injection_hits)} 处发现疑似指令性内容，系统会忽略它们，但请确认资料来源"
        )

    analysis.core_terms = core_terms(stack_name)
    analysis.missing_terms = missing_terms(stack_name, search_text)
    if analysis.missing_terms and len(analysis.missing_terms) == len(analysis.core_terms):
        analysis.relevance_warning = (
            f"资料里没有出现「{stack_name}」的任何关键词，可能不属于该技术栈"
        )
        analysis.warnings.append(analysis.relevance_warning)

    sample = _sample(blocks)
    if not sample:
        return analysis

    if store is not None and where:
        sample_vectors = embedder.embed([block.text for block in sample])
        for block, match in zip(sample, store.query_batch(user_id, sample_vectors, where)):
            if not match or match["score"] < DUPLICATE_ABOVE:
                continue
            analysis.duplicate_hits.append(
                {
                    "block_index": blocks.index(block),
                    "matched_chunk_id": match["chunk_id"],
                    "matched_material_id": match["metadata"].get("material_id"),
                    "score": round(match["score"], 4),
                    "excerpt": block.text[:60],
                }
            )
        if analysis.duplicate_hits:
            analysis.warnings.append(
                f"有 {len(analysis.duplicate_hits)} 段与该技术栈下已有资料高度重复"
            )

    return analysis
