JOB_TYPE_TEMPLATES = [
    {
        "key": "backend",
        "name": "后端开发",
        "groups": [
            {
                "name": "Go 方向",
                "stacks": [
                    "Go 语言基础",
                    "Gin",
                    "Go 微服务（Kratos / go-zero）",
                    "gRPC / Protobuf",
                    "GORM",
                    "Go 并发与性能调优",
                ],
            },
            {
                "name": "Java 方向",
                "stacks": [
                    "Java 语言基础",
                    "JVM",
                    "Spring Boot",
                    "Spring Cloud",
                    "MyBatis",
                    "Netty",
                    "Maven / Gradle",
                    "Java 并发（JUC）",
                ],
            },
            {
                "name": "存储与中间件",
                "stacks": [
                    "MySQL",
                    "PostgreSQL",
                    "Redis",
                    "MongoDB",
                    "Elasticsearch",
                    "Kafka",
                    "RocketMQ",
                    "Nginx",
                ],
            },
            {
                "name": "基础功",
                "stacks": [
                    "Linux",
                    "Git",
                    "计算机网络",
                    "操作系统",
                    "数据结构与算法",
                    "分布式系统",
                    "微服务设计",
                    "分布式事务",
                    "限流熔断",
                    "日志与可观测性",
                    "鉴权（JWT / OAuth2）",
                ],
            },
        ],
    },
    {
        "key": "frontend",
        "name": "前端开发",
        "groups": [
            {"name": "语言", "stacks": ["HTML / CSS", "JavaScript", "TypeScript"]},
            {"name": "框架", "stacks": ["React", "Vue", "Next.js", "Nuxt"]},
            {
                "name": "工程化",
                "stacks": ["Node.js", "Express / NestJS", "Vite", "Webpack", "前端工程化"],
            },
            {
                "name": "生态",
                "stacks": [
                    "状态管理（Redux / Pinia）",
                    "路由",
                    "UI 组件库（Ant Design / Element Plus）",
                    "Tailwind CSS",
                ],
            },
            {
                "name": "进阶",
                "stacks": [
                    "浏览器原理",
                    "HTTP 与网络",
                    "前端性能优化",
                    "小程序（微信）",
                    "跨端（uni-app / Taro）",
                    "Git",
                ],
            },
        ],
    },
    {
        "key": "client",
        "name": "客户端开发",
        "groups": [
            {
                "name": "客户端",
                "stacks": [
                    "Android / Kotlin",
                    "Jetpack Compose",
                    "iOS / Swift",
                    "SwiftUI",
                    "Flutter",
                    "React Native",
                    "移动端网络与存储",
                    "移动端性能优化",
                    "应用上架与合规",
                    "Git",
                ],
            }
        ],
    },
    {
        "key": "qa",
        "name": "测试开发",
        "groups": [
            {
                "name": "测试",
                "stacks": [
                    "Python",
                    "pytest",
                    "Playwright",
                    "Selenium",
                    "Appium",
                    "JMeter",
                    "接口测试（Postman / Requests）",
                    "测试用例设计",
                    "自动化测试框架",
                    "性能测试",
                    "CI/CD 集成",
                    "Linux / Shell",
                ],
            }
        ],
    },
    {
        "key": "sre",
        "name": "运维 / SRE",
        "groups": [
            {
                "name": "运维",
                "stacks": [
                    "Linux",
                    "Shell / Bash",
                    "Nginx",
                    "Docker",
                    "Kubernetes",
                    "Prometheus",
                    "Grafana",
                    "ELK / Loki",
                    "Ansible",
                    "Terraform",
                    "CI/CD（GitHub Actions / GitLab CI / Jenkins）",
                    "监控告警",
                    "网络与防火墙",
                    "故障排查",
                ],
            }
        ],
    },
    {
        "key": "cloud",
        "name": "云原生开发",
        "groups": [
            {
                "name": "云原生",
                "stacks": [
                    "Docker",
                    "Kubernetes",
                    "Helm",
                    "Istio / 服务网格",
                    "Operator 开发",
                    "Terraform",
                    "Serverless",
                    "OpenTelemetry",
                    "容器运行时与镜像",
                    "云厂商（AWS / 阿里云 / 腾讯云）",
                ],
            }
        ],
    },
    {
        "key": "ai",
        "name": "AI 应用开发",
        "groups": [
            {
                "name": "AI 应用",
                "stacks": [
                    "Python",
                    "PyTorch",
                    "LangChain",
                    "LlamaIndex",
                    "RAG 检索增强",
                    "向量数据库（Milvus / pgvector / Qdrant）",
                    "Prompt 工程",
                    "Agent 设计",
                    "模型微调（LoRA / SFT）",
                    "模型部署（vLLM / Ollama）",
                    "模型评测",
                    "多模态应用",
                    "AI 编码工具（Cursor / Copilot）",
                ],
            }
        ],
    },
    {
        "key": "infra",
        "name": "Infra / 基础架构",
        "groups": [
            {
                "name": "基础架构",
                "stacks": [
                    "Go",
                    "Rust",
                    "C++",
                    "Linux 内核",
                    "网络编程",
                    "gRPC / Protobuf",
                    "分布式系统",
                    "存储引擎（RocksDB / LevelDB）",
                    "消息队列原理",
                    "性能分析与调优",
                    "容器与虚拟化",
                ],
            }
        ],
    },
    {
        "key": "data",
        "name": "数据工程",
        "groups": [
            {
                "name": "数据工程",
                "stacks": [
                    "SQL",
                    "Hive",
                    "Spark",
                    "Flink",
                    "Kafka",
                    "数据仓库建模",
                    "ETL / 数据集成",
                    "Airflow / 调度",
                    "ClickHouse",
                    "数据治理",
                ],
            }
        ],
    },
    {
        "key": "security",
        "name": "安全",
        "groups": [
            {
                "name": "安全",
                "stacks": [
                    "Web 安全（OWASP）",
                    "渗透测试",
                    "密码学",
                    "漏洞分析",
                    "代码审计",
                    "网络与主机安全",
                    "身份认证与授权",
                    "安全合规",
                ],
            }
        ],
    },
    {
        "key": "algorithm",
        "name": "算法",
        "groups": [
            {
                "name": "算法",
                "stacks": [
                    "数据结构与算法",
                    "动态规划",
                    "图论",
                    "字符串算法",
                    "数学与数论",
                    "LeetCode 刷题",
                    "机器学习算法",
                    "深度学习算法",
                    "论文阅读",
                ],
            }
        ],
    },
    {
        "key": "game",
        "name": "游戏开发",
        "groups": [
            {
                "name": "游戏开发",
                "stacks": [
                    "C++",
                    "C#",
                    "Unity",
                    "Unreal Engine",
                    "Godot",
                    "游戏数学与图形学",
                    "物理引擎",
                    "Shader 着色器",
                    "游戏网络",
                    "游戏性能优化",
                ],
            }
        ],
    },
]


def template_stacks(template: dict) -> list[str]:
    return [stack for group in template["groups"] for stack in group["stacks"]]


def find_template(key: str) -> dict | None:
    return next((item for item in JOB_TYPE_TEMPLATES if item["key"] == key), None)
