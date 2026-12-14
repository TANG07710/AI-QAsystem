import ipaddress
import re
import socket
import tempfile
from dataclasses import dataclass, field
from pathlib import Path
from urllib.parse import urlparse

import httpx
import pymupdf
import trafilatura
from markdown_it import MarkdownIt

from app.config import settings

MAX_HTML_BYTES = 2_000_000
MAX_PDF_BYTES = 20 * 1024 * 1024
MAX_REDIRECTS = 3
USER_AGENT = "yaya-study-assistant/0.1"
# 本机 DNS 把所有公网域名解析到 198.18.0.0/15（透明代理的 fake-ip 段），
# 按保留地址拦截会让外链抓取整体失效，因此单独放行。
FAKE_IP_NETWORK = ipaddress.ip_network("198.18.0.0/15")


@dataclass
class FetchedPage:
    body: bytes
    content_type: str
    encoding: str | None
    final_url: str

    @property
    def is_pdf(self) -> bool:
        return "pdf" in self.content_type.lower()


@dataclass
class TextBlock:
    text: str
    page: int | None = None
    heading_path: tuple[str, ...] = ()


@dataclass
class ParsedDocument:
    blocks: list[TextBlock]
    toc: list[tuple[int, str, int]] = field(default_factory=list)
    title: str | None = None
    source_url: str | None = None
    hostname: str | None = None
    is_pdf: bool = False


def _split_paragraphs(text: str) -> list[str]:
    return [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]


def _is_cjk(char: str) -> bool:
    return "\u4e00" <= char <= "\u9fff"


def _join_lines(lines: list[str]) -> str:
    joined = ""
    for line in lines:
        if not joined:
            joined = line
        elif _is_cjk(joined[-1]) and _is_cjk(line[0]):
            joined += line
        else:
            joined += " " + line
    return joined


def parse_txt(text: str) -> ParsedDocument:
    return ParsedDocument([TextBlock(text=p) for p in _split_paragraphs(text)])


def parse_markdown(text: str) -> ParsedDocument:
    tokens = MarkdownIt().parse(text)
    blocks: list[TextBlock] = []
    toc: list[tuple[int, str, int]] = []
    heading: dict[int, str] = {}
    i = 0
    while i < len(tokens):
        token = tokens[i]
        if token.type == "heading_open":
            level = int(token.tag[1])
            title = tokens[i + 1].content.strip()
            heading[level] = title
            for deeper in [k for k in heading if k > level]:
                del heading[deeper]
            toc.append((level, title, 0))
            i += 3
            continue
        if token.type == "inline":
            content = token.content.strip()
        elif token.type in ("fence", "code_block"):
            content = token.content.strip()
        else:
            i += 1
            continue
        if content:
            blocks.append(
                TextBlock(text=content, heading_path=tuple(heading[k] for k in sorted(heading)))
            )
        i += 1
    return ParsedDocument(blocks, toc)


def parse_pdf(path: Path) -> ParsedDocument:
    with pymupdf.open(path) as doc:
        toc = [(level, title, page) for level, title, page in doc.get_toc()]
        toc.sort(key=lambda item: item[2])
        blocks: list[TextBlock] = []
        for index in range(doc.page_count):
            page_number = index + 1
            active: dict[int, str] = {}
            for level, title, page in toc:
                if page > page_number:
                    break
                active[level] = title
                for deeper in [k for k in active if k > level]:
                    del active[deeper]
            heading_path = tuple(active[k] for k in sorted(active))
            for raw_block in doc[index].get_text("blocks"):
                text, block_type = raw_block[4], raw_block[6]
                if block_type != 0:
                    continue
                paragraph = _join_lines(
                    [line.strip() for line in text.splitlines() if line.strip()]
                )
                if paragraph:
                    blocks.append(
                        TextBlock(text=paragraph, page=page_number, heading_path=heading_path)
                    )
    return ParsedDocument(blocks, toc)


def check_url_allowed(url: str) -> tuple[bool, str]:
    parsed = urlparse(url)
    if parsed.scheme not in ("http", "https"):
        return False, f"不支持的协议 {parsed.scheme or '空'}"
    if not parsed.hostname:
        return False, "缺少主机名"
    try:
        infos = socket.getaddrinfo(parsed.hostname, None)
    except socket.gaierror:
        return False, "域名无法解析"
    for info in infos:
        ip = ipaddress.ip_address(info[4][0])
        if ip in FAKE_IP_NETWORK:
            continue
        if (
            ip.is_private
            or ip.is_loopback
            or ip.is_link_local
            or ip.is_reserved
            or ip.is_multicast
            or ip.is_unspecified
        ):
            return False, f"目标地址不可访问 {ip}"
    return True, ""


def fetch_url(url: str, timeout: float = 10.0) -> FetchedPage:
    """抓取链接，支持 HTML 页面与 PDF 文件，返回响应体与重定向后的最终 URL。"""
    for _ in range(MAX_REDIRECTS + 1):
        allowed, reason = check_url_allowed(url)
        if not allowed:
            raise ValueError(f"拒绝抓取：{reason}")
        try:
            with httpx.Client(
                timeout=timeout,
                follow_redirects=False,
                trust_env=False,
                proxy=settings.outbound_proxy or None,
            ) as client:
                with client.stream("GET", url, headers={"User-Agent": USER_AGENT}) as response:
                    if response.is_redirect:
                        url = str(response.url.join(response.headers["location"]))
                        continue
                    if response.status_code >= 400:
                        raise ValueError(f"站点返回 HTTP {response.status_code}")
                    content_type = response.headers.get("content-type", "")
                    is_pdf = "pdf" in content_type.lower()
                    if not is_pdf and "html" not in content_type:
                        raise ValueError(
                            f"不是网页或 PDF 内容（{content_type or '未声明类型'}）"
                        )
                    limit = MAX_PDF_BYTES if is_pdf else MAX_HTML_BYTES
                    body = bytearray()
                    for part in response.iter_bytes():
                        body.extend(part)
                        if len(body) > limit:
                            raise ValueError(f"内容超过 {limit // 1000} KB 上限")
                    return FetchedPage(
                        body=bytes(body),
                        content_type=content_type,
                        encoding=response.encoding,
                        final_url=url,
                    )
        except httpx.TimeoutException as exc:
            raise ValueError(f"连接超时（{timeout:.0f} 秒）") from exc
        except httpx.ConnectError as exc:
            raise ValueError("无法连接到目标站点") from exc
        except httpx.HTTPError as exc:
            raise ValueError(f"请求失败：{exc.__class__.__name__}") from exc
    raise ValueError("重定向次数过多")


def _parse_fetched_pdf(page: FetchedPage) -> ParsedDocument:
    with tempfile.NamedTemporaryFile(suffix=".pdf", delete=False) as handle:
        handle.write(page.body)
        temp_path = Path(handle.name)
    try:
        return parse_pdf(temp_path)
    finally:
        temp_path.unlink(missing_ok=True)


def parse_url(url: str) -> ParsedDocument:
    page = fetch_url(url)
    if page.is_pdf:
        document = _parse_fetched_pdf(page)
        document.title = Path(urlparse(page.final_url).path).name or None
        document.is_pdf = True
    else:
        html = page.body.decode(page.encoding or "utf-8", errors="replace")
        markdown = trafilatura.extract(
            html, output_format="markdown", include_links=False, include_comments=False
        )
        if not markdown:
            raise ValueError("未能从页面提取正文（可能是纯导航页、动态渲染页或需要登录）")
        metadata = trafilatura.extract_metadata(html)
        document = parse_markdown(markdown)
        document.title = (metadata.title if metadata else None) or None
    document.source_url = page.final_url
    document.hostname = urlparse(page.final_url).hostname
    return document


def parse_file(path: Path) -> ParsedDocument:
    suffix = path.suffix.lower()
    if suffix == ".pdf":
        return parse_pdf(path)
    if suffix in (".md", ".markdown"):
        return parse_markdown(path.read_text(encoding="utf-8"))
    if suffix == ".txt":
        return parse_txt(path.read_text(encoding="utf-8"))
    raise ValueError(f"不支持的文件类型：{suffix}")
