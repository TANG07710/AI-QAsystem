import re

_LETTERS = re.compile(r"^[A-Za-z0-9+#.]+$")


def clean_stack_name(raw: str) -> str:
    name = " ".join(raw.split())
    parts = name.split(" ")
    # 中文输入法逐字母上屏会在字母间插空格（"m y s q l"、"vu e"），
    # 片段都不超过 2 个字符且至少有一个单字符片段时才合并；
    # "Spring Boot"、"CI CD" 这类正常多词名保留。
    if (
        len(parts) > 1
        and any(len(part) == 1 for part in parts)
        and all(len(part) <= 2 and _LETTERS.match(part) for part in parts)
    ):
        return "".join(parts)
    return name
