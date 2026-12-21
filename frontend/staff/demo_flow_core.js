// 화면용 흐름 규칙: 상태 이름·묶음(ST·G·ORDER·WORKING·DESK)과 읽기 함수(visible·inbox·phase·deskKind·counts 등).
// 상태를 바꾸는 진짜 규칙은 서버(backend/api/flow.py)가 원본이다. 여기 동작 함수(assign·extend·reclass·guide 등)는 화면이 단추를 미리 막는 힌트(store의 *Check)로만 흐름 사본에 돌린다.
// 이 파일과 flow.py의 규칙을 바꿀 때는 둘을 같이 고친다(서버가 최종 판단).
const FLOW = (() => {
  // 12-11 사용자 1: 상태 11개로 갈아끼움(옛 5상태 부서 미배정·답변 검토 중·답변 제출·보완 요청·처리 완료는 버림).
  //  '중' 셋(부서 배정 중·담당자 배정 중·답변 작성 중)으로 넘기는 처리(그 사람이 확인하면 넘어감)와 승인됨 → 답변됨 단추는 나중. 지금은 처음 심을 때만 생김
  const ST = { NEW: "새로 들어옴", DEPT_PENDING: "부서 배정 중", DEPT_SET: "부서 배정됨", OWNER_PENDING: "담당자 배정 중", OWNER_SET: "담당자 배정됨",
    WRITING: "답변 작성 중", SUBMITTED: "제출됨", RECHECK: "재확인 필요", RECLASS: "재분류 요청", APPROVED: "승인됨", ANSWERED: "답변됨" };
  const ORDER = [ST.NEW, ST.DEPT_PENDING, ST.DEPT_SET, ST.OWNER_PENDING, ST.WRITING,  /* 12-12 사용자 1: 담당자 배정됨(OWNER_SET)은 뺌 — 맡으면 바로 답변 작성 중. ST에는 옛 저장분 옮기기용으로만 남김 */ ST.SUBMITTED, ST.RECHECK, ST.RECLASS, ST.APPROVED, ST.ANSWERED];
  // 규칙이 보는 묶음: AT_DESK = 고객소통처 손(부서 없음), IN_DEPT = 부서 손(제출 전), CLOSED = 확정 뒤
  const G = { AT_DESK: [ST.NEW, ST.DEPT_PENDING, ST.RECLASS], IN_DEPT: [ST.DEPT_SET, ST.OWNER_PENDING, ST.WRITING], CLOSED: [ST.APPROVED, ST.ANSWERED] };
  const inG = (st, ...gs) => gs.some((g) => (Array.isArray(g) ? g : G[g] || [g]).includes(st));
  const WORKING = [...G.IN_DEPT, ST.RECHECK];  // 부서가 손대는 동안(제출·연장·재분류·기한 임박)
  const DESK = "고객소통처";
  const hash = (s) => { let h = 0; for (const c of String(s)) h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0; return h >>> 0; };
  // 추천 부서 → 담당 부서. 추천이 '업무 외'이거나 없으면 고객소통처가 직접 안내(내규: 소관 아니면 접수 단계 이송)
  const deptOf = (r) => { const d = r && r.dept && r.dept["부서"]; return !d || d === "업무 외" ? DESK : d; };
  const bizOf = (r) => (r && r.dept && r.dept["사업"]) || "기타";
  const ownerOf = (S, dept) => { const ids = (dept && S.owners && S.owners[dept]) || []; return ids.length === 1 ? ids[0] : null; };

  // 알림 한 줄: to = 받는 역할(부서 이름·고객소통처), toUser = 받는 사람 계정 id(있으면 그 사람에게만, 12-12), by = 보낸 사람(동작 뒤 store·서버가 채움)
  const note = (S, to, cid, kind, now, toUser) => S.notes.push({ to, toUser: toUser || null, by: null, cid, kind, at: now, read: false });
  // 12-11 사용자 1: 배정(assign·route)하면 부서 사람 수와 상관없이 늘 부서 배정됨, 담당자는 비움 — 고객소통처는 부서 안 사정(누가 맡을지)을 몰라도 됨. 담당자는 부서가 정함
  function assign(S, cid, role, dept, dueIn, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== DESK) return "배정은 고객소통처만";
    if (!G.AT_DESK.includes(it.status)) return "이미 배정됨";
    if (!dept) return "부서를 고르세요";
    Object.assign(it, { dept, owner: null, due_in: Number.isFinite(+dueIn) ? +dueIn : it.due_in }); it.hist.push({ at: now, what: `배정 → ${dept}` });
    note(S, dept, cid, "새 민원 배정", now); return null;
  }
  function submit(S, cid, role, text, dutyLeft, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== it.dept) return "배정된 부서만 제출";
    if (!WORKING.includes(it.status)) return "제출할 단계가 아님";
    if (dutyLeft > 0) return `책임 문장 확인 ${dutyLeft}개가 남아 제출할 수 없어요`;  // 작성 화면의 복사 막기와 같은 규칙(12-02 사람 검토 결정 1)
    it.sub = { text, at: now }; it.hist.push({ at: now, what: "부서 초안 제출" });  // 12-13 사용자 1: '답변 제출' 말고 '초안 제출'
    note(S, DESK, cid, "초안 제출", now); return null;
  }
  function reject(S, cid, role, memo, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== DESK) return "보완 요청은 고객소통처만";
    if (it.status !== ST.SUBMITTED) return "제출된 답변이 없음";
    if (!memo || !memo.trim()) return "보완할 점을 적어 주세요";
    Object.assign(it, { memo: memo.trim() }); it.hist.push({ at: now, what: "보완 요청: " + memo.trim() });
    note(S, it.dept, cid, "보완 요청", now, it.owner); return null;  // 12-12 사용자 1: 제출했다 되돌려 받은 담당자 개인에게
  }
  function confirm(S, cid, role, text, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== DESK) return "최종 확정은 고객소통처만";
    if (it.status !== ST.SUBMITTED) return "제출된 답변이 없음";
    it.final = { text, at: now }; it.hist.push({ at: now, what: "최종 확정" });
    note(S, it.dept, cid, "최종 확정", now, it.owner); return null;  // 담당자 개인에게(사용자 1)
  }
  // 12-13 사용자 1: 승인됨 → 답변됨(민원인에게 답변을 보냄). 고객소통처만. 부서(담당자)에 '답변 완료' 알림 — 업무 외 안내(부서 없음)는 알림 없음
  function answer(S, cid, role, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== DESK) return "답변됨 처리는 고객소통처만";
    if (it.status !== ST.APPROVED) return "승인된 민원이 아님";
    it.sent = { at: now }; it.hist.push({ at: now, what: "답변됨(민원인에게 보냄)" });
    if (it.dept && it.dept !== DESK) note(S, it.dept, cid, "답변 완료", now, it.owner);
    return null;
  }
  // 기한 연장(12-02 사용자 "기한 연장 단계도 시연판에"). 근거: 축평원 내규(docs/축평원_제공자료_1109.md 7절)
  // "연장은 1차(처리부서→고객소통처 사전 공유, 7일 이내), 2차(민원인 동의)". 2차 기간 상한은 없음(12-02 사용자 확인) — 30일은 입력 실수만 막는 값이고 그대로 둠(사용자 "그대로 둬").
  // 12-04 plan_1204 H8: 시행령 제21조(2026-05-06 개정) ① 사유는 넷 중 하나 ② 단순 업무과중·담당자 지정 지연·부재는 안 됨. code = 넷 중 몇 번째(0~3)
  const EXT_BANNED = /업무\s*(?:과중|량|가\s*많|폭주)|바빠|일이\s*많|인력\s*부족|담당자\s*(?:지정|부재|공석|휴가|출장|교체|없)|지정\s*지연|부재/;
  function extend(S, cid, role, days, reason, consent, now, code) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role !== it.dept || role === DESK) return "기한 연장은 배정된 부서만";
    if (!WORKING.includes(it.status)) return "연장할 단계가 아님";  // 12-11: 기한 규칙은 따로 정함(사용자 1). 지금은 상태 이름만 바꿈
    const n = (it.ext || []).length, d = Math.round(+days);
    if (n >= 2) return "연장은 두 번까지";
    if (!(d >= 1)) return "연장 일수를 입력하십시오";
    if (n === 0 && d > 7) return "1차 연장은 7일 이내";
    if (n === 1 && d > 30) return "연장 일수를 확인하십시오(30일 초과)";
    if (![0, 1, 2, 3].includes(code)) return "연장 사유를 법령이 정한 네 가지 중에서 선택하십시오(시행령 제21조①)";
    if (!reason || !reason.trim()) return "구체적 연장 사유를 입력하십시오";
    if (EXT_BANNED.test(reason)) return "단순 업무과중, 담당자 지정 지연·부재는 연장 사유가 될 수 없습니다(시행령 제21조②)";
    if (n === 1 && !consent) return "2차 연장은 민원인 동의가 필요합니다";
    it.ext = [...(it.ext || []), { n: n + 1, days: d, reason: reason.trim(), code, consent: !!consent, at: now }];
    it.due_in += d; it.hist.push({ at: now, what: `기한 연장 ${n + 1}차 +${d}일: ${reason.trim()}` });
    note(S, DESK, cid, n === 0 ? "기한 연장 1차 사전 공유" : "기한 연장 2차(민원인 동의)", now); return null;
  }

  // 기관 의견 2: 고객소통처는 전체, 부서는 배정된 민원만
  const visible = (S, rows, role) => role === DESK ? rows : rows.filter((r) => (S.items[r.id] || {}).dept === role);
  function counts(S, rows, role) {
    const vis = visible(S, rows, role), st = Object.fromEntries(ORDER.map((x) => [x, 0])), biz = {};
    vis.forEach((r) => { st[(S.items[r.id] || {}).status] = (st[(S.items[r.id] || {}).status] || 0) + 1; const b = bizOf(r); biz[b] = (biz[b] || 0) + 1; });
    return { total: vis.length, status: st, biz };
  }
  // 기관 의견 3: 그 역할의 알림 + 내부 기한 임박(D-1 이하, 아직 부서 손에 있는 것)
  function inbox(S, rows, role) {
    // 개인 알림은 그 사람만(S.user = 로그인 계정). 사용자 1(숨김만, 기록은 그대로):
    //  '새 민원 배정'은 그 부서에 담당자 없는 동안만(맡았거나 부서 일이 아니게 되면 숨김), '새 민원 접수'는 부서가 정해지기 전(새로 들어옴·부서 배정 중)만
    const live = (n) => {
      const it = S.items[n.cid];
      if (n.kind === "새 민원 배정") return !!it && it.dept === n.to && !it.owner && !G.CLOSED.includes(it.status);
      if (n.kind === "새 민원 접수") return !!it && (it.status === ST.NEW || it.status === ST.DEPT_PENDING);
      return true;
    };
    const mine = S.notes.filter((n) => !n.hidden && n.to === role && (!n.toUser || n.toUser === S.user) && live(n));  // hidden = 서랍에서 지운 것(12-16)
    // 내부 회신기한 알림(계산)은 내 담당 민원만(사용자 1)
    const soon = visible(S, rows, role).filter((r) => { const it = S.items[r.id]; return it && it.dept === role && it.owner && it.owner === S.user && WORKING.includes(it.status) && it.due_in <= 1; })
      .map((r) => ({ to: role, cid: r.id, kind: `내부 회신기한 ${S.items[r.id].due_in < 0 ? "지남" : "D-" + S.items[r.id].due_in}`, computed: true, read: false }));
    return [...mine.slice().reverse(), ...soon];
  }

  // ── 12-05 plan_1205 결정 6(더하기만, 위 규칙은 그대로): 소관이 고객소통처로 잡힌 민원(추천이 '업무 외'이거나 없음) ──
  // 내규(11-09): 접수 단계 이송·안내는 고객소통처 일. 그래서
  //  - 업무 외(group) 민원은 고객소통처가 '안내 확정'으로 끝낸다(제출 없는 갈래). 확정 글은 final에, guide: true
  //  - 그 밖(추천이 '업무 외'인데 답변 갈래, 추천 없음)은 부서를 정하기 전에는 '부서를 정해야 함'으로 보이고, route로 부서에 배정하면 보통 흐름을 탄다
  // 추천 부서가 고객소통처 자신인 민원(국민소통·홍보 분장)은 여기 들지 않는다. 제출·연장은 배정 부서만(submit·extend 그대로).
  const NEED = "부서를 정해야 함", GUIDE_WAIT = "업무 외 안내 전";
  const OTHERS = "초안 작성 중";  // 같은 부서 남이 맡은 민원의 보이는 상태(phase, 12-13)
  const OPEN = [...G.AT_DESK, ...WORKING];
  function deskKind(r) {  // "out" = 업무 외 안내, "pick" = 부서를 정해야 함, null = 보통
    const d = r && r.dept && r.dept["부서"];
    if (d && d !== "업무 외") return null;
    return r && r.group === "업무 외" ? "out" : "pick";
  }
  const deskHeld = (it) => !!it && (it.dept == null || it.dept === DESK);
  function phase(S, r) {  // 보이는 상태(목록·머리). 저장된 status는 바꾸지 않는다
    const it = S.items[r.id]; if (!it) return null;
    const k = deskKind(r);
    if (k && deskHeld(it) && OPEN.includes(it.status)) return k === "out" ? GUIDE_WAIT : NEED;
    // 12-13 사용자 1: 부서 사람이 보는 같은 부서 '남이 맡은' 민원은 처리가 끝나기 전까지 무엇이든(제출됨·재확인 필요·재분류 요청 등) '초안 작성 중'으로만
    if (S.role && S.role !== DESK && it.dept === S.role && it.owner && S.user && it.owner !== S.user && !G.CLOSED.includes(it.status)) return OTHERS;
    return it.status;
  }
  function route(S, r, role, dept, dueIn, now) {  // '부서를 정해야 함' 민원을 부서에 배정
    const it = r && S.items[r.id]; if (!it) return "민원 없음";
    if (role !== DESK) return "배정은 고객소통처만";
    if (deskKind(r) !== "pick" || !deskHeld(it)) return "부서를 정해야 하는 민원이 아님";
    if (!OPEN.includes(it.status)) return "배정할 단계가 아님";
    if (!dept) return "부서를 고르세요";
    if (dept === DESK) return "고객소통처가 아닌 처리 부서를 고르세요";
    Object.assign(it, { dept, owner: null, due_in: Number.isFinite(+dueIn) ? +dueIn : it.due_in }); it.hist.push({ at: now, what: `배정 → ${dept}` });
    note(S, dept, r.id, "새 민원 배정", now); return null;
  }
  function guide(S, r, role, text, now) {  // 업무 외 안내 확정(제출 없음)
    const it = r && S.items[r.id]; if (!it) return "민원 없음";
    if (role !== DESK) return "업무 외 안내 확정은 고객소통처만";
    if (deskKind(r) !== "out" || !deskHeld(it)) return "업무 외 안내 민원이 아님";
    if (!OPEN.includes(it.status)) return "안내를 확정할 단계가 아님";
    if (!text || !String(text).trim()) return "안내 글이 비어 있어요";
    Object.assign(it, { dept: DESK, owner: ownerOf(S, DESK), final: { text, at: now, guide: true } }); it.hist.push({ at: now, what: "업무 외 안내 확정" });
    return null;
  }
  // ── 12-06 plan_1206 T7(더하기만, 위 규칙은 그대로): 재분류 신청 ──
  // 근거: 축평원 「민원사무 처리지침」 제8조② 이송받은 부서의 장은 소관분류가 잘못돼 처리할 수 없는 사안이면 민원주관부서장(고객소통처)에 재분류를 신청할 수 있다.
  // 신청하면 재분류 요청(고객소통처 손)으로 돌아가 고객소통처가 기존 assign(또는 deskKind pick이면 route)으로 다시 배정한다. 제출·확정한 민원은 안 됨. suggest(옮길 부서 제안)는 선택
  // 12-11 사용자 1: 부서 배정됨(담당자 아직 없음) 민원을 그 부서 사람이 '민원 담당하기' → 담당자 = 나, 담당자 배정됨
  function take(S, cid, role, user, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role === DESK || role !== it.dept) return "배정된 부서 사람만 맡을 수 있음";
    if (![ST.DEPT_SET, ST.OWNER_PENDING].includes(it.status)) return "담당자를 정할 단계가 아님";
    if (!user) return "로그인한 사람만 맡을 수 있음";
    Object.assign(it, { owner: user }); it.hist.push({ at: now, what: "담당 → " + user });
    return null;
  }
  // 12-12 사용자 1: 상태는 setStatus로만 바꾼다(동작 함수 assign·take·submit 등은 자기 일만 하고 상태는 안 건드림 — 일 나눔).
  //  화면 store·서버는 동작이 성공하면 이어서 setStatus를 부른다. 짝(지금 상태 → 바꿀 상태)마다 바꿀 사람(who)과 그 전에 있어야 할 값(ready)이 정해져 있음.
  const lastRe = (it) => (it.reclass || [])[(it.reclass || []).length - 1];
  const STATUS_MOVES = [
    { from: [ST.NEW], to: ST.DEPT_PENDING, who: (it, role) => role === DESK, need: "고객소통처만" },  // 새 민원을 열어 봄
    { from: G.AT_DESK, to: ST.DEPT_SET, who: (it, role) => role === DESK, need: "고객소통처만", ready: (it) => !!it.dept && it.dept !== DESK, miss: "부서를 먼저 배정" },
    { from: [ST.DEPT_SET], to: ST.OWNER_PENDING, who: (it, role) => role !== DESK && role === it.dept, need: "배정된 부서 사람만" },  // 부서 사람이 열어 봄
    { from: [ST.DEPT_SET, ST.OWNER_PENDING], to: ST.WRITING, who: (it, role) => role !== DESK && role === it.dept, need: "배정된 부서 사람만", ready: (it) => !!it.owner, miss: "담당자를 먼저 정함" },
    { from: WORKING, to: ST.SUBMITTED, who: (it, role) => role !== DESK && role === it.dept, need: "배정된 부서만", ready: (it) => !!it.sub, miss: "답변을 먼저 제출" },
    { from: [ST.SUBMITTED], to: ST.RECHECK, who: (it, role) => role === DESK, need: "고객소통처만", ready: (it) => !!it.memo, miss: "보완할 점을 먼저 적음" },
    { from: [ST.SUBMITTED], to: ST.APPROVED, who: (it, role) => role === DESK, need: "고객소통처만", ready: (it) => !!it.final, miss: "먼저 확정" },
    { from: OPEN, to: ST.APPROVED, who: (it, role) => role === DESK, need: "고객소통처만", ready: (it) => !!(it.final && it.final.guide), miss: "업무 외 안내를 먼저 확정" },  // 업무 외 안내 확정
    { from: [ST.APPROVED], to: ST.ANSWERED, who: (it, role) => role === DESK, need: "고객소통처만", ready: (it) => !!it.sent, miss: "답변을 먼저 보냄" },  // 12-13 사용자 1: 답변됨(answer)
    { from: WORKING, to: ST.RECLASS, who: (it, role) => { const r = lastRe(it); return !!r && r.from === role; }, need: "재분류를 신청한 부서만", ready: (it) => !!lastRe(it) && it.dept == null, miss: "재분류를 먼저 신청" },
  ];
  /** 상태 바꾸기. from = 화면이 보고 있던 지금 상태(주면 실제 상태와 같아야 함 — 그새 바뀌었으면 거절), to = 바꿀 상태.
   *  반환: 실패 까닭(성공이면 null). "그새 …"로 시작하면 다른 사람이 먼저 바꾼 것(서버는 409) */
  function setStatus(S, cid, role, user, from, to, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (!ORDER.includes(to)) return "없는 상태";
    if (from && from !== it.status) return `그새 상태가 바뀌었어요(지금 '${it.status}')`;
    if (it.status === to) return "이미 그 상태";
    const mvs = STATUS_MOVES.filter((x) => x.from.includes(it.status) && x.to === to);
    if (!mvs.length) return `'${it.status}'에서 '${to}'(으)로는 바꿀 수 없음`;
    const ok = mvs.filter((x) => x.who(it, role, user));
    if (!ok.length) return `'${to}'(으)로 바꾸기는 ${mvs[0].need}`;
    const mv = ok.find((x) => !x.ready || x.ready(it));
    if (!mv) return `'${to}'(으)로 바꾸려면 ${ok[0].miss}`;
    it.status = to; it.hist.push({ at: now, what: "상태 → " + to + (user ? " (" + user + ")" : "") });
    return null;
  }
  // 12-12 사용자 1: 새 민원 접수 — 상태 '새로 들어옴'(부서 없음)으로 넣고 고객소통처에 '새 민원 접수' 알림. 개발 서버 POST /api/cases가 씀
  function intake(S, cid, role, dueIn, now) {
    if (role !== DESK) return "민원 접수는 고객소통처만";
    if (S.items[cid]) return "이미 있는 민원 번호";
    S.items[cid] = { status: ST.NEW, dept: null, owner: null, due_in: Number.isFinite(+dueIn) ? +dueIn : 7, hist: [{ at: now, what: "새 민원 접수" }] };
    note(S, DESK, cid, "새 민원 접수", now); return null;
  }
  function reclass(S, cid, role, why, suggest, now) {
    const it = S.items[cid]; if (!it) return "민원 없음";
    if (role === DESK || role !== it.dept) return "재분류 신청은 배정된 부서만";
    if (!WORKING.includes(it.status)) return "재분류를 신청할 단계가 아님";
    if (!why || !String(why).trim()) return "재분류 까닭을 적어 주세요";
    if (suggest && (suggest === role || suggest === DESK)) return "옮길 부서는 우리 부서·고객소통처가 아닌 다른 처리 부서로 골라 주세요";
    const w = String(why).trim();
    const rec = { from: role, why: w, suggest: suggest || null, at: now };
    if (it.sub) rec.sub = it.sub; if (it.memo) rec.memo = it.memo;  // 12-07 반대 검토: 앞 부서 제출 글·보완 메모는 기록으로 옮기고 지움(새 부서 화면에 안 남게)
    delete it.sub; delete it.memo;
    it.reclass = [...(it.reclass || []), rec];
    Object.assign(it, { dept: null, owner: null }); it.hist.push({ at: now, what: "재분류 신청(" + role + "): " + w });
    note(S, DESK, cid, "재분류 신청", now); return null;
  }
  return { ST, ORDER, G, inG, WORKING, DESK, hash, deptOf, bizOf, ownerOf, assign, submit, reject, confirm, answer, extend, visible, counts, inbox, NEED, GUIDE_WAIT, deskKind, phase, route, guide, reclass, take, setStatus, STATUS_MOVES, intake };
})();
if (typeof module !== "undefined") module.exports = FLOW;
