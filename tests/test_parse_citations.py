# 인용 추출기를 실제 법령 문장(외부·내부·같은 법·같은 조·약칭·범위·특례·준용)으로 검증하는 테스트
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "pipeline"))
import parse_citations as pc  # noqa: E402


def refs(text, aliases=None):
    return [(c["law"], c["jo"], c["branch"], c["part"], c["type"], c["level"]) for c in pc.extract(text, aliases or {})]


class CitationTest(unittest.TestCase):
    def test_external_article(self):
        r = refs("…「위생용품 관리법」 제2조제1호에 따른 위생용품은 제외한다")
        self.assertEqual(r, [("위생용품 관리법", 2, 0, "제1호", "인용", "조문")])

    def test_internal_article_and_range(self):
        cs = pc.extract("제75조제1항부터 제3항까지의 규정에 따른 취소, 제48조의2부터 제48조의5까지", {})
        self.assertEqual([(c["law"], c["jo"], c["branch"], c["range_to"]) for c in cs],
                         [(None, 75, 0, None), (None, 48, 2, (48, 5))])

    def test_same_law_and_same_jo(self):
        r = refs("다만, 「식품위생법」 제75조제5항, 제82조제1항 단서 및 같은 조 제2항에 대하여 같은 법 제80조에 따라")
        self.assertEqual(r, [("식품위생법", 75, 0, "제5항", "인용", "조문"), ("식품위생법", 82, 0, "제1항", "인용", "조문"),
                             ("식품위생법", 82, 0, "제2항", "인용", "조문"), ("식품위생법", 80, 0, "", "인용", "조문")])

    def test_law_level(self):
        self.assertEqual(refs("「영화 및 비디오물의 진흥에 관한 법률」에 따른 영화"),
                         [("영화 및 비디오물의 진흥에 관한 법률", None, 0, "", "인용", "법령")])

    def test_alias_definition_and_use(self):
        text = "“장애인”이란 「장애인복지법」(이하 “법”이라 한다) 제2조제1항에 해당하는 사람을 말한다. 2. 법 제2조제4항에 따른"
        aliases = pc.build_aliases("거창군 조례", [{"본문": text}])
        self.assertEqual(aliases, {"법": "장애인복지법"})
        r = refs(text, aliases)
        self.assertEqual([x[:4] for x in r], [("장애인복지법", 2, 0, "제1항"), ("장애인복지법", 2, 0, "제4항")])

    def test_default_aliases_for_decree_and_rule(self):
        self.assertEqual(pc.default_aliases("재난 및 안전관리 기본법 시행규칙"),
                         {"법": "재난 및 안전관리 기본법", "영": "재난 및 안전관리 기본법 시행령"})
        self.assertEqual(pc.default_aliases("거창군 재난관리기금 운용 및 관리 조례 시행규칙"),
                         {"조례": "거창군 재난관리기금 운용 및 관리 조례"})
        aliases = pc.default_aliases("소방기본법 시행규칙")
        r = refs("구급대원은 영 제21조제1항에 따라 이송하지 아니하는 경우 법 제11조 및 이 규칙 제3조에 따라", aliases)
        self.assertEqual([x[:2] for x in r], [("소방기본법 시행령", 21), ("소방기본법", 11), (None, 3)])

    def test_word_ending_in_alias_is_not_alias(self):
        r = refs("「민법」 제3조, 형법 제5조", {"법": "X법"})  # "형법"의 '법'은 약칭이 아니다
        self.assertEqual([x[:2] for x in r], [("민법", 3), (None, 5)])

    def test_exception_is_special(self):
        r = refs("위원장 등은 「정부조직법」 제10조에도 불구하고 정부위원이 된다.")
        self.assertEqual(r, [("정부조직법", 10, 0, "", "특례", "조문")])
        r = refs("「국가공무원법」 제26조 및 제28조의 규정에도 불구하고 임용한다.")
        self.assertEqual([x[4] for x in r], ["특례", "특례"])
        self.assertEqual(refs("제5조에도 불구하고")[0][4], "인용")  # 같은 법 안의 예외는 특례가 아니다

    def test_mutatis(self):
        cs = pc.extract("항고에 관하여는 제57조부터 제62조까지의 규정을 준용한다. 제70조에 따라 한다.", {})
        self.assertEqual([(c["jo"], c["mutatis"]) for c in cs], [(57, True), (70, False)])

    def test_list_after_range_and_titles_keeps_law(self):
        r = refs("「자본시장과 금융투자업에 관한 법률」 제30조부터 제33조까지, 제40조, 제61조, 제63조(같은 법 제6조에 따른)")
        self.assertEqual([x[:2] for x in r], [("자본시장과 금융투자업에 관한 법률", n) for n in (30, 40, 61, 63, 6)])
        r = refs("「형법」 제301조(강간등 상해ㆍ치상)ㆍ제302조(미성년자등에 대한 간음)ㆍ제303조")
        self.assertEqual([x[:2] for x in r], [("형법", 301), ("형법", 302), ("형법", 303)])

    def test_list_inside_title_parens_keeps_law(self):
        r = refs("「형법」 제351조(제347조, 제347조의2, 제348조의 상습범)ㆍ제352조")
        self.assertEqual([x[:3] for x in r], [("형법", 351, 0), ("형법", 347, 0), ("형법", 347, 2), ("형법", 348, 0),
                                              ("형법", 352, 0)])
        # 괄호 안 문장 속 조도, 괄호 닫힌 뒤 이어지는 조도 앞 법령이다(자기 법이면 "이 법"이라 쓴다)
        r = refs("「형법」 제351조(제347조 및 제348조의 상습범에 한정한다) 또는 제352조, 이 법 제3조")
        self.assertEqual([x[:2] for x in r], [("형법", 351), ("형법", 347), ("형법", 348), ("형법", 352), (None, 3)])
        r = refs("「형법」 제332조의 죄(제329조부터 제331조까지의 상습범으로 한정한다) 또는 그 미수죄, 제333조부터 제336조까지의 죄")
        self.assertEqual([x[:2] for x in r], [("형법", 332), ("형법", 329), ("형법", 333)])

    def test_bare_law_names(self):
        known = {"지방재정법", "상속세 및 증여세법", "대한민국헌법", "헌법"}.__contains__
        cs = pc.extract("지방재정법 제32조의6에 따라, 상속세 및 증여세법 제61조 제1항 및 같은법 시행령 제50조, 헌법 제37조", {}, known)
        self.assertEqual([(c["law"], c["jo"], c["branch"]) for c in cs],
                         [("지방재정법", 32, 6), ("상속세 및 증여세법", 61, 0), ("상속세 및 증여세법 시행령", 50, 0), ("헌법", 37, 0)])
        # 알려지지 않은 이름은 내부 인용으로 둔다
        self.assertEqual(pc.extract("어느법 제3조", {}, known)[0]["law"], None)

    def test_old_style_and_bracket_decree_and_addendum(self):
        r = refs("「국가를 당사자로 하는 계약에 관한 법률」 시행령 제51조, 재난법 제54조 및 동법 시행령 제64조의2")
        self.assertEqual([x[:2] for x in r][0], ("국가를 당사자로 하는 계약에 관한 법률 시행령", 51))
        self.assertEqual(refs("법률 제11614호 조세특례제한법 일부개정법률 부칙 제41조에 따른"), [])

    def test_bare_alias_definition(self):
        known = {"전통시장 및 상점가 육성을 위한 특별법 시행령"}.__contains__
        text = "전통시장 및 상점가 육성을 위한 특별법 시행령(이하 “시행령”이라 한다)제19조제2항제1호에 따른 위원"
        aliases = pc.build_aliases("○○시 조례", [{"본문": text}], known)
        self.assertEqual(aliases, {"시행령": "전통시장 및 상점가 육성을 위한 특별법 시행령"})

    def test_undefined_alias_is_unknown_not_internal(self):
        r = refs("①법 제179조의2제2항의 규정에 의하여 감정서의 설명을 하게 할 때")  # 형사소송규칙: "법"을 정의하지 않음
        self.assertEqual(r[0][0], pc.UNKNOWN + "법")
        r = refs("① 같은 법 시행령 제26조에 따라 신청서를 낸다.")  # 앞에 가리킬 법령이 없음
        self.assertEqual(r[0][0], pc.UNKNOWN + "같은 법 시행령")
        known = {"소비자기본법"}.__contains__
        r = [(c["law"], c["jo"]) for c in pc.extract(
            "「소비자기본법」 제29조 제1항 및 같은법 시행령(이하 “영”이라 한다) 제23조 규정에 따라", {}, known)]
        self.assertEqual(r, [("소비자기본법", 29), ("소비자기본법 시행령", 23)])

    def test_same_law_decree(self):
        r = refs("「건축법」 제11조 및 같은 법 시행령 제8조에 따른")
        self.assertEqual([x[:2] for x in r], [("건축법", 11), ("건축법 시행령", 8)])

    def test_same_law_sub_after_sub_uses_base_law(self):
        # 「장애인복지법」 제32조, 같은 법 시행령 제2조제1항 및 같은 법 시행규칙 제3조 — "같은 법"은 법률이다(실측: 가평군 군세 감면 조례)
        laws = [c["law"] for c in pc.extract("「장애인복지법」제32조, 같은 법 시행령 제2조제1항 및 같은 법 시행규칙 제3조부터 제7조까지에 따라", {})]
        self.assertEqual(laws, ["장애인복지법", "장애인복지법 시행령", "장애인복지법 시행규칙"])
        laws = [c["law"] for c in pc.extract("「지방계약법」 제3항과 같은 법 시행령 제109조에 따라 … 같은 법 시행령 제59조에 따라", {})]
        self.assertEqual(laws, ["지방계약법", "지방계약법 시행령", "지방계약법 시행령"])
        laws = [c["law"] for c in pc.extract("「약사법 시행령」 제3조 및 같은 법 제5조", {})]
        self.assertEqual(laws, ["약사법 시행령", "약사법"])

    def test_same_law_in_brackets(self):
        # 「같은 법 시행령」(이하 "영"이라 한다) 제2조, 「동법 시행령」이 정하는 바 (실측: 행정규칙)
        r = refs("「공항소음방지법」(이하 \"법\"이라 한다) 제5조, 「같은 법 시행령」(이하 \"영\"이라 한다) 제2조 제3항")
        self.assertEqual([x[0] for x in r], ["공항소음방지법", "공항소음방지법 시행령"])
        r = refs("「국가연구개발혁신법」 및 「동법 시행령」이 정하는 바를 따른다")
        self.assertEqual([(x[0], x[5]) for x in r], [("국가연구개발혁신법", "법령"), ("국가연구개발혁신법 시행령", "법령")])
        r = refs("「항공사업법」 제2조제8호 및 「같은 법」 제2조제16호")
        self.assertEqual([x[0] for x in r], ["항공사업법", "항공사업법"])

    def test_bracketed_alias_and_appendix(self):
        # (이하 "「지역요령」"이라 한다)처럼 약칭에 낫표를 씌운 경우, 「별표 1」은 법령이 아니다
        arts = [{"본문": "「지역산업지원사업 공통운영요령」(이하 \"「지역요령」\"이라 한다) 제54조에 의한"}]
        aliases = pc.build_aliases("평가관리지침", arts)
        self.assertEqual(aliases.get("지역요령"), "지역산업지원사업 공통운영요령")
        r = refs("「지역요령」 제10조에 따라 「별표 1」의 점검표를 쓴다", aliases)
        self.assertEqual(r, [("지역산업지원사업 공통운영요령", 10, 0, "", "인용", "조문")])

    def test_scoped_alias_follows_nearest_definition(self):
        # 행정권한의 위임 및 위탁에 관한 규정: 항마다 (이하 이 항에서 "법"이라 한다)로 다른 법을 정의한다(실측)
        text = ("③ 「약사법」(이하 이 항에서 \"법\"이라 한다) 제31조제1항 및 법 제42조에 따른 권한 "
                "④ 「농수산물 품질관리법」(이하 이 항에서 \"법\"이라 한다)에 따른 다음 사항 9. 법 제114조제1항제9호에 따른 청문")
        r = [(c["law"], c["jo"]) for c in pc.extract(text, {}) if c["jo"]]
        self.assertEqual(r, [("약사법", 31), ("약사법", 42), ("농수산물 품질관리법", 114)])

    def test_double_angle_brackets(self):
        # 『공공기관의 정보공개에 관한 법률』(이하 “법”이라 한다)(실측: 경산시 정보공개 조례)
        text = "『공공기관의 정보공개에 관한 법률』(이하 “법”이라 한다)과 이 조례에 따라 공개한다. 다만, 법 제9조 제1항의 비공개 대상정보"
        aliases = pc.build_aliases("경산시 정보공개 조례", [{"본문": text}], source="ordin")
        r = [(c["law"], c["jo"]) for c in pc.extract(text, aliases)]
        self.assertEqual(r, [("공공기관의 정보공개에 관한 법률", None), ("공공기관의 정보공개에 관한 법률", 9)])

    def test_upper_law_from_document_name(self):
        known = {"공공차관의도입및관리에관한법률", "민사소송법", "공직자윤리법"}.__contains__
        # 띄어쓰기 없는 옛 시행령 이름
        self.assertEqual(pc.build_aliases("공공차관의도입및관리에관한법률시행령", [], known, "law")["법"],
                         "공공차관의도입및관리에관한법률")
        # 이름이 시행령·시행규칙으로 끝나지 않는 규칙: 민사소송규칙의 "법" = 민사소송법 (추정)
        a = pc.build_aliases("민사소송규칙", [], known, "law")
        self.assertEqual(a["법"], "민사소송법")
        self.assertIn("법", a[pc.INFERRED])
        self.assertEqual(pc.build_aliases("공직자윤리법의 시행에 관한 국회규칙", [], known, "law")["법"], "공직자윤리법")
        # 있지도 않은 "○○법"은 만들지 않는다
        self.assertNotIn("법", pc.build_aliases("건축물의 설비기준 등에 관한 규칙", [], known, "law"))

    def test_statute_bare_law_is_itself(self):
        # 법률 안의 "법 제55조"는 자기 자신(실측: 병역법)
        a = pc.build_aliases("병역법", [], None, "law")
        self.assertEqual(a["법"], "병역법")
        c = pc.extract("편입되기 전의 신분에 따른 복무기간에서 법 제55조제1항에 따른 군사교육을 받은 기간", a)[0]
        self.assertEqual((c["law"], c["jo"], c["inferred"]), ("병역법", 55, True))

    def test_upper_law_from_first_article(self):
        # 조례·행정규칙이 정의 없이 쓰는 "법·영·규칙"은 제1조에서 처음 밝힌 법률과 그 시행령·시행규칙이다(실측: 건축 조례)
        known = {"건축법"}.__contains__
        arts = [{"article_key": "000100", "본문": "이 조례는 「건축법」, 같은 법 시행령 및 같은 법 시행규칙에서 위임된 사항을 규정한다."},
                {"article_key": "000300", "본문": "영 제5조에 따른 위원회 … 법 제11조에 따른 허가 … 규칙 제6조"}]
        a = pc.build_aliases("평택시 건축 조례", arts, known, "ordin")
        cs = pc.extract(arts[1]["본문"], a, known)
        self.assertEqual([(c["law"], c["jo"], c["inferred"]) for c in cs],
                         [("건축법 시행령", 5, True), ("건축법", 11, True), ("건축법 시행규칙", 6, True)])
        # 앞에 가리킬 법이 없는 "같은 법 시행령"도 제1조의 법으로
        c = pc.extract("같은 법 시행령 제26조에 따라 신청서를 낸다.", a, known)[0]
        self.assertEqual((c["law"], c["inferred"]), ("건축법 시행령", True))

    def test_ordinance_rule_does_not_treat_ordinance_as_law(self):
        # 조례 시행규칙의 "조례"는 상위 조례, "법"은 제1조의 법률이다(이름의 조례를 "법"으로 읽으면 틀린다)
        known = {"하수도법"}.__contains__
        arts = [{"article_key": "000100", "본문": "이 규칙은 「하수도법」 및 「홍성군 하수도 사용 조례」에서 위임된 사항을 규정한다."}]
        a = pc.build_aliases("홍성군 하수도 사용 조례 시행규칙", arts, known, "ordin")
        self.assertEqual((a["조례"], a["법"]), ("홍성군 하수도 사용 조례", "하수도법"))

    def test_explicit_definition_beats_inference(self):
        known = {"건축법", "주차장법"}.__contains__
        arts = [{"article_key": "000100", "본문": "이 조례는 「건축법」에서 위임된 사항을 규정한다."},
                {"article_key": "000200", "본문": "「주차장법」(이하 “법”이라 한다) 제19조에 따른 부설주차장"}]
        a = pc.build_aliases("어느 주차장 조례", arts, known, "ordin")
        self.assertEqual(a["법"], "주차장법")
        self.assertNotIn("법", a[pc.INFERRED])


if __name__ == "__main__":
    unittest.main()
