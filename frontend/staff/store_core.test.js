// 12-05 plan_1205 조각 2: 저장 층(store_core.js) 시험. 실행: /opt/conda/bin/node site/staff/store_core.test.js
// 옛 화면과 같은 페이로드가 나오는지는 verify/audit/golden_payload_1205.py(실제 data.js, c1·c2 각본)가 본다. 여기는 키 꼴 왕복·구독·기록 한 번만·지우기 범위·연습 판 분리·저장 실패 알림.
// 민원 글은 이 시험을 위해 지은 것.
const assert = require("assert");
require("./send.js").setSendRules({ internal: "담당자용입니다" }); const { sendableText } = require("./send.js");
const C = require("./staff_core.js"), STORE = require("./store_core.js");
const T = []; const t = (name, f) => T.push([name, f]), ta = t;  // 차례대로 돌림(비동기 포함)

class Mem {  // localStorage 꼴 가짜(Map). fail(k)가 참이면 그 키 쓰기에서 용량 넘침
  constructor(init, fail) { this.m = new Map(Object.entries(init || {})); this.fail = fail || (() => false); }
  get length() { return this.m.size; } key(i) { return [...this.m.keys()][i] ?? null; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) { if (this.fail(k)) { const e = new Error("용량 넘침"); e.name = "QuotaExceededError"; throw e; } this.m.set(k, String(v)); }
  removeItem(k) { this.m.delete(k); }
  json(k) { return JSON.parse(this.m.get(k)); }
}
const LAW = "「가축 및 축산물 이력관리에 관한 법률」";
const mk = (id, extra) => ({ id, title: id, body: "판매업자가 이력번호를 표시해야 하나요?", received: "2026-11-02", dept: { "부서": "이력관리처", "근거": "이력관리 사업" }, items: [{ summary: "표시 의무" }], laws: [{ law: "가축 및 축산물 이력관리에 관한 법률", no: "18", text: "식육판매업자는 이력번호를 표시하여야 한다." }],
  draft: `1. 민원 요지\n□ (민원 요지1) 표시 의무\n□ (답변1) 판매업자는 ${LAW} 제18조에 따라 이력번호를 표시하여야 합니다.\n4. 문의\n[담당 부서]`, ...extra });
const D = [mk("T1"), mk("T2"), mk("T3")];
const HITL = require("./hitl_core.js");
// 결론 문장에 받침 구절 고르기 + 12-08 읽은 자리 짚기(성실한 사람: '표시하여야 한다'를 끌어 고름)
const pickAll = (s, cid, y) => { const r = s.row(cid), P = HITL.passages(r, y); HITL.claims(r, s.text(cid), y).filter((x) => x.pick).forEach((x) => { s.pickClaim(cid, y, x.id, P[0].id); }); };
const open = (storage, o) => STORE.create({ storage, D, meta: { run: "RUN" }, now: () => 1764900000000, ...o });

t("키 꼴 왕복: 옛 화면 키를 그대로 읽고, 같은 키·꼴로 씀(판 도장·내림·연락처·화면 기억)", () => {
  const edited = D[0].draft.replace("표시하여야", "꼭 표시하여야");
  const mem = new Mem({ "staff:edits": JSON.stringify({ T1: { text: edited, at: 1, _v: C.stampOf(D[0]) }, T2: { text: "옛 판 글", at: 1, _v: "옛도장" } }),
    "staff:seen": JSON.stringify({ T1: { del1: true, _v: C.stampOf(D[0]) } }), "staff:hitl": JSON.stringify({ so: { T3: { value: "맞음", where: "", at: "x" } }, log: [] }),
    "ct-dept": "이력관리부", "staff:fold": JSON.stringify({ out: true }), "staff:origwork": "1" });
  const s = open(mem), v = s.getSnapshot();
  assert.strictEqual(s.text("T1"), edited, "고친 글(staff:edits)");
  assert.strictEqual(s.text("T2"), D[1].draft, "판 도장이 다른 고친 글은 내림");
  assert.deepStrictEqual(mem.json("staff:stale").T2.edits, true, "내린 것은 staff:stale");
  assert.strictEqual(v.contact.dept, "이력관리부"); assert.deepStrictEqual(v.ui.fold, { out: true }); assert.strictEqual(v.ui.origwork, "1");
  assert.deepStrictEqual(v.hitl.so.T3.value, "맞음"); assert.deepStrictEqual(Object.keys(v.hitl).sort(), Object.keys(C.hitlBlank()).sort(), "hitlBlank 칸 그대로");
  const fl = mem.json("demo:flow"); assert.strictEqual(fl.stamp, "3:T1:T3"); assert.strictEqual(fl.role, "고객소통처"); assert(fl.items.T1 && fl.notes, "demo:flow 꼴(stamp·items·notes·role)");
  s.setText("T3", D[2].draft + "\n덧붙임"); s.setContact("name", " 홍길동 "); s.setUi("layout", { w: 3 }); s.decideJurisdiction("T1", "맞음", "");
  assert.deepStrictEqual(Object.keys(mem.json("staff:edits").T3).sort(), ["_v", "at", "text"], "고친 글 꼴 {text, at, _v}");
  assert.strictEqual(mem.json("staff:edits").T3._v, C.stampOf(D[2]));
  assert.strictEqual(mem.getItem("ct-name"), "홍길동", "연락처는 글자 그대로");
  assert.strictEqual(mem.getItem("staff:layout"), '{"w":3}');
  const h = mem.json("staff:hitl"); assert.strictEqual(h.log.length, 1); assert.deepStrictEqual(h.so.T1, { value: "맞음", where: "", at: h.so.T1.at });
  const s2 = open(mem);  // 다시 열면 같은 상태
  assert.strictEqual(s2.text("T3"), D[2].draft + "\n덧붙임"); assert.strictEqual(s2.getSnapshot().hitl.log.length, 1); assert.strictEqual(s2.getSnapshot().contact.name, "홍길동");
});

t("구독: 바뀔 때만 새 스냅숏, 안 바뀐 칸은 같은 객체", () => {
  const s = open(new Mem()); let calls = 0; const un = s.subscribe(() => calls++);
  const a = s.getSnapshot(); assert.strictEqual(s.getSnapshot(), a, "그대로면 같은 객체");
  s.decideJurisdiction("T1", "맞음", ""); const b = s.getSnapshot();
  assert.notStrictEqual(b, a); assert.notStrictEqual(b.hitl, a.hitl); assert.strictEqual(b.flow, a.flow, "흐름은 안 바뀜"); assert.strictEqual(calls, 1);
  assert(Object.isFrozen(b) && Object.isFrozen(b.hitl), "스냅숏은 얼림");
  assert.strictEqual(a.hitl.log.length, 0, "옛 스냅숏은 그대로");
  un(); s.decideJurisdiction("T2", "맞음", ""); assert.strictEqual(calls, 1, "구독 끊으면 안 부름");
});

t("기록은 동작 함수에서 한 번만: 스냅숏을 여러 번 읽어도·막힌 동작은 붙지 않음", () => {
  const s = open(new Mem()); s.subscribe(() => { s.getSnapshot(); s.getSnapshot(); });
  const before = s.getSnapshot().hitl.log.length;
  assert.strictEqual(s.decideJurisdiction("T1", "다른 부서", "").ok, false, "어느 부서인지 없으면 막힘");
  assert.strictEqual(s.getSnapshot().hitl.log.length, before);
  assert.strictEqual(s.decideQuestion("T1", "없음", "").ok, false, "직접 세기 전엔 막힘");
  s.countQuestions("T1", 1); assert.strictEqual(s.getSnapshot().hitl.log.length, before, "세기는 기록 아님");
  s.decideQuestion("T1", "없음", ""); s.getSnapshot(); s.getSnapshot();
  const L = s.getSnapshot().hitl.log; assert.strictEqual(L.length, before + 1); assert.strictEqual(L[L.length - 1].card, "빠진 물음");
  // 제출: 책임 할 일이 남으면 막힘(기록 없음) → 다 정하면 '전체 결론' 한 건
  s.setRole("이력관리처"); s.devPatchFlow("T1", { dept: "이력관리처", status: "답변 작성 중" });
  const r0 = s.submit("T1"); assert(!r0.ok && /책임 문장 확인/.test(r0.error), r0.error);
  s.openCard("T1", 1); s.decideJurisdiction("T1", "맞음", "");
  const dl = s.dutyLeft("T1").map((x) => x.label); assert.deepStrictEqual(dl, ["요지 1 판단"], dl.join());
  pickAll(s, "T1", 1); const d = s.decide("T1", 1, "맞음", ""); assert(d.ok, d.error);
  const n0 = s.getSnapshot().hitl.log.length; assert(s.submit("T1").ok); const L2 = s.getSnapshot().hitl.log;
  assert.strictEqual(L2.length, n0 + 1); assert.deepStrictEqual([L2[n0].card, L2[n0].value, L2[n0].role], ["전체 결론", "보냄", "이력관리처"]);
  assert.strictEqual(s.getSnapshot().flow.items.T1.status, "제출됨");
});

t("판 이름 하나로 지우기: staff:* 와 demo:flow를 같이(연락처·다른 키는 둠), contact면 연락처도", () => {
  const mem = new Mem({ "app:keep": "1" }), s = open(mem);
  s.decideJurisdiction("T1", "맞음", ""); s.setContact("dept", "이력관리부"); s.setUi("fold", { a: 1 });
  assert(mem.getItem("demo:flow") && mem.getItem("staff:hitl"));
  const w = s.wipeBoard(); assert(w.ok); assert(w.gone.includes("demo:flow") && w.gone.includes("staff:hitl") && w.gone.includes("staff:fold"), w.gone.join());
  assert.strictEqual(s.getSnapshot().hitl.log.length, 0); assert.strictEqual(mem.getItem("app:keep"), "1"); assert.strictEqual(mem.getItem("ct-dept"), "이력관리부", "연락처는 둠");
  assert.strictEqual(mem.json("demo:flow").stamp, "3:T1:T3", "흐름은 처음 상태로 다시 씀");
  s.wipeBoard({ contact: true }); assert.strictEqual(mem.getItem("ct-dept"), null); assert.strictEqual(s.getSnapshot().contact.dept, "");
  // 새 묶음 도장: 옛 판의 흐름까지 지움(옛 화면은 staff:만 지워 '처리 완료'인데 기록이 빈 상태가 됐음, 위험 11)
  const old = new Mem({ "staff:demo": "옛묶음", "staff:hitl": JSON.stringify({ log: [{ cid: "T1" }] }), "demo:flow": JSON.stringify({ stamp: "3:T1:T3", role: "고객소통처", items: { T1: { status: "처리 완료" } }, notes: [] }) });
  const s3 = open(old, { demo: { stamp: "새묶음" } });
  assert.strictEqual(old.getItem("staff:demo"), "새묶음"); assert.strictEqual(s3.getSnapshot().hitl.log.length, 0);
  assert(Array.isArray(s3.getSnapshot().flow.items.T1.hist), "옛 판 흐름(가상 시작 기록 없음)은 버리고 새로 심음");
});

ta("연습 판 분리: 자료·고친 글·결정은 그대로, 연습 중 내려받아도 cases 'ai'는 실제 초안", async () => {
  const mem = new Mem(), s = open(mem);
  s.devPatchFlow("T1", { dept: "이력관리처", status: "제출됨", sub: { text: D[0].draft, at: 1 } });  // cases에 T1이 들게
  s.openCard("T1", 1); s.decideJurisdiction("T1", "맞음", ""); pickAll(s, "T1", 1); s.decide("T1", 1, "맞음", "");
  const realDec = s.getSnapshot().hitl.dec.T1[1];
  const p = s.startPractice("T1"); assert(p.ok, p.error);
  const planted = s.text("T1"); assert.notStrictEqual(planted, D[0].draft); assert.strictEqual(D[0].draft.includes("제18조"), true, "자료는 안 바뀜");
  assert(s.findings("T1").some((x) => x.key === "hitl-prac"), "연습 중 할 일(복사·제출 막음)");
  assert(s.dutyLeft("T1").some((x) => x.label === "요지 1 판단"), "연습 판은 결정이 비어 있음");
  s.setText("T1", planted + "\n연습 중 고침"); assert.strictEqual(mem.getItem("staff:edits"), null, "연습 글은 저장소에 안 씀");
  const pay = s.payload(); assert.strictEqual(pay.cases.T1.texts.find((x) => x.kind === "ai").text, D[0].draft, "ai 판은 실제 초안(위험 4-5)");
  s.openCard("T1", 1); pickAll(s, "T1", 1); const r = s.decide("T1", 1, "틀림", "조 번호가 원문과 다름"); assert(r.ok, r.error); assert(r.practice && r.practice.caught);
  const L = s.getSnapshot().hitl.log.slice(-2); assert.deepStrictEqual(L.map((x) => x.card), ["연습 요지", "연습"]);
  assert.deepStrictEqual(s.getSnapshot().hitl.dec.T1[1], realDec, "실제 결정은 그대로");
  assert.strictEqual(mem.json("staff:hitl").prac, null, "연습 상태는 저장소에 안 씀(옛 화면이 열며 결정을 덮어쓰지 않게)");
  assert.deepStrictEqual(Object.keys(mem.json("staff:hitl").fb), [], "연습 틀림은 환류 대기로 안 감");
  const c = await s.copy("T1"); assert(!c.ok && /연습 중/.test(c.error), "연습 중 복사 막힘");
  s.endPractice(); assert.strictEqual(s.text("T1"), D[0].draft); assert(!s.findings("T1").some((x) => x.key === "hitl-prac"));
});

ta("저장 실패: 삼키지 않고 오류 상태로 알리고 복사·제출을 막음, 고친 뒤 다시 저장", async () => {
  let full = false; const mem = new Mem({}, (k) => full && k === "staff:hitl"), s = open(mem);
  s.setContact("dept", "이력관리부"); s.setContact("name", "홍길동"); s.setContact("tel", "044"); s.setContact("mail", "a@b.kr");
  s.setRole("이력관리처"); s.devPatchFlow("T2", { dept: "이력관리처", status: "답변 작성 중" });
  full = true; const r = s.decideJurisdiction("T2", "맞음", "");
  assert.strictEqual(r.ok, false); const e = s.getSnapshot().error; assert(e && e.key === "staff:hitl" && /Quota/.test(e.message), JSON.stringify(e));
  assert.strictEqual(s.getSnapshot().hitl.log.length, 1, "메모리에는 남김(다시 저장할 수 있게)");
  assert(/저장하지 못한 기록/.test(s.submit("T2").error)); assert(/저장하지 못한 기록/.test((await s.copy("T2")).error)); assert(/저장하지 못한 기록/.test(s.confirm("T2").error));
  assert.strictEqual(s.retrySave().ok, false, "아직 가득이면 다시 실패");
  full = false; assert(s.retrySave().ok); assert.strictEqual(s.getSnapshot().error, null); assert.strictEqual(mem.json("staff:hitl").log.length, 1);
  // 복사 기록(staff:log)이 못 남으면 복사도 안 됨(옛 화면은 삼키고 '복사함')
  const m2 = new Mem({}, (k) => k === "staff:log"), s2 = open(m2); ["dept", "name", "tel", "mail"].forEach((k) => s2.setContact(k, "x"));
  s2.openCard("T3", 1); s2.countQuestions("T3", 1); s2.decideQuestion("T3", "없음", ""); s2.decideJurisdiction("T3", "맞음", ""); pickAll(s2, "T3", 1); s2.decide("T3", 1, "맞음", "");
  const c = await s2.copy("T3", { force: true }); assert.strictEqual(c.ok, false, JSON.stringify(c)); assert(/기록을 남기지 못해/.test(c.error)); assert.strictEqual(s2.getSnapshot().error.key, "staff:log");
});

ta("복사: 기록(staff:log)이 한 번 남고 꼴은 logRecord + hitl 묶음", async () => {
  const mem = new Mem(), s = open(mem); ["dept", "name", "tel", "mail"].forEach((k) => s.setContact(k, "x"));
  s.openCase("T3"); s.openCard("T3", 1); s.countQuestions("T3", 1); s.decideQuestion("T3", "없음", ""); s.decideJurisdiction("T3", "맞음", ""); pickAll(s, "T3", 1); s.decide("T3", 1, "맞음", "");
  const c = await s.copy("T3", { force: true }); assert(c.ok, c.error);
  const L = mem.json("staff:log"); assert.strictEqual(L.length, 1);
  for (const k of ["cid", "run", "decision", "final", "draft", "who", "ver", "left", "duty", "slots", "hitl", "at"]) assert(k in L[0], "칸 빠짐: " + k);
  assert.strictEqual(L[0].hitl.records.length, 3); assert.strictEqual(L[0].run, "RUN");
  const p = s.payload(); assert.deepStrictEqual(Object.keys(p), ["made", "run", "records", "cases", "decisions", "questions", "jurisdiction", "feedback", "how"]);
  assert.strictEqual(L[0].hitl.raw, s.text("T3")); assert.strictEqual(L[0].decision, c.decision); assert.strictEqual(p.records.length, 3, "복사는 판단 기록(staff:hitl)에 붙지 않음");
});

t("고른 길(12-05 조각 4b, 위험 2): pickClaim에 way를 넘기면 결정 기록 shown.claims[].way에 남고, 안 넘기면 칸이 없음(옛 꼴 그대로)", () => {
  const s = open(new Mem()), r = s.row("T1"), P = HITL.passages(r, 1), x = HITL.claims(r, s.text("T1"), 1).find((c) => c.pick);
  s.openCard("T1", 1); s.pickClaim("T1", 1, x.id, P[0].id);
  s.decide("T1", 1, "맞음", ""); let sh = s.getSnapshot().hitl.log.at(-1).shown.claims.find((c) => c.id === x.id);
  assert.strictEqual(sh.pick, P[0].id); assert(!("way" in sh), "way 없이 고르면 칸 없음");
  s.pickClaim("T1", 1, x.id, P[0].id, "찾기"); s.decide("T1", 1, "맞음", ""); sh = s.getSnapshot().hitl.log.at(-1).shown.claims.find((c) => c.id === x.id);
  assert.strictEqual(sh.way, "찾기");
  s.pickClaim("T1", 1, x.id, "", "찾기"); assert(!("way" in (s.getSnapshot().hitl.st.T1[1].way || {})) || !s.getSnapshot().hitl.st.T1[1].way[x.id], "다시 고르기면 길도 지움");
  s.pickClaim("T1", 1, x.id, P[0].id, "ai"); s.pickClaim("T1", 1, x.id, P[0].id); assert(!s.getSnapshot().hitl.st.T1[1].way[x.id], "길 없이 다시 고르면 옛 길을 남기지 않음");
});

ta("보내기 전 sendView(12-05 조각 5): copy와 같은 갈래(막힘 hard·확인창 left)·같은 보낼 글, 읽기만(기록 안 남김)", async () => {
  const mem = new Mem(), s = open(mem);
  let v = s.sendView("T3"), c = await s.copy("T3");
  assert(v.hard.length > 0 && !c.ok && JSON.stringify(c.hard) === JSON.stringify(v.hard), "판단 전: 같은 것으로 막힘");
  assert.strictEqual(mem.getItem("staff:log"), null, "sendView·막힌 copy는 기록 안 함");
  s.openCase("T3"); s.openCard("T3", 1); s.countQuestions("T3", 1); s.decideQuestion("T3", "없음", ""); s.decideJurisdiction("T3", "맞음", ""); pickAll(s, "T3", 1); s.decide("T3", 1, "맞음", "");
  v = s.sendView("T3"); c = await s.copy("T3");
  assert.deepStrictEqual(v.hard, []); assert(v.left.length > 0 && JSON.stringify(c.confirm) === JSON.stringify(v.left), "책임 아닌 남은 일 = 확인창 목록");
  assert.strictEqual(v.text, sendableText(s.text("T3"), s.getSnapshot().contact).text);
  ["dept", "name", "tel", "mail"].forEach((k) => s.setContact(k, "x")); v = s.sendView("T3");
  c = await s.copy("T3", { force: true }); assert(c.ok, c.error); assert.strictEqual(c.text, v.text, "복사 글 = 미리보기 글");
  assert.strictEqual(mem.json("staff:log").length, 1);
});

ta("확정본 복사 copyFinal(12-05 조각 7, 결정 2): 확정한 민원만·고객소통처만·확정본 글(flow final)로 기록 한 건, 확정 뒤 글이 바뀌어도 확정본", async () => {
  const mem = new Mem(), s = open(mem), fl = () => s.getSnapshot().flow;
  s.devPatchFlow("T3", { dept: "이력관리처", status: "답변 작성 중", due_in: 2 }); s.setRole("이력관리처");
  s.openCase("T3"); s.openCard("T3", 1); s.countQuestions("T3", 1); s.decideQuestion("T3", "없음", ""); s.decideJurisdiction("T3", "맞음", ""); pickAll(s, "T3", 1); s.decide("T3", 1, "맞음", "");
  assert(s.submit("T3").ok); s.setRole("고객소통처");
  assert.match((await s.copyFinal("T3")).error, /확정한 민원만/); assert.strictEqual(s.finalView("T3"), null, "확정 전엔 확정본이 없음");
  assert(s.confirm("T3", { force: true }).ok);  // 연락처가 비어 남은 표시가 있으므로 조각 8부터 확인창을 거침
  const sub = fl().items.T3.final.text;
  s.setRole("이력관리처"); assert.match((await s.copyFinal("T3")).error, /고객소통처만/); s.setRole("고객소통처");
  const v = s.finalView("T3"); assert.strictEqual(v.text, sendableText(sub, s.getSnapshot().contact).text); assert.deepStrictEqual(v.hard, []);
  const c0 = await s.copyFinal("T3"); assert(!c0.ok && JSON.stringify(c0.confirm) === JSON.stringify(v.left) && v.left.length > 0, "연락처가 비면 확인창 목록");
  assert.strictEqual(mem.getItem("staff:log"), null, "막힌 복사는 기록 안 함");
  s.setText("T3", s.text("T3") + "\n확정 뒤 고침");  // 확정본은 안 바뀜
  ["dept", "name", "tel", "mail"].forEach((k) => s.setContact(k, "x"));
  const c = await s.copyFinal("T3", { force: true }); assert(c.ok, c.error);
  assert.strictEqual(c.text, sendableText(sub, s.getSnapshot().contact).text, "복사 글 = 확정본의 보낼 글");
  const L = mem.json("staff:log"); assert.strictEqual(L.length, 1); assert.strictEqual(L[0].final, c.text); assert.strictEqual(L[0].hitl.raw, sub, "기록의 판단 묶음 글도 확정본");
  assert.notStrictEqual(s.text("T3"), sub);
});

t("결정 6 배정·안내 확정(12-05 조각 6): route는 '부서를 정해야 함'만·고객소통처만·처리 부서로, guide는 업무 외만·책임 할 일 남으면 막힘·확정 기록 한 건", () => {
  const outDraft = "1. 안녕하십니까? 검토 결과를 알려드립니다.\n3. 보내주신 민원은 기관 업무에 해당하지 않아 직접 답변을 드릴 수 없습니다. 사료 가격은 농림축산식품부에 문의해 주십시오.\n4. 감사합니다.";  // 업무 외 정형 안내 꼴(요지 답 칸 없음)
  const D6 = [mk("T1"), mk("P1", { dept: { "부서": "업무 외" } }), mk("O1", { group: "업무 외", dept: { "부서": "업무 외" }, draft: outDraft })];
  const s = STORE.create({ storage: new Mem(), D: D6, meta: {}, now: () => 1764900000000 });
  s.devPatchFlow("P1", { status: "새로 들어옴", dept: null }); s.devPatchFlow("O1", { status: "답변 작성 중", dept: "고객소통처" });
  const F = require("./demo_flow_core.js"), fl = () => s.getSnapshot().flow;
  assert.strictEqual(F.phase(fl(), D6[1]), F.NEED); assert.strictEqual(F.phase(fl(), D6[2]), F.GUIDE_WAIT);
  assert.match(s.route("O1", "이력관리처", 3).error, /부서를 정해야 하는 민원이 아님/, "업무 외는 배정 못 함(안내 확정 갈래)");
  assert.match(s.route("P1", "고객소통처", 3).error, /처리 부서/);
  s.setRole("이력관리처"); assert.match(s.route("P1", "이력관리처", 3).error, /고객소통처만/); s.setRole("고객소통처");
  const n0 = fl().notes.length, r = s.route("P1", "이력관리처", 4); assert(r.ok, r.error);
  assert.deepStrictEqual([fl().items.P1.status, fl().items.P1.dept, fl().items.P1.due_in], ["부서 배정됨", "이력관리처", 4]);
  assert.deepStrictEqual([fl().notes.length, fl().notes.at(-1).kind, fl().notes.at(-1).to], [n0 + 1, "새 민원 배정", "이력관리처"]);
  assert.strictEqual(F.phase(fl(), D6[1]), "부서 배정됨");
  // 안내 확정: 책임 할 일이 남으면 막힘(기록 없음) → 소관·사유 판단 뒤 확정, 기록 한 건
  assert(!s.guide("P1").ok, "업무 외가 아니면 안내 확정 없음");
  const L0 = s.getSnapshot().hitl.log.length, g0 = s.guide("O1");
  assert(!g0.ok && /책임 확인/.test(g0.error), g0.error); assert.strictEqual(s.getSnapshot().hitl.log.length, L0);
  assert.strictEqual(s.guideCheck("O1"), g0.error, "guideCheck = guide가 막는 까닭");
  s.openCase("O1"); s.countQuestions("O1", 1); s.decideQuestion("O1", "없음", ""); s.decideJurisdiction("O1", "맞음", ""); s.confirmOut("O1", "사유·갈 곳 확인");
  const left = s.dutyLeft("O1").map((x) => x.label); assert.deepStrictEqual(left, [], left.join());
  assert.strictEqual(s.guideCheck("O1"), null); const g = s.guide("O1"); assert(g.ok, g.error);
  assert.deepStrictEqual([fl().items.O1.status, fl().items.O1.final.guide, fl().items.O1.final.text], ["승인됨", true, s.text("O1")]);
  const L = s.getSnapshot().hitl.log; assert.strictEqual(L.filter((x) => x.cid === "O1" && x.card === "확정").length, 1, "확정 기록 한 건"); assert.deepStrictEqual([L.at(-1).card, L.at(-1).value, L.at(-1).role], ["확정", "안내 확정", "고객소통처"]);
  assert(!s.guide("O1").ok, "두 번 확정 못 함");
});

t("재분류 신청 reclassCheck·reclass(12-06 T7): 읽기만 사본에 규칙, 신청하면 미배정으로 돌아가고 기록 한 건, 다시 배정", () => {
  const s = open(new Mem()); s.devPatchFlow("T1", { dept: "이력관리처", status: "답변 작성 중", due_in: 2 }); s.setRole("이력관리처");
  const fl = () => s.getSnapshot().flow, before = JSON.stringify(fl()), L0 = s.getSnapshot().hitl.log.length;
  assert.match(s.reclassCheck("T1", "", null), /까닭/); assert.match(s.reclassCheck("T1", "소관 아님", "이력관리처"), /다른 처리 부서/);
  assert.strictEqual(s.reclassCheck("T1", "소관 아님", "품질평가처"), null); assert.strictEqual(JSON.stringify(fl()), before, "check는 흐름을 안 바꿈");
  assert(!s.reclass("T1", "", null).ok); assert.strictEqual(s.getSnapshot().hitl.log.length, L0, "막힌 호출은 기록 없음");
  const r = s.reclass("T1", " 업무분장이 달라요 ", "품질평가처"); assert(r.ok, r.error);
  assert.deepStrictEqual([fl().items.T1.status, fl().items.T1.dept, fl().items.T1.reclass[0].suggest], ["재분류 요청", null, "품질평가처"]);
  const L = s.getSnapshot().hitl.log; assert.strictEqual(L.length, L0 + 1); assert.deepStrictEqual([L.at(-1).cid, L.at(-1).card, L.at(-1).value, L.at(-1).reason, L.at(-1).role], ["T1", "확정", "재분류 신청", "업무분장이 달라요", "이력관리처"]);
  assert.strictEqual(fl().notes.at(-1).kind, "재분류 신청");
  assert(!s.reclass("T1", "또", null).ok, "돌아온 민원은 부서가 다시 못 신청");
  s.setRole("고객소통처"); assert.match(s.reclassCheck("T1", "x", null), /배정된 부서만/);
  const a = s.assign("T1", "품질평가처", 2); assert(a.ok, a.error); assert(F.G.IN_DEPT.includes(fl().items.T1.status)); assert.strictEqual(fl().items.T1.dept, "품질평가처");
});

t("기한 연장 extendCheck(12-05 조각 6): 사본에 규칙을 돌려 까닭만 돌려주고 흐름은 그대로, extend는 같은 규칙으로 받음·통지 문구", () => {
  const s = open(new Mem()); s.devPatchFlow("T1", { dept: "이력관리처", status: "답변 작성 중", due_in: 2 }); s.setRole("이력관리처");
  const before = JSON.stringify(s.getSnapshot().flow);
  assert.match(s.extendCheck("T1", 3, null, "자료 확인"), /네 가지/);
  assert.match(s.extendCheck("T1", 3, 0, "업무과중"), /제21조②/);
  assert.match(s.extendCheck("T1", 8, 1, "농장 현장 확인"), /7일 이내/);
  assert.strictEqual(s.extendCheck("T1", 3, 1, "농장 현장 확인"), null);
  assert.strictEqual(JSON.stringify(s.getSnapshot().flow), before, "점검은 흐름을 바꾸지 않음");
  const e = s.extend("T1", 3, 1, "농장 현장 확인", false); assert(e.ok, e.error); assert.match(e.notice, /처리완료 예정일/);
  assert.deepStrictEqual([s.getSnapshot().flow.items.T1.ext.length, s.getSnapshot().flow.items.T1.due_in], [1, 5]);
  assert.match(s.extendCheck("T1", 5, 1, "추가 검토", false), /민원인 동의/);
  s.setRole("고객소통처"); assert.match(s.extendCheck("T1", 3, 1, "농장 현장 확인"), /배정된 부서만/);
});

t("점검 창구 testView: 읽기만", () => {
  const s = open(new Mem()), v = s.testView();
  assert.strictEqual(v.text("T1"), D[0].draft); assert.strictEqual(v.state, s.getSnapshot()); assert(Object.isFrozen(v));
  assert.throws(() => { "use strict"; v.state.hitl.log.push(1); });
  const p = v.payload(); p.records.push("x"); assert.strictEqual(s.payload().records.length, 0, "내려받기는 사본");
});

ta("확정 전 남은 표시(12-05 조각 8): 남은 것이 있으면 확인창 목록, '남은 채 확정'은 기록에 남은 항목, 없으면 옛 동작 그대로, 막는 세기 그대로", async () => {
  const mem = new Mem(), s = open(mem), fl = () => s.getSnapshot().flow;
  const doJudge = (cid) => { s.openCase(cid); s.openCard(cid, 1); s.countQuestions(cid, 1); s.decideQuestion(cid, "없음", ""); s.decideJurisdiction(cid, "맞음", ""); pickAll(s, cid, 1); s.decide(cid, 1, "맞음", ""); };
  for (const cid of ["T1", "T2"]) { s.setRole("고객소통처"); s.devPatchFlow(cid, { dept: "이력관리처", status: "답변 작성 중", due_in: 2 }); s.setRole("이력관리처"); doJudge(cid); assert(s.submit(cid).ok, cid); }
  s.setRole("고객소통처");
  const v = s.confirmView("T1"); assert(v.left.length > 0 && v.left.some((x) => /연락처 칸/.test(x)), "연락처 칸이 남은 표시로 셈: " + v.left);
  assert.deepStrictEqual(v.left, [...new Set([...s.findings("T1").filter((y) => y.must).map((y) => y.label), ...sendableText(fl().items.T1.sub.text, s.getSnapshot().contact).left])], "복사와 같은 셈");
  const n0 = s.getSnapshot().hitl.log.length, c0 = s.confirm("T1");
  assert(!c0.ok && JSON.stringify(c0.confirm) === JSON.stringify(v.left), "확인창 목록"); assert.strictEqual(fl().items.T1.status, "제출됨", "확인창 전에는 확정하지 않음"); assert.strictEqual(s.getSnapshot().hitl.log.length, n0, "기록도 안 남김");
  const c1 = s.confirm("T1", { force: true }); assert(c1.ok && c1.decision === "남은 채 확정" && JSON.stringify(c1.left) === JSON.stringify(v.left));
  const last = s.getSnapshot().hitl.log.at(-1); assert(last.card === "확정" && last.value === "확정" && last.reason === `남은 채 확정: ${v.left.join(", ")}`, "기록에 남은 항목: " + JSON.stringify(last));
  assert.strictEqual(fl().items.T1.status, "승인됨");
  // 남은 것이 없으면 확인창 없이 확정(옛 동작), 기록 까닭은 빈 칸
  ["dept", "name", "tel", "mail"].forEach((k) => s.setContact(k, "이력관리처 점검 044-000-0000 a@b.kr")); s.setContact("tel", "044-000-0000"); s.setContact("mail", "a@b.kr");
  const v2 = s.confirmView("T2"); assert.deepStrictEqual(v2.left, [], "연락처를 채우면 남은 표시 없음: " + v2.left);
  const c2 = s.confirm("T2"); assert(c2.ok && c2.decision === "확정"); assert.strictEqual(s.getSnapshot().hitl.log.at(-1).reason, "");
  // 부서·제출 전에는 셈 없음, 역할이 달라도 막는 세기는 그대로(FLOW.confirm)
  assert.strictEqual(s.confirmView("T3"), null); assert.match(s.confirm("T3").error, /제출된 답변이 없음/); s.setRole("이력관리처"); assert.match(s.confirm("T3").error, /고객소통처만/);
});

(async () => {
  for (const [name, f] of T) { try { await f(); } catch (e) { console.error("실패:", name); throw e; } }
  console.log(`store_core ${T.length}/${T.length} ok`);
})().catch((e) => { console.error(e); process.exit(1); });
