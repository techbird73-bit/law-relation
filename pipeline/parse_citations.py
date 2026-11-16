# 조문 본문에서 인용(내부·외부·법령 단위)과 특례·준용을 규칙으로 뽑는 추출기. 대상 법령·조문 찾기는 build_relations.py가 한다
import re

SELF = None  # 같은 법령(내부 인용)

LAW_NAME = re.compile(r"[「『]([^」』]{2,120})[」』]")  # 겹낫표 『』도 쓴다(실측: 조례 123개 정의)
# 조 번호 + 항·호·목. "제2조의2제3항제1호가목"
ART = re.compile(r"제\s*(\d+)\s*조(?:\s*의\s*(\d+))?"
                 r"((?:\s*제\s*\d+\s*항)?(?:\s*제\s*\d+\s*호(?:\s*의\s*\d+)?)?(?:\s*[가-하]\s*목)?)")
SAME_JO = re.compile(r"같은\s*조\s*((?:제\s*\d+\s*항)?(?:\s*제\s*\d+\s*호(?:\s*의\s*\d+)?)?)")
# 앞 조 번호를 이어받는 사이말: "제3조제1항 및 제2항, 제5조", "제10조부터 제12조까지"
# 범위 끝("까지"), 괄호 제목("제301조(강간등 상해)ㆍ제302조"), "의 규정"도 사이말로 본다(실측).
# 짝 없는 괄호도 사이말이다: 「형법」 제351조(제347조 및 제348조의 상습범에 한정한다) — 괄호 안 조는 앞 법령을 이어받는다.
# 입법 관례상 다른 법 조문 뒤 괄호에서 자기 법 조문을 가리키려면 "이 법"을 쓴다. 죄명 목록의 "의 죄", "또는 그 미수죄"도 사이말(실측).
CHAIN_GAP = re.compile(r"^(?:\s*(?:및|또는|,|ㆍ|·|와|과|이나|나|부터|내지|~|그리고|까지|의\s*규정|의|"
                       r"제\s*\d+\s*[항호](?:\s*의\s*\d+)?|[가-하]\s*목|본문|단서|전단|후단|"
                       r"각\s*호(?:\s*외의\s*부분)?|죄|미수죄|미수범|상습범|그|\([^()]{0,40}\)|\(|\)))*\s*$")
PAREN_CLOSE = re.compile(r"^[^()]{0,40}\)(.*)$", re.S)  # 이어받기 중 연 괄호가 닫히는 사이말: "의 상습범)ㆍ"
RANGE_GAP = re.compile(r"부터\s*$|내지\s*$|~\s*$")
# "같은 법", 옛 표기 "동법"(실측: 행정규칙·조례)
PAREN_TAIL = r"\s*(?:\([^()]{0,40}\))?\s*$"  # "같은 법 시행령(이하 “영”이라 한다) 제23조"
SAME_LAW = re.compile(r"(?:같은\s*|(?<![가-힣])동\s*)(법률|법|영|규칙|조례|고시|훈령|예규|시행령|시행규칙)" + PAREN_TAIL)
SAME_LAW_SUB = re.compile(r"(?:같은\s*|(?<![가-힣])동\s*)법(?:률)?\s*시행(령|규칙)" + PAREN_TAIL)  # 옛 표기 "동법률시행령"
# 약칭을 정의하지 않고 쓴 "법 제56조"(실측: 형사소송규칙의 "법" = 형사소송법). 내부로 단정하지 않고 대상 미상으로 둔다.
BARE_ALIAS = re.compile(r"(?<![가-힣A-Za-z0-9])(법|영|규칙|조례|시행령|시행규칙)\s*$")
UNKNOWN = "?"  # 대상 미상 표시. build_relations에서 '대상 확인 필요'로 남는다
BRACKET_SUB = re.compile(r"[「『]([^」』]+)[」』]\s*시행(령|규칙)\s*$")  # 「국가계약법」 시행령 제51조
ADDENDUM_REF = re.compile(r"부\s*칙\s*$")  # "…일부개정법률 부칙 제41조"는 다른 법령의 부칙이라 건너뛴다
# 「」 없이 쓴 법령 이름의 끝말. 실제로 있는 이름인지는 known()으로 확인한다.
LAWLIKE_END = re.compile(r"(법|법률|령|규칙|규정|조례|고시|훈령|예규|지침|요령|기준)$")
ALIAS_ANY = re.compile(r"\(\s*이하\s*[“\"'‘]\s*([^”\"'’]{1,12}?)\s*[”\"'’]\s*(?:이)?라\s*한다\s*\)")
# 범위를 한정한 정의: (이하 이 항에서 "법"이라 한다). 실측 약 1.5만 개. 조·항·호·목은 그 조문 안에서 가장 가까운 앞 정의를,
# 장·절은 문서 전체 정의로 본다(장·절 경계는 조문 단위로 갖고 있지 않아 근사).
ALIAS_SCOPED = re.compile(r"\(\s*이하\s*이\s*(조|항|호|목|장|절)(?:\s*및\s*제\s*\d+\s*조(?:\s*의\s*\d+)?)?\s*에서\s*"
                          r"[“\"'‘]\s*([^”\"'’]{1,12}?)\s*[”\"'’]\s*(?:이)?라\s*한다\s*\)")
INFERRED = "\x00추정"   # 문서 이름·제1조로 추정한 약칭 집합(aliases 안 특수 열쇠)
UPPER = "\x00상위법"    # 제1조에서 밝힌 상위 법. 앞에 가리킬 법이 없는 "같은 법 시행령"에 쓴다
SUB_SUFFIX = re.compile(r"\s*시행(?:령|규칙)$")
# 낫표 안에 쓴 "같은 법": 「같은 법 시행령」, 「동법 시행령」, 「같은 법」(실측: 행정규칙)
SAME_BRACKET = re.compile(r"^(?:같은\s*|동\s*)(?:법률|법)\s*(?:시행(령|규칙))?$")
APPENDIX = re.compile(r"^별[표지]")  # 「별표 1」, 「별지 서식」은 법령이 아니다
THIS_LAW = re.compile(r"이\s*(법|영|규칙|조례|고시|훈령|예규|규정|지침)\s*$")
EXCEPTION_AFTER = re.compile(r"^(?:\s*(?:의\s*규정|본문|단서|각\s*호\s*외의\s*부분|전단|후단))?\s*에도\s*불구하고")
SPECIAL_AFTER = re.compile(r"^(?:\s*의\s*규정)?\s*에\s*(?:대한|관한)\s*특례")
MUTATIS = re.compile(r"준용")
SENTENCE_END = re.compile(r"다\.|\n")


def default_aliases(name: str) -> dict[str, str]:
    """시행령·시행규칙은 상위 법령을 "법", 시행령을 "영"이라 부르는 관례가 있다. 조례 시행규칙은 상위 조례를 "조례"라 부른다.
    띄어쓰기 없는 옛 이름("공공차관의도입및관리에관한법률시행령")도 같다(실측)."""
    aliases = {}
    m = re.match(r"^(.+?)\s*시행(령|규칙)$", name)
    if m:
        base = m.group(1).strip()
        if base.endswith("조례"):
            aliases["조례"] = base
        else:
            aliases["법"] = base
            if m.group(2) == "규칙":
                aliases["영"] = base + " 시행령"
    return aliases


def first_article_law(articles: list[dict], known) -> str | None:
    """제1조(목적)에서 처음 밝힌 법률. 조례·행정규칙은 "이 조례는 「건축법」, 같은 법 시행령…에서 위임된 사항"처럼 쓴다."""
    if known is None:
        return None
    arts = [a for a in articles if a.get("article_key") == "000100"] or articles[:1]
    for a in arts:
        for m in LAW_NAME.finditer(a["본문"]):
            n = SUB_SUFFIX.sub("", m.group(1).strip())
            if re.search(r"(법|법률)$", n) and known(n):
                return n
    return None


def bare_law(before: str, known) -> str | None:
    """「」 없이 쓴 법령 이름("지방재정법 제32조", "상속세 및 증여세법 제61조")을 앞말 끝에서 찾는다. 긴 이름부터 맞춰 본다."""
    if known is None:
        return None
    words = re.findall(r"[^\s()“”\"',.]+", before.rstrip()[-80:])
    for k in range(min(8, len(words)), 0, -1):
        cand = " ".join(words[-k:])
        if LAWLIKE_END.search(cand) and known(cand):
            return cand
    return None


def _definition_target(before: str, known) -> str | None:
    br = re.search(r"[「『]([^」』]+)[」』]\s*$", before)
    return br.group(1).strip() if br else bare_law(before, known)


def build_aliases(name: str, articles: list[dict], known=None, source: str | None = None) -> dict:
    """문서 전체에 쓰는 약칭. 우선순위: 문서 안 정의 > 이름 관례(시행령의 "법") > 추정(이름·제1조).
    추정한 열쇠는 aliases[INFERRED]에 모은다."""
    aliases = default_aliases(name)
    inferred = set()
    if source == "law" and "법" not in aliases:
        # 법률 안의 "법"은 자기 자신(실측 1건: 병역법). 규칙류는 이름에서 상위 법을 찾는다.
        m1 = re.match(r"^(.+?법)의?\s*시행에\s*관한", name)
        m2 = re.match(r"^(.+?)규칙$", name)
        if re.search(r"(법|법률)$", name):
            target = name
        elif m1 and known and known(m1.group(1)):
            target = m1.group(1)                      # 공직자윤리법의 시행에 관한 국회규칙
        elif m2 and known and known(m2.group(1) + "법"):
            target = m2.group(1) + "법"               # 민사소송규칙 → 민사소송법
        else:
            target = None
        if target:
            aliases["법"] = target
            inferred.add("법")
    for a in articles:
        text = a["본문"]
        defs = [(m, m.group(1)) for m in ALIAS_ANY.finditer(text)]
        defs += [(m, m.group(2)) for m in ALIAS_SCOPED.finditer(text) if m.group(1) in "장절"]
        for m, key in defs:
            target = _definition_target(text[max(0, m.start() - 120):m.start()], known)
            if target:
                key = key.strip().strip("「」『』")  # (이하 "「지역요령」"이라 한다)
                aliases[key] = target
                inferred.discard(key)
    if source in ("admrul", "ordin"):
        upper = first_article_law(articles, known)
        if upper:
            aliases[UPPER] = upper
            for key, val in (("법", upper), ("영", upper + " 시행령"), ("시행령", upper + " 시행령"),
                             ("규칙", upper + " 시행규칙"), ("시행규칙", upper + " 시행규칙")):
                if key not in aliases:
                    aliases[key] = val
                    inferred.add(key)
    if inferred:
        aliases[INFERRED] = inferred
    return aliases


def _base(law: str) -> str:
    """"같은 법"이 가리키는 법률: 바로 앞이 「○○법 시행령」이어도 "같은 법 시행규칙"은 ○○법 시행규칙이다(실측)."""
    return SUB_SUFFIX.sub("", law)


def _same_sub(last_law: str | None, which: str | None, unknown: str) -> str:
    if not last_law:
        return UNKNOWN + unknown
    return _base(last_law) + {"령": " 시행령", "규칙": " 시행규칙"}.get(which, "")


def _alias_keys(aliases: dict) -> dict[str, str]:
    return {k: v for k, v in aliases.items() if not k.startswith("\x00")}


def _bracket_name(name: str, last_law: str | None, aliases: dict[str, str]) -> str:
    """낫표 안 이름을 실제 법령 이름으로. 「같은 법 시행령」은 앞 법령으로, 정의한 약칭(「지역요령」)은 원래 이름으로."""
    m = SAME_BRACKET.match(name)
    if m:
        return _same_sub(last_law, m.group(1), name)
    return aliases.get(name, name)


def _part(s: str) -> str:
    return re.sub(r"\s+", "", s or "")


def _alias_re(aliases: dict[str, str]):
    if not aliases:
        return None
    keys = sorted(aliases, key=len, reverse=True)
    return re.compile(r"(?<![가-힣A-Za-z0-9])(" + "|".join(map(re.escape, keys)) + r")\s*$")


def extract(text: str, aliases: dict[str, str], known=None) -> list[dict]:
    """한 조문 본문의 인용 목록. 각 항목:
    law(인용 법령 이름, 내부면 None), jo, branch(조·가지), part(항·호·목), range_to((조, 가지) 범위 끝),
    type('인용'|'특례'), mutatis(준용 여부), level('조문'|'법령'), start(본문 위치), text(원문 표기),
    inferred(문서 이름·제1조로 추정한 약칭으로 대상을 정했는지)."""
    plain = _alias_keys(aliases)
    alias_re = _alias_re(plain)
    inferred_keys = aliases.get(INFERRED, set())
    upper = aliases.get(UPPER)
    local: dict[str, str] = {}   # 이 조문 안 범위 한정 정의((이하 이 항에서 "법"이라 한다)). 가장 가까운 앞 정의가 이긴다
    local_re = None
    tokens = sorted([(m.start(), "law", m) for m in LAW_NAME.finditer(text)] +
                    [(m.start(), "art", m) for m in ART.finditer(text)] +
                    [(m.start(), "same", m) for m in SAME_JO.finditer(text)] +
                    [(m.start(), "def", m) for m in ALIAS_SCOPED.finditer(text) if m.group(1) in "조항호목"],
                    key=lambda t: t[0])
    out: list[dict] = []
    last_law = None          # "같은 법"이 가리킬 최근 외부 법령
    prev = None              # 바로 앞 조 인용
    prev_end = 0
    chain: list[dict] = []   # 같은 법령을 이어받는 인용 묶음
    paren_open = False       # 이어받기 중 괄호 안으로 들어갔는지

    def close_chain(end: int):
        """묶음이 끝나면 뒤따르는 '에도 불구하고'·'특례'·'준용'을 묶음 전체에 적용한다."""
        nonlocal paren_open
        paren_open = False
        if not chain:
            return
        after = text[end:end + 40]
        exc = EXCEPTION_AFTER.match(after) or SPECIAL_AFTER.match(after)
        sentence = text[end:]
        stop = SENTENCE_END.search(sentence)
        mut = bool(MUTATIS.search(sentence[: stop.end() if stop else 200]))
        for c in chain:
            if exc and c["law"] is not SELF:
                c["type"] = "특례"
            c["mutatis"] = mut
        chain.clear()

    for pos, kind, m in tokens:
        if kind == "def":
            target = _definition_target(text[max(0, m.start() - 120):m.start()], known)
            if target:
                br_name = re.search(r"[「『]([^」』]+)[」』]\s*$", text[max(0, m.start() - 120):m.start()])
                local[m.group(2).strip().strip("「」『』")] = (
                    _bracket_name(target, last_law, plain) if br_name else target)
                local_re = _alias_re(local)
            continue
        if kind == "law":
            if APPENDIX.match(m.group(1).strip()):
                continue
            close_chain(prev_end)
            name = _bracket_name(m.group(1).strip(), last_law, plain)
            if not name.startswith(UNKNOWN):
                last_law = name
            # 「X」(이하 "법"이라 한다) 제2조처럼 괄호를 사이에 두고 조가 올 수 있다.
            follows = re.match(r"\s*(?:\([^()]{0,40}\))?\s*(?:시행(?:령|규칙)\s*)?제\s*\d+\s*조", text[m.end():])
            if not follows:
                # 법령 단위 인용: 「방송법」에 따른
                c = {"law": name, "jo": None, "branch": 0, "part": "", "range_to": None, "type": "인용",
                     "mutatis": False, "level": "법령", "start": pos, "text": m.group(0), "inferred": False}
                out.append(c)
                chain.append(c)
                close_chain(m.end())
            prev, prev_end = None, m.end()
            continue
        if kind == "same":
            if prev is None or m.start() < prev_end:
                continue
            gap = text[prev_end:m.start()]
            if len(gap) > 80:
                continue
            c = dict(prev, part=_part(m.group(1)), range_to=None, type="인용", start=pos, text=m.group(0), level="조문")
            out.append(c)
            chain.append(c)
            prev_end = m.end()
            continue
        # 조 인용
        if m.start() < prev_end:
            continue  # "같은 조 제2항"처럼 이미 읽은 부분
        before = text[max(0, m.start() - 60):m.start()]
        gap = text[prev_end:m.start()]
        law_m = re.search(r"[「『]([^」』]+)[」』]\s*(?:\([^()]{0,40}\))?\s*$", before)
        ref_range = False
        inferred = False
        if ADDENDUM_REF.search(before):
            close_chain(prev_end)
            prev, prev_end = None, m.end()
            continue
        if BRACKET_SUB.search(before):
            close_chain(prev_end)
            sub = BRACKET_SUB.search(before)
            law = sub.group(1).strip() + (" 시행령" if sub.group(2) == "령" else " 시행규칙")
        elif law_m:
            close_chain(prev_end)
            law = _bracket_name(law_m.group(1).strip(), last_law, plain)
        elif SAME_LAW_SUB.search(before):
            close_chain(prev_end)
            # 앞에 가리킬 법이 없으면 제1조에서 밝힌 상위 법으로(추정)
            inferred = last_law is None and upper is not None
            law = _same_sub(last_law or upper, "령" if SAME_LAW_SUB.search(before).group(1) == "령" else "규칙",
                            "같은 법 시행령")
        elif SAME_LAW.search(before):
            close_chain(prev_end)
            which = SAME_LAW.search(before).group(1)
            inferred = last_law is None and upper is not None and which in ("법", "법률")
            law = (_same_sub(last_law or upper, None, "같은 법") if which in ("법", "법률")
                   else last_law or UNKNOWN + "같은 법")
        elif THIS_LAW.search(before):
            close_chain(prev_end)
            law = SELF
        elif local_re and local_re.search(before):
            close_chain(prev_end)
            law = local[local_re.search(before).group(1)]
        elif alias_re and alias_re.search(before):
            close_chain(prev_end)
            key = alias_re.search(before).group(1)
            law = plain[key]
            inferred = key in inferred_keys
        elif prev is not None and len(gap) < 120 and CHAIN_GAP.match(gap):
            law = prev["law"]
            inferred = prev.get("inferred", False)
            ref_range = bool(RANGE_GAP.search(gap))
            paren_open = paren_open or gap.count("(") > gap.count(")")
        elif (prev is not None and paren_open and (pm := PAREN_CLOSE.match(gap))
              and CHAIN_GAP.match(pm.group(1))):
            law = prev["law"]
            inferred = prev.get("inferred", False)
            paren_open = False
        elif bare_law(before, known):
            close_chain(prev_end)
            law = bare_law(before, known)
        elif BARE_ALIAS.search(before):
            close_chain(prev_end)
            law = UNKNOWN + BARE_ALIAS.search(before).group(1)
        else:
            close_chain(prev_end)
            law = SELF
        jo, br = int(m.group(1)), int(m.group(2) or 0)
        if ref_range and prev is not None and prev.get("jo") is not None:
            # "제10조부터 제12조까지": 앞 인용을 범위로 바꾼다. 실제 조문 펼치기는 대상 법령의 조문 목록으로 한다.
            prev["range_to"] = (jo, br)
            prev["text"] = text[prev["start"]:m.end()]
            prev_end = m.end()
            continue
        c = {"law": law, "jo": jo, "branch": br, "part": _part(m.group(3)), "range_to": None, "type": "인용",
             "mutatis": False, "level": "조문", "start": pos, "text": m.group(0), "inferred": inferred}
        out.append(c)
        chain.append(c)
        if law is not SELF and not law.startswith(UNKNOWN):
            last_law = law
        prev, prev_end = c, m.end()
    close_chain(prev_end)
    return out
