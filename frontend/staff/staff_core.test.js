// 12-05 plan_1205 조각 1: staff_core.js(할 일·기록 규칙) 시험. 실행: /opt/conda/bin/node site/staff/staff_core.test.js
// 241건 처음 초안 할 일이 떼기 전과 같은지는 verify/audit/golden_todo_1205.py가 본다. 여기는 인자(확인 표시·연락처·사람 확인 상태)에 따라 달라지는 것과 기록 칸. 문장은 이 시험을 위해 지은 것.
const assert = require("assert");
const S = require("./send.js");
const C = require("./staff_core.js");
S.setSendRules({ internal: "담당자용입니다" });
let n = 0; const t = (name, f) => { f(); n++; };
const draft = "1. 민원 요지\n□ (민원 요지1) 보관 기간\n(답변1) 보관 기간은 6개월입니다.[참고 1] [확인 필요: 예외]\n4. 문의\n[담당 부서] [담당자]([전화], [이메일 주소])";
const r = { id: "T1", draft, items: [{ summary: "보관 기간" }], body: "보관 기간이 궁금합니다." };
const none = { dept: "", name: "", tel: "", mail: "" }, full = { dept: "이력관리부", name: "홍길동", tel: "044-000-0000", mail: "a@b.kr" };
const labels = (f) => f.map((x) => x.label);

t("parse: 틀·물음·답 줄, 요지 번호, [참고 n] 번호", () => {
  const L = C.parse(draft);
  assert.deepStrictEqual(L.map((x) => [x.kind, x.y]), [["frame", 0], ["q", 1], ["a", 1], ["frame", 0], ["a", 1]]);
  assert.deepStrictEqual(L[2].refs, [1]);
  assert.deepStrictEqual(C.parse("(답변1) 가[참고 2, 참고 4] 나[자료 2]")[0].refs, [2, 4]);
});

t("findings: 연락처 칸이 비면 '내 연락처 넣기', 다 넣으면 없음", () => {
  assert(C.findings(draft, r, { seen: {}, contact: none }).some((x) => x.contact));
  assert(!C.findings(draft, r, { seen: {}, contact: full }).some((x) => x.contact));
  assert(!C.findings("문의 바랍니다.", { ...r, draft: "문의 바랍니다." }, { seen: {}, contact: none }).some((x) => x.contact), "반례: 칸이 없으면 묻지 않음");
});

t("findings(사람 확인 없음): 숫자 든 요지는 근거 확인 — 확인 표시가 그 칸 글에 묶임", () => {
  const f0 = C.findings(draft, r, { seen: {}, contact: full }), c0 = f0.find((x) => x.key === "cmp1");
  assert(c0 && c0.must && c0.duty && !c0.ok);
  const c1 = C.findings(draft, r, { seen: { cmp1: c0.sig }, contact: full }).find((x) => x.key === "cmp1");
  assert(!c1.must && c1.ok, "같은 칸 글이면 확인됨");
  const edited = draft.replace("6개월", "1년"), c2 = C.findings(edited, r, { seen: { cmp1: c0.sig }, contact: full }).find((x) => x.key === "cmp1");
  assert(c2.must && !c2.ok, "확인 뒤 칸을 고치면 다시 확인");
});

t("findings: 빈칸을 지우면 '지운 빈칸 확인', 눌러 두면 막지 않음", () => {
  const text = draft.replace(" [확인 필요: 예외]", "");
  const d0 = C.findings(text, r, { seen: {}, contact: full }).find((x) => x.key === "del1");
  assert(d0 && d0.must && d0.confirm);
  assert(!C.findings(text, r, { seen: { del1: true }, contact: full }).find((x) => x.key === "del1").must);
  assert(labels(C.findings(draft, r, { seen: {}, contact: full })).includes("요지 1 검토 필요"), "남은 빈칸은 빈칸 할 일");
});

t("findings(사람 확인 상태 있음): HITL 할 일이 근거 확인을 맡고, 갈 곳은 자료(goto)", () => {
  const S0 = C.hitlBlank(), f = C.findings(draft, r, { seen: {}, contact: full, hitl: S0 });
  assert(!f.some((x) => x.key === "cmp1"), "요지 근거 확인 단추는 사람 확인이 맡음");
  assert.deepStrictEqual(f.find((x) => x.key === "hitl-q").goto, { to: "body", sel: "#hitl-q" });
  assert.deepStrictEqual(f.find((x) => x.key === "hitl-y1").goto, { to: "ev", y: 1 });
  assert(f.every((x) => typeof x.go === "undefined"), "함수는 화면이 붙임");
  S0.so.T1 = { value: "우리 일" };
  assert(!C.findings(draft, r, { seen: {}, contact: full, hitl: S0 }).some((x) => x.key === "hitl-so"), "소관을 정하면 빠짐");
});

t("판단 기록 칸: cid, y, card, value, reason, role, at, secs, stamp, target, shown, sig, pastUids", () => {
  const x = C.record({ role: "이력관리처", cid: "T1", stamp: C.stampOf(r) }, { card: "요지", y: 1, value: "맞음", reason: "조문과 같음", secs: 12, shown: { claims: [] }, sig: C.slotSig(draft, 1), pastUids: ["C002-F1"] });
  for (const k of ["cid", "y", "card", "value", "reason", "role", "at", "secs", "stamp", "target", "shown", "sig", "pastUids"]) assert(k in x, "칸 빠짐: " + k);
  assert.strictEqual(x.cid, "T1"); assert.strictEqual(x.stamp, C.stampOf(r)); assert.deepStrictEqual(x.pastUids, ["C002-F1"]); assert.strictEqual(x.target, "");
  assert(!("pastUids" in C.record({ role: "a", cid: "T1" }, { card: "확정", value: "확정" })), "지난 답이 없으면 칸 없음");
  assert.throws(() => C.record({ role: "a", cid: "T1" }, { card: "요지" }), /value/);
});

t("복사 기록(log 레코드): trail·칸 단위 그대로/고침·판 도장 뺌", () => {
  const final = S.sendableText(draft, none).text;  // 연락처를 채우면 맨 끝 칸(같은 요지 번호)이 바뀌어 고침이 됨
  const rec = C.logRecord("그대로 씀", final, "", r, { seen: { cmp1: "x", _v: "v" }, contact: full, text: draft, reasons: [], refv: { 1: "맞음", _v: "v" }, meta: { run: "RUN", started: "S" } });
  for (const k of ["cid", "run", "decision", "final", "note", "draft", "who", "ver", "edited", "left", "duty", "cites", "reasons", "refs", "seen", "secs", "slots"]) assert(k in rec, "칸 빠짐: " + k);
  assert.deepStrictEqual(rec.slots, { 1: "그대로" }, "[참고 n]만 지운 글은 그대로");
  assert.deepStrictEqual(rec.seen, { cmp1: "x" }); assert.deepStrictEqual(rec.refs, { 1: "맞음" });
  assert.deepStrictEqual(rec.ver, { run: "RUN", draft: C.stampOf(r), built: "S" });
  assert.strictEqual(C.logRecord("고쳐 씀", final.replace("6개월", "1년"), "", r, { contact: full, text: draft, meta: {} }).slots[1], "고침");
});

t("dump·cases: 그 민원 기록만, 흐름 없으면 복사 기록 원문을 최종 판으로", () => {
  const S0 = C.hitlBlank(); S0.log.push(C.record({ role: "a", cid: "T1" }, { card: "확정", value: "확정" }), C.record({ role: "a", cid: "T9" }, { card: "확정", value: "확정" }));
  const d = C.dump(S0, "T1", "고쳐 씀", { raw: "글", role: "a" });
  assert.strictEqual(d.overall, "고쳐 보냄"); assert.strictEqual(d.records.length, 1);
  const cs = C.cases(S0, [{ ...r, refs: { 1: [{ uid: "C002-F1", n: 1 }, { uid: "C003-F1", n: null }] } }], null, [{ cid: "T1", at: 0, hitl: { raw: "최종 글", role: "b" } }], "a");
  assert.deepStrictEqual(cs.T1.refs, { 1: ["C002-F1"] }, "계보는 [참고 n] 번호 있는 것만");
  assert.deepStrictEqual(cs.T1.texts.map((x) => [x.kind, x.text, x.role || null]), [["ai", draft, null], ["final", "최종 글", "b"]]);
});

t("업무 외: 답 칸 없는 요지는 '요지 n 판단'을 요구하지 않음, 답 칸 있으면 그대로(12-05 위험 6)", () => {
  const S0 = C.hitlBlank(), lab = (x) => x.map((f) => f.label);
  const out = { id: "TOUT", group: "업무 외", items: [{ summary: "가" }, { summary: "나" }], title: "", body: "" };
  const guide = "1. 안녕하십니까?\n2. 귀하께서 보내주신 민원은 우리 원 업무에 해당하지 않아 답변드릴 수 없습니다. 농림축산식품부(☎ 044)로 문의하세요.";
  const f1 = lab(C.hitlFindings(out, guide, S0));
  assert.ok(!f1.some((l) => /^요지 \d+ 판단$/.test(l)), f1.join(","));
  assert.ok(f1.includes("소관 확인") && f1.includes("빠진 물음 확인"), "업무 외도 소관·빠진 물음 판단은 남음");
  const withSlot = "□ (민원 요지1) 가\n□ (답변1) 답 문장입니다.";
  assert.ok(lab(C.hitlFindings(out, withSlot, S0)).includes("요지 1 판단"), "업무 외라도 답 칸이 있으면 판단");
  assert.ok(lab(C.hitlFindings({ ...out, group: "답변" }, guide, S0)).includes("요지 1 판단"), "업무 외가 아니면 그대로");
});

console.log(`staff_core ${n}/${n} ok`);
