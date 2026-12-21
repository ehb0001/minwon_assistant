// 보낼 글 만들기(11-09 바퀴 4 리뷰 2). 화면(staff.js)과 시험(send.test.js)이 같이 쓰는 순수 함수.
// 번호표([참고 1], [자료 2], [법 3], [참고 4, 참고 6])만 지우고, 지우면 안 되는 것이 남으면 막는다.
const SEND_REFTAG = /[ \t]?\[(?:참고|자료|법)\s*\d+(?:\s*,\s*(?:참고|자료|법)?\s*\d+)*\]/g;
// 대괄호 밖에 새어 나온 담당자용 판단 문장(11-09 실무자 역추적 P0). 규칙은 여기 따로 두지 않고 원본 pipeline/draft.py INTERNAL을 받는다
// (11-10 당위성 6장 6: 따로 둔 사이 다섯 꼴이 빠졌음). 서버 /api/rules가 원본, 서버 없이 열면 data.js의 STAFF_RULES(같은 원본에서 만듦).
let SEND_INTERNAL = null, SEND_LEGAL = null;
const SEND_SLOT_TEL = /(?<=\[(?:담당 부서|담당자)\]\()\[전화\]/g;  // 연락처 칸의 [전화]만
function setSendRules(r) {
  SEND_INTERNAL = r && r.internal ? new RegExp(r.internal, "g") : null;
  SEND_LEGAL = r && r.legal ? Object.fromEntries(Object.entries(r.legal).map(([k, v]) => [k, new RegExp(v)])) : null;  // 50장: 원본 pipeline/legal_check.SCREEN
}

// 50장(11-22, 조사 5장 1~2순위): 법정 요건·막다른 답. pipeline/legal_check.screen()과 같은 판정(send.test.js가 맞대 봄).
// answers: 요지 순서대로 답 칸 글, 돌려줌 [{rule, y, must, hit}]. 막는 것은 R2(요청 거부인데 구제절차 없음) 하나, 나머지는 표시만.
function legalChecks(answers, whole, outOfScope) {
  const S = SEND_LEGAL; if (!S) return [];
  const out = [];
  if (!outOfScope) answers.forEach((a, i) => {
    let m = a.match(S.request); if (m && !S.remedy.test(a)) out.push({ rule: "R2", y: i + 1, must: true, hit: m[0] });
    m = a.match(S.dead); if (m && !S.route.test(a)) out.push({ rule: "G1", y: i + 1, must: false, hit: m[0] });
  });
  else if (!S.except.test(whole)) out.push({ rule: "R4", y: 0, must: false, hit: "" });
  const tr = new RegExp(S.transfer.source, "g");
  for (const m of whole.matchAll(tr)) if (!S.agency.test(whole.slice(Math.max(0, m.index - 60), m.index + m[0].length + 60))) { out.push({ rule: "R6", y: 0, must: false, hit: m[0] }); break; }
  for (const k of ["date", "ampm"]) { const m = whole.match(S[k]); if (m) out.push({ rule: "R8", y: 0, must: false, hit: m[0] }); }
  return out;
}

// 50장 3순위: 담당자가 고친 뒤 요지의 답이 없어졌는지. orig·edit: {요지 번호: 답 칸 글(표시·머리 뺀)}. 처음에 글이 있던 요지만 본다.
function droppedAnswers(orig, edit) {
  const len = (t) => (t || "").replace(/\[(?:확인\s*필요|담당자\s*기입)[^\]]*\]/g, "").replace(/[\s.,·]/g, "").length;
  return Object.keys(orig).map(Number).filter((k) => len(orig[k]) >= 5 && len(edit[k]) < 5);
}
if (typeof window !== "undefined" && window.STAFF_RULES) setSendRules(window.STAFF_RULES);

function sendableText(text, contact) {
  let t = text.replace(SEND_REFTAG, "");
  const { dept = "", name = "", tel = "", mail = "" } = contact || {};
  // 12-01 어긋남 점검: 연락처 칸 [전화]와 민원 글 가림 표시 [전화](ingest.PHONE)가 같은 글자 → 다른 기관 번호 자리에 담당자 번호가 묻지 않고 들어갔다.
  // 연락처 칸은 늘 '[담당 부서](' 또는 '[담당자](' 바로 뒤(draft.TAIL·양식 4단) → 그 자리만 바꾸고, 나머지 [전화]는 가림 표시로 남겨 묻는다.
  const TELSLOT = "\u0000연락처전화\u0000";
  // 12-09 사용자 1: 전화·메일이 없으면 연락처 칸의 '([전화], [이메일 주소])'를 뺌(계정 연동 뒤 백에서 채움)
  if (!tel && !mail) t = t.replace(/\(\[전화\],\s*\[이메일 주소\]\)/g, "");
  t = t.replace(SEND_SLOT_TEL, tel || TELSLOT);  // 이름·부서를 채우기 전에 자리를 잡아 둠(채운 뒤엔 앞 글자로 못 가림)
  if (dept) t = t.replace(/\[담당 부서\]/g, dept);
  if (name) t = t.replace(/\[담당자\]/g, name);
  if (mail) t = t.replace(/\[이메일 주소\]/g, mail);  // 내규 양식 4단(11-10 밤). 가림 표시 [이메일]과 다른 칸
  const left = [];
  const need = t.match(/\[확인\s*필요/g); if (need) left.push(`[확인 필요] ${need.length}곳`);
  const slot = t.match(/\[담당자\s*(?:기입|작성)/g); if (slot) left.push(`[담당자 기입] ${slot.length}곳`);  // 48장(11-22)
  // [전화번호]: 초안 속 전화번호 빈칸(11-09 사용자 결정), 연락처 칸으로 채우지 않음
  const blanks = (t.match(/\[(?:담당 부서|담당자|이메일 주소)\]/g) || []).concat(t.includes(TELSLOT) ? ["[전화]"] : []); if (blanks.length) left.push(`연락처 칸 ${[...new Set(blanks)].join(" ")}`);
  const phone = t.match(/\[전화번호\]/g); if (phone) left.push(`[전화번호] 빈칸 ${phone.length}곳`);
  // 연락처 칸 [전화]는 위에서 자리표로 바꿔 둬서 여기 남은 [전화]는 가림 표시(12-01)
  const masked = t.match(/\[(?:이름|직원|이메일|민원번호|주소|전화)\]/g); if (masked) left.push(`가림 표시 ${[...new Set(masked)].join(" ")}(원문 확인 필요)`);
  // [확인 필요: …] 안의 말은 그 괄호를 채우며 사라지므로 따로 세지 않음(11-09 판면 검토)
  if (!SEND_INTERNAL) left.push("담당자용 문장 규칙을 못 받음(서버 확인)");  // 규칙 없이 '보낼 준비'라고 하지 않음
  const inner = SEND_INTERNAL && t.replace(/\[(?:확인\s*필요|담당자\s*기입)[^\]]*\]/g, "").match(SEND_INTERNAL); if (inner) left.push(`담당자용 문장 ${inner.length}곳("${inner[0]}" 등)`);
  const open = (t.match(/\[/g) || []).length, close = (t.match(/\]/g) || []).length;
  if (open !== close) left.push("짝이 안 맞는 대괄호");
  const leftover = t.match(/\[(?:참고|자료|법)[^\]\n]{0,20}\]?/g); if (leftover) left.push(`지우지 못한 표시 ${leftover.length}곳`);
  t = t.split(TELSLOT).join("[전화]");
  return { text: t.replace(/[ \t]+\n/g, "\n").replace(/ {2,}/g, " "), left };
}

if (typeof module !== "undefined") module.exports = { sendableText, setSendRules, legalChecks, droppedAnswers, SEND_REFTAG, get SEND_INTERNAL() { return SEND_INTERNAL; } };  // 뒤 둘: staff_core.js가 node에서 읽음(12-05, 규칙은 그대로)
