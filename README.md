# KorLawWeave 로위브

> 법 한 줄 고치면, 어디가 바뀌는지 미리 보여 드립니다.

- 서비스: **https://kor-lawweave.app** (설치 없이 브라우저에서 바로 써 볼 수 있습니다. Chrome·Edge, PC 화면 권장)
- 바로 보기: [전자정부법 제42조 관계도](https://kor-lawweave.app/law/%EC%A0%84%EC%9E%90%EC%A0%95%EB%B6%80%EB%B2%95#%EC%A0%9C42%EC%A1%B0) · [주민등록법 관계도](https://kor-lawweave.app/law/%EC%A3%BC%EB%AF%BC%EB%93%B1%EB%A1%9D%EB%B2%95) · [지방자치법 관계도](https://kor-lawweave.app/law/%EC%A7%80%EB%B0%A9%EC%9E%90%EC%B9%98%EB%B2%95)
- 처음 쓰는 분: [로위브 소개 PDF 12쪽](https://kor-lawweave.app/intro.pdf) · 사용자 매뉴얼: [PDF 88쪽](https://kor-lawweave.app/manual.pdf) · 대회 제출 작품설명: [docs/작품설명.md](docs/작품설명.md)

![조문 중심 관계도](docs/screenshots/article-focus.jpg)

## 30초 요약

- 법 조문 하나를 고치면 그 조문을 가리키는 다른 법령·규칙·조례가 줄줄이 흔들립니다. 전자정부법 제36조 하나를 가리키는 곳만 **7,163곳**입니다.
- 지금은 사람이 검색창으로 하나하나 찾습니다. 그런데 검색창으로는 절대 찾을 수 없는 관계가 있고, 실제로 정비는 빠지고 있습니다. 법 이름이 바뀐 뒤에도 옛 이름을 그대로 부르는 조문이 **1만 4천 곳** 넘게 남아 있습니다.
- 로위브는 현행 법령·행정규칙·자치법규 **19만 건, 조문 329만 개(조 단위)**를 매일 읽어 서로 이어진 관계를 지도로 그려 주고, 개정안을 넣으면 "함께 고쳐야 할 조문"을 몇 초 만에 뽑아 줍니다.

## 문제 — 법은 혼자 바뀌지 않는다

**이 일을 하는 사람**: 중앙부처 입법 담당 공무원(부칙의 '다른 법률의 개정'), 법제처 법령 심사 담당자(정비 누락 점검), 시·도와 시·군·구의 조례 담당자(상위 법이 바뀌면 고칠 조례 찾기), 공공기관 규정 담당자(내부 규정 정비).

**얼마나 자주** (서비스 DB, 2026년 12월 3일 기준)

- 지금 시행 중인 법률·시행령·시행규칙 5,635건 가운데 적어도 2,675건(47%)이 최근 1년 안에 새로 공포된 판입니다.
- 같은 1년 동안 행정규칙 6,815건, 자치법규 35,642건이 새로 공포되었습니다.
- 근무일로 나누면 하루에 법령 약 11건, 행정규칙 약 27건, 자치법규 약 140건입니다.

**왜 빠지나 — 세 가지 함정**

1. **너무 많습니다.** 조문 번호를 적어 가리키는 인용 관계만 300만 건이 넘고, 조문 하나에 수십~수천 곳을 손으로 열어 봐야 합니다.
2. **검색으로는 절대 안 나오는 관계가 있습니다.** 전자정부법 제42조는 형사소송법이라는 이름을 한 번도 적지 않고 '공소제기', '불송치결정', '불기소처분' 같은 형사소송법의 개념을 그대로 빌려 씁니다. 서로 가리키지 않으면서 같은 제도를 따로 둔 조문(국가공무원법 제9조와 지방공무원법 제13조의 소청심사위원회)도 마찬가지입니다.
3. **그래서 실제로 빠지고 있습니다.**
   - 법 이름이 바뀐 뒤에도 옛 이름을 그대로 부르는 인용이 현행 문서 8,068건에 14,691곳 남아 있습니다. 예: 「입양특례법」은 2025년 7월 '국내입양에 관한 특별법'으로 바뀌었지만, 법인세법 시행령 제3조는 지금도 「입양특례법」을 적고 있습니다.
   - 시행 예정인 개정 2,951개 조문을 분석해 보니, 개정으로 삭제되거나 항·호가 없어지는 조문을 다른 법령이 가리키던 2,209곳 가운데 같은 개정에서 함께 고쳐진 곳은 9%뿐이었습니다.

## 기능과 코드 위치

| 기능 | 하는 일 | 핵심 코드 |
|---|---|---|
| **1. 관계 지도** | 법률·시행령·시행규칙을 한 체계로 묶고, 조문마다 기대는 조문(왼쪽)과 영향받는 조문(오른쪽)을 마인드맵으로 그림. 상자를 누르면 근거 문장과 AI 판단 근거 | [web/lib/graph.ts](web/lib/graph.ts)(관계 조회), [web/lib/mindmap.ts](web/lib/mindmap.ts)(그리기·상세), [web/app/law/[name]/GraphView.tsx](web/app/law/%5Bname%5D/GraphView.tsx) |
| **2. 조문 하나 개정 미리보기** | '개정안 입력'에서 본문을 고치면 0.5초 뒤 인용·위임·특례·개념차용의 생김·사라짐·점검을 관계도에 겹쳐 표시. 'AI로 더 보기'는 새로 쓴 용어를 판정하고 함께 고칠 조문을 요약 | [web/lib/amendDiff.ts](web/lib/amendDiff.ts)(비교), [web/lib/citeExtract.ts](web/lib/citeExtract.ts)·[web/lib/citeResolve.ts](web/lib/citeResolve.ts)(인용 읽기), [web/app/law/[name]/AmendPanel.tsx](web/app/law/%5Bname%5D/AmendPanel.tsx), [web/lib/amendAi.ts](web/lib/amendAi.ts) |
| **3. 법령 전체 개정안 분석** | 현행 조문이 채워진 서식(엑셀·한글 HWPX)을 고쳐 올리면 조문을 유지·이동·변경·신설·삭제로 분류하고, 다른 법령이 이 법령을 가리키는 관계를 모두 맞대어 '번호 고침·근거 상실·점검'으로 묶음. 결과는 엑셀 세 시트. 파일은 브라우저 안에서만 읽고 서버에 저장하지 않음 | [web/lib/amendLawFile.ts](web/lib/amendLawFile.ts)(서식 읽기·검사), [web/lib/amendLawDiff.ts](web/lib/amendLawDiff.ts)(분석), [web/lib/amendLaw.ts](web/lib/amendLaw.ts)·[web/app/api/amend/law/route.ts](web/app/api/amend/law/route.ts)(서버), [web/lib/amendLawResult.ts](web/lib/amendLawResult.ts)(결과 엑셀), [web/app/amend/[name]/AmendLawView.tsx](web/app/amend/%5Bname%5D/AmendLawView.tsx) |
| **4. 기관별 정비 목록** | 소관기관을 고르면 이름이 바뀐 법령을 아직 옛 이름으로 적은 조문을 문서별로 모아 보여 주고 엑셀로 내려받음(`/revise`). 약칭만 쓴 곳과 '종전의 「○○법」'은 빼고 조문 단위로 합쳐 7,742개 문서 10,896곳(2026-12-29). 매일 갱신 때 다시 만듦 | [pipeline/old_names.py](pipeline/old_names.py)(목록 만들기), [web/app/revise/page.tsx](web/app/revise/page.tsx), [web/lib/reviseRows.ts](web/lib/reviseRows.ts) |
| **5. 바로 일에 쓰는 결과물** | 연관법령카드(엑셀), 관계도 PNG·PDF, 시행예정 조문 표시, 최근 공포 법령, 조문 주소 공유(예: `/law/전자정부법#제42조`) | [web/lib/card.ts](web/lib/card.ts), [web/lib/graphExport.ts](web/lib/graphExport.ts), [web/lib/recentLaws.ts](web/lib/recentLaws.ts) |

![관계의 근거 문장](docs/screenshots/detail-reasons.jpg)

## 무엇을 이어 주나

| 관계 | 뜻 | 찾는 방법 | 핵심 코드 |
|---|---|---|---|
| 인용·피인용 (약 300만) | 다른 법령의 이름과 조문 번호를 적어 가리키는 관계 | 규칙 파서(약칭·개칭·「같은 법」 처리 포함) | [pipeline/parse_citations.py](pipeline/parse_citations.py), [pipeline/build_relations.py](pipeline/build_relations.py), [pipeline/build_aliases.py](pipeline/build_aliases.py) |
| 위임 (32만) | 법률이 시행령·시행규칙·조례에 자세한 내용을 맡기는 관계 | 위임 문구 짝짓기 + 법제처 위임법령 정보 | [pipeline/build_delegations.py](pipeline/build_delegations.py) |
| 특례 (5천) | "○○법 제N조에도 불구하고"처럼 다른 법의 규정에 예외를 두는 관계 | 문장 꼴 규칙 | [pipeline/build_relations.py](pipeline/build_relations.py) |
| 유사제도·유사규정 (85만) | 서로 가리키지 않아도 같은 제도를 각자 둔 조문 | 후보 추출 → AI 판정(필요도 상·중·하와 근거) | [pipeline/build_similar_candidates.py](pipeline/build_similar_candidates.py), [pipeline/judge_similar.py](pipeline/judge_similar.py) |
| 개념차용 (32만) | 법령 이름 없이 다른 법률이 정한 용어를 그대로 쓰는 관계 | 개념어 추출 → 그 용어를 정한 조문을 AI가 고름 | [pipeline/concept_borrow.py](pipeline/concept_borrow.py), [pipeline/build_concept_dict.py](pipeline/build_concept_dict.py) |
| 동반개정이력 (3만) | 과거에 같은 개정으로 함께 고쳐진 조문 | 부칙 "다른 법률의 개정" 분석 | [pipeline/build_coamend.py](pipeline/build_coamend.py) |

대상은 현행 **법률·시행령·시행규칙, 행정규칙, 자치법규 약 19만 건**과 시행 예정 법령입니다. 법률·시행령·시행규칙은 한 체계로 묶어 보여 주고, 행정규칙·자치법규는 문서별로 보여 줍니다.

## 구조

```
법제처 Open API ──▶ GitHub Actions (Python, 매일 아침 6시)
                     수집 → 조문 구조화 → 규칙 관계 분석 → 큰 관계도 미리 만들기
                     AI 판정: 개념차용은 매일 새 판만, 유사제도는 일괄 판정
                     (결과는 지문값 열쇠로 저장해 재사용)
                          │
                          ▼
                   Supabase Postgres (법령·조문·관계·판정·실행 기록)
                          │ 읽기 전용 계정
                          ▼
                   Vercel · Next.js (검색, 관계도, 개정안 분석, 엑셀·PNG·PDF 내려받기)
```

- **규칙으로 되는 것은 규칙으로**, 의미 판단이 필요한 유사제도·개념차용에만 AI를 씁니다.
- **AI 판정은 다시 사지 않습니다.** 두 조문의 지문값, 지침 버전, 모델을 열쇠로 저장해 조문이 바뀌지 않으면 다시 묻지 않습니다. 그래서 매일 갱신 비용이 작습니다.
- **안전장치**: 법제처 자료가 하루에 크게 줄면 갱신을 스스로 멈추고, 모든 실행을 기록하며, 아침 감시 작업이 실패를 알립니다([pipeline/daily_update.py](pipeline/daily_update.py), [pipeline/watch.py](pipeline/watch.py), [.github/workflows/](.github/workflows/)).

## 완성도 — 정답과 맞춰 보고, 깨뜨려 보고, 고쳤다

**정답과 맞춰 봄**

| 대상 | 방법 | 결과 |
|---|---|---|
| 규칙 관계(인용·위임 등) | 실제 개정에서 "함께 고쳐진 조문" 3,293쌍을 정답으로 삼아 재현율 측정 | **94.8%** (3,121쌍) |
| 유사제도 AI 판정 | 사람이 먼저 가려 매긴 50쌍과 비교 | 사람이 "관련 높음·중간"으로 본 쌍을 **100%** 찾음 |
| 법령 전체 개정안 분석 | 시행 예정 개정이 있는 497개 법령을 '현행 → 개정안'으로 넣고 실제 결과와 비교([web/scripts/verify_amend_law.ts](web/scripts/verify_amend_law.ts)) | 나가는 인용 생김 4,825건·사라짐 11,136건 일치, **490개 법령 완전 일치**(나머지 33건은 표기만 바뀌고 같은 조문을 가리키는 경우) |

**일부러 깨뜨려 봄**

- 단위 테스트 **319개**(파이프라인 182, 웹 137)를 고칠 때마다 돌립니다. 매일 갱신도 단위 테스트를 먼저 통과해야 돕니다.
- 검색·관계도 실제 데이터 125개 시나리오와 이상한 입력 20개를 3번 반복해 실패 0(검색 평균 0.4초, 관계도 0.3초, [tests/e2e_search.py](tests/e2e_search.py)).
- 법령 전체 개정안은 실제 법령 1,512개(조문 60,300개)로 서식을 만들고 다시 읽는 시험에서 처음 나온 실패 22건의 원인 다섯 가지를 모두 고쳐 0건. 한글 프로그램으로 민법 서식(142쪽)을 실제로 고쳐 저장한 파일도 기대와 정확히 맞았고, 무작위 법령 155개에 465번 분석을 보내 서버 오류 0.

**틀려도 친절하게, 누구나 쓰도록**

- 옛 한글(.hwp), PDF, 깨진 파일, 빈 파일, 다른 법령 서식 등 잘못된 파일 열 가지 모두 "무엇을 어떻게 고치라"고 한국어로 안내합니다.
- 화면 요소 60곳 넘게 역할·이름(role, aria-label)을 붙였고, 다크 모드, 휴대폰 폭(375px), 움직임 줄이기 설정, Esc 키 닫기를 지원합니다.
- 개인정보를 받지 않습니다.

## 시연 순서(약 5분)

1. '전자정부법' 검색 → 관계도 열기
2. 좌측 조문 목록에서 제42조 누르기 → 이름 한 번 안 나오는 형사소송법이 '개념차용'으로 이어진 것 확인 → 가운데 관계도에서 형사소송법 상자를 눌러 우측 '상세' 영역에서 근거 문장 보기
3. '개정안 입력'에서 '불송치결정' 지우기 → 형사소송법 관계가 '사라짐'으로 바뀌는 것 확인
4. '법령 전체 개정안' → 엑셀 서식 받기 → 제36조를 제36조의2로 고쳐 올리기 → '함께 고칠 조문' 7,163곳 확인 → 결과 엑셀 받기
5. 국내입양에 관한 특별법의 '옛 이름 인용' → 지금도 「입양특례법」을 부르는 법인세법 시행령 제3조 확인
6. 연관법령카드(엑셀)와 관계도 PDF 받기

## 확산 가능성

- **쓸 수 있는 곳**: 중앙부처 법무담당부서 및 법령/행정규칙 소관 부서(개정안 작성 전 영향 조문 목록, 부칙 '다른 법률의 개정' 대상 찾기), 법제처(심사 때 정비 누락 점검, 옛 이름 인용 1만 4천 곳 일괄 정비), 지방자치단체 법무·조례 담당(상위 법 개정 때 고칠 조례 찾기), 공공기관 규정 담당, 국회·지방의회 입법 지원 부서, 법학 교육.
- **지금 바로**: 브라우저만 있으면 됩니다. 설치가 필요 없습니다.
- **넓히기**: 같은 구조에 기관 내부 규정을 넣으면 "법이 바뀌면 우리 규정 어디를 고치나" 도구가 됩니다.

## 코드 읽는 순서(심사·검토용)

1. [pipeline/parse_citations.py](pipeline/parse_citations.py) — 조문 본문에서 「○○법」 제N조, 「같은 법」, 약칭을 읽어 내는 규칙 파서
2. [pipeline/concept_borrow.py](pipeline/concept_borrow.py) — 이름 없이 빌려 쓴 개념을 찾아 AI로 판정
3. [pipeline/daily_update.py](pipeline/daily_update.py) — 매일 바뀐 판만 다시 분석하는 갱신 흐름과 안전장치
4. [web/lib/amendLawDiff.ts](web/lib/amendLawDiff.ts) — 법령 전체 개정안에서 함께 고칠 조문을 뽑는 순수 함수(테스트: [web/lib/amendLawDiff.test.ts](web/lib/amendLawDiff.test.ts))
5. [web/lib/mindmap.ts](web/lib/mindmap.ts) — 관계도 화면과 근거 표시
6. [db/schema.sql](db/schema.sql) — 법령·조문·관계·판정·실행 기록 테이블

## 폴더

| 폴더 | 내용 |
|---|---|
| `pipeline/` | 수집(`collect_raw.py`), 조문 구조화(`parse_*.py`), 관계 분석(`build_*.py`, `parse_citations.py`, `concept_borrow.py`), AI 판정(`judge_*.py`), 매일 갱신(`daily_update.py`), 아침 감시(`watch.py`) |
| `db/schema.sql` | DB 구조 |
| `web/` | Next.js 화면과 API. 관계도 `web/lib/mindmap.ts`, 검색 `web/lib/search.ts`, 개정안 분석 `web/lib/amend*.ts` |
| `web/scripts/` | 실제 데이터 검증 스크립트(`verify_amend_law.ts` 등) |
| `tests/` | 파이프라인 단위 테스트와 실제 데이터 끝까지 시험(`e2e_search.py`, `e2e_revise.py`) |
| `devset/` | 정답셋 표본 |
| `docs/` | 작품설명, 설계 문서(`plan.md`, `relation-types.md`, `concept-borrow-design.md` 등), 작업 기록(`context-notes.md`) |
| `.github/workflows/` | 매일 갱신(`collect-raw.yml`), 아침 감시(`watch.yml`) |

## 직접 실행하기(개발자용)

서비스는 https://kor-lawweave.app 에서 바로 쓸 수 있습니다. 코드를 직접 돌려 보려면 아래처럼 합니다.

```bash
# 1) 환경변수: .env.example을 .env로 복사하고 법제처 인증키(LAW_OC)와 DB 연결을 채운다
cp .env.example .env

# 2) 파이프라인 단위 테스트(182개)
pip install -r requirements.txt
python -m unittest discover -s tests

# 3) 웹 단위 테스트(137개)와 개발 서버 (http://localhost:3457)
cd web
npm install
npm test
npm run dev
```

웹은 배포에서 읽기 전용 DB 계정(`WEB_DB_URL`)만 씁니다.
