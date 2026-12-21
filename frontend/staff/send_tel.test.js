// 12-01 어긋남 점검: 연락처 칸 [전화]와 가림 표시 [전화]가 같은 글자라 다른 기관 번호 자리에 담당자 번호가 묻지 않고 들어갔다.
// 실행: /opt/conda/bin/node frontend/staff/send_tel.test.js  (문장은 이 시험을 위해 지은 것)
const assert = require("assert");
const S = require("./send.js");
S.setSendRules({ internal: "담당자용입니다" });
const draft = "식품의약품안전처 축산물안전정책과([전화])에 문의하십시오. 축산물품질평가원 [담당 부서] [담당자]([전화], [이메일 주소])으로 연락주시면";
const c = { dept: "이력관리부", name: "홍길동", tel: "044-000-0000", mail: "a@b.kr" };
let r = S.sendableText(draft, c);
assert(r.text.includes("축산물안전정책과([전화])"), "다른 기관 번호 자리는 그대로");
assert(r.text.includes("홍길동(044-000-0000, a@b.kr)"), "연락처 칸만 채움");
assert(r.left.some((x) => x.startsWith("가림 표시 [전화]")), "남은 [전화]는 가림 표시로 물음");
r = S.sendableText("축산물품질평가원 [담당 부서]([전화])로 문의", { dept: "이력관리부" });
assert(r.text.includes("이력관리부([전화])"), "번호가 없으면 칸을 남김");
assert(r.left.some((x) => x.startsWith("연락처 칸") && x.includes("[전화]")), "연락처 칸으로 물음");
assert(!r.left.some((x) => x.startsWith("가림 표시")), "반례: 연락처 칸을 가림 표시로 세지 않음");
r = S.sendableText("문의 바랍니다.", c);
assert(!r.left.some((x) => x.startsWith("연락처 칸")), "반례: 칸이 없으면 묻지 않음");
console.log("send_tel ok");
