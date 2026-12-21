// node send.test.js  — 보낼 글 만들기 시험(11-09 리뷰 2 재현 사례).
const assert = require("assert");
const { execFileSync } = require("child_process");
const { sendableText, setSendRules } = require("./send.js");
const PIPE = require("path").resolve(__dirname, "../../pipeline");  // 12-05: worktree 자기 pipeline(메인 절대 경로를 쓰면 다른 작업 공간 규칙과 맞대게 됨)
const C = { dept: "이력관리처", name: "[직원]", tel: "044-000-0000" };

// 0. 담당자용 문장 규칙은 한 곳(pipeline/draft.py INTERNAL)에서 받는다(11-10 당위성 6장 6). 못 받으면 보내기를 막는다.
let r0 = sendableText("답입니다.", C);
assert.ok(r0.left.some((x) => x.includes("규칙")), "규칙 없이 보내기를 허용함: " + r0.left);
const RULES = JSON.parse(execFileSync("/opt/conda/bin/python", ["-c", "import sys,json; sys.path.insert(0,'" + PIPE + "'); import draft; print(json.dumps(draft.staff_rules()))"]).toString());
setSendRules(RULES);
// 예전 send.js에서 빠졌던 다섯 꼴도 이제 막음
for (const t of ["참고한 과거 답에는 없습니다.", "과거 답변은 다릅니다.", "민원 내용에서 알 수 없습니다.", "지금은 단정할 수 없습니다.", "그대로 옮길 수 없습니다."]) {
  r0 = sendableText(t, C);
  assert.ok(r0.left.some((x) => x.startsWith("담당자용 문장")), "막지 않음: " + t);
}

// 1. 닫는 괄호 없는 번호표가 본문을 지우면 안 됨
let r = sendableText("바꿀 수 없습니다 [참고 2\n- (질문) 둘째\n- (답변) 이력번호는 표시합니다.\n4. 문의는 [담당 부서]", { dept: "이력관리처" });
assert.ok(r.text.includes("이력번호는 표시합니다"), "본문이 지워짐");
assert.ok(r.left.some((x) => x.includes("짝이 안 맞는") || x.includes("지우지 못한")), "깨진 표시를 막지 않음");

// 2. 법률 표기·[참고자료실]은 지우지 않음
r = sendableText("「축산법」[법률 제18748호, 2022. 1. 11., 타법개정] 제35조와 [참고자료실]을 보세요.", C);
assert.ok(r.text.includes("[법률 제18748호"), "법률 표기가 지워짐");
assert.ok(r.text.includes("[참고자료실]"), "[참고자료실]이 지워짐");

// 3. 번호표는 지움(쉼표 꼴 포함)
r = sendableText("가능합니다. [참고 1] 근거는 이렇습니다 [참고 4, 참고 6] [자료 7]", C);
assert.ok(!/\[(참고|자료)/.test(r.text), "번호표가 남음: " + r.text);
assert.deepStrictEqual(r.left, []);

// 4. 띄어쓰기 없는 [확인필요]·가림 표시는 막음
r = sendableText("[확인필요: 조문] 담당 [이름] 확인", C);
assert.ok(r.left.some((x) => x.startsWith("[확인 필요]")), "[확인필요]를 막지 않음");
assert.ok(r.left.some((x) => x.startsWith("가림 표시")), "가림 표시를 막지 않음");

// 5. 연락처 채움
r = sendableText("4. [담당 부서] [담당자]([전화])로 연락 주세요.", C);
assert.ok(r.text.includes("이력관리처") && r.text.includes("044-000-0000"));
// 6. 대괄호 밖 담당자용 문장(11-09 실무자 역추적 P0: C005·C087·C199)은 막음
r = sendableText("제시된 참고 1~3은 이 요청에 옮겨 쓸 수 있는 문장이 없습니다.", C);
assert.ok(r.left.some((x) => x.startsWith("담당자용 문장")), "대괄호 밖 '참고 1~3'을 막지 않음");
r = sendableText("이 구조에 대해서는 참고할 수 있는 답변이 없어 정확한 안내가 어렵습니다.", C);
assert.ok(r.left.some((x) => x.startsWith("담당자용 문장")), "'참고할 수 있는 답변이 없어'를 막지 않음");
// 7. 정상 문장('참고로', '참고하시기', 번호표 쉼표 꼴)은 막지 않음
r = sendableText("참고로 고시를 참고하시기 바랍니다. [참고 4, 참고 6]", C);
assert.deepStrictEqual(r.left, []);
// 8. 초안 속 [전화번호] 빈칸은 연락처로 채우지 않고 막음(11-09 사용자 결정)
r = sendableText("식약처([전화번호])로 문의하세요. 4. [담당 부서]([전화])", C);
assert.ok(r.text.includes("[전화번호]") && r.text.includes("044-000-0000"), "빈칸을 연락처로 채움: " + r.text);
assert.ok(r.left.some((x) => x.includes("[전화번호]")), "[전화번호] 빈칸을 막지 않음");
// 9. [확인 필요] 괄호 안의 '레퍼런스'는 담당자용 문장으로 따로 세지 않음(괄호 자체가 막음)
r = sendableText("[확인 필요: 근거 레퍼런스 없음]", C);
assert.ok(!r.left.some((x) => x.startsWith("담당자용 문장")), "괄호 안 낱말을 담당자용 문장으로 셈: " + r.left);
assert.ok(r.left.some((x) => x.startsWith("[확인 필요]")));
// 10. 내규 양식 4단 연락 자리: [이메일 주소]는 연락처로 채우고, 비면 막음. 가림 표시 [이메일]과 섞이지 않음(11-10 밤)
const tail = "4. 축산물품질평가원 [담당 부서] [담당자]([전화], [이메일 주소])으로 연락주시면";
r = sendableText(tail, { dept: "이력관리처", name: "홍길동 과장", tel: "044-410-0000", mail: "a@ekape.or.kr" });
assert.ok(r.text.includes("(044-410-0000, a@ekape.or.kr)") && !r.left.some((x) => x.startsWith("연락처 칸")), "이메일 칸을 못 채움: " + r.text + r.left);
r = sendableText(tail, { dept: "이력관리처", name: "홍길동 과장", tel: "044-410-0000" });
assert.ok(r.left.some((x) => x.includes("[이메일 주소]")), "빈 이메일 칸을 막지 않음: " + r.left);
assert.ok(!r.left.some((x) => x.startsWith("가림 표시")), "연락 자리를 가림 표시로 셈");
// 11. 50장 법정 요건·막다른 답: 화면(JS)과 원본(pipeline/legal_check.screen)이 같은 판정을 내는지. 예문은 지어낸 글(민원 원문 아님)
const { legalChecks, droppedAnswers } = require("./send.js");
const CASES = [
  [["우리원이 보유한 자료가 없으므로 제공해 드릴 수 없습니다."], "", false],                      // R2 막음 + G1
  [["자료는 따로 없습니다. 식품의약품안전처에 문의하시기 바랍니다."], "", false],                   // 갈 곳 있음
  [["판매처에서 받은 자료는 없습니다."], "", false],                                              // 판매처는 갈 곳 아님 → G1
  [["문의하신 자료는 보유하고 있지 않습니다."], "", false],                                        // '문의하신'은 갈 곳 아님 → G1
  [["요청하신 정보는 제공할 수 없습니다. 이의가 있으시면 행정심판을 청구하실 수 있습니다."], "", false], // 구제절차 있음 → R2 아님
  [["묶음번호를 다시 구성할 수 없습니다.[참고 1]"], "", false],                                     // 법 내용 설명은 R2 아님
  [["이 사항은 관할 지자체에서 담당하고 있으며, 우리 원 소관이 아닙니다."], "", false],              // 갈 곳 있음
  [[], "이 내용은 우리 원 소관이 아니어서 답변을 드릴 수 없습니다.", true],                           // R4: 다른 기관 소관이라 하나 갈 곳 없음(12-07)
  [[], "「민원 처리에 관한 법률」 제21조에 따라 처리하지 않습니다.", true],                          // R4 아님
  [["답입니다."], "민원을 이송하였습니다. 2026-05-06 오후 3시", false],                            // R6·R8 둘
  [["답입니다."], "민원을 식품의약품안전처로 이송하였습니다. 2026. 5. 6.", false],                 // 아무것도 아님
  [[], "이 내용은 식품의약품안전처 소관이므로 식품의약품안전처에 문의하시기 바랍니다.", true],       // 12-07: 업무 외 안내에 갈 곳 있음 → R4 아님(법 제16조)
  [[], "기관 업무에 해당하지 않아 답변을 드릴 수 없습니다.\n[확인 필요: 업무 외가 맞는지, 타기관 안내]", true],  // 12-07: 다른 기관 소관이라 하지 않음 → R4 아님
];
const PY = JSON.parse(execFileSync("/opt/conda/bin/python", ["-c", "import sys,json; sys.path.insert(0,'" + PIPE + "'); import legal_check as L; print(json.dumps([L.screen(*c) for c in json.loads(sys.stdin.read())], ensure_ascii=False))"], { input: JSON.stringify(CASES) }).toString());
CASES.forEach((c, i) => assert.deepStrictEqual(legalChecks(...c), PY[i], `50장 판정이 원본과 다름(예문 ${i}): ${JSON.stringify(legalChecks(...c))} ≠ ${JSON.stringify(PY[i])}`));
const rules = (xs) => xs.map((x) => x.rule).join(",");
["R2,G1", "", "G1", "G1", "", "", "", "R4", "", "R6,R8,R8", "", "", ""].forEach((want, i) => assert.strictEqual(rules(PY[i]), want, `예문 ${i}`));  // 4: 행정심판 청구 안내가 갈 곳
setSendRules({ internal: RULES.internal }); assert.deepStrictEqual(legalChecks(["제공해 드릴 수 없습니다."], "", false), []); setSendRules(RULES);  // 규칙 못 받으면 조용(막음은 sendableText 규칙 없음이 맡음)
// 12. 50장 고친 뒤 물음 빠짐: 처음에 글이 있던 요지의 답이 비면 그 요지 번호. 처음부터 빈칸뿐이던 요지는 '지운 빈칸 확인'이 맡음
assert.deepStrictEqual(droppedAnswers({ 1: "이력번호를 표시하셔야 합니다.", 2: "[확인 필요: 계란]", 3: "식약처 소관입니다." }, { 1: "", 2: "", 3: "식약처 소관입니다." }), [1]);
assert.deepStrictEqual(droppedAnswers({ 1: "이력번호를 표시하셔야 합니다." }, {}), [1]);  // 요지 머리째 지움
assert.deepStrictEqual(droppedAnswers({ 1: "이력번호를 표시하셔야 합니다." }, { 1: "표시합니다." }), []);  // 줄인 것은 막지 않음
console.log("send.test.js 통과");
