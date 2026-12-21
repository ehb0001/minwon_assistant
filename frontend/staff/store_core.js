// 담당자 화면 저장 층(12-05 plan_1205 조각 2, 반대검토_1205 위험 4·11·13). 화면 없이 돈다 — DOM도 React도 모른다.
// 새 화면(site/app)이 useSyncExternalStore로 구독한다.
// 지키는 것:
//  - 옛 화면(staff.js·hitl.js·demo_flow.js)이 쓰는 localStorage 키와 꼴을 그대로 읽고 쓴다(KEYS). 옛 화면과 새 화면이 같은 브라우저 기록을 이어 쓴다.
//  - 판단 기록은 동작 함수(decide·fill·submit·copy …)에서 한 번만 붙인다. 구독자·갱신 함수 안에서는 붙이지 않는다(StrictMode 두 번 돎, 위험 4-2).
//  - 판 이름 하나로 지우기(wipeBoard): 'staff:' 접두와 'demo:flow'를 같이 지운다(위험 11). 옛 화면의 #reset은 그대로 둔다.
//  - 저장 실패(용량 넘침 등)는 삼키지 않고 오류 상태(snapshot.error)로 알린다. 오류가 남아 있으면 복사·제출을 막는다(위험 11).
//  - 연습 판은 따로 둔다(prac). 자료(D)의 초안을 바꾸지 않으므로 연습 중 내려받아도 cases.texts의 'ai'는 실제 초안이다(위험 4-5·13).
// 규칙 원본: 할 일·기록 꼴은 staff_core.js(STAFF_CORE), 사람 확인 판단은 hitl_core.js(HITL), 보낼 글은 send.js. 흐름(진행상태·담당자·기한·알림)은 서버(backend/api)가 원본이다:
//  흐름은 브라우저에 저장하지 않고, 페이지를 열 때 받은 cases 표 → GET /api/cases·/api/cases/{cid}·/api/notes·SSE로 맞춘다. 흐름 동작은 서버에 요청하고 성공하면 그 민원을 다시 받는다. demo_flow_core.js(FLOW)는 상태 이름과 읽기·힌트 함수만 쓴다.
// 옛 화면 동작과의 대응은 맨 아래 ACTIONS 표.
const STAFF_STORE = (() => {
  const C = () => typeof STAFF_CORE !== "undefined" ? STAFF_CORE : require("./staff_core.js");
  const H = () => typeof HITL !== "undefined" ? HITL : require("./hitl_core.js");
  const F = () => typeof FLOW !== "undefined" ? FLOW : require("./demo_flow_core.js");
  const SEND = () => typeof sendableText !== "undefined" ? sendableText : require("./send.js").sendableText;

  // 옛 화면 키(반대검토 위험 4 '길'에서 코드로 다시 확인: staff.js:13-45·347·362·481·570·818·926·1050·1118, hitl.js:6, demo_flow.js:6)
  const KEYS = {
    hitl: "staff:hitl", flow: "demo:flow",                     // 판단·흐름
    edits: "staff:edits", log: "staff:log",                    // 글·복사 기록
    seen: "staff:seen", refv: "staff:refv",                    // 확인 표시·근거 판단
    stale: "staff:stale", demo: "staff:demo", done: "staff:done",  // 판·상태
    contact: { dept: "ct-dept", name: "ct-name", tel: "ct-tel", mail: "ct-mail" },             // 연락처(글자 그대로)
    ui: { fold: "json", evfold: "json", oshow: "json", layout: "json", origwork: "text", "guide-seen": "text", rpLeft: "text", fmRight: "text" },  // 화면 기억(staff: 접두)
  };
  const BOARD = (k) => k.startsWith("staff:") || k === KEYS.flow;  // 판 이름 하나로 지우는 범위
  const STAMPED = ["seen", "edits", "refv"];                        // 판 도장(_v)을 붙이는 칸(staff.js save)
  const SLICES = ["hitl", "flow", "edits", "seen", "refv", "stale", "done", "log", "contact", "ui", "prac", "error"];
  const HOW = "python site/hwanryu.py ingest <이 파일> → python site/hwanryu.py publish → REFS_FEEDBACK_SNAPSHOT=/workspace/data/hwanryu/published/latest.json로 다음 초안·화면 자료";
  const clone = (x) => x === undefined ? undefined : JSON.parse(JSON.stringify(x));
  const freeze = (x) => { if (x && typeof x === "object" && !Object.isFrozen(x)) { Object.values(x).forEach(freeze); Object.freeze(x); } return x; };  // 스냅숏은 끝까지 얼림(화면이 고쳐 쓰지 못하게)
  const keysOf = (s) => { const out = []; if (typeof s.length === "number" && typeof s.key === "function") { for (let i = 0; i < s.length; i++) out.push(s.key(i)); } else out.push(...Object.keys(s)); return out; };

  // 요지 y 답 칸 마지막 줄 뒤에 한 줄 / 이 요지 답 칸만 AI 원본으로(줄 수가 같을 때만) — hitl.js insertAfterSlot·revertSlot과 같음
  function insertAfterSlot(text, y, line) {
    const L = C().parse(text), last = L.filter((x) => x.y === y && x.kind === "a").pop(); if (!last) return text + "\n" + line;
    const ls = text.split("\n"); ls.splice(last.i + 1, 0, line); return ls.join("\n");
  }
  function revertSlotText(draft, text, y) {
    const A = C().parse(draft || ""), B = C().parse(text), ia = A.filter((x) => x.y === y && x.kind === "a"), ib = B.filter((x) => x.y === y && x.kind === "a");
    if (ia.length !== ib.length) return null; const ls = text.split("\n"); ib.forEach((x, k) => { ls[x.i] = ia[k].raw; }); return ls.join("\n");
  }

  // opts: storage(localStorage 꼴: getItem·setItem·removeItem·key·length), D(민원 자료 = window.STAFF), meta(STAFF_META), demo(STAFF_DEMO 또는 null),
  //       now(시각 함수, 시험용), post(서버판 복사 기록 보내기: async (rec) => ok. 없으면 시연판처럼 staff:log에 남김)
  function create(opts) {
    const { storage, D, meta = {}, demo = null, now = () => Date.now(), post = null } = opts;  // 12-11 사용자 1: 두 판(mode)·기록의 판 칸은 지움
    const CO = C(), HI = H(), FL = F();
    // opts.byId: 화면 쪽(lib/staff.ts BY_ID)과 같은 객체를 나눠 씀 — addRow가 한 번에 둘 다 바꿈(12-13)
    const byId = opts.byId || {}; D.forEach((r) => { byId[r.id] = r; });
    const iso = (t) => new Date(t == null ? now() : t).toISOString();
    const subs = new Set(); let snap = null; const dirty = new Set(SLICES);
    const st = { error: null, prac: null };
    const evSeen = {}, opened = {};  // 요지 근거를 띄운 시각·민원을 처음 연 시각(옛 화면 EVSEEN·OPENED, 저장 안 함)

    // ── 읽기·쓰기(실패는 오류 상태로) ──
    const readJson = (k, def) => { try { const v = storage.getItem(k); return v == null ? def : (JSON.parse(v) ?? def); } catch (e) { return def; } };
    const readText = (k) => { try { return storage.getItem(k); } catch (e) { return null; } };
    function put(k, v) {
      try { storage.setItem(k, v); return true; }
      catch (e) { st.error = { key: k, message: String((e && (e.name || e.message)) || e), at: now() }; dirty.add("error"); return false; }
    }
    const putJson = (k, v) => put(k, JSON.stringify(v));
    const stampOf = (r) => CO.stampOf(r);
    /** 판 도장이 다른(초안이 바뀐) 확인 표시·고친 글·근거 판단을 내림(staff.js:37-42). 인자: r = 전체 민원 행. 반환: 내린 것이 있으면 true(저장은 부르는 쪽) */
    function checkStamp(r) {
      const v = stampOf(r); let moved = false;
      ["seen", "edits", "refv"].forEach((k) => { const e = st[k][r.id]; if (!e || e._v === v) return;
        st.stale[r.id] = { ...(st.stale[r.id] || {}), [k]: true, at: now(), told: false }; delete st[k][r.id]; moved = true; });
      return moved;
    }
    function persist(slice) {
      if (slice === "hitl") return putJson(KEYS.hitl, st.hitl);
      if (slice === "flow") return true;  // 흐름 상태는 서버가 원본(브라우저에 저장하지 않음)
      if (STAMPED.includes(slice)) { const v = st[slice]; for (const id in v) if (v[id] && typeof v[id] === "object" && !v[id]._v && byId[id]) v[id]._v = stampOf(byId[id]); return putJson(KEYS[slice], v); }
      if (["stale", "done", "log"].includes(slice)) return putJson(KEYS[slice], st[slice]);
      if (slice === "contact") return Object.entries(KEYS.contact).every(([f, k]) => put(k, st.contact[f] || ""));
      if (slice === "ui") return Object.entries(KEYS.ui).every(([f, kind]) => {  // null = 지움(rpLeft·fmRight 되돌리기와 같음)
        if (st.ui[f] == null) { try { storage.removeItem("staff:" + f); } catch (e) { /* 없는 키 */ } return true; }
        return put("staff:" + f, kind === "json" ? JSON.stringify(st.ui[f]) : String(st.ui[f])); });
      return true;
    }
    function commit(...slices) {
      let ok = true;
      slices.forEach((s) => { dirty.add(s); if (!persist(s)) ok = false; });
      snap = null; subs.forEach((f) => f());
      return ok;
    }

    // ── 처음 읽기(옛 화면 불러오기 순서와 같게) ──
    function load() {
      // 새 묶음이면 옛 판 기록을 지움(staff.js:16). 새 화면은 흐름(demo:flow)까지 같이 지움(위험 11)
      if (demo && demo.stamp && readText(KEYS.demo) !== demo.stamp) { wipeKeys(false); put(KEYS.demo, demo.stamp); }
      ["edits", "seen", "done", "refv", "stale"].forEach((k) => { st[k] = readJson(KEYS[k], {}); });
      // 판 도장이 다른(초안이 바뀐) 확인 표시·고친 글·근거 판단은 내림(staff.js:37-42)
      let moved = false;
      D.forEach((r) => { if (!r.partial && checkStamp(r)) moved = true; });  // 12-20: 요약 행(partial)은 초안이 없어 열 때(ensure) 셈
      if (moved) ["seen", "edits", "refv", "stale"].forEach((k) => putJson(KEYS[k], st[k]));
      st.hitl = { ...CO.hitlBlank(), ...readJson(KEYS.hitl, {}) };
      if (st.hitl.prac) { const p = st.hitl.prac; if (p.edits) st.edits[p.cid] = p.edits; st.hitl.dec[p.cid] = p.dec || {}; st.hitl.prac = null; persist("hitl"); persist("edits"); }  // 옛 화면이 연습 중에 닫힌 것(hitl.js:20)
      // 흐름 상태는 서버가 원본: 페이지를 열 때 받은 cases 표(행의 seed_flow)로 시작하고, 로그인·알림·바뀐 민원은 서버에서 다시 받음(syncFlow·loadNotes)
      try { storage.removeItem(KEYS.flow); } catch (e) { /* 옛 저장분이 없으면 그대로 */ }
      st.flow = { items: firstItems(), notes: [], role: FL.DESK, user: null };
      st.log = readJson(KEYS.log, []);
      st.contact = Object.fromEntries(Object.entries(KEYS.contact).map(([f, k]) => [f, readText(k) || ""]));
      st.ui = Object.fromEntries(Object.entries(KEYS.ui).map(([f, kind]) => [f, kind === "json" ? readJson("staff:" + f, null) : readText("staff:" + f)]));
    }
    /** 페이지를 열 때 받은 서버 흐름 상태(행 seed_flow = DB cases 표)로 민원별 흐름을 만듦. 표에 글이 없으므로 제출·확정 글은 그 민원 초안으로 채움. 반환: {민원 번호: 흐름 상태} */
    /** 제출·확정 글이 비어 있으면(표에 글 없음) 그 민원 초안으로 채움. 인자: it = 흐름 한 칸, r = 전체 민원 행 */
    function fillText(it, r) {
      const t = r.draft_staff ?? r.draft ?? "";
      ["sub", "final"].forEach((k) => { if (it && it[k] && it[k].text == null) it[k] = { ...it[k], text: t }; });
    }
    function firstItems() {
      if (opts.flow) return clone(opts.flow);  // 12-20: 서버 흐름 상태(GET /api/flow, 글 없음 — 민원을 열 때 ensure가 글까지 맞춤)
      const items = {};
      D.forEach((r) => {
        const it = r.seed_flow ? clone(r.seed_flow) : { status: r.seed_status || FL.ST.NEW, hist: [] };
        if (!r.partial) fillText(it, r);  // 12-20: 요약 행은 초안이 없어 열 때(ensure) 채움
        items[r.id] = it;
      });
      return items;
    }
    let ACC = [];  // 계정 목록(서버 GET /api/accounts, 처음 한 번 받음)
    const accounts = () => ACC;
    let rolesCache = null;
    function roles() {  // demo_flow.js roles: 고객소통처 + 추천 부서(많은 순). 12-20: 서버가 준 부서 목록(opts.depts, GET /api/boot)이 있으면 그것(부서 사람은 자기 민원만 받아 D로 못 셈)
      if (opts.depts && opts.depts.length) return opts.depts;
      if (rolesCache) return rolesCache;
      const n = (d) => D.filter((r) => FL.deptOf(r) === d).length;
      return (rolesCache = [FL.DESK, ...[...new Set(D.map((r) => FL.deptOf(r)).filter((d) => d !== FL.DESK))].sort((a, b) => n(b) - n(a))]);
    }
    function wipeKeys(contact) {
      const gone = keysOf(storage).filter((k) => BOARD(k) || (contact && Object.values(KEYS.contact).includes(k)));
      gone.forEach((k) => { try { storage.removeItem(k); } catch (e) { /* 지우기 실패는 아래 다시 쓰기에서 드러남 */ } });
      return gone;
    }

    // ── 보기(규칙 원본에 넘길 값) ──
    const practicing = (cid) => !!(st.prac && st.prac.cid === cid);
    const row = (cid) => practicing(cid) ? { ...byId[cid], draft: st.prac.text } : byId[cid];  // 연습 중이면 심은 글을 초안으로(자료는 바꾸지 않음)
    const text = (cid) => practicing(cid) ? (st.prac.edit ?? st.prac.text) : ((st.edits[cid] || {}).text ?? (byId[cid] || {}).draft_staff ?? (byId[cid] || {}).draft ?? "");  // draft_staff = 서버에 통째로 저장된 담당자 초안(다른 브라우저에서 고친 것)
    const hv = (cid) => practicing(cid) ? { ...st.hitl, prac: st.prac, dec: { ...st.hitl.dec, [cid]: st.prac.dec } } : { ...st.hitl, prac: st.prac };
    const role = () => (st.flow && st.flow.role) || "담당자";
    // 12-09 사용자 1: 연락처 입력 칸·'내 연락처' 할 일은 뺌. 로그인했으면 계정의 부서·이름으로 채움(전화·메일은 계정에 없어 비움)
    // 12-21 사용자 1: 초안 연락처 칸([담당 부서]·[담당자])은 본 사람이 아니라 그 민원 담당자(flow owner) 계정으로. 담당자가 없으면 빈칸 그대로
    function contactOf(cid) {
      const u = ((st.flow && st.flow.items) || {})[cid], o = u && u.owner, a = o && accounts().find((x) => x.id === o);
      return a ? { dept: a.dept, name: a.name.replace(a.dept + " ", ""), tel: "", mail: "" } : { dept: "", name: "", tel: "", mail: "" };
    }
    const findCtx = (cid) => ({ seen: st.seen[cid] || {}, contact: contactOf(cid), hitl: hv(cid) });
    const findings = (cid) => CO.findings(text(cid), row(cid), findCtx(cid));
    const box = (k, cid) => (st.hitl[k][cid] = st.hitl[k][cid] || {});
    const stBox = (cid, y) => (box("st", cid)[y] = box("st", cid)[y] || { picks: {}, prov: {}, ed: {} });
    const decBox = (cid) => practicing(cid) ? st.prac.dec : box("dec", cid);
    const secsSince = (t) => Math.round((now() - t) / 1000);
    // 판단 한 건(hitl.js add): 붙이고 저장은 부른 동작 함수가 commit으로 한 번
    const add = (cid, o) => { const r = CO.record({ role: role(), cid, stamp: stampOf(row(cid)) }, o); st.hitl.log.push(r); return r; };
    const logConfirm = (cid, rl, value, reason) => {  // demo_flow.js 제출·확정·보완 요청(hitl.js logConfirm)
      const r = byId[cid] || {};
      st.hitl.log.push(HI.record({ role: rl, cid, card: value === "보냄" || value === "고쳐 보냄" ? "전체 결론" : "확정", value, reason: reason || "", stamp: r.draft ? stampOf(r) : "" }));
    };
    const fail = (error) => ({ ok: false, error });

    // ── 개발 서버 API(12-12 사용자 1) ──
    // 개발 서버(Vite)로 열면 index.html에 window.DEPT_API = true가 붙는다. 그때만 서버에도 알리고, 묶음(file://)은 지금처럼 브라우저 저장만.
    // 지금은 화면 결과를 바꾸지 않는다: 화면은 아래 동작 함수의 즉시 결과로 그리고, 서버 요청은 뒤에서 보냄(실패는 콘솔에만).
    const API = typeof window !== "undefined" && !!window.DEPT_API && typeof fetch !== "undefined";
    /** 서버 API 부르기.
     *  인자: method = "GET"·"POST" 등, url = "/api/…" 경로, body = 보낼 몸통(객체, 없으면 생략)
     *  반환: Promise<{ok, status, data}> — ok = 2xx인가, status = HTTP 번호, data = 받은 JSON(못 읽으면 null). 연결 실패면 {ok:false, status:0, data:null} */
    const apiCall = (method, url, body) => fetch(url, { method, credentials: "same-origin",
      headers: body === undefined ? {} : { "Content-Type": "application/json" }, body: body === undefined ? undefined : JSON.stringify(body) })
      .then((r) => r.json().catch(() => null).then((data) => ({ ok: r.ok, status: r.status, data })))
      .catch(() => ({ ok: false, status: 0, data: null }));
    // 처음으로 돌릴 때 남길 브라우저 키 = 화면 배치 기억(창 너비·접기 등)뿐, 나머지 staff:·demo:·dept: 는 지움
    const KEEP_LOCAL = new Set(["dept:paneRatio", "dept:pastSideW", "dept:pastSideOpen", ...Object.keys(KEYS.ui).map((k) => "staff:" + k)]);
    const wipeAndReload = () => { try { Object.keys(localStorage).filter((k) => /^(staff|demo|dept):/.test(k) && !KEEP_LOCAL.has(k)).forEach((k) => localStorage.removeItem(k)); } catch (e) { /* 저장소 못 열면 그대로 */ } location.reload(); };
    const apiWarn = (what) => (r) => { if (!r.ok) console.warn("[dept API] " + what + " 실패", r.status, r.data); return r; };
    /** POST /api/logout 을 부름 — 서버에서 로그아웃(쿠키 지움). 인자 없음. 반환: Promise(apiCall 결과) */
    const apiLogout = () => { if (events) { events.close(); events = null; } return apiCall("POST", "/api/logout").then(apiWarn("로그아웃")); };
    const done = (ok, extra) => ok ? { ok: true, ...(extra || {}) } : { ok: false, error: "저장하지 못했어요(브라우저 저장 공간). 기록이 남지 않았을 수 있어요", ...(extra || {}) };

    // 글 바꾸기(staff.js setText). 연습 중이면 연습 판에만
    function setTextRaw(cid, v) {
      if (practicing(cid)) { st.prac.edit = v === st.prac.text ? null : v; return "prac"; }
      if (v !== ((byId[cid] || {}).draft || "")) st.edits[cid] = { text: v, at: now() }; else delete st.edits[cid];
      if (API) draftToServer(cid, v);
      return "edits";
    }
    // 12-12 개발 서버 API 4단계: 고친 초안을 문단마다 서버로(PUT /api/cases/{cid}/draft/{part}). 몸통 칸 뜻은 dev_api.ts 주석
    const sentLines = {};  // 민원 → 마지막으로 서버에 맞춘 줄들(처음은 AI 초안)
    const whole = {};  // 민원 → 한 번 글 전체로 보냈으면 그 뒤로도 전체로(문단별과 섞이지 않게)
    /** 초안 글을 줄로 나눠 답변서 양식 차례(form_1, intro, form_3, q1, a1, q2, a2…, form_4)에 맞추고, 바뀐 줄만 보냄.
     *  인자: cid = 민원 번호, v = 화면 초안 글 전체. 반환: 없음.
     *  AI 초안과 줄 수가 다르거나(묶음을 더하거나 지움, 문단 안에서 줄을 나눔) 이미 통째로 저장한 적이 있으면 글 전체를 보냄(PUT draft/letter) */
    function draftToServer(cid, v) {
      const ai = String((byId[cid] || {}).draft || "").split("\n"), now_ = String(v).split("\n");
      if (whole[cid] || (byId[cid] || {}).draft_staff != null || ai.length !== now_.length || ai.length < 4 || (ai.length - 4) % 2) {
        whole[cid] = true; apiCall("PUT", "/api/cases/" + encodeURIComponent(cid) + "/draft/letter", { text: v }).then(apiWarn("초안 저장")); return;
      }
      const partAt = (i) => i === 0 ? "form_1" : i === 1 ? "intro" : i === 2 ? "form_3" : i === ai.length - 1 ? "form_4" : ((i - 3) % 2 ? "a" : "q") + (Math.floor((i - 3) / 2) + 1);
      const was = sentLines[cid] || ai;
      now_.forEach((line, i) => {
        if (line === was[i]) return;
        const url = "/api/cases/" + encodeURIComponent(cid) + "/draft/" + partAt(i);
        (line === ai[i] ? apiCall("DELETE", url) : apiCall("PUT", url, { text: line })).then(apiWarn("초안 문단 저장"));
      });
      sentLines[cid] = now_;
    }

    // ── 동작 함수: 화면 열기 ──
    const A = {};
    A.openCase = (cid) => { if (!opened[cid]) opened[cid] = now(); return { ok: true }; };
    A.openCard = (cid, y) => {  // 요지 카드를 띄움(hitl.js card 처음 그림·staff.js openEv): 근거 본 시각·판단 시작 시각
      evSeen[cid] = { ...(evSeen[cid] || {}), [y]: now() };
      stBox(cid, y); const k = cid + "|" + y;
      if (!st.hitl.t0[k]) { st.hitl.t0[k] = now(); if (!st.hitl.t0[cid]) st.hitl.t0[cid] = now(); return done(commit("hitl")); }
      return { ok: true };
    };

    // ── 민원 전체 판단(hitl.js 원문 탭 맨 위) ──
    A.countQuestions = (cid, mine) => {
      if (mine === "" || mine == null || !(+mine >= 0)) return fail("먼저 직접 센 물음 수를 적어 주세요");
      st.hitl.shown[cid] = { mine: +mine, at: iso(), secs: secsSince(st.hitl.t0[cid] || now()) };
      return done(commit("hitl"));
    };
    A.decideQuestion = (cid, value, note) => {
      const r = row(cid), sh = st.hitl.shown[cid]; note = (note || "").trim();
      if (!sh) return fail("먼저 직접 센 물음 수를 적어 주세요");
      if (value !== "없음" && !note) return fail("빠진 물음이 무엇인지 적어 주세요");
      const m = HI.qmap(r.body || "", r.items || []), mine = sh.mine;
      st.hitl.q[cid] = { value, note, sig: CO.bodySig(r), mine, at: iso() };
      add(cid, { card: "빠진 물음", value, reason: note, shown: { mine, ai: (r.items || []).length, unlinked: m.unlinked.length }, secs: secsSince(st.hitl.t0[cid] || now()), why: "민원마다 한 번(J1)" });
      return done(commit("hitl"));
    };
    A.decideJurisdiction = (cid, value, where) => {
      const r = row(cid), dep = r.dept || {}; where = (where || "").trim();
      if (value !== "맞음" && !where) return fail("어느 부서·기관인지 적어 주세요");
      st.hitl.so[cid] = { value, where, at: iso() };
      add(cid, { card: "소관", value, reason: where, shown: { dept: dep["부서"] || "", basis: dep["근거"] || "" }, why: "민원마다 한 번(J6)" });
      return done(commit("hitl"));
    };
    A.setKind = (cid, i) => {
      const r = row(cid), k = HI.KINDS[+i]; if (!k) return fail("민원 종류를 골라 주세요");
      st.hitl.kind[cid] = +i; add(cid, { card: "처리기간", value: k.k, reason: HI.dueOf(r.received, k.days) });
      return done(commit("hitl"));
    };
    A.confirmOut = (cid, why) => {
      const t = text(cid), o = HI.outReason(row(cid), t); why = (why || "").trim();
      if (!o || (o.reason && o.where)) return fail("확인할 사유·갈 곳이 없어요");
      if (!why) return fail("까닭을 적어 주세요");
      box("rf", cid).out = { sig: HI.sig(t), reason: why }; add(cid, { card: "업무 외 사유", value: "확인", reason: why });
      return done(commit("hitl"));
    };

    // ── 빈칸 작성(hitl.js blankGuide) ──
    const blankOf = (cid, y, bid) => HI.blanksOf(text(cid)).filter((b) => b.y === y).find((b) => b.id === bid) || null;
    const guide = (cid, bid) => { st.hitl.bg = st.hitl.bg || {}; const k = cid + "|" + bid; return (st.hitl.bg[k] = st.hitl.bg[k] || { kind: null, inp: {}, t0: now(), switched: 0 }); };
    const blankRec = (cid, y, b, g, value, extra) => add(cid, { card: "빈칸", y, value, target: b.id, reason: b.what, secs: secsSince(g.t0), ...extra,
      shown: { kind: g.kind, inSentence: b.inSentence, arts: HI.blankArts(row(cid), y).map((a) => a.src), art: g.inp.art ? g.inp.art.src : null, val: g.inp.val || null, switched: g.switched, ...(extra && extra.shown) } });
    A.blankSelect = (cid, y, bid) => { st.hitl.bsel = st.hitl.bsel || {}; st.hitl.bsel[cid + "|" + y] = bid; guide(cid, bid); return done(commit("hitl")); };
    A.blankKind = (cid, y, bid, kind) => {
      if (!blankOf(cid, y, bid)) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      if (!HI.KINDS_B.includes(kind)) return fail("빈칸 종류를 골라 주세요");
      const g = guide(cid, bid); if (g.kind && g.kind !== kind) g.switched++; g.kind = kind; return done(commit("hitl"));
    };
    A.blankInput = (cid, y, bid, k, v) => {  // k: art({id, src}) · val · cond·yes·no·who·what · agency·basis·tel · value · fact·where · why
      const g = guide(cid, bid);
      if (k === "val" && g.kind === "판단" && !g.inp.art) return fail("받쳐 주는 조문을 먼저 골라 주세요");
      g.inp[k] = v; return done(commit("hitl"));
    };
    A.blankSplit = (cid, y, bid) => {
      const b = blankOf(cid, y, bid); if (!b) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      const parts = HI.splitParts(b.what), nt = parts.length > 1 ? HI.splitBlank(text(cid), b) : null; if (!nt) return fail("나눌 수 없어요");
      const g = guide(cid, bid), s = setTextRaw(cid, nt); blankRec(cid, y, b, g, "나눔", { reason: parts.join(" | ") });
      return done(commit("hitl", s));
    };
    A.blankWrite = (cid, y, bid) => {  // '직접 쓰기(문단 고치기)': 기록만, 편집 열기는 화면
      const b = blankOf(cid, y, bid); if (!b) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      blankRec(cid, y, b, guide(cid, bid), "직접 쓰기 시작"); return done(commit("hitl"), { line: b.line, at: b.at });
    };
    A.blankDefer = (cid, y, bid, way) => {
      const b = blankOf(cid, y, bid); if (!b) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      const d = HI.DEFER.find(([t]) => t === way); if (!d) return fail("미룰 길을 골라 주세요");
      blankRec(cid, y, b, guide(cid, bid), "미룸", { reason: way }); return done(commit("hitl"), { say: d[1] });
    };
    A.blankFill = (cid, y, bid) => {
      const b = blankOf(cid, y, bid); if (!b) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      const g = guide(cid, bid), c = HI.compose(g.kind, g.inp, b.inSentence); if (c.err) return fail(c.err);
      const nt = HI.fillBlank(text(cid), b, c.text); if (nt == null) return fail("글이 바뀌어 이 빈칸을 찾지 못했어요. 다시 열어 주세요");
      const s = setTextRaw(cid, nt);
      blankRec(cid, y, b, g, g.kind === "필요 없음" ? "필요 없음" : "채움", { edited: c.text, reason: g.kind === "필요 없음" ? g.inp.why : b.what });
      if (g.kind === "판단" && g.inp.art && c.text) {  // 넣은 결론의 받침을 고른 조문으로 이어 둠(hitl.js:167-170)
        const r = row(cid), pp = HI.passages(r, y).find((p) => p.src === g.inp.art.src || p.src.startsWith(g.inp.art.src.replace(/제\d+항$/, "")));
        const cl = HI.claims(r, nt, y).find((x) => x.s.includes(c.text.slice(0, 20))), sb = stBox(cid, y);
        if (pp && cl) sb.picks = { ...(sb.picks || {}), [cl.id]: pp.id };
      }
      delete st.hitl.bg[cid + "|" + bid];
      return done(commit("hitl", s));
    };

    // ── 요지 카드(hitl.js card) ──
    const fixOf = (cid, id) => HI.fixes(row(cid), text(cid)).find((f) => f.id === id && f.at) || null;
    A.applyFix = (cid, id) => {
      const f = fixOf(cid, id); if (!f) return fail("고칠 안을 찾지 못했어요");
      if (!(f.to || f.kind === "같은 문장 두 번")) return fail("자동으로 고치지 못했어요. 문장을 직접 고쳐 주세요");
      const nt = HI.applyFix(text(cid), f); if (!nt) return fail("자동으로 고치지 못했어요. 문장을 직접 고쳐 주세요");
      const s = setTextRaw(cid, nt); add(cid, { card: "고칠 안", value: "적용", y: f.y || null, target: f.id, reason: f.say });
      return done(commit("hitl", s));
    };
    A.ignoreFix = (cid, id, why) => {
      const f = fixOf(cid, id); why = (why || "").trim(); if (!f) return fail("고칠 안을 찾지 못했어요");
      if (!f.ignorable) return fail("법령 이름이 분명하지 않은 것은 무시할 수 없어요");
      if (!why) return fail("무시하는 까닭을 적어 주세요");
      box("fx", cid)[f.id] = { v: "무시", reason: why }; add(cid, { card: "고칠 안", value: "무시", y: f.y || null, target: f.id, reason: why });
      return done(commit("hitl"));
    };
    const refusalOf = (cid, y) => HI.refusals(row(cid), text(cid)).find((f) => f.y === y && !f.hasRemedy) || null;
    A.insertRemedy = (cid, y) => {
      const f = refusalOf(cid, y); if (!f) return fail("거절로 보이는 답이 없어요");
      const s = setTextRaw(cid, insertAfterSlot(text(cid), y, HI.REMEDY)); add(cid, { card: "거절", y, value: "문구 넣음", reason: f.hit });
      return done(commit("hitl", s));
    };
    A.notRefusal = (cid, y, why) => {
      why = (why || "").trim(); if (!refusalOf(cid, y)) return fail("거절로 보이는 답이 없어요");
      if (!why) return fail("까닭을 적어 주세요");
      box("rf", cid)[y] = { sig: CO.slotSig(text(cid), y), reason: why }; add(cid, { card: "거절", y, value: "거부 아님", reason: why });
      return done(commit("hitl"));
    };
    A.setPastSame = (cid, y, v) => { stBox(cid, y).pastSame = v; return done(commit("hitl")); };
    A.pickClaim = (cid, y, claimId, pid, way) => {  // pid: 받쳐 주는 구절 id, '' = 고르지 않음, 'del' = 이 문장 지우기(기록)
      if (pid === "del") {
        const t = text(cid), x = HI.claims(row(cid), t, y).find((c) => c.id === claimId); if (!x) return fail("주장을 찾지 못했어요");
        const s = setTextRaw(cid, t.replace(x.s, "").replace(/ {2,}/g, " ")); add(cid, { card: "주장", y, value: "지움", target: x.id, reason: x.s.slice(0, 80) });
        return done(commit("hitl", s));
      }
      const sb = stBox(cid, y);
      sb.picks = { ...(sb.picks || {}), [claimId]: pid || undefined };
      // 12-05 조각 4b(반대검토 위험 2): 고른 길 — 'ai' = AI가 짚은 구절을 읽고 '받쳐 줌', '찾기' = 찾기 상자에서 직접 고름. 새 화면만 넘기고, 넘기지 않으면 칸을 두지 않음(옛 화면·골든 페이로드 그대로)
      if (way || sb.way) { sb.way = { ...(sb.way || {}) }; if (pid && way) sb.way[claimId] = way; else delete sb.way[claimId]; }
      return done(commit("hitl"));
    };
    A.setProviso = (cid, y, id, on) => { const sb = stBox(cid, y); sb.prov = { ...(sb.prov || {}), [id]: !!on }; return done(commit("hitl")); };
    A.setEd = (cid, y, id, day) => { const sb = stBox(cid, y); sb.ed = { ...(sb.ed || {}), [id]: day }; return done(commit("hitl")); };
    A.decide = (cid, y, v, why) => {
      const r = row(cid), tx = text(cid), sb = stBox(cid, y), c2 = HI.claims(r, tx, y), ed2 = HI.slotOf(tx, y) !== HI.slotOf(r.draft || "", y), past = HI.pastOf(r, y);
      why = why || "";
      const err = HI.validate(v, why, c2, sb, past, HI.provisoCuts(r, tx, y), HI.unknownEd(r, y), ed2, { blanks: HI.blanksOf(tx).filter((b) => b.y === y).length, P: HI.passages(r, y) });
      if (err) return fail(err);
      const S = st.hitl, fills = S.log.filter((x) => x.cid === cid && x.card === "빈칸" && x.y === y && (x.value === "채움" || x.value === "필요 없음")).length;
      const at = iso(), pastUids = [...new Set(c2.flatMap((x) => x.src.filter((s) => s.kind === "past").map((s) => s.uid)))], prac = practicing(cid), t0k = cid + "|" + y;
      decBox(cid)[y] = { value: v, reason: why.trim(), sig: CO.slotSig(tx, y), at, role: role() };
      add(cid, { card: prac ? "연습 요지" : "요지", y, value: v, reason: why.trim(), edited: ed2 ? HI.slotOf(tx, y) : "", pastUids, fills, sig: CO.slotSig(tx, y),
        shown: { claims: c2.map((x) => { const w = (sb.way || {})[x.id], p = (sb.picks || {})[x.id] || null; return { id: x.id, v: x.v, resp: x.resp, concl: x.concl, pick: p, ...(w && p ? { way: w } : {}) }; }), pastSame: sb.pastSame || null, prov: Object.keys(sb.prov || {}).length, ed: sb.ed || {} },
        secs: S.t0[t0k] ? secsSince(S.t0[t0k]) : null, why: `책임 주장 ${c2.filter((x) => x.resp).length} · 고를 주장 ${HI.needPick(c2, sb).length} · 판정 안 함 ${c2.filter((x) => x.v === "na").length}` });
      if (v === "틀림" && pastUids.length && !prac) pastUids.forEach((u) => { if (!S.fb[u]) S.fb[u] = { s: "대기", from: cid, y, reason: why.trim(), at }; });  // 환류: 고객소통처 승인 대기
      let practice = null;
      if (prac && st.prac.y === y) { const caught = v !== "맞음"; st.prac.result = caught ? "잡음" : "놓침"; add(cid, { card: "연습", y, value: st.prac.result, reason: `${st.prac.from} → ${st.prac.to}` }); practice = { caught, from: st.prac.from, to: st.prac.to }; }
      return done(commit("hitl", "prac"), practice ? { practice } : null);
    };
    A.revertSlot = (cid, y) => {
      const nt = revertSlotText(row(cid).draft, text(cid), y);
      if (nt == null) return fail("줄 수가 바뀌어 이 요지만 되돌릴 수 없어요. 바닥 '더 보기 → 초안으로 되돌리기'를 쓰세요");
      const s = setTextRaw(cid, nt); add(cid, { card: "요지", y, value: "AI 원본으로 되돌림" });
      return done(commit("hitl", s));
    };

    // ── 연습(심은 오류 찾기): 연습 판은 메모리에만, 자료·고친 글·결정은 그대로(위험 13) ──
    A.startPractice = (cid) => {
      const r = byId[cid], p = r && HI.plant(r.draft || "", iso().slice(0, 10) + cid);
      if (!p) return fail("이 민원 초안에는 조문 인용이 없어 연습을 만들 수 없어요. 다른 민원에서 해 보세요.");
      st.prac = { cid, y: p.y, from: p.from, to: p.to, text: p.text, edit: null, dec: {}, result: null };
      return done(commit("prac"));
    };
    A.endPractice = () => { st.prac = null; return done(commit("prac")); };

    // ── 고객소통처: 무작위 다시 보기·환류 승인(hitl.js 현황판) ──
    A.startReread = () => {
      const ids = Object.keys(st.flow.items).filter((c) => FL.G.CLOSED.includes(st.flow.items[c].status)), id = HI.pickRandom(ids, iso().slice(0, 10));  // 12-20: 목록 행이 아닌 흐름에서(서버가 민원 표 차례로 줌 = 옛 D 차례)
      if (!id) return fail("완료된 민원이 없어요");
      st.hitl.reread = { cid: id, at: iso() }; return done(commit("hitl"), { cid: id });
    };
    A.rereadResult = (ok, why) => {
      const rr = st.hitl.reread; why = (why || "").trim(); if (!rr) return fail("다시 보기 중인 민원이 없어요");
      if (!ok && !why) return fail("드러난 문제를 적어 주세요");
      add(rr.cid, ok ? { card: "다시 보기", value: "문제 없음" } : { card: "다시 보기", value: "문제 있음", reason: why }); st.hitl.reread = null;
      return done(commit("hitl"));
    };
    A.decideFeedback = (uid, approve) => {
      const v = st.hitl.fb[uid]; if (!v) return fail("요청을 찾지 못했어요");
      if (role() !== FL.DESK) return fail("환류 승인은 고객소통처만");
      st.hitl.fb[uid] = { ...v, s: approve ? "승인" : "거절" };
      add(v.from, approve ? { card: "환류", value: "승인", target: uid, reason: v.reason } : { card: "환류", value: "거절", target: uid });
      return done(commit("hitl"));
    };

    // ── 흐름(demo_flow.js): 규칙은 FLOW, 기록(전체 결론·확정)은 여기서 한 번 ──
    const saveBlocked = () => st.error ? "저장하지 못한 기록이 있어 진행할 수 없어요(브라우저 저장 공간을 확인하세요)" : null;
    A.setRole = (rl) => { if (!roles().includes(rl)) return fail("없는 역할"); st.flow.role = rl; return done(commit("flow")); };
    const stOf = (cid) => (st.flow.items[cid] || {}).status;
    const errOf = (r) => (r.data && r.data.error) || (r.status ? "서버가 받지 않았어요(" + r.status + ")" : "서버에 연결하지 못했어요");
    /** 로그인한 사람으로 이 브라우저 흐름을 맞춤. 인자: a = 서버가 준 계정 {id, name, role, dept} 또는 null(로그아웃). 반환 없음 */
    function setUser(a) {
      st.flow.user = a ? a.id : null; st.flow.role = a ? a.dept : FL.DESK; st.flow.notes = [];
      commit("flow");
    }
    // 로그인: 서버에 아이디만 보냄(비밀번호 없음, 기관 로그인은 기관 쪽에서 붙임). 역할 = 서버가 준 계정의 부서
    //  반환: Promise<{ok} | {ok:false, error}>
    A.login = (id) => {
      if (!API) return Promise.resolve(fail("서버에 붙지 않았어요"));
      return apiCall("POST", "/api/login", { id: String(id || "").trim().toLowerCase() }).then((r) => {
        if (!r.ok) return fail(r.status === 404 || r.status === 400 ? "없는 아이디예요" : errOf(r));
        setUser(r.data); openEvents(); return { ok: true };
      });
    };
    A.logout = () => { setUser(null); if (API) return apiLogout().then(() => ({ ok: true })); return Promise.resolve({ ok: true }); };

    // ── 흐름 동작: 규칙·상태·알림은 서버(backend/api/flow.py)가 정함. 화면은 요청만 보내고, 성공하면 그 민원을 서버에서 다시 받음 ──
    // 차례: 동작(assign 등) → 상태 바꾸기(status {user, from, to}). 앞 요청이 실패하면 멈추고 서버가 준 까닭을 돌려줌
    /** 서버 요청 여럿을 차례로 보내고 그 민원 흐름을 다시 받음. 인자: cid, steps = [[동작 이름, 몸통], …]. 반환: Promise<{ok} | {ok:false, error}> */
    async function run(cid, steps) {
      if (!API) return fail("서버에 붙지 않았어요");
      for (const [act, body] of steps) {
        const r = await apiCall("POST", "/api/cases/" + encodeURIComponent(cid) + "/" + act, body);
        if (!r.ok) { await refresh(cid); return fail(errOf(r)); }
      }
      await refresh(cid);
      return { ok: true };
    }
    /** 민원 하나의 흐름 상태를 서버에서 다시 받아 바꿈(GET /api/cases/{cid}). 반환: Promise(없음) */
    const refresh = (cid) => apiCall("GET", "/api/cases/" + encodeURIComponent(cid)).then((d) => {
      if (d.ok && d.data && d.data.flow) { st.flow.items[cid] = withLetter(d.data.flow, d.data.tables); commit("flow"); }
    });
    const toStatus = (cid, to) => ["status", { user: st.flow.user, from: stOf(cid), to }];
    A.assign = (cid, dept, dueIn) => run(cid, [["assign", { dept, dueIn }], toStatus(cid, FL.ST.DEPT_SET)]);
    A.route = A.assign;  // '부서를 정해야 함' 배정도 서버에서는 배정 하나
    A.submit = async (cid) => {
      const b = saveBlocked(); if (b) return fail(b);
      const t = text(cid), duty = findings(cid).filter((f) => f.must && f.duty).length;
      if (duty > 0) return fail(`책임 문장 확인 ${duty}개가 남아 제출할 수 없어요`);  // flow.py submit과 같은 문구(서버는 이 수를 모름)
      const r = await run(cid, [["submit", { text: t }], toStatus(cid, FL.ST.SUBMITTED)]); if (!r.ok) return r;
      logConfirm(cid, role(), t === (row(cid).draft || "") ? "보냄" : "고쳐 보냄");
      return done(commit("hitl"));
    };
    A.reject = async (cid, memo) => {
      const r = await run(cid, [["reject", { memo }], toStatus(cid, FL.ST.RECHECK)]); if (!r.ok) return r;
      logConfirm(cid, role(), "보완 요청", memo); return done(commit("hitl"));
    };
    // 확정 전 남은 표시(부서가 낸 글에 남은 빈칸·연락처 칸 등). 막지는 않음 — 확인창을 거쳐 '남은 채 확정'
    const confirmView = (cid) => {
      const x = st.flow.items[cid] || {}, t = x.sub && x.sub.text; if (t == null) return null;
      const r = SEND()(t, contactOf(cid)), f = CO.findings(t, row(cid), findCtx(cid)).filter((y) => y.must).map((y) => y.label);
      return { left: [...new Set([...f, ...r.left])], check: r.left };
    };
    A.confirm = async (cid, o = {}) => {  // o.force: 남은 표시 확인창에서 '남은 채 확정'을 고름
      const b = saveBlocked(); if (b) return fail(b);
      const x = st.flow.items[cid] || {}, v = x.status === FL.ST.SUBMITTED && role() === FL.DESK ? confirmView(cid) : null;
      if (v && v.left.length && !o.force) return { ok: false, confirm: v.left };
      const r = await run(cid, [["confirm", {}], toStatus(cid, FL.ST.APPROVED)]); if (!r.ok) return r;
      logConfirm(cid, role(), "확정", v && v.left.length ? `남은 채 확정: ${v.left.join(", ")}` : "");
      return done(commit("hitl"), v && v.left.length ? { decision: "남은 채 확정", left: v.left } : { decision: "확정" });
    };
    A.answer = (cid) => run(cid, [["answer", {}], toStatus(cid, FL.ST.ANSWERED)]);  // 승인됨 → 답변됨(고객소통처)
    A.extend = async (cid, days, code, why, consent) => {  // 연장은 상태가 안 바뀜. 반환에 민원인에게 보낼 연장 안내 글(notice)
      const r = await run(cid, [["extend", { days: +days, code, why, consent: !!consent }]]); if (!r.ok) return r;
      const x = st.flow.items[cid] || {}, rw = byId[cid] || {};
      const until = rw.due ? HI.dueOf(rw.received, 7 + (x.ext || []).reduce((a, e) => a + e.days, 0)) : "";
      return { ok: true, notice: HI.extNotice(code, why, until || "(처리완료 예정일)") };
    };
    // 아래 *Check는 단추를 미리 막는 화면 힌트(흐름 사본에 같은 규칙을 돌려 까닭 한 줄). 최종 판단은 서버가 다시 함
    A.guideCheck = (cid) => {  // 안내 확정을 지금 할 수 없는 까닭(없으면 null)
      const b = saveBlocked(); if (b) return b;
      const duty = findings(cid).filter((f) => f.must && f.duty).length;
      if (duty > 0) return `책임 확인 ${duty}개가 남아 안내를 확정할 수 없어요. 검토 화면에서 먼저 판단해 주세요`;
      const S = clone(st.flow); return FL.guide(S, byId[cid], role(), text(cid), now());
    };
    A.guide = async (cid) => {  // 업무 외 안내 확정(제출 없이 바로 승인됨)
      const why = A.guideCheck(cid); if (why) return fail(why);
      const r = await run(cid, [["guide", { text: text(cid) }], toStatus(cid, FL.ST.APPROVED)]); if (!r.ok) return r;
      logConfirm(cid, role(), "안내 확정"); return done(commit("hitl"));
    };
    A.extendCheck = (cid, days, code, why, consent) => { const S = clone(st.flow); return FL.extend(S, cid, role(), +days, why, consent, now(), code); };
    A.setStatus = (cid, to) => run(cid, [toStatus(cid, to)]);
    A.take = (cid) => run(cid, [["take", {}], toStatus(cid, FL.ST.WRITING)]);  // 민원 담당하기 → 바로 답변 작성 중
    A.reclassCheck = (cid, why, suggest) => { const S = clone(st.flow); return FL.reclass(S, cid, role(), why, suggest || null, now()); };
    A.reclass = async (cid, why, suggest) => {  // 받은 부서의 재분류 신청(반려하기)
      const b = saveBlocked(); if (b) return fail(b);
      const r = await run(cid, [["reclass", { why, suggest: suggest || null }], toStatus(cid, FL.ST.RECLASS)]); if (!r.ok) return r;
      logConfirm(cid, role(), "재분류 신청", String(why).trim()); return done(commit("hitl"));
    };
    // 알림 읽음·지우기: 화면에 바로 표시하고 서버에 남김(POST /api/notes/{id}/read·hide, 인자: 경로 id = 서버 알림 번호)
    A.readNote = (i) => { const n = st.flow.notes[i]; if (!n) return fail("알림 없음"); n.read = true;
      if (API && n.id) apiCall("POST", "/api/notes/" + n.id + "/read").then(apiWarn("알림 읽음"));
      return done(commit("flow")); };
    A.hideNote = (i) => { const n = st.flow.notes[i]; if (!n) return fail("알림 없음"); n.hidden = true; n.read = true;
      if (API && n.id) apiCall("POST", "/api/notes/" + n.id + "/hide").then(apiWarn("알림 지우기"));
      return done(commit("flow")); };
    // '모든 상태를 처음으로'(시연용): 서버가 처음 상태 DB를 지금 DB에 덮어씀(POST /api/reset). 이 브라우저 저장분도 비우고 새로고침
    A.resetFlow = () => {
      if (!API) return fail("서버에 붙지 않았어요");
      apiCall("POST", "/api/reset").then(apiWarn("상태 처음으로")).then((r) => { if (r.ok) wipeAndReload(); else if (typeof alert === "function") alert("처음으로 돌리지 못했어요: " + ((r.data && r.data.error) || r.status)); });
      return done(true);
    };

    // ── 글·확인 표시·연락처(staff.js) ──
    A.setText = (cid, v) => done(commit(setTextRaw(cid, v)));
    A.resetText = (cid) => { const prev = practicing(cid) ? st.prac.edit : st.edits[cid] || null; return done(commit(setTextRaw(cid, row(cid).draft || "")), { prev }); };
    A.restoreText = (cid, prev) => { if (!prev) return fail("되살릴 글이 없어요"); if (practicing(cid)) { st.prac.edit = prev; return done(commit("prac")); } st.edits[cid] = prev; return done(commit("edits")); };
    A.confirmItem = (cid, key) => {  // 손으로 확인할 할 일 누르기(staff.js renderTodo onclick). 책임 문장은 근거를 띄운 지 2초 뒤에만
      const x = findings(cid).find((f) => f.key === key); if (!x) return fail("할 일을 찾지 못했어요");
      if (x.goto) return fail("판단 자리에서 정하는 할 일이에요");
      const seen = st.seen[cid] || {}, on = x.sig ? !!x.ok : !!seen[key];
      if (x.duty && !on && x.y && !(now() - ((evSeen[cid] || {})[x.y] || Infinity) >= 2000)) return { ok: false, needEv: x.y, error: `요지 ${x.y} 근거를 열었어요. 맞춰 본 뒤 할 일을 다시 눌러 주세요` };
      st.seen[cid] = { ...seen, [key]: on ? false : (x.sig || true) }; return done(commit("seen"));
    };
    A.voteRef = (cid, key, t) => { const m = { ...(st.refv[cid] || {}) }; if (m[key] === t) delete m[key]; else m[key] = t; st.refv[cid] = m; return done(commit("refv")); };
    A.markStaleTold = (cid) => { const s = st.stale[cid]; if (!s || s.told) return { ok: true }; s.told = true; return done(commit("stale")); };
    A.contactOf = (cid) => contactOf(cid);  // 화면 초안 창이 연락처 칸을 채울 때
    A.setContact = (field, v) => { if (!(field in KEYS.contact)) return fail("없는 칸"); st.contact[field] = String(v || "").trim(); return done(commit("contact")); };
    A.setUi = (k, v) => { if (!(k in KEYS.ui)) return fail("없는 칸"); st.ui[k] = v; return done(commit("ui")); };
    // 12-11 사용자 1: 계정을 바꾸면 사람별 화면 기억(접힘·보기·배치·사용법 본 표시 등)만 비움. 흐름·글·기록은 계정끼리 같이 쓰는 값이라 그대로
    A.clearUi = () => { Object.keys(KEYS.ui).forEach((k) => { st.ui[k] = null; }); return done(commit("ui")); };

    // ── 복사·안 씀(staff.js send-btn·reject-form): 기록이 남은 뒤에만 글을 내보냄 ──
    async function logCopy(cid, decision, final, note, reasons, txt) {  // txt: 확정 화면은 확정본(flow final)의 글을 남김(12-05 조각 7, 없으면 지금 글 그대로)
      const T = txt == null ? text(cid) : txt;
      const ctx = { ...findCtx(cid), ev: evSeen[cid] || {}, opened: opened[cid], meta, text: T, reasons: reasons || [], refv: st.refv[cid] };
      const rec = CO.logRecord(decision, final, note, row(cid), ctx);
      rec.hitl = CO.dump(hv(cid), cid, decision, { raw: T, role: role() });
      if (post) { try { return !!(await post(rec)); } catch (e) { return false; } }
      st.log.push({ ...rec, at: now() }); return commit("log");
    }
    A.copy = async (cid, o = {}) => {  // o.force: 남은 일 확인창에서 '그래도 복사'를 고름. o.reasons: 체크해 둔 '안 씀' 까닭(옛 화면은 복사 때도 #why 체크 값을 실음)
      const b = saveBlocked(); if (b) return fail(b);
      const t = text(cid), r = SEND()(t, contactOf(cid)), all = findings(cid).filter((x) => x.must), f = all.map((x) => x.label);
      const hard = [...all.filter((x) => x.duty).map((x) => x.label), ...r.left.filter((x) => /규칙을 못 받음/.test(x))];
      if (hard.length) return { ok: false, hard, error: `복사할 수 없어요. 먼저 마칠 것: ${hard.join(", ")}` };
      const left = [...new Set([...f, ...r.left])];
      if (left.length && !o.force) return { ok: false, confirm: left };
      const decision = left.length ? "남은 채 복사" : t === (row(cid).draft || "") ? "그대로 씀" : "고쳐 씀";
      const ok = await logCopy(cid, decision, r.text, left.length ? `마치지 않고 복사: ${left.join(", ")}` : "", o.reasons);
      return ok ? { ok: true, decision, text: r.text } : fail("기록을 남기지 못해 복사하지 않았어요. 기록이 남아야 복사됩니다.");
    };
    // 보내기 전 화면이 그리는 값(12-05 조각 5, 읽기만): 보낼 글(sendableText 그대로)과 copy가 쓰는 같은 갈래.
    // hard = copy가 막는 것(책임 할 일·규칙 못 받음), left = 확인창에 뜨는 것, blocked = hard 수 또는 저장 실패. copy 동작은 바꾸지 않는다
    const sendView = (cid) => {
      const t = text(cid), r = SEND()(t, contactOf(cid)), all = findings(cid).filter((x) => x.must);
      const hard = [...all.filter((x) => x.duty).map((x) => x.label), ...r.left.filter((x) => /규칙을 못 받음/.test(x))];
      const left = [...new Set([...all.map((x) => x.label), ...r.left])];
      return { text: r.text, check: r.left, hard, left, saveBlocked: saveBlocked(), edited: t !== (row(cid).draft || "") };
    };
    // 12-05 조각 7(결정 2: 고객소통처는 확정본을 복사): 확정한 민원의 확정본(flow final) 글을 sendableText로 만들어 기록 뒤에만 돌려줌.
    // 책임 할 일은 제출 때 이미 막았으므로 여기서는 보낼 글 검사(send.js left)만 본다: 규칙 못 받음은 막고, 나머지는 확인창('남은 채 복사')
    const finalView = (cid) => {
      const x = st.flow.items[cid] || {}, t = x.final && x.final.text; if (t == null) return null;
      const r = SEND()(t, contactOf(cid)), hard = r.left.filter((l) => /규칙을 못 받음/.test(l));
      return { text: r.text, check: r.left, hard, left: [...new Set(r.left)], saveBlocked: saveBlocked(), guide: !!x.final.guide, same: t === text(cid) };
    };
    A.copyFinal = async (cid, o = {}) => {
      const b = saveBlocked(); if (b) return fail(b);
      if (role() !== FL.DESK) return fail("확정본 복사는 고객소통처만");
      const x = st.flow.items[cid] || {}; if (!FL.G.CLOSED.includes(x.status) || !x.final) return fail("확정한 민원만 복사할 수 있어요");
      const v = finalView(cid);
      if (v.hard.length) return { ok: false, hard: v.hard, error: `복사할 수 없어요. 먼저 마칠 것: ${v.hard.join(", ")}` };
      if (v.left.length && !o.force) return { ok: false, confirm: v.left };
      const decision = v.left.length ? "남은 채 복사" : x.final.text === (row(cid).draft || "") ? "그대로 씀" : "고쳐 씀";
      const ok = await logCopy(cid, decision, v.text, v.left.length ? `마치지 않고 복사: ${v.left.join(", ")}` : "", o.reasons, x.final.text);
      return ok ? { ok: true, decision, text: v.text } : fail("기록을 남기지 못해 복사하지 않았어요. 기록이 남아야 복사됩니다.");
    };
    A.notUse = async (cid, note, reasons) => {
      const ok = await logCopy(cid, "안 씀", text(cid), note || "", reasons);
      if (!ok) return fail("기록하지 못했습니다.");
      st.done[cid] = { d: "안 씀", t: new Date(now() + 9 * 3600e3).toISOString().slice(5, 16).replace("T", " ") };
      return done(commit("done"));
    };

    // ── 판 지우기·오류 ──
    A.wipeBoard = (o = {}) => {  // 판 이름 하나로 지우기: staff:* + demo:flow(+ 연락처). 새 화면 동작(옛 화면 #reset은 staff:만)
      const gone = wipeKeys(!!o.contact); st.error = null; st.prac = null;
      if (demo && demo.stamp) put(KEYS.demo, demo.stamp);
      load(); SLICES.forEach((s) => dirty.add(s)); snap = null; subs.forEach((f) => f());
      return { ok: !st.error, gone };
    };
    A.retrySave = () => { st.error = null; return done(commit("hitl", "flow", "edits", "seen", "refv", "stale", "done", "log", "contact", "ui", "error")); };
    A.clearError = () => { st.error = null; return done(commit("error")); };

    // ── 내려받기(hitl.js download 꼴 그대로) ──
    function payload(rows) {
      const S = st.hitl;
      return clone({ made: iso(), run: meta.run || "", records: S.log, cases: CO.cases(S, rows || D, st.flow, st.log, role()), decisions: S.dec, questions: S.q, jurisdiction: S.so, feedback: S.fb, how: HOW });
    }
    /** 12-20 사용자 1: 내보내기 — 고른 민원(ids, 없으면 기록·제출·확정이 있는 민원)의 전체 행을 받아 payload를 만듦(목록 요약 행에는 초안이 없어서).
     *  받은 행은 캐시에 넣지 않음. 반환: Promise<payload> */
    A.exportPayload = (ids) => {
      const want = ids || [...new Set([...st.hitl.log.map((x) => x.cid), ...Object.keys(st.flow.items).filter((k) => st.flow.items[k].sub || st.flow.items[k].final)])];
      return Promise.all(want.map((c) => (byId[c] && !byId[c].partial ? Promise.resolve(byId[c]) : fetchFull(c)))).then((got) => {
        const m = {}; got.forEach((r) => { if (r) m[r.id] = r; });
        const out = payload([...D.filter((r) => !m[r.id]), ...Object.values(m)]);
        if (ids) out.cases = Object.fromEntries(Object.entries(out.cases).filter(([c]) => ids.includes(c)));  // 고른 민원만
        return out;
      });
    };

    // ── 구독(useSyncExternalStore) ──
    const subscribe = (f) => { subs.add(f); return () => subs.delete(f); };
    let prev = {};
    function getSnapshot() {
      if (snap) return snap;
      const next = {};
      SLICES.forEach((s) => { next[s] = dirty.has(s) || !(s in prev) ? freeze(clone(st[s]) ?? null) : prev[s]; });
      dirty.clear(); prev = next; snap = Object.freeze({ ...next, role: role(), user: (st.flow && st.flow.user) || null });
      return snap;
    }

    load();
    // 12-12 개발 서버 API 3단계: 서버 알림(SSE)을 받아 서버 상태로 맞춤
    /** 12-13 사용자 1: 서버 흐름 상태(sub·final)에는 글이 없고 답변 글은 drafts 표 y=0 letter에만 있음 → 이 브라우저 흐름에는 그 글을 채워 둠(확정 화면·복사가 읽음).
     *  인자: flow = 서버가 준 흐름 상태, tables = 그 민원 lawflow 표. 반환: 글을 채운 흐름 상태 */
    function withLetter(flow, tables) {
      const d0 = ((tables || {}).drafts || []).find((r) => r.y === 0 && r.state !== "삭제됨"), t = (d0 && d0.letter) || "";
      ["sub", "final"].forEach((k) => { if (flow[k] && flow[k].text == null) flow[k] = { ...flow[k], text: t }; });
      return flow;
    }
    // ── 12-13 사용자 1: 페이지를 연 뒤 생긴 민원(민원 넣기·다른 브라우저가 넣은 것)도 새로고침 없이 목록에 ──
    /** 민원 행 하나를 더하거나 바꿈(D·byId 같이 — byId는 화면 BY_ID와 같은 객체). 인자: r = 화면 민원 행(lawflow_rows 꼴). 반환 없음 */
    let rowsVer = 0;  // 행을 더하거나 바꿀 때마다 +1(화면 useRows가 다시 셈)
    function putRow(r) { const i = D.findIndex((x) => x.id === r.id); if (i >= 0) D[i] = r; else D.push(r); byId[r.id] = r; rolesCache = null; rowsVer++; }
    /** 민원 행 하나를 뺌(캐시에서 밀려난, 목록에 없던 민원) */
    function dropRow(cid) { const i = D.findIndex((x) => x.id === cid); if (i >= 0) D.splice(i, 1); delete byId[cid]; rolesCache = null; rowsVer++; }
    /** GET /api/rows?cids=…(목록용 가벼운 행, 내가 볼 수 있는 것만)를 받아 cids 민원 중 아직 없는 행을 만듦(window.LAWFLOW_ROWS). 반환: Promise<만든 행 수> */
    function loadRows(cids) {
      if (!API || !cids.length) return Promise.resolve(0);
      const parts = []; for (let i = 0; i < cids.length; i += 100) parts.push(cids.slice(i, i + 100));  // 주소가 너무 길지 않게 100건씩
      return Promise.all(parts.map((p) => apiCall("GET", "/api/rows?cids=" + p.map(encodeURIComponent).join(",")).then((x) => {
        if (!x.ok || !Array.isArray(x.data)) return 0;
        let n = 0; x.data.forEach((r) => { if (p.includes(r.id) && !byId[r.id]) { putRow(r); n++; } });
        return n;
      }).catch(() => 0))).then((ns) => ns.reduce((a, b) => a + b, 0));
    }
    /** 12-20 사용자 1: 민원 하나의 전체 행을 서버에서 받음(GET /api/rows/{cid} → lawflow_rows.js build). 캐시에 넣지 않음.
     *  인자: cid / 반환: Promise<전체 행 | null(권한 없음·실패)> */
    function fetchFull(cid) { return fetchCase(cid).then((x) => x.row); }
    /** GET /api/rows/{cid} → {row(전체 행) | null, status(HTTP, 실패면 0), flow(그 민원 흐름, 제출·확정 글 포함) | null, data(받은 표 원본 {tables, past, old, kb_any})} */
    function fetchCase(cid) {
      if (!API || typeof window === "undefined" || !window.LAWFLOW_ROWS) return Promise.resolve({ row: null, status: 0, flow: null });
      return apiCall("GET", "/api/rows/" + encodeURIComponent(cid)).then((x) => {
        if (!x.ok || !x.data) return { row: null, status: x.status || 0, flow: null };
        const row = (window.LAWFLOW_ROWS(x.data) || []).find((y) => y.id === cid) || null;
        return { row, status: x.status || 200, flow: x.data.flow ? withLetter(x.data.flow, x.data.tables) : null, data: x.data };
      }).catch(() => ({ row: null, status: 0, flow: null }));
    }
    // 12-20 사용자 1: 목록은 요약 행(partial)만 받고, 민원을 열 때 전체 행을 받아 최근 CACHE_N건만 들고 있음(오래 안 연 것부터 요약 행으로 되돌림)
    const CACHE_N = opts.cacheN || 20;
    const recentFull = [], summary = {}, ensuring = {};
    const raw = {};  // 전체 행을 든 민원 → 받은 표 원본(파이프라인 단계 결과를 받으면 여기에 그 표만 갈아 끼우고 행을 다시 만듦)
    function keepFull(cid, data) {
      if (data) raw[cid] = data;
      const i = recentFull.indexOf(cid); if (i >= 0) recentFull.splice(i, 1); recentFull.push(cid);
      while (recentFull.length > CACHE_N) { const old = recentFull.shift(); delete raw[old]; if (summary[old]) putRow(summary[old]); else dropRow(old); }
    }
    /** 민원을 열 때 그 민원 전체 행을 받아 요약 행을 바꾸거나(목록에 없던 민원이면) 더함. 받은 뒤 그 민원 흐름(제출·확정 글 포함)을 서버 것으로 맞추고
     *  판 도장 셈을 이 민원만 함. 인자: cid / 반환: Promise<{ok: true} | {ok: false, status: 403(권한 없음)·404(없는 민원)·0(연결 실패)}>.
     *  같은 민원을 동시에 여러 번 불러도 한 번만 받음 */
    A.ensure = (cid) => {
      const r = byId[cid];
      if (r && !r.partial) { if (recentFull.includes(cid)) keepFull(cid); return Promise.resolve({ ok: true }); }
      return ensuring[cid] || (ensuring[cid] = fetchCase(cid).then((x) => {
        delete ensuring[cid];
        if (!x.row) return { ok: false, status: x.status };
        if (byId[cid]) summary[cid] = byId[cid];
        putRow(x.row); keepFull(cid, x.data);
        if (x.flow) st.flow.items[cid] = x.flow; else fillText(st.flow.items[cid], x.row);
        if (checkStamp(x.row)) ["seen", "edits", "refv", "stale"].forEach((k) => putJson(KEYS[k], st[k]));
        commit("flow"); return { ok: true };
      }));
    };
    /** 받아 둔 민원 하나의 전체 행을 서버에서 다시 받아 바꿈(알림 연결이 끊겼다 다시 붙었을 때 한 번 — 그 사이 단계 결과를 놓쳤을 수 있음).
     *  전체 행을 들고 있지 않으면 안 받음(열 때 받음). 인자: cid / 반환: Promise<새 행 | null> */
    A.reload = (cid) => {
      if (!byId[cid] || byId[cid].partial) return Promise.resolve(null);
      return fetchCase(cid).then((x) => {
        if (!x.row) return null;
        putRow(x.row); keepFull(cid, x.data);
        if (x.flow) st.flow.items[cid] = x.flow;
        commit("flow"); return x.row;
      });
    };
    /** 파이프라인 단계 결과(run 알림의 part = {tables: 그 단계 표 + steps·repeat (+ init 그 단계 줄), past?})를 받아 둔 표 원본에 갈아 끼우고 행을 다시 만듦.
     *  서버에 다시 묻지 않음. 그 민원 전체 행을 들고 있지 않으면 아무것도 안 함(열 때 새 값을 받음). 인자: cid, part / 반환: 바꿨으면 true */
    A.applyPart = (cid, part) => {
      const L = raw[cid];
      if (!L || !part || !part.tables || !window.LAWFLOW_ROWS) return false;
      const tables = { ...L.tables };
      Object.keys(part.tables).forEach((t) => {
        const got = part.tables[t] || [], old = tables[t] || [];
        if (t === "init") {  // 원본 줄은 단계마다 하나: 받은 단계 줄만 바꿈
          const sts = new Set(got.map((r) => r.stage));
          tables[t] = old.filter((r) => r.cid !== cid || !sts.has(r.stage)).concat(got);
        } else tables[t] = old.filter((r) => r.cid !== cid).concat(got);
      });
      const L2 = { ...L, tables, past: { ...(L.past || {}), ...(part.past || {}) } };
      const row = (window.LAWFLOW_ROWS(L2) || []).find((y) => y.id === cid);
      if (!row) return false;
      raw[cid] = L2; putRow(row); commit("flow");
      return true;
    };
    /** 12-20 사용자 1: 몇 건의 요약 행만 받아 더함(GET /api/rows?cids=, 이미 있는 것·물어본 것은 다시 안 물음 — 목록 밖에서 민원 하나를 열 때). 반환: Promise<더한 수> */
    const asked = new Set();
    A.loadSummary = (cids) => {
      const need = cids.filter((c) => !byId[c] && !asked.has(c)); need.forEach((c) => asked.add(c));
      return loadRows(need).then((n) => { if (n) commit("flow"); return n; });
    };
    /** 12-20 사용자 1: 목록은 이름으로 부름 — 어느 민원이 드는지는 서버가 정함(backend flow.list_ids).
     *  처음: GET /api/rows?list=이름 한 번으로 그 목록 요약 행을 다 받음. 그 뒤(흐름이 바뀌어 다시 부를 때): ?list=이름&only=ids로 번호만 받고 없는 행만 ?cids=로 더 받음.
     *  인자: name = inbox·status·due·past·mine·team / 반환: Promise<번호 배열 | null(실패)>. 같은 목록을 겹쳐 부르면 한 번만 */
    const lists = {}, listing = {};
    A.loadList = (name) => {
      if (!API) return Promise.resolve(null);
      if (listing[name]) return listing[name];
      const first = !lists[name], q = "/api/rows?list=" + encodeURIComponent(name) + (first ? "" : "&only=ids");
      return (listing[name] = apiCall("GET", q).then((x) => {
        if (!x.ok || !Array.isArray(x.data)) return null;
        const ids = first ? x.data.map((r) => r.id) : x.data;
        if (first) x.data.forEach((r) => { if (!byId[r.id]) putRow(r); });
        return (first ? Promise.resolve(0) : loadRows(ids.filter((c) => !byId[c]))).then(() => {
          const was = lists[name]; lists[name] = ids;
          if (!was || was.join() !== ids.join()) { rowsVer++; commit("flow"); }
          return ids;
        });
      }).catch(() => null).finally(() => { delete listing[name]; }));
    };
    /** 받아 둔 목록 번호(아직 안 받았으면 null) */
    A.listIds = (name) => lists[name] || null;
    A.rowsVer = () => rowsVer;
    /** 12-20: 민원 제목(목록 행이 없을 수 있음 — 알림·최근 연 민원). 있으면 행·알림·받아 둔 제목에서, 없으면 빈 글을 주고 GET /api/titles로 모아 받음 */
    const titles = {}; let titleWant = new Set(), titleTimer = null;
    A.titleOf = (cid) => {
      const t = (byId[cid] && byId[cid].title) || titles[cid];
      if (t != null) return t;
      if (API && !titleWant.has(cid)) {
        titleWant.add(cid);
        if (!titleTimer) titleTimer = setTimeout(() => {
          const ids = [...titleWant]; titleTimer = null;
          apiCall("GET", "/api/titles?cids=" + ids.map(encodeURIComponent).join(",")).then((x) => {
            ids.forEach((c) => { titles[c] = (x.ok && x.data && x.data[c]) || ""; }); commit("flow");
          });
        }, 0);
      }
      return "";
    };
    /** GET /api/cases 로 목록을 받아, 이 브라우저와 다른 민원만 GET /api/cases/{cid} 로 통째로 받아 바꿈(서버가 기준).
     *  읽을 권한이 없는 민원(403)은 목록의 상태·부서·담당자·기한만 맞춤. 이 브라우저에 없는 민원은 흐름에만 더함(행은 보는 목록이 받음).
     *  인자 없음. 반환: Promise(끝나면 화면 다시 그림) */
    function syncFlow() {
      return apiCall("GET", "/api/cases").then((r) => {
        if (!r.ok || !Array.isArray(r.data) || !st.flow) return;
        const jobs = []; let changed = false;
        r.data.forEach((x) => {
          if (!st.flow.items[x.cid]) { st.flow.items[x.cid] = { status: x.status, dept: x.dept, owner: x.owner, due_in: x.due_in, hist: [] }; asked.delete(x.cid); changed = true; }
          const it = st.flow.items[x.cid];
          if (it.status === x.status && (it.dept ?? null) === x.dept && (it.owner ?? null) === x.owner && it.due_in === x.due_in) return;
          Object.assign(it, { status: x.status, dept: x.dept, owner: x.owner, due_in: x.due_in }); changed = true;
          jobs.push(apiCall("GET", "/api/cases/" + encodeURIComponent(x.cid)).then((d) => { if (d.ok && d.data && d.data.flow) st.flow.items[x.cid] = withLetter(d.data.flow, d.data.tables); }));
        });
        // 12-20 사용자 1: 행은 여기서 받지 않음 — 흐름에 새로 든 민원은 그 민원을 보여 줄 목록이 useRows(loadSummary)로 받음
        return Promise.all(jobs).then(() => { if (changed) commit("flow"); });
      });
    }
    /** 12-13 사용자 1: 고객소통처 '민원 넣기' — POST /api/cases(새로 들어옴 + 고객소통처에 '새 민원 접수' 알림 + AI 전 단계 돌림).
     *  인자: title·body = 민원 제목·본문, received_at = 접수 시각 글자("YYYY-MM-DD HH:MM", 비우면 지금 KST).
     *  반환: Promise<{ok, cid} | {ok:false, error}> — 흐름만 서버와 맞춤(행은 보는 목록·민원 열기가 서버에서 받음) */
    A.intake = (title, body, received_at) => {
      if (!API) return Promise.resolve(fail("개발 서버에서만 민원을 넣을 수 있어요"));
      if (role() !== FL.DESK) return Promise.resolve(fail("민원 넣기는 고객소통처만"));
      title = String(title || "").trim(); body = String(body || "").trim(); received_at = String(received_at || "").trim();
      if (!title || !body) return Promise.resolve(fail("제목과 본문을 넣어 주세요"));
      return apiCall("POST", "/api/cases", { title, body, received_at }).then((x) => {
        if (!x.ok || !x.data || !x.data.cid) return fail((x.data && x.data.error) || "민원을 넣지 못했어요");
        const cid = x.data.cid;  // 행은 만들지 않음: 서버가 원문 행을 바로 썼으므로 흐름에 들면 보는 목록이 서버에서 받음
        return syncFlow().then(() => { commit("flow"); return { ok: true, cid }; });
      });
    };
    /** 서버가 보낸 알림(note)을 이 브라우저 알림 목록에 더함. 이 브라우저가 직접 만든 같은 알림(같은 민원·종류, 2분 안)은 건너뜀 */
    /** 알림 하나를 서버 꼴 → 화면 꼴로. to = 지금 역할(서버는 내게 온 것만 줌), read = 내가 읽었나 */
    const noteOf = (n, read) => ({ to: st.flow.role, toUser: n.toUser || null, by: n.by || null, cid: n.cid, kind: n.kind, at: n.at, read: !!read, id: n.id });
    /** 서버가 보낸 알림(note SSE)을 알림 목록에 더함. 이미 받은 번호(id)는 건너뜀 */
    function addNote(n) {
      if (!st.flow || !n || !n.cid || st.flow.notes.some((x) => x.id === n.id)) return;
      st.flow.notes.push(noteOf(n, false)); commit("flow");
    }
    /** 내게 온 알림 전체를 서버에서 다시 받음(GET /api/notes, 읽은 것 포함·숨긴 것 빼고). 반환: Promise(없음) */
    const loadNotes = () => apiCall("GET", "/api/notes").then((r) => {
      if (r.ok && Array.isArray(r.data)) { r.data.forEach((n) => { if (n.title != null) titles[n.cid] = n.title; }); st.flow.notes = r.data.map((n) => noteOf(n, n.read)); commit("flow"); }
    });
    let events = null;
    /** GET /api/events 를 (다시) 엶 — case가 오면 syncFlow, note가 오면 addNote. 로그인 뒤마다 부름(로그인 전에 열면 401로 닫히므로) */
    function openEvents() {
      if (!API || typeof EventSource === "undefined") return;
      if (events) events.close();
      events = new EventSource("/api/events");
      events.addEventListener("case", () => { syncFlow(); });
      events.addEventListener("note", (e) => { try { addNote(JSON.parse(e.data)); } catch (err) { console.warn("[dept API] 알림 읽기 실패", err); } });
      // 파이프라인이 단계를 마치면(run stage) 알림에 실린 그 단계 표만 받아 둔 민원 자료에 끼우고 다시 그림(끝·멈춤은 steps·repeat만) → 열어 둔 창이 바로 새 결과를 보임
      events.addEventListener("run", (e) => { try { const x = JSON.parse(e.data); if (x.cid && x.part) A.applyPart(x.cid, x.part); } catch (err) { /* 무시 */ } });
      // 누군가 '상태 처음으로'를 누름(POST /api/reset, 서버 db·state가 백업으로 덮임): 이 브라우저 저장분도 비우고 새로고침
      events.addEventListener("reset", () => { wipeAndReload(); });
      events.onopen = () => { syncFlow(); loadNotes(); };  // 처음 붙거나 다시 붙을 때 한 번 맞춤
    }
    // 12-12: 개발 서버를 다시 띄우면 서버 쪽 로그인이 비므로, 이 브라우저에 로그인이 남아 있으면 서버에 다시 알림
    // 페이지를 열 때: 계정 목록과 지금 로그인(쿠키)을 서버에서 받음. 로그인돼 있으면 알림 줄을 엶(열리면 흐름·알림을 맞춤)
    if (API) {
      apiCall("GET", "/api/accounts").then((r) => { if (r.ok && Array.isArray(r.data)) { ACC = r.data; commit("flow"); } });
      apiCall("GET", "/api/me").then((r) => { if (r.ok && r.data) { setUser(r.data); openEvents(); } });
      // 12-20 사용자 1: 이벤트를 놓쳐도(연결 끊김·기한 날짜 넘어감) n분마다 흐름(상태·기한)·알림을 서버와 다시 맞춤 — 대시보드·메뉴 숫자·목록이 따라 바뀜
      const every = opts.refreshMs ?? 5 * 60e3;  // 0이면 안 함(node 시험)
      if (typeof setInterval !== "undefined" && every > 0) setInterval(() => { if (st.flow && st.flow.user) { syncFlow(); loadNotes(); } }, every);
    }
    const api = {
      subscribe, getSnapshot, payload, roles, accounts,
      row: (cid) => row(cid), text: (cid) => text(cid), findings: (cid) => findings(cid),
      dutyLeft: (cid) => findings(cid).filter((f) => f.must && f.duty),
      sendView: (cid) => sendView(cid),
      finalView: (cid) => finalView(cid),
      confirmView: (cid) => confirmView(cid),
      hitlView: (cid) => hv(cid),
      ...A,
      testView: () => Object.freeze({ get state() { return getSnapshot(); }, text: (cid) => text(cid), payload: () => payload() }),  // 새 화면이 window.__STAFF_TEST__로 내걺(읽기만)
    };
    return api;
  }

  // 옛 화면에서 기록(staff:hitl log·staff:log)을 남기는 동작 → 여기 동작 함수
  const ACTIONS = {
    "hitl.js:37 AI가 잡은 물음 보기(S.shown)": "countQuestions", "hitl.js:49 빠진 물음": "decideQuestion", "hitl.js:63 소관": "decideJurisdiction",
    "hitl.js:71 처리기간": "setKind", "hitl.js:79 업무 외 사유": "confirmOut",
    "hitl.js:123 빈칸 나눔": "blankSplit", "hitl.js:128 빈칸 직접 쓰기 시작": "blankWrite", "hitl.js:159 빈칸 미룸": "blankDefer", "hitl.js:166 빈칸 채움·필요 없음": "blankFill",
    "hitl.js:191 고칠 안 적용": "applyFix", "hitl.js:193 고칠 안 무시": "ignoreFix", "hitl.js:202 거절 문구 넣음": "insertRemedy", "hitl.js:203 거부 아님": "notRefusal",
    "hitl.js:230 주장 지움": "pickClaim(…, 'del')", "hitl.js:258·262 요지·연습 요지·연습": "decide", "hitl.js:266 AI 원본으로 되돌림": "revertSlot",
    "hitl.js:280-281 다시 보기": "rereadResult", "hitl.js:301-302 환류 승인·거절": "decideFeedback",
    "demo_flow.js 초안 제출(전체 결론)": "submit", "demo_flow.js 보완 요청(확정)": "reject", "demo_flow.js 최종 확정(확정)": "confirm",
    "staff.js:1001 복사(그대로 씀·고쳐 씀·남은 채 복사)": "copy, 확정 뒤 확정본 복사는 copyFinal", "staff.js:1023 안 씀": "notUse",
  };
  return { KEYS, ACTIONS, HOW, BOARD, create };
})();
if (typeof module !== "undefined") module.exports = STAFF_STORE;
