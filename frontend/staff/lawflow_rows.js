// 12-11 사용자 1: lawflow DB 표({tables, past, old, kb_any}, 서버 GET /api/rows/{cid}) → 화면 민원 전체 행(window.STAFF 꼴).
// 12-20 사용자 1: 통째로 받던 /lawflow.js·/data.js는 없앰. 목록은 서버 요약 행(GET /api/rows), 민원을 열 때 그 민원 것만 받아 이 build로 전체 행을 만듦(store.ensure)
// 표가 있으면 STAFF를 lawflow 민원(지금 C073 하나)으로 갈아 끼운다. 표가 없으면(빌드·묶음) 아무것도 안 함 → data.js 그대로.
// 12-13 사용자 1: 표 행은 평평함 = 키(cid·y·id) + 값 칸(지금 값) + state(init·수정됨·삭제됨) + by("ai" 또는 담당자 계정 id) + at. 삭제됨 행은 뺌.
//  by가 "ai"면 표시 'AI'(처음 돌렸거나 모델을 다시 돌린 값), 그 밖에는 '담당자'. 처음 돌린 결과(원본)는 init 표({cid, stage, at, tables}) — AI 초안 비교 기준에 씀.
//  흐름 상태 cases 표(민원마다 시작 상태, 글 없음)가 있으면 그 민원 행에 seed_flow로 붙여 화면이 그 상태로 시작함(서버와 같게).
// 화면 목차가 바로 쓰는 칸(items·refs·draft·work_items …)은 옛 꼴로 만들고, 법령·검사처럼 lawflow에만 있는 것은 r.lf에 표마다 보이는 값 줄(y·id·by 붙임)로 둔다(steps만 표 행 그대로).
// 참고 자료(kb): lawflow DB의 kb 표(12-14, kb_refresh.py가 요지마다 새로 찾음)가 있으면 그것, 없으면 data.js의 같은 민원 것(12-09 결정).
// 12-13 사용자 1: 페이지를 연 뒤 들어온 민원(민원 넣기·다른 브라우저에서 배정)도 행으로 만들게 build(L)를 window.LAWFLOW_ROWS로 내놓음.
//  data.js 행(kb·추천 부서)은 처음 한 번 잡아 둔 것(OLD)을 씀
(function () {
  if (typeof window === "undefined") return;
  var OLD = {};
  (window.STAFF || []).forEach(function (r) { OLD[r.id] = r; });
  window.LAWFLOW_ROWS = build;
  var rows0 = build(window.LAWFLOW);
  if (rows0) window.STAFF = rows0;

  function build(L) {
  if (!L || !L.tables || !(L.tables.complaints || []).length) return null;
  var T = L.tables;
  var of = function (t, cid) { return (T[t] || []).filter(function (r) { return r.cid === cid; }); };
  var live = function (r) { return r.state !== "삭제됨"; };
  var SKIP = { cid: 1, y: 1, id: 1, state: 1, by: 1, at: 1 };
  var val = function (r) { var o = {}; Object.keys(r).forEach(function (k) { if (!SKIP[k]) o[k] = r[k]; }); return o; };  // 값 칸만
  var who = function (r) { return !r.by || r.by === "ai" ? "AI" : "담당자"; };
  // 원본(init 표)에서 이 행과 키가 같은 행의 값. 없으면 null
  var initOf = function (t, stage, r) {
    var L = (T.init || []).filter(function (x) { return x.cid === r.cid && x.stage === stage; })[0];
    var o = L && ((L.tables || {})[t] || []).filter(function (x) { return (x.y == null ? null : x.y) === (r.y == null ? null : r.y) && (x.id == null ? null : x.id) === (r.id == null ? null : r.id); })[0];
    return o ? val(o) : null;
  };
  var model = function (r) { return who(r) === "AI" ? val(r) : initOf("drafts", "draft", r) || {}; };  // AI 초안 = 지금 값이 AI 것이면 그것, 담당자가 고쳤으면 원본
  // 단계 표 행 → 보이는 값 한 줄(키 y·id + 값 + by), 지운 행은 뺌
  var eff = function (t, cid) { return of(t, cid).filter(live).map(function (r) { return Object.assign(val(r), { y: r.y, id: r.id, by: who(r) }); }); };
  // 12-13 사용자 1: 민원마다 시작 상태 = DB cases 표(시연 처음 상태는 runs/backup/db/cases.jsonl에 정해 둠). 표에 없으면 새로 들어옴
  var CASES = {};
  (T.cases || []).forEach(function (x) { var o = Object.assign({}, x); delete o.cid; CASES[x.cid] = o; });
  var old = OLD;

  // 관련 업무 줄: '업무 이름(짚은 원문) → 까닭' 을 ' / '로 이어 씀(scope.parse 그대로)
  function works(s) {
    if (!s || !s.work) return [];
    if (Array.isArray(s.work)) return s.work.map(function (w) { return { name: String(w.name || "").trim(), quote: String(w.quote || "").trim(), why: String(w.why || "").trim() }; });  // 옛 저장분(목록 꼴)
    return s.work.split(/\s+\/\s+/).map(function (w) {
      var m = w.match(/^([^(]*)\((.*)\)\s*→\s*([\s\S]*)$/);
      return m ? { name: m[1].trim(), quote: m[2].trim(), why: m[3].trim() } : { name: w.trim(), quote: "", why: "" };
    });
  }

  var OLDP = L.old || {};  // 서버가 나눠 준 옛 자료(추천 부서·참고 자료) — 없으면 data.js 행(OLD)
  var rows = T.complaints.map(function (c) {
    var cid = c.cid, o = OLDP[cid] || old[cid] || {};
    var items = of("yoji", cid).filter(live).sort(function (a, b) { return a.y - b.y; }).map(function (r) {
      var q = of("quotes", cid).filter(function (x) { return x.y === r.y && live(x); })
        .map(function (x) { return Object.assign(val(x), { by: who(x) }); });
      return Object.assign(val(r), { y: r.y, by: who(r), quotes: q });
    });
    var yMax = of("yoji", cid).reduce(function (m, r) { return Math.max(m, r.y || 0); }, 0);  // 지운 요지 포함 가장 큰 번호(새 요지는 그다음, 번호 다시 안 씀)
    var sc = of("scope", cid)[0] || null, s = sc ? val(sc) : null;
    var refs = {};
    of("past_picks", cid).filter(live).forEach(function (r) {
      var v = val(r), p = (L.past || {})[v.past_cid] || {};
      (refs[r.y] = refs[r.y] || []).push({ uid: r.id, cid: v.past_cid, date: String(p.notified_at || "").slice(0, 10), q: v.summary, why: v.why, title: p.title || "", body: p.body || "", received: String(p.received_at || "").slice(0, 10), a: p.answer || "", by: who(r) });
    });
    // 12-14 사용자 1: 참고 자료 = lawflow 요지마다 새로 찾은 kb 표(pipeline/lawflow/kb_refresh.py). 표가 없으면(빌드·묶음) data.js 옛 것
    var kbNew = {};
    of("kb", cid).filter(live).sort(function (a, b) { return a.y - b.y || (a.rank || 0) - (b.rank || 0); }).forEach(function (r) {
      (kbNew[r.y] = kbNew[r.y] || []).push({ "종류": r["종류"], "출처": r["출처"], "제목": r["제목"], "위치": r["위치"], "본문": r["본문"], url: r.url, post: r.post || null, "까닭": r["까닭"] || null, "날짜": r["날짜"], date: r["날짜"], uid: r.id, by: who(r) });
    });
    var d0 = of("drafts", cid).filter(function (r) { return r.y === 0; })[0];
    return {
      id: cid, title: c.title, body: c.body, received: String(c.received_at || "").slice(0, 10), received_at: c.received_at || "", due: String(c.due_date || "").slice(0, 10),
      attachments: c.attachments || [], group: s && s.route === "업무 외" ? "업무 외" : "답변", relevance: s ? s.level : "",
      work_items: works(s), work_by: sc ? who(sc) : "AI", items: items, yoji_max: yMax, refs: refs, draft: d0 ? (model(d0).letter || "") : "",  // draft = AI 초안(비교 기준, 다시 돌렸으면 새 글). 담당자가 묶음을 바꿔 통째로 저장한 글은 draft_staff, 묶음별 이은 요지 번호는 draft_links
      draft_staff: d0 && who(d0) === "담당자" && d0.letter !== model(d0).letter && d0.letter || null, draft_links: d0 && who(d0) === "담당자" && d0.links || null,
      kb: (T.kb || []).length || L.kb_any ? kbNew : (o.kb || {}), fill_risk: {}, fill_ok: {}, fill_none: {},
      // 12-11 사용자 1: 부서 = data.js 추천 부서(lawflow엔 부서 고르기가 없음). 시작 상태 = cases 표 그대로(seed_flow), 없으면 새로 들어옴
      partial: false,  // 전체 행(목록 요약 행은 서버 GET /api/rows가 partial: true로 줌 → 열 때 store.ensure가 이 행으로 바꿈)
      dept: o.dept || null, seed_status: (CASES[cid] || {}).status || "새로 들어옴", seed_flow: CASES[cid] || null,
      lf: { roots: eff("roots", cid), arts: eff("arts", cid), lines: eff("lines", cid), refs: eff("refs", cid), annexes: eff("annexes", cid), drafts: eff("drafts", cid), checks: eff("checks", cid), steps: of("steps", cid),
        repeat: of("repeat", cid)[0] || null },  // 12-13 사용자 1: 반복 의심 {hits: [{cid, j}], held} — held이고 요지를 아직 안 돌렸으면 제목 아래 경고·'AI 이어서 돌리기'(고객소통처)
    };
  });
  return rows;
  }
})();
