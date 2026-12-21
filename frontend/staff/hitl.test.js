// 12-04 plan_1204 H1~H17 규칙 시험. 실행: /opt/conda/bin/node site/staff/hitl.test.js
const assert = require("assert");
const H = require("./hitl_core.js");
const fs = require("fs");
// 12-06: 실제 민원 세 건을 시험 재료로 쓰므로 12-04 판에서 떼어 고정한 것을 먼저 읽는다(verify/audit/freeze_hitl_rows_1206.js, git 밖). 없으면 지금 화면 자료
const FIX = __dirname + "/../../results/fixtures/hitl_rows_1204.json";
const js = fs.existsSync(FIX) ? null : fs.readFileSync(__dirname + "/data.js", "utf8");
const D = js ? JSON.parse(js.slice("window.STAFF = ".length, js.indexOf(";\nwindow.STAFF_ARTS"))) : JSON.parse(fs.readFileSync(FIX, "utf8"));
const byId = Object.fromEntries(D.map((r) => [r.id, r]));
let n = 0; const t = (name, f) => { f(); n++; };

t("H1 물음 지도: 요지 인용이 걸린 문장에 번호, 안 걸린 문장 따로, 답변 방식 줄", () => {
  const items = [{ quotes: [{ role: "근거", text: "B입니까", spans: [{ f: "body", a: 9, b: 13 }] }, { role: "답변 방식", text: "각각 알려 주세요", spans: [] }] }];
  const m = H.qmap("안녕하세요. 그런데 B입니까? 그리고 C도 궁금한데 알려 주시겠어요?", items);
  assert.deepStrictEqual(m.sents.map((s) => s.ys), [[], [1], []]);
  assert.strictEqual(m.unlinked.length, 1, "인사는 빼고 C 문장만 안 걸림");
  assert.strictEqual(m.howto[0].text, "각각 알려 주세요");
  const r = byId.C190, q = H.qmap(r.body, r.items);
  assert(q.sents.some((s) => s.ys.length), "실제 민원에서 걸린 문장 있음");
});

t("문장 나누기: 마침표 뒤 [참고 n]·(조문) 표시 다음에서 끊음", () => {
  assert.deepStrictEqual(H.sents("가는 됩니다.[참고 2] 따라서 나는 아닙니다.(「법」 제6조) 다만 다는 예외입니다."), ["가는 됩니다.[참고 2]", "따라서 나는 아닙니다.(「법」 제6조)", "다만 다는 예외입니다."]);
});

t("H2 주장: 책임 주장·결론 가르기", () => {
  assert(H.isResp("부산물은 이력번호 게시 대상에 포함되지 않습니다."));
  assert(H.isConcl("부산물은 이력번호 게시 대상에 포함되지 않습니다."));
  assert(!H.isResp("궁금하신 사항은 연락 주시기 바랍니다."), "안내 문장은 책임 주장 아님");
  assert(H.isResp("궁금하신 사항은 6개월 안에 연락 주시기 바랍니다."), "숫자가 있으면 책임 주장");
});

t("H2 요지 칸 글과 주장 목록(실제 C190)", () => {
  const r = byId.C190, c = H.claims(r, r.draft, 1);
  assert(c.length >= 2, "요지 1 주장 여러 개");
  assert(c.every((x) => ["ok", "none", "red", "na"].includes(x.v)));
  assert(c.some((x) => x.pick), "고를 주장이 있음");
  assert(c.filter((x) => x.v === "ok" && !x.concl && !x.src.some((z) => z.status === "보류")).every((x) => !x.pick), "받침 있는 비결론 주장은 고르지 않음");
  const p = H.passages(r, 1);
  assert(p.some((x) => x.kind === "조문"), "조문 구절이 고르기 후보에 있음");
  assert(new Set(p.map((x) => x.id)).size === p.length, "후보 id 겹치지 않음");
});

t("J2 과거 답 첫 줄·판정기 위험 순서", () => {
  const r = byId.C179, p = H.pastOf(r, 1);
  assert(p.length && p.every((u) => typeof u.a1 === "string") && p.some((u) => u.a1.length > 8), "과거 답 첫 줄");
  const fake = { refs: {}, fill_risk: { 2: [{ s: "가는 대상이 아닙니다." }] }, items: [{}, {}] }, txt = "□ (질의)\n- (답변) 나는 대상입니다.\n□ (질의)\n- (답변) 가는 대상이 아닙니다.";
  assert(H.riskOf(fake, txt, 2) > H.riskOf(fake, txt, 1), "반대 판정 요지가 먼저");
});

t("H2 요지 결정 규칙", () => {
  const c = [{ id: "a", pick: true, resp: true, v: "red", src: [] }, { id: "b", pick: false, resp: true, src: [{ kind: "past" }] }];
  const past = [{ uid: "C1-1" }];
  assert.strictEqual(H.validate("맞음", "", c, {}, past, [], [], false), "지난 답이 이번 물음과 같은 경우인지 먼저 골라 주세요");
  assert.match(H.validate("맞음", "", c, { pastSame: "같음" }, past, [], [], false), /고르지 않은 주장이 1개/);
  assert.strictEqual(H.validate("맞음", "", c, { pastSame: "같음", picks: { a: "p1" } }, past, [], [], false), null);
  assert.match(H.validate("맞음", "", c, { pastSame: "다름", picks: { a: "p1" } }, past, [], [], false), /1개/, "다른 경우면 지난 답에서 온 주장도 골라야 함");
  assert.match(H.validate("틀림", "", c, {}, past, [], [], false), /까닭/);
  assert.strictEqual(H.validate("틀림", "조문이 다름", c, {}, past, [], [], false), null);
  assert.match(H.validate("고침", "", c, { pastSame: "같음", picks: { a: "del" } }, past, [], [], false), /고친 뒤/);
  assert.strictEqual(H.validate("고침", "", c, { pastSame: "같음", picks: { a: "del" } }, past, [], [], true), null);
  const prov = [{ id: "p" }];
  assert.match(H.validate("맞음", "", [], {}, [], prov, [], false), /단서/);
  assert(H.settles("맞음") && H.settles("고침") && !H.settles("틀림") && !H.settles("모름"));
});

t("H3 고칠 안: 법령 이름 불명 → 정식 이름(실제 C179), 판단 재료에 같은 조가 없으면 안을 짓지 않음(C117), 같은 문장 두 번", () => {
  const r = byId.C179, f = H.fixes(r, r.draft), lw = f.find((x) => x.kind === "법령 이름");
  assert(lw && lw.to === "「가축 및 축산물 이력관리에 관한 법률 시행령」" && !lw.ignorable);
  const after = H.applyFix(r.draft, lw);
  assert(after && after !== r.draft && !after.includes(lw.s) && after.includes("「가축 및 축산물 이력관리에 관한 법률 시행령」"));
  const k = H.fixes(byId.C117, byId.C117.draft).find((x) => x.kind === "법령 이름");
  assert(k && k.to === "" && H.applyFix(byId.C117.draft, k) === null && /정식 이름/.test(k.say));
  const A = "같은 내용이 반복되는 문장이 여기에 있습니다.", dup = A + " " + A;
  const fd = H.fixes({}, dup).find((x) => x.kind === "같은 문장 두 번");
  assert(fd && H.applyFix(dup, fd) === A + " ");
});

t("H5 거절: 넓게 알아보고 고정 구제절차 문구 일치", () => {
  const r = { group: "", items: [{}] }, txt = "□ (질의)\n- (답변) 요청하신 내용은 반영하기 어렵습니다.";
  const a = H.refusals(r, txt); assert.strictEqual(a.length, 1); assert(!a[0].hasRemedy);
  assert(H.refusals(r, txt + "\n" + H.REMEDY)[0].hasRemedy);
  assert.strictEqual(H.refusals({ group: "업무 외", items: [{}] }, txt).length, 0);
  const o = H.outReason({ group: "업무 외" }, "이 민원은 우리 원 소관이 아니어서 농림축산검역본부(☎ 054-912-0000)로 안내드립니다.");
  assert(o.reason && o.where);
});

t("H8 처리기간과 연장 사유", () => {
  assert.strictEqual(H.dueOf("2025-06-16", 7), "2025-06-24", "월요일 접수 7일(첫날 산입, 토·일 제외) = 다음 주 화요일(파이프라인 처리기한과 같음)");
  assert.strictEqual(byId.C190.due, H.dueOf(byId.C190.received, 7));
  assert.strictEqual(H.dueOf("2025-06-16", 14), "2025-07-03");
  assert.match(H.extCheck(9, "x"), /네 가지/);
  assert.match(H.extCheck(0, "업무과중으로 늦어짐"), /제21조②/);
  assert.match(H.extCheck(3, "담당자 부재"), /제21조②/);
  assert.strictEqual(H.extCheck(1, "현장 확인 필요(농장 방문)"), null);
  assert.match(H.extNotice(1, "농장 방문", "2025-07-01"), /처리완료 예정일은 2025-07-01/);
});

t("H10~H13 기록·예외·환류·무작위", () => {
  assert.throws(() => H.record({ role: "이력관리처", cid: "C1", card: "요지" }), /value/);
  const recs = [H.record({ role: "이력관리처", cid: "C1", y: 1, card: "요지", value: "맞음" }), H.record({ role: "이력관리처", cid: "C1", y: 2, card: "요지", value: "모름", reason: "부서 확인" }),
    H.record({ role: "이력관리처", cid: "C1", card: "고칠 안", value: "무시", reason: "원문 확인", target: "x" })];
  const e = H.exceptions(recs, "C1", "고객소통처");
  assert.deepStrictEqual(e.items.map((x) => x.value).sort(), ["모름", "무시"]); assert(e.independent);
  assert(!H.exceptions(recs.map((x) => ({ ...x, role: "고객소통처" })), "C1", "고객소통처").independent, "같은 역할이 쓰고 확정하면 독립 확인 없음");
  const fb = H.feedback([{ card: "요지", value: "틀림", pastUids: ["C110-1"] }, { card: "요지", value: "맞음", pastUids: ["C2-1"] }]);
  assert.deepStrictEqual(fb, ["C110-1"]);
  assert.strictEqual(H.pickRandom(["C3", "C1", "C2"], "2026-12-04"), H.pickRandom(["C1", "C2", "C3"], "2026-12-04"), "같은 날 같은 건");
});

t("H14 연습: 조 번호 하나를 바꾸고 어느 요지인지 알려 줌", () => {
  const r = byId.C190, p = H.plant(r.draft, "s1");
  assert(p && p.text !== r.draft && p.y >= 1 && p.from !== p.to);
  assert.strictEqual(H.plant(r.draft, "s1").to, p.to, "씨앗이 같으면 같은 오류");
});

t("H16·H17 판 모르는 인용·단서 자른 인용", () => {
  const r = { mat: { 1: { arts: [{ law: "어떤 고시", no: "4", hang: null, out: true, why_bad: "자료 밖" }, { law: "가 법", no: "3", hang: "1", clause: "① 누구는 신고하여야 한다. 다만, 소규모는 그러하지 아니하다.", out: false }] } } };
  assert.strictEqual(H.unknownEd(r, 1).length, 1);
  const txt = "□ (질의)\n- (답변) 「가 법」 제3조제1항에 따라 신고하여야 합니다.";
  assert.strictEqual(H.provisoCuts(r, txt, 1).length, 1);
  assert.strictEqual(H.provisoCuts(r, txt.replace("합니다.", "합니다. 다만 소규모는 예외입니다."), 1).length, 0);
});

t("빈칸 가이드: 문장 속·홀로 가르기, 입력 다 차야 글, 빈 칸 안 남김, 미룸은 빈칸 안 풂", () => {
  const txt = "□ (민원 요지1) 물음\n□ (답변 1) 이 경우 거래명세서 기재는 [담당자 기입: 기재 의무 여부]입니다.\n[담당자 기입: 수입 부산물의 기재 의무 여부]";
  const B = H.blanksOf(txt);
  assert.strictEqual(B.length, 2); assert(B[0].inSentence && !B[1].inSentence, "문장 속 / 홀로");
  assert(B.every((b) => b.y === 1 && b.id));
  const art = { src: "「가 법」 제3조" };
  assert.match(H.compose("판단", { val: "의무 있음" }, false).err, /조문/, "조문 먼저");
  assert.match(H.compose("판단", { art }, false).err, /값/, "기본값 없음");
  assert.match(H.compose("판단", { art, val: "의무 있음", who: "판매업자는" }, false).err, /무엇을/, "빈 칸 남기지 않음");
  assert.strictEqual(H.compose("판단", { art, val: "의무 있음", who: "판매업자는", what: "거래명세서에 이력번호를 기재" }, false).text, "판매업자는 「가 법」 제3조에 따라 거래명세서에 이력번호를 기재하여야 합니다.");
  assert.strictEqual(H.compose("판단", { art, val: "의무 없음·대상 아님", who: "판매업자는", what: "부산물의 이력번호를 표시" }, false).text, "판매업자는 「가 법」 제3조에 따라 부산물의 이력번호를 표시하지 않아도 됩니다.");
  assert.strictEqual(H.compose("판단", { art, val: "해당함", who: "뼈는", what: "부산물" }, false).text, "뼈는 「가 법」 제3조에 따른 부산물에 해당합니다.");
  assert.strictEqual(H.compose("판단", { art, val: "의무 있음" }, true).text, "의무 대상(「가 법」 제3조)", "문장 속은 값만");
  assert.match(H.compose("기관", { agency: "식품의약품안전처" }, false).err, /근거/, "기관 안내는 근거 필수");
  assert.match(H.compose("기관 안 사실", { fact: "전달함" }, false).err, /확인한 곳/);
  assert(H.compose("정할 수 없음", {}, false).err, "정할 수 없음은 글을 만들지 않음 = 빈칸이 풀리지 않음");
  const t1 = H.fillBlank(txt, B[0], "의무 대상(「가 법」 제3조)");
  assert(t1.includes("기재는 의무 대상(「가 법」 제3조)입니다.") && H.blanksOf(t1).length === 1, "그 빈칸 하나만 바뀜");
  assert.strictEqual(H.fillBlank(txt.replace("기재 의무 여부", "다른 것"), B[0], "x"), null, "글이 바뀌었으면 넣지 않음");
  const t2 = H.fillBlank(txt, B[1], ""); assert(!t2.includes("수입 부산물"), "필요 없음 = 빈칸 지움");
});

t("빈칸 가이드: 누를 때만 나누기, 꼬리 '근거 법령'은 앞에 붙임", () => {
  assert.deepStrictEqual(H.splitParts("거래명세서 표시 의무 여부와 근거 법령"), ["거래명세서 표시 의무 여부와 근거 법령"]);
  assert.deepStrictEqual(H.splitParts("구축 시스템 해당 여부, 매대 표시·안내 방법, 현행 고시 조문 개정 여부"), ["구축 시스템 해당 여부", "매대 표시·안내 방법", "현행 고시 조문 개정 여부"]);
  const txt = "□ (민원 요지1) 물음\n[담당자 기입: 가 여부, 나 방법]", b = H.blanksOf(txt)[0], t2 = H.splitBlank(txt, b);
  assert.strictEqual(H.blanksOf(t2).length, 2); assert.strictEqual(H.splitBlank("□ (민원 요지1) 물음\n[담당자 기입: 가 여부]", H.blanksOf("□ (민원 요지1) 물음\n[담당자 기입: 가 여부]")[0]), null);
});

t("빈칸 가이드: 볼 조문(지난 답 없음)·기관 후보·요지 결정 연결", () => {
  const r = byId.C179, B = H.blanksOf(r.draft || ""), ba = B.length ? H.blankArts(r, B[0].y) : [];
  assert(ba.every((a) => !/^C\d{3}-/.test(a.src)), "볼 곳에 지난 답 없음");
  assert(new Set(ba.map((a) => a.id)).size === ba.length);
  const ag = H.agenciesFor({ items: [{ summary: "원산지" }], mat: {} }, { y: 1, what: "농관원 소관 여부", before: "", after: "" });
  assert.strictEqual(ag.named[0], "국립농산물품질관리원"); assert.strictEqual(ag.named.length + ag.rest.length, H.AGENCIES.length);
  assert(H.isConcl("이 사항은 식품의약품안전처 소관이므로 문의하시기 바랍니다.") && H.isResp("이 사항은 식품의약품안전처 소관이므로 문의하시기 바랍니다."), "소관 문장 = 결론");
  const c = [{ id: "a", concl: true, pick: true, resp: true, src: [] }];
  assert.match(H.validate("맞음", "", c, { picks: { a: "p" } }, [], [], [], false, { blanks: 1 }), /빈칸/, "빈칸 남은 요지는 결정 막힘");
  assert.match(H.validate("맞음", "", c, { picks: { a: "p" } }, [], [], [], false, { P: [{ id: "p", kind: "과거 답" }] }), /지난 답/, "결론 받침으로 지난 답 안 됨");
  assert.strictEqual(H.validate("맞음", "", c, { picks: { a: "p" } }, [], [], [], false, { P: [{ id: "p", kind: "조문 후보" }] }), null);
});

t("전체(241건): 규칙이 어느 민원에서도 멈추지 않음, 수 세기", () => {
  let cl = 0, pick = 0, na = 0, fx = 0, rf = 0, yo = 0;
  D.forEach((r) => { (r.items || []).forEach((_, i) => { const c = H.claims(r, r.draft || "", i + 1); yo++; cl += c.length; pick += c.filter((x) => x.pick).length; na += c.filter((x) => x.v === "na").length; H.passages(r, i + 1); H.provisoCuts(r, r.draft || "", i + 1); });
    fx += H.fixes(r, r.draft || "").length; rf += H.refusals(r, r.draft || "").length; H.qmap(r.body || "", r.items || []); });
  console.log(`  요지 ${yo} · 주장 ${cl} · 고를 주장 ${pick}(요지당 ${(pick / yo).toFixed(2)}) · 판정기 안 본 주장 ${na} · 고칠 안 ${fx} · 거절 후보 ${rf}`);
});

t("H19 받침 고를 주장(12-11 판 하나): 반대일 수 있는 책임 주장·보류 지난 답만, 다른 경우면 지난 답에서 온 책임 주장도", () => {
  const x = (id, more) => ({ id, s: "표시하여야 합니다.", resp: true, concl: true, pick: true, v: "na", src: [], nums: [], ...more });
  const c = [x("a"), x("b", { v: "red" }), x("c", { src: [{ kind: "past", status: "보류" }] }), x("d", { resp: false, pick: false }), x("e", { src: [{ kind: "past" }] })];
  assert.deepStrictEqual(H.needPick(c, {}).map((z) => z.id), ["b", "c"]);
  assert.deepStrictEqual(H.needPick(c, { pastSame: "다름" }).map((z) => z.id), ["b", "c", "e"]);
  const P = [{ id: "p", kind: "조문", src: "「축산법」 제1조", text: "표시하여야 한다." }];
  assert.strictEqual(H.validate("맞음", "", c, { picks: { b: "p", c: "p" } }, [], [], [], false, { P }), null);
  assert(/고르지 않은/.test(H.validate("맞음", "", c, {}, [], [], [], false, { P }) || ""), "반대일 수 있는 주장은 받침 필요");
});
console.log(`hitl 시험 ${n}개 통과`);
