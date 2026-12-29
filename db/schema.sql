-- 연관법조문 서비스의 Supabase(Postgres) 테이블 초안. 규모 측정 후 임베딩 차원 등을 확정한다.

create extension if not exists vector;

-- 법령·행정규칙·자치법규의 버전 단위 정보. 개정되면 mst가 바뀐 새 행이 생긴다.
create table laws (
  id             bigserial primary key,
  source         text not null check (source in ('law', 'admrul', 'ordin')),
  source_id      text not null,              -- 버전이 바뀌어도 유지되는 ID (법령ID, 행정규칙ID, 자치법규ID)
  mst            text not null,              -- 버전 일련번호
  name           text not null,
  short_name     text,
  kind           text,                       -- 법률, 대통령령, 총리령, 부령, 훈령, 예규, 고시, 조례, 규칙 등
  authority      text,                       -- 소관부처 또는 지자체
  system_group   text,                       -- 법률·시행령·시행규칙을 묶는 체계번호
  promulgated_at date,
  effective_at   date,
  change_type    text,                       -- 제개정구분(제정·일부개정·전부개정·타법개정 등, 법제처 목록 값. 2026-11-24 추가)
  status         text not null default '현행' check (status in ('현행', '시행예정', '폐지', '연혁')),
  raw_path       text,                       -- Storage에 보관한 원본 응답 경로
  fetched_at     timestamptz not null default now(),
  unique (source, mst)
);
create index on laws (source, source_id);

-- 조문. 내용 지문값(content_hash)이 같으면 이후 단계 결과를 다시 쓴다.
create table articles (
  id            bigserial primary key,
  law_id        bigint not null references laws(id) on delete cascade,
  article_key   text not null,               -- 예: '000200'(제2조), '000202'(제2조의2), 'add:20240101:000100'(부칙)
  jo_no         int,
  jo_branch     int not null default 0,
  title         text,
  location      text,                        -- 편·장·절 위치 (예: '제1장 총강 제2절 사무')
  content       text not null,
  structure     jsonb,                       -- 항·호·목 번호 골격과 본문 줄 번호. 원문은 content에만 둔다(중복 저장 방지)
  is_addendum   boolean not null default false,
  is_deleted    boolean not null default false,
  effective_at  date,                        -- 조문별 시행일자
  note          text,                        -- 조문참고자료 (예: [본조신설 1990ㆍ8ㆍ28])
  content_hash  text not null,
  cluster_id    bigint,                      -- 거의 같은 조례 조문 묶음의 대표 조문 id
  unique (law_id, article_key)
);
-- content_hash·cluster_id 색인은 2026-11-21 지웠다(412MB). 지문값으로 행을 찾는 쿼리가 없고(같은 조문끼리 비교만 함) cluster_id는 비어 있다.
-- 필요해지면: create index concurrently on articles (content_hash);

-- 임베딩. (조문 지문값, 모델)이 같으면 다시 계산하지 않는다. 차원은 모델 확정 후 조정한다.
create table embeddings (
  content_hash  text not null,
  model         text not null,
  embedding     halfvec(1024) not null,
  created_at    timestamptz not null default now(),
  primary key (content_hash, model)
);
create index on embeddings using hnsw (embedding halfvec_cosine_ops);

-- LLM 판정 결과 재사용 저장소. 열쇠는 (원 지문값, 후보 지문값, 프롬프트 버전, 모델)의 해시다.
create table llm_judgments (
  judge_key       text primary key,
  src_hash        text not null,
  dst_hash        text not null,
  prompt_version  text not null,
  model           text not null,
  result          jsonb not null,            -- 필요도(상·중·하), 근거, 관계 유형 등
  input_tokens    int,
  output_tokens   int,
  created_at      timestamptz not null default now()
);

-- 연관관계. 피인용은 별도 행 없이 dst 기준으로 조회한다.
create table relations (
  id              bigserial primary key,
  src_article_id  bigint not null references articles(id) on delete cascade,
  dst_article_id  bigint references articles(id) on delete cascade,  -- 대상을 아직 찾지 못하면 비워 둔다
  dst_text        text,                      -- 원문에 적힌 인용 표기 (예: 「지방자치법」 제5조제2항)
  type            text not null check (type in ('인용', '위임', '특례', '유사제도', '유사규정', '유사개념', '동반개정이력', '개념차용')),  -- 개념차용: 2026-11-17 추가
  src_part        text,                      -- 예: '제2항제3호'
  dst_part        text,
  method          text not null check (method in ('규칙', 'API', '임베딩', 'LLM')),
  score           real,
  necessity       text check (necessity in ('상', '중', '하')),
  rationale       text,
  evidence        text,                      -- 근거 문장. 원문에 실제로 있는지 검증한 것만 저장
  judge_key       text references llm_judgments(judge_key),
  status          text not null default '자동' check (status in ('자동', '검토필요', '확정', '기각')),
  created_at      timestamptz not null default now(),
  dst_law_id      bigint references laws(id) on delete cascade,  -- 법령 단위 인용이거나 조문을 못 찾았을 때의 대상 법령
  scope           text,                      -- 내부(같은 법령) / 외부
  granularity     text,                      -- 조문 / 법령
  mutatis         boolean not null default false,  -- 준용 문장 안의 인용
  dst_note        text                       -- 못 찾은 까닭: 조약 / 미수록(수집한 현행 법령·규칙·조례에 없음) / 대상 미상
                                             -- 찾았지만 추정한 연결: 약칭 추정(정의 없는 "법·영"을 문서 이름·제1조로 추정)
);
create index on relations (src_article_id);
create index on relations (dst_article_id);
create index on relations (type);
-- 법령 단위 관계 찾기(연관법령카드 '법령 전체' 묶음, 2026-11-18)와 법령 행을 지울 때 연쇄 삭제(매일 갱신, 2026-11-19)
create index relations_whole_law_idx on relations (dst_law_id) where dst_article_id is null;
create index relations_dst_law_id_idx on relations (dst_law_id);

-- 정의 용어 사전 (유사개념용)
create table terms (
  id          bigserial primary key,
  term        text not null,
  normalized  text not null,
  article_id  bigint not null references articles(id) on delete cascade,
  definition  text
);
create index on terms (normalized);

-- 개정 감지 기록. 처리되면 연관조문이 검토 큐에 오른다.
create table change_events (
  id                    bigserial primary key,
  source                text not null,
  source_id             text not null,
  old_mst               text,
  new_mst               text not null,
  changed_article_keys  text[],
  detected_at           timestamptz not null default now(),
  processed             boolean not null default false
);

-- 동반개정 검토 큐
create table review_queue (
  id               bigserial primary key,
  change_event_id  bigint references change_events(id),
  relation_id      bigint not null references relations(id) on delete cascade,
  status           text not null default '대기' check (status in ('대기', '확정', '기각', '보류')),
  assignee         uuid references auth.users(id),
  note             text,
  updated_at       timestamptz not null default now()
);

-- 중간 저장 지점. 작업이 끊기면 cursor부터 이어서 실행한다.
create table job_checkpoints (
  job         text primary key,
  cursor      jsonb,
  status      text not null default '대기',
  error       text,
  updated_at  timestamptz not null default now()
);

-- 로그인한 사용자만 읽고, 검토 큐는 로그인한 사용자가 수정한다. 쓰기 작업자는 서비스 키로 RLS를 우회한다.
alter table laws enable row level security;
alter table articles enable row level security;
alter table relations enable row level security;
alter table terms enable row level security;
alter table change_events enable row level security;
alter table review_queue enable row level security;
-- 아래 셋은 작업자 전용이라 정책을 두지 않는다(RLS만 켜서 외부 접근 차단).
alter table embeddings enable row level security;
alter table llm_judgments enable row level security;
alter table job_checkpoints enable row level security;
create policy "로그인 사용자 읽기" on laws for select to authenticated using (true);
create policy "로그인 사용자 읽기" on articles for select to authenticated using (true);
create policy "로그인 사용자 읽기" on relations for select to authenticated using (true);
create policy "로그인 사용자 읽기" on terms for select to authenticated using (true);
create policy "로그인 사용자 읽기" on change_events for select to authenticated using (true);
create policy "로그인 사용자 읽기" on review_queue for select to authenticated using (true);
create policy "로그인 사용자 검토" on review_queue for update to authenticated using (true);

-- 공개 웹(읽기 전용 계정 web_reader, 2026-11-17). 계정 자체는 비밀번호가 있어 여기 적지 않고 손으로 만든다.
-- create role web_reader login password '...' noinherit; alter role web_reader set statement_timeout = '60s';
grant usage on schema public to web_reader;
grant select on laws, articles, relations to web_reader;
create policy web_reader_read on laws for select to web_reader using (true);
create policy web_reader_read on articles for select to web_reader using (true);
create policy web_reader_read on relations for select to web_reader using (true);

-- 관계가 많은 법령 체계의 관계도 데이터를 미리 만들어 gzip JSON으로 둔다. 관계를 다시 적재하면 다시 만든다.
create table graph_cache (
  name       text primary key,             -- 법률 이름(체계 대표)
  data       bytea not null,               -- 관계도 JSON(gzip)
  n_edges    int not null,
  built_at   timestamptz not null default now()
);
alter table graph_cache enable row level security;
grant select on graph_cache to web_reader;
create policy web_reader_read on graph_cache for select to web_reader using (true);

-- 매일 갱신 실행 기록(8-3 운영 대시보드, 2026-11-20). job_checkpoints는 마지막 1건만 남아 실행마다 한 줄씩 쌓는다.
create table run_log (
  id          bigserial primary key,
  job         text not null,                -- daily_update 등
  started_at  timestamptz not null,
  finished_at timestamptz not null default now(),
  status      text not null,                -- 완료 / 실패
  stats       jsonb,                        -- 새 판 수·넣은·지운 관계·영향 체계·걸린 초 등
  error       text
);
alter table run_log enable row level security;
grant select on run_log, job_checkpoints to web_reader;
create policy web_reader_read on run_log for select to web_reader using (true);
create policy web_reader_read on job_checkpoints for select to web_reader using (true);

-- 사용자 이용 기록(2026-11-24 운영 DB 적용). 검색·관계도 열기·연관법령카드 내려받기를 한 줄씩 쌓아 관리 화면에서 통계로 본다.
-- 개인정보(IP·쿠키·브라우저 정보)는 남기지 않는다. 화면(web_reader)은 이 표에만 쓰기 권한을 받는다
create table usage_events (
  id      bigserial primary key,
  at      timestamptz not null default now(),
  kind    text not null check (kind in ('search', 'graph', 'card')),
  target  text not null,                  -- 검색어(기관만 고른 검색은 빈 문자열) 또는 법령·문서 이름
  detail  jsonb not null default '{}'     -- search: 결과 수(results)·기관 범위(scope) / graph: 문서(doc)
);
create index usage_events_at on usage_events (at);
alter table usage_events enable row level security;
grant select, insert on usage_events to web_reader;
grant usage on sequence usage_events_id_seq to web_reader;
create policy web_reader_read on usage_events for select to web_reader using (true);
create policy web_reader_write on usage_events for insert to web_reader with check (true);

-- 기관별 정비 대상: 이름이 바뀐 법령을 아직 옛 이름으로 적은 현행 조문(2026-12-29). 매일 갱신 끝에 pipeline/old_names.py가 통째로 다시 만든다.
-- 만들기가 실패해도 전날 목록이 온전히 남도록 laws·articles를 가리키지 않고 보일 값을 그대로 담는다. 자료 기준일은 job_checkpoints의 old_name_refs 줄.
-- 되돌리기: drop table old_name_refs; drop index concurrently relations_named_idx;
create table old_name_refs (
  source         text not null,
  source_id      text not null,
  name           text not null,            -- 옛 이름이 남은 문서
  kind           text,
  authority      text,
  promulgated_at date,                     -- 문서의 최근 공포·발령일
  article_key    text not null,
  jo_no          int,
  jo_branch      int not null default 0,
  title          text,
  old_name       text not null,            -- 본문에 적힌 옛 이름
  new_name       text not null,            -- 현행 법령 이름
  renamed_at     date,                     -- 이름이 바뀐 날(시행일). 모르면 비움
  amended_after  boolean not null,         -- 이름이 바뀐 뒤 문서를 개정했는데도 남았는가
  context        text not null,            -- 앞뒤 원문
  primary key (source, source_id, article_key, old_name)
);
create index on old_name_refs (authority);
alter table old_name_refs enable row level security;
grant select on old_name_refs to web_reader;
create policy web_reader_read on old_name_refs for select to web_reader using (true);
-- 인용 표기의 첫 「」(또는 『』) 안 이름으로 관계를 찾는다. 별표는 이름 중간에 줄이 바뀌기도 해 줄바꿈도 지운다. 식은 pipeline/old_names.py의 NAME_EXPR과 같아야 한다
create index concurrently relations_named_idx on relations (translate(split_part(translate(substr(dst_text, 2), '』', '」'), '」', 1), E' \n\r\t·ㆍ・', ''))
  where type in ('인용', '특례') and left(dst_text, 1) in ('「', '『');
