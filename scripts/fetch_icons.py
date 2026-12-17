"""抓取技术栈图标：devicon 优先、Simple Icons 兜底，落到 web/public/icons 并生成别名表。

图标随仓库自托管，局域网/离线环境也能显示，不依赖运行时访问 CDN。
用法：./.venv/bin/python scripts/fetch_icons.py
"""

import json
import re
import sys
from pathlib import Path

import httpx

ROOT = Path(__file__).resolve().parents[1]
ICON_DIR = ROOT / "web" / "public" / "icons"
MAP_FILE = ROOT / "web" / "src" / "lib" / "icon-map.ts"

DEVICON = "https://cdn.jsdelivr.net/gh/devicons/devicon@latest/icons/{name}/{name}-{style}.svg"
SIMPLE = "https://cdn.jsdelivr.net/npm/simple-icons@latest/icons/{slug}.svg"

# key: (devicon 候选名, simple-icons slug, 中文展示名)
ICONS = {
    "go": (["go"], "go", "Go"),
    "mysql": (["mysql"], "mysql", "MySQL"),
    "redis": (["redis"], "redis", "Redis"),
    "postgresql": (["postgresql"], "postgresql", "PostgreSQL"),
    "sqlite": (["sqlite"], "sqlite", "SQLite"),
    "mongodb": (["mongodb"], "mongodb", "MongoDB"),
    "elasticsearch": (["elasticsearch"], "elasticsearch", "Elasticsearch"),
    "kafka": (["apache-kafka", "kafka"], "apachekafka", "Kafka"),
    "rabbitmq": (["rabbitmq"], "rabbitmq", "RabbitMQ"),
    "python": (["python"], "python", "Python"),
    "java": (["java"], "openjdk", "Java"),
    "kotlin": (["kotlin"], "kotlin", "Kotlin"),
    "swift": (["swift"], "swift", "Swift"),
    "rust": (["rust"], "rust", "Rust"),
    "cpp": (["cplusplus"], "cplusplus", "C++"),
    "c": (["c"], "c", "C"),
    "csharp": (["csharp"], "csharp", "C#"),
    "javascript": (["javascript"], "javascript", "JavaScript"),
    "typescript": (["typescript"], "typescript", "TypeScript"),
    "nodejs": (["nodejs"], "nodedotjs", "Node.js"),
    "deno": (["denojs", "deno"], "deno", "Deno"),
    "react": (["react"], "react", "React"),
    "vuejs": (["vuejs"], "vuedotjs", "Vue"),
    "angular": (["angularjs"], "angular", "Angular"),
    "svelte": (["svelte"], "svelte", "Svelte"),
    "nextjs": (["nextjs"], "nextdotjs", "Next.js"),
    "django": (["django"], "django", "Django"),
    "flask": (["flask"], "flask", "Flask"),
    "spring": (["spring"], "springboot", "Spring"),
    "laravel": (["laravel"], "laravel", "Laravel"),
    "php": (["php"], "php", "PHP"),
    "ruby": (["ruby"], "ruby", "Ruby"),
    "rails": (["rails"], "rubyonrails", "Ruby on Rails"),
    "dotnet": (["dotnetcore"], "dotnet", ".NET"),
    "android": (["android"], "android", "Android"),
    "flutter": (["flutter"], "flutter", "Flutter"),
    "docker": (["docker"], "docker", "Docker"),
    "kubernetes": (["kubernetes"], "kubernetes", "Kubernetes"),
    "nginx": (["nginx"], "nginx", "Nginx"),
    "linux": (["linux"], "linux", "Linux"),
    "bash": (["bash"], "gnubash", "Bash"),
    "git": (["git"], "git", "Git"),
    "gitlab": (["gitlab"], "gitlab", "GitLab"),
    "jenkins": (["jenkins"], "jenkins", "Jenkins"),
    "terraform": (["terraform"], "terraform", "Terraform"),
    "ansible": (["ansible"], "ansible", "Ansible"),
    "prometheus": (["prometheus"], "prometheus", "Prometheus"),
    "grafana": (["grafana"], "grafana", "Grafana"),
    "vite": (["vitejs"], "vite", "Vite"),
    "webpack": (["webpack"], "webpack", "Webpack"),
    "tailwindcss": (["tailwindcss"], "tailwindcss", "Tailwind CSS"),
    "sass": (["sass"], "sass", "Sass"),
    "maven": (["maven"], "apachemaven", "Maven"),
    "gradle": (["gradle"], "gradle", "Gradle"),
    "gin": ([], "gin", "Gin"),
    "hibernate": (["hibernate"], "hibernate", "Hibernate"),
    "junit": (["junit"], "junit5", "JUnit"),
    "tomcat": (["tomcat"], "apachetomcat", "Tomcat"),
    "github": (["github"], "github", "GitHub"),
    "githubactions": ([], "githubactions", "GitHub Actions"),
    "ubuntu": (["ubuntu"], "ubuntu", "Ubuntu"),
    "centos": (["centos"], "centos", "CentOS"),
    "debian": (["debian"], "debian", "Debian"),
    "apache": (["apache"], "apache", "Apache"),
    "graphql": (["graphql"], "graphql", "GraphQL"),
    "prisma": (["prisma"], "prisma", "Prisma"),
    "nuxtjs": (["nuxtjs"], "nuxt", "Nuxt"),
    "dart": (["dart"], "dart", "Dart"),
    "pytorch": (["pytorch"], "pytorch", "PyTorch"),
    "tensorflow": (["tensorflow"], "tensorflow", "TensorFlow"),
    "jupyter": (["jupyter"], "jupyter", "Jupyter"),
    "pandas": (["pandas"], "pandas", "pandas"),
    "numpy": (["numpy"], "numpy", "NumPy"),
    "vim": (["vim"], "vim", "Vim"),
    "cmake": (["cmake"], "cmake", "CMake"),
    "markdown": (["markdown"], "markdown", "Markdown"),
    "powershell": (["powershell"], "powershell", "PowerShell"),
    "opencv": (["opencv"], "opencv", "OpenCV"),
    "sqlserver": (["microsoftsqlserver"], "microsoftsqlserver", "SQL Server"),
    "oracle": (["oracle"], "oracle", "Oracle"),
    "postman": ([], "postman", "Postman"),
    "swagger": ([], "swagger", "Swagger"),
    "openapi": ([], "openapiinitiative", "OpenAPI"),
}

# 技术栈名规范化后 → 图标 key；名称里的空格、点、加号等在匹配前去掉。
ALIASES = {
    "go": "go",
    "golang": "go",
    "mysql": "mysql",
    "redis": "redis",
    "postgres": "postgresql",
    "postgresql": "postgresql",
    "pgsql": "postgresql",
    "sqlite": "sqlite",
    "sqlite3": "sqlite",
    "mongodb": "mongodb",
    "mongo": "mongodb",
    "elasticsearch": "elasticsearch",
    "es": "elasticsearch",
    "kafka": "kafka",
    "rabbitmq": "rabbitmq",
    "python": "python",
    "py": "python",
    "java": "java",
    "kotlin": "kotlin",
    "swift": "swift",
    "rust": "rust",
    "cpp": "cpp",
    "c++": "cpp",
    "cplusplus": "cpp",
    "c": "c",
    "csharp": "csharp",
    "c#": "csharp",
    "javascript": "javascript",
    "js": "javascript",
    "typescript": "typescript",
    "ts": "typescript",
    "node": "nodejs",
    "nodejs": "nodejs",
    "deno": "deno",
    "react": "react",
    "reactjs": "react",
    "vue": "vuejs",
    "vuejs": "vuejs",
    "angular": "angular",
    "angularjs": "angular",
    "svelte": "svelte",
    "next": "nextjs",
    "nextjs": "nextjs",
    "django": "django",
    "flask": "flask",
    "spring": "spring",
    "springboot": "spring",
    "springmvc": "spring",
    "springcloud": "spring",
    "laravel": "laravel",
    "php": "php",
    "ruby": "ruby",
    "rails": "rails",
    "dotnet": "dotnet",
    "net": "dotnet",
    "android": "android",
    "flutter": "flutter",
    "dart": "dart",
    "docker": "docker",
    "k8s": "kubernetes",
    "kubernetes": "kubernetes",
    "nginx": "nginx",
    "linux": "linux",
    "bash": "bash",
    "shell": "bash",
    "git": "git",
    "gitlab": "gitlab",
    "jenkins": "jenkins",
    "terraform": "terraform",
    "ansible": "ansible",
    "prometheus": "prometheus",
    "grafana": "grafana",
    "vite": "vite",
    "vitejs": "vite",
    "webpack": "webpack",
    "tailwind": "tailwindcss",
    "tailwindcss": "tailwindcss",
    "sass": "sass",
    "scss": "sass",
    "maven": "maven",
    "mvn": "maven",
    "apachemaven": "maven",
    "gradle": "gradle",
    "gin": "gin",
    "gogin": "gin",
    "hibernate": "hibernate",
    "junit": "junit",
    "junit5": "junit",
    "tomcat": "tomcat",
    "apachetomcat": "tomcat",
    "github": "github",
    "githubactions": "githubactions",
    "gha": "githubactions",
    "ubuntu": "ubuntu",
    "centos": "centos",
    "debian": "debian",
    "apache": "apache",
    "httpd": "apache",
    "graphql": "graphql",
    "prisma": "prisma",
    "nuxt": "nuxtjs",
    "nuxtjs": "nuxtjs",
    "pytorch": "pytorch",
    "tensorflow": "tensorflow",
    "jupyter": "jupyter",
    "notebook": "jupyter",
    "pandas": "pandas",
    "numpy": "numpy",
    "vim": "vim",
    "cmake": "cmake",
    "markdown": "markdown",
    "md": "markdown",
    "powershell": "powershell",
    "pwsh": "powershell",
    "opencv": "opencv",
    "sqlserver": "sqlserver",
    "mssql": "sqlserver",
    "microsoftsqlserver": "sqlserver",
    "oracle": "oracle",
    "postman": "postman",
    "swagger": "swagger",
    "openapi": "openapi",
    "openapiinitiative": "openapi",
}


def normalize(name: str) -> str:
    return re.sub(r"[\s._\-]", "", name.strip().lower())


def fetch(client: httpx.Client, url: str) -> str | None:
    try:
        response = client.get(url, timeout=15)
    except httpx.HTTPError:
        return None
    if response.status_code != 200 or "<svg" not in response.text:
        return None
    return response.text


MAX_INLINE_ICON_BYTES = 60_000


def icon_for(client: httpx.Client, key: str, devicon_names: list[str], slug: str) -> tuple[str, str] | None:
    for name in devicon_names:
        for style in ("original", "plain"):
            svg = fetch(client, DEVICON.format(name=name, style=style))
            if svg is None:
                continue
            if style == "original" and len(svg) > MAX_INLINE_ICON_BYTES:
                # 个别 original 塞了几百 KB 路径（linux 就是这样），改用更小的 plain。
                plain = fetch(client, DEVICON.format(name=name, style="plain"))
                if plain is not None and len(plain) < len(svg):
                    svg = plain
            return svg, "devicon"
    svg = fetch(client, SIMPLE.format(slug=slug))
    if svg is not None:
        # Simple Icons 不带颜色，默认黑色在浅色卡片上可读；显式写死避免继承异常。
        return svg.replace("<svg", '<svg fill="#0f172a"', 1), "simple-icons"
    return None


def main() -> None:
    ICON_DIR.mkdir(parents=True, exist_ok=True)
    manifest: dict[str, dict] = {}
    missing: list[str] = []
    with httpx.Client(trust_env=False) as client:
        for key, (devicon_names, slug, label) in ICONS.items():
            found = icon_for(client, key, devicon_names, slug)
            if found is None:
                missing.append(key)
                continue
            svg, source = found
            (ICON_DIR / f"{key}.svg").write_text(svg, encoding="utf-8")
            manifest[key] = {"file": f"/icons/{key}.svg", "source": source, "label": label}
            print(f"✓ {key:<14} {source:<12} {len(svg):>6} 字节")

    (ICON_DIR / "manifest.json").write_text(
        json.dumps(manifest, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    aliases = {normalize(alias): key for alias, key in ALIASES.items() if key in manifest}
    lines = [
        "// 由 scripts/fetch_icons.py 生成，不要手改。",
        "export const ICON_FILES: Record<string, string> = {",
        *[f'  {key}: "{item["file"]}",' for key, item in sorted(manifest.items())],
        "};",
        "",
        "export const ICON_ALIASES: Record<string, string> = {",
        *[f"  {json.dumps(alias, ensure_ascii=False)}: \"{key}\"," for alias, key in sorted(aliases.items())],
        "};",
        "",
    ]
    MAP_FILE.write_text("\n".join(lines), encoding="utf-8")
    print(f"\n已生成 {len(manifest)} 个图标，别名 {len(aliases)} 条")
    if missing:
        print("未找到：" + "、".join(missing))
        sys.exit(1)


if __name__ == "__main__":
    main()
