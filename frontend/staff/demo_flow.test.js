// 12-02 plan T5: 시연판 흐름 규칙 시험. 실행: /opt/conda/bin/node site/staff/demo_flow.test.js
const assert = require("assert");
const F = require("./demo_flow_core.js");
const fs = require("fs");
const js = fs.readFileSync(__dirname + "/data.js", "utf8");
const D = JSON.parse(js.slice("window.STAFF = ".length, js.indexOf(";\nwindow.STAFF_ARTS")));
const now = 1;
// 동작 함수는 자기 일만, 상태는 setStatus로만 바꿈 → 시험도 동작 뒤에 상태를 바꿈(화면 버튼 함수와 같은 차례)
const mv = (S, cid, role, to) => assert.strictEqual(F.setStatus(S, cid, role, null, null, to, now), null, "상태 → " + to);
// 같은 입력이면 같은 씨앗(다시 만들어도 같음)
const S = F.seed(D, now), S2 = F.seed(D, now);
assert.deepStrictEqual(S, S2, "씨앗이 결정적");
// 241건 모두 상태가 있고 다섯 단계가 각각 1건 이상
assert.strictEqual(Object.keys(S.items).length, D.length);
const c = F.counts(S, D, F.DESK);
F.ORDER.forEach((st) => assert(c.status[st] >= 1, "단계 비어 있음: " + st));
assert.strictEqual(Object.values(c.status).reduce((a, b) => a + b, 0), D.length, "단계 합 = 전체");
assert.strictEqual(Object.values(c.biz).reduce((a, b) => a + b, 0), D.length, "사업 합 = 전체");
// 부서 역할은 자기 부서 민원만
const dept = "이력관리처", vis = F.visible(S, D, dept);
assert(vis.length > 0 && vis.every((r) => S.items[r.id].dept === dept), "부서 목록에 다른 부서 민원 없음");
// 흐름 끝까지: 배정 → (책임 문장 남음 막힘) → 제출 → 보완 요청 → 재제출 → 확정
const id = D.find((r) => F.G.AT_DESK.includes(S.items[r.id].status)).id;
assert.strictEqual(F.assign(S, id, dept, dept, 1, now), "배정은 고객소통처만");
assert.strictEqual(F.assign(S, id, F.DESK, dept, 1, now), null); mv(S, id, F.DESK, F.ST.DEPT_SET);
assert(F.G.IN_DEPT.includes(S.items[id].status));
assert(F.inbox(S, D, dept).some((n) => n.cid === id && n.kind === "새 민원 배정"), "배정 알림");
assert(F.inbox(S, D, dept).some((n) => n.cid === id && /내부 회신기한/.test(n.kind)), "기한 임박 알림(D-1)");
assert.strictEqual(F.submit(S, id, "품질평가처", "글", 0, now), "배정된 부서만 제출");
assert.match(F.submit(S, id, dept, "글", 2, now), /책임 문장 확인 2개/);
assert.strictEqual(F.submit(S, id, dept, "부서안 1. 고친 문장입니다.", 0, now), null); mv(S, id, dept, F.ST.SUBMITTED);
assert(F.inbox(S, D, F.DESK).some((n) => n.cid === id && n.kind === "초안 제출"), "제출 알림");
assert.strictEqual(F.reject(S, id, F.DESK, " ", now), "보완할 점을 적어 주세요");
assert.strictEqual(F.reject(S, id, F.DESK, "조문 확인", now), null); mv(S, id, F.DESK, F.ST.RECHECK);
assert.strictEqual(S.items[id].status, F.ST.RECHECK);
assert.strictEqual(F.submit(S, id, dept, "부서안 2. 고친 문장입니다.", 0, now), null); mv(S, id, dept, F.ST.SUBMITTED);
assert.strictEqual(F.confirm(S, id, F.DESK, "최종 글입니다.", now), null); mv(S, id, F.DESK, F.ST.APPROVED);
assert.strictEqual(S.items[id].status, F.ST.APPROVED);
assert(S.items[id].sub.text.startsWith("부서안 2") && S.items[id].final.text === "최종 글입니다.", "부서안·최종안 따로 저장");
assert.strictEqual(F.confirm(S, id, F.DESK, "x", now), "제출된 답변이 없음");
// 기한 연장(내규 7절: 1차 = 처리부서→고객소통처 사전 공유·7일 이내, 2차 = 민원인 동의)
const e = D.find((r) => F.G.IN_DEPT.includes(S.items[r.id].status) && S.items[r.id].dept === dept).id, d0 = S.items[e].due_in;
assert.strictEqual(F.extend(S, e, F.DESK, 3, "자료 확인", false, now, 1), "기한 연장은 배정된 부서만");
assert.strictEqual(F.extend(S, e, dept, 8, "자료 확인", false, now, 1), "1차 연장은 7일 이내");
assert.strictEqual(F.extend(S, e, dept, 3, " ", false, now, 1), "구체적 연장 사유를 입력하십시오");
// 12-04 H8: 시행령 제21조① 사유 넷 중 하나, ② 단순 업무과중·담당자 부재 금지
assert.match(F.extend(S, e, dept, 3, "관계 기관 회신 대기", false, now), /네 가지/);
assert.match(F.extend(S, e, dept, 3, "업무과중으로 늦어짐", false, now, 3), /제21조②/);
assert.match(F.extend(S, e, dept, 3, "담당자 부재", false, now, 0), /제21조②/);
assert.strictEqual(F.extend(S, e, dept, 3, "관계 기관 회신 대기", false, now, 0), null);
assert.strictEqual(S.items[e].due_in, d0 + 3, "기한이 연장 일수만큼 늘어남");
assert(F.inbox(S, D, F.DESK).some((n) => n.cid === e && n.kind === "기한 연장 1차 사전 공유"), "1차는 고객소통처에 공유 알림");
assert.strictEqual(F.extend(S, e, dept, 5, "추가 검토", false, now, 1), "2차 연장은 민원인 동의가 필요합니다");
assert.strictEqual(F.extend(S, e, dept, 10, "추가 검토", true, now, 1), null);
assert(F.inbox(S, D, F.DESK).some((n) => n.cid === e && n.kind === "기한 연장 2차(민원인 동의)"), "2차 알림");
assert.strictEqual(F.extend(S, e, dept, 1, "또", true, now, 1), "연장은 두 번까지");
assert.strictEqual(S.items[e].ext.length, 2);
const done = D.find((r) => F.G.CLOSED.includes(S.items[r.id].status)).id;
assert.strictEqual(F.extend(S, done, S.items[done].dept, 1, "x", false, now, 1), "연장할 단계가 아님");
// 12-05 plan_1205 결정 6(더한 규칙): 소관이 고객소통처로 잡힌 민원(추천 '업무 외' 또는 없음)
{
  const S3 = F.seed(D, now), byId = Object.fromEntries(D.map((r) => [r.id, r]));
  const desk = D.filter((r) => F.deskKind(r)), out = desk.filter((r) => F.deskKind(r) === "out"), pick = desk.filter((r) => F.deskKind(r) === "pick");
  assert.strictEqual(desk.length, 25, "추천이 '업무 외'이거나 없는 민원 25건"); assert.strictEqual(out.length, 16, "업무 외 16건"); assert.strictEqual(pick.length, 9, "나머지 9건");
  assert(desk.every((r) => F.deptOf(r) === F.DESK), "모두 기존 deptOf에서 고객소통처");
  assert(out.every((r) => r.group === "업무 외") && pick.every((r) => r.group !== "업무 외"));
  assert.strictEqual(F.deskKind(byId.C030), null, "추천 부서가 고객소통처 자신이면 보통 흐름");
  assert(D.filter((r) => !F.deskKind(r)).every((r) => F.phase(S3, r) === S3.items[r.id].status), "나머지 216건은 보이는 상태 = 저장 상태");
  // 업무 외: 고객소통처 안내 확정(제출 없음)
  const o = out.find((r) => F.G.IN_DEPT.includes(S3.items[r.id].status));
  assert.strictEqual(F.phase(S3, o), F.GUIDE_WAIT);
  assert.strictEqual(F.guide(S3, o, "이력관리처", "안내", now), "업무 외 안내 확정은 고객소통처만");
  assert.strictEqual(F.guide(S3, o, F.DESK, " ", now), "안내 글이 비어 있어요");
  assert.strictEqual(F.guide(S3, pick[0], F.DESK, "안내", now), "업무 외 안내 민원이 아님");
  assert.strictEqual(F.guide(S3, byId[D.find((r) => !F.deskKind(r)).id], F.DESK, "안내", now), "업무 외 안내 민원이 아님");
  assert.strictEqual(F.guide(S3, o, F.DESK, "업무 외 안내 글", now), null); mv(S3, o.id, F.DESK, F.ST.APPROVED);
  assert.strictEqual(S3.items[o.id].status, F.ST.APPROVED); assert.strictEqual(F.phase(S3, o), F.ST.APPROVED);
  assert(S3.items[o.id].final.guide && S3.items[o.id].final.text === "업무 외 안내 글" && !S3.items[o.id].sub, "확정 글만, 제출 없음");
  assert.strictEqual(F.guide(S3, o, F.DESK, "또", now), "안내를 확정할 단계가 아님");
  const oNone = out.find((r) => F.G.AT_DESK.includes(S3.items[r.id].status));
  assert.strictEqual(F.guide(S3, oNone, F.DESK, "안내", now), null, "미배정 업무 외도 고객소통처가 바로 안내 확정");
  assert.strictEqual(S3.items[oNone.id].dept, F.DESK);
  // 나머지: 부서를 정하기 전에는 '부서를 정해야 함', 배정하면 보통 흐름
  const p = pick.find((r) => F.G.IN_DEPT.includes(S3.items[r.id].status));
  assert.strictEqual(S3.items[p.id].dept, F.DESK); assert.strictEqual(F.phase(S3, p), F.NEED);
  assert.strictEqual(F.route(S3, p, "이력관리처", "이력관리처", 2, now), "배정은 고객소통처만");
  assert.strictEqual(F.route(S3, p, F.DESK, F.DESK, 2, now), "고객소통처가 아닌 처리 부서를 고르세요");
  assert.strictEqual(F.route(S3, p, F.DESK, "", 2, now), "부서를 고르세요");
  assert.strictEqual(F.route(S3, o, F.DESK, "이력관리처", 2, now), "부서를 정해야 하는 민원이 아님");
  assert.strictEqual(F.route(S3, p, F.DESK, "이력관리처", 2, now), null);
  assert(F.G.IN_DEPT.includes(S3.items[p.id].status)); assert.strictEqual(S3.items[p.id].dept, "이력관리처"); assert(F.G.IN_DEPT.includes(F.phase(S3, p)));
  assert(F.inbox(S3, D, "이력관리처").some((n) => n.cid === p.id && n.kind === "새 민원 배정"), "배정 알림");
  assert(F.visible(S3, D, "이력관리처").some((r) => r.id === p.id), "배정 부서 목록에 들어감");
  assert.strictEqual(F.route(S3, p, F.DESK, "품질평가처", 2, now), "부서를 정해야 하는 민원이 아님", "한 번 배정하면 다시 route 안 됨");
  assert.strictEqual(F.submit(S3, p.id, "이력관리처", "부서안입니다.", 0, now), null, "배정 뒤 보통 흐름: 배정 부서 제출"); mv(S3, p.id, "이력관리처", F.ST.SUBMITTED);
  assert.strictEqual(F.confirm(S3, p.id, F.DESK, "최종입니다.", now), null);
  const pNone = pick.find((r) => F.G.AT_DESK.includes(S3.items[r.id].status));
  if (pNone) { assert.strictEqual(F.phase(S3, pNone), F.NEED); assert.strictEqual(F.route(S3, pNone, F.DESK, "품질평가처", 1, now), null); }
  // 기존 규칙은 그대로: 제출·연장은 배정 부서만(고객소통처가 배정 부서가 아니면 제출 못 함)
  const p2 = pick.find((r) => F.G.IN_DEPT.includes(S3.items[r.id].status) && S3.items[r.id].dept === F.DESK);
  if (p2) assert.strictEqual(F.extend(S3, p2.id, F.DESK, 3, "관계 기관 회신 대기", false, now, 0), "기한 연장은 배정된 부서만");
  console.log("demo_flow 결정 6 ok", `업무 외 ${out.length}·부서 정해야 ${pick.length}`);
}
// 12-06 T7: 재분류 신청(reclass) 갈래 — 막힘 각각 + 성공 + 다시 배정
{
  const S4 = F.seed(D, now);
  const pickNormal = (st) => D.find((r) => !F.deskKind(r) && [].concat(st).includes(S4.items[r.id].status) && S4.items[r.id].dept && S4.items[r.id].dept !== F.DESK);
  const w = pickNormal(F.G.IN_DEPT), wid = w.id, d1 = S4.items[wid].dept, d2 = ["이력관리처", "품질평가처", "유통정보처"].find((d) => d !== d1);
  assert.strictEqual(F.reclass(S4, "없는민원", d1, "까닭", null, now), "민원 없음");
  assert.strictEqual(F.reclass(S4, wid, F.DESK, "까닭", null, now), "재분류 신청은 배정된 부서만", "고객소통처는 못 함");
  assert.strictEqual(F.reclass(S4, wid, d2, "까닭", null, now), "재분류 신청은 배정된 부서만", "다른 부서는 못 함");
  assert.strictEqual(F.reclass(S4, wid, d1, "", null, now), "재분류 까닭을 적어 주세요");
  assert.strictEqual(F.reclass(S4, wid, d1, "   ", null, now), "재분류 까닭을 적어 주세요");
  assert.match(F.reclass(S4, wid, d1, "까닭", d1, now), /다른 처리 부서/, "자기 부서 제안 막음");
  assert.match(F.reclass(S4, wid, d1, "까닭", F.DESK, now), /다른 처리 부서/, "고객소통처 제안 막음");
  assert(F.G.IN_DEPT.includes(S4.items[wid].status), "막힌 호출은 상태를 안 바꿈");
  assert.strictEqual((S4.items[wid].reclass || []).length, 0);
  const nNote = S4.notes.length;
  assert.strictEqual(F.reclass(S4, wid, d1, " 소관이 아니에요 ", d2, now), null); mv(S4, wid, d1, F.ST.RECLASS);
  const it = S4.items[wid];
  assert.strictEqual(it.status, F.ST.RECLASS); assert.strictEqual(it.dept, null);
  assert.deepStrictEqual(it.reclass, [{ from: d1, why: "소관이 아니에요", suggest: d2, at: now }]);
  assert.strictEqual(it.hist.at(-1).what, "재분류 신청(" + d1 + "): 소관이 아니에요");
  assert.strictEqual(S4.notes.length, nNote + 1); assert.deepStrictEqual([S4.notes.at(-1).to, S4.notes.at(-1).cid, S4.notes.at(-1).kind], [F.DESK, wid, "재분류 신청"]);
  assert(!F.visible(S4, D, d1).some((r) => r.id === wid), "신청한 부서 목록에서 빠짐");
  assert(F.inbox(S4, D, F.DESK).some((n) => n.cid === wid && n.kind === "재분류 신청"), "고객소통처 알림");
  assert.strictEqual(F.reclass(S4, wid, d1, "또", null, now), "재분류 신청은 배정된 부서만", "이미 돌아온 민원은 다시 신청 안 됨");
  // 다시 배정: 기존 assign 규칙 그대로(고객소통처만, 부서 필요, 같은 부서로도 가능)
  assert.strictEqual(F.assign(S4, wid, d1, d2, 1, now), "배정은 고객소통처만");
  assert.strictEqual(F.assign(S4, wid, F.DESK, "", 1, now), "부서를 고르세요");
  assert.strictEqual(F.assign(S4, wid, F.DESK, d2, 1, now), null); mv(S4, wid, F.DESK, F.ST.DEPT_SET);
  assert(F.G.IN_DEPT.includes(S4.items[wid].status)); assert.strictEqual(S4.items[wid].dept, d2);
  assert(F.visible(S4, D, d2).some((r) => r.id === wid), "새 부서 목록에 보임"); assert(F.inbox(S4, D, d2).some((n) => n.cid === wid && n.kind === "새 민원 배정"));
  assert.strictEqual(S4.items[wid].reclass.length, 1, "신청 이력은 남음");
  // 같은 부서로 다시 배정해도 assign 규칙상 막지 않음(고객소통처 몫) + 또 신청하면 이력이 쌓임
  assert.strictEqual(F.reclass(S4, wid, d2, "한 번 더", null, now), null); mv(S4, wid, d2, F.ST.RECLASS); assert.strictEqual(S4.items[wid].reclass.length, 2);
  assert.strictEqual(F.assign(S4, wid, F.DESK, d2, 1, now), null, "같은 부서로 다시 배정도 assign 규칙대로 됨");
  // 보완 요청 단계에서도 신청 가능
  const bk = pickNormal(F.ST.RECHECK);
  if (bk) { const bd = S4.items[bk.id].dept; assert.strictEqual(F.reclass(S4, bk.id, bd, "소관 아님", null, now), null); mv(S4, bk.id, bd, F.ST.RECLASS); assert.strictEqual(S4.items[bk.id].status, F.ST.RECLASS); }
  // 12-07 반대 검토: 보완 요청 뒤 재분류하면 앞 부서의 제출 글·보완 메모는 신청 기록으로 옮기고 지움(새 부서에 안 보이게)
  {
    const w2 = D.find((r) => !F.deskKind(r) && F.G.IN_DEPT.includes(S4.items[r.id].status) && S4.items[r.id].dept && r.id !== wid);
    const dd = S4.items[w2.id].dept;
    assert.strictEqual(F.submit(S4, w2.id, dd, "앞 부서 답", 0, now), null); mv(S4, w2.id, dd, F.ST.SUBMITTED);
    assert.strictEqual(F.reject(S4, w2.id, F.DESK, "근거 보완", now), null); mv(S4, w2.id, F.DESK, F.ST.RECHECK);
    assert.strictEqual(F.reclass(S4, w2.id, dd, "소관 아님", null, now), null);
    const it2 = S4.items[w2.id];
    assert.strictEqual(it2.sub, undefined, "제출 글 지움"); assert.strictEqual(it2.memo, undefined, "보완 메모 지움");
    assert.deepStrictEqual([it2.reclass.at(-1).sub.text, it2.reclass.at(-1).memo], ["앞 부서 답", "근거 보완"], "신청 기록에 남음");
  }
  // 제출한 것·확정한 것·미배정은 안 됨
  const sb = pickNormal(F.ST.SUBMITTED), dn = pickNormal(F.G.CLOSED);
  assert.strictEqual(F.reclass(S4, sb.id, S4.items[sb.id].dept, "소관 아님", null, now), "재분류를 신청할 단계가 아님");
  assert.strictEqual(F.reclass(S4, dn.id, S4.items[dn.id].dept, "소관 아님", null, now), "재분류를 신청할 단계가 아님");
  const none = D.find((r) => !F.deskKind(r) && F.G.AT_DESK.includes(S4.items[r.id].status) && S4.items[r.id].dept == null);
  assert.strictEqual(F.reclass(S4, none.id, d2, "소관 아님", null, now), "재분류 신청은 배정된 부서만");
  // '부서를 정해야 함' 갈래는 route로 다시 배정
  const pk = D.find((r) => F.deskKind(r) === "pick" && F.G.AT_DESK.includes(S4.items[r.id].status));
  if (pk) { assert.strictEqual(F.phase(S4, pk), F.NEED); assert.strictEqual(F.route(S4, pk, F.DESK, d1, 1, now), null); mv(S4, pk.id, F.DESK, F.ST.DEPT_SET); assert.strictEqual(F.reclass(S4, pk.id, d1, "소관 아님", d2, now), null); mv(S4, pk.id, d1, F.ST.RECLASS); assert.strictEqual(F.phase(S4, pk), F.NEED, "pick 갈래는 다시 '부서를 정해야 함'"); assert.strictEqual(F.route(S4, pk, F.DESK, d2, 1, now), null); }
  // 기존 규칙 그대로: 씨앗은 reclass를 만들지 않음
  assert(!Object.values(F.seed(D, now).items).some((x) => "reclass" in x), "씨앗에 reclass 칸 없음");
  console.log("demo_flow 재분류 ok");
}
console.log("demo_flow ok", JSON.stringify(c.status), JSON.stringify(c.biz));
