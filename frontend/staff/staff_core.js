// 담당자 화면의 할 일·기록 규칙(12-05 plan_1205 조각 1, 반대검토_1205 위험 3·4·9). 화면 없이 도는 순수 함수 —
// 옛 화면(staff.js·hitl.js)과 새 화면(site/app)이 같이 부르고, staff_core.test.js·verify/audit/golden_todo_1205.py가 시험한다.
// 옮겨 온 곳: staff.js parse·findings·trail·log 레코드, hitl.js findings·dump·cases·기록 붙이기. 규칙 내용은 옮기며 바꾸지 않았다.
// DOM·저장소·전역 상태는 인자로 받는다: ctx = { seen: 그 민원 확인 표시, contact: {dept,name,tel,mail}, hitl: 사람 확인 상태(없으면 null), ev, opened, meta, text, reasons, refv }.
// 화면으로 가는 길(예전 go 함수)은 자료(goto: {to: "ev"|"body"|"none", …})로 돌려주고, 화면이 함수로 바꾼다.
// 규칙 원본: 보낼 글·법정 요건은 send.js, 사람 확인 판단은 hitl_core.js(HITL). 여기 사본을 두지 않는다.
const STAFF_CORE = (() => {
  const SEND = () => typeof sendableText !== "undefined"
    ? { sendableText, legalChecks, droppedAnswers, REFTAG: SEND_REFTAG, internal: SEND_INTERNAL }
    : (() => { const m = require("./send.js"); return { sendableText: m.sendableText, legalChecks: m.legalChecks, droppedAnswers: m.droppedAnswers, REFTAG: m.SEND_REFTAG, internal: m.SEND_INTERNAL }; })();
  const H = () => typeof HITL !== "undefined" ? HITL : require("./hitl_core.js");

  // 12-02 어긋남 점검 3-2: 확인 표시·고친 글·근거 판단에 그 민원 초안의 판 도장(_v)을 붙인다(staff.js save가 씀).
  const sig = (s) => { let h = 0; s = s || ""; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36) + "." + s.length; };
  // 리뷰(12-02): 도장은 초안만이 아니라 검사 결과(fact·fill_risk·fill_none·cite)까지 — 검사만 다시 돌려도 옛 확인이 새 지적을 덮지 않게
  const stampOf = (r) => sig(((r && r.draft) || "") + JSON.stringify(r ? [r.fact || [], r.fill_risk || {}, r.fill_none || {}, r.cite || []] : []));
  const CT_SLOTS = (c) => [["[담당 부서]", c.dept], ["[담당자]", c.name], ["[전화]", c.tel], ["[이메일 주소]", c.mail]];  // 내규 답변 양식 4단 연락 자리(11-10 밤 이메일 더함)

  // ── 줄 읽기: 틀(1.~4.), 질문, 답변 ──
  const REF = /\s?\[(?:참고|자료|법)\s*\d+(?:\s*,\s*(?:참고|자료|법)?\s*\d+)*\]/g;
  const NEED = /\[(?:확인\s*필요|담당자\s*(?:기입|작성))(?:[^\[\]]|\[[^\[\]]*\])*\]/g;  // 48장(11-22): [담당자 기입: …]도 빈칸(기관 안 사실·근거로 못 낸 결론, 담당자가 채움). [담당자 작성: …] = lawflow 양식(templates.json staff)의 같은 빈칸. 안에 [2-8] 같은 대괄호 한 겹은 품음
  // [확인 필요] 표시 이름(11-12 사용자): 문단에 빈칸만 있으면 '작성 필요', 쓴 글 사이에 있으면 '검토 필요'. 글 자체([확인 필요: …])와 막는 규칙은 그대로
  // 47장 빈칸 채우기(11-22 사용자 "글은 적어 두고 검토하라고", "근거 없는 칸은 확실하게 명시해"): 표시 안 말로 채운 글의 종류를 가른다
  const FILLK = (m) => /^\[담당자\s*(?:기입|작성)/.test(m) ? "직접 채우기" : /근거 없음/.test(m) ? "근거 없음" : /근거 대조 못 넘은/.test(m) ? "근거 대조 못 넘음" : /나중에 채운 글/.test(m) ? "검토 필요" : null;
  const needKind = (raw) => raw.replace(NEED, "").replace(/^\s*(?:-|□)?\s*\((?:답변|질의)[^)]*\)/, "").replace(/[\s.,·]/g, "").length < 2 ? "작성 필요" : "검토 필요";
  // 답변 단위로 판단(11-12 사용자: C123처럼 (답변n) 줄엔 표시만 있고 아래 줄에 쓴 글이 있으면 '검토 필요')
  // 업무 외 정형 안내의 표시는 '업무 외가 맞는지' 확인하라는 것이라 늘 '검토 필요'(11-12 사용자). 돌려줌: 문단 → 이름
  function needKinds(lines, r) {
    const out = {};
    lines.forEach((L) => { if (L.y && L.kind !== "q" && needKind(L.raw) === "검토 필요") out[L.y] = "검토 필요"; });
    return (L) => (r && r.group === "업무 외") ? "검토 필요" : (L.y && out[L.y]) || needKind(L.raw);
  }
  const INTERNAL = () => { const I = SEND().internal; return new RegExp(I ? I.source : "(?!)", "g"); };  // 규칙 원본은 draft.INTERNAL(send.js가 받음), 없으면 보내기가 막음
  function kindOf(line) {
    if (/^\s*(?:-|□)?\s*\((?:질문|질의|민원\s*요지)[^)]*\)/.test(line)) return "q";  // 내규 양식 '□ (민원 요지n)'과 옛 판 '- (질문)'
    if (/^\s*(?:-|□)?\s*\(답변[^)]*\)/.test(line)) return "a";
    if (/^\s*[1-4]\.\s/.test(line)) return "frame";
    if (/^\s*※\s*근거\s*$/.test(line) || /^\s*\[\d+\]\s*「/.test(line)) return "frame";  // 12-16 사용자 1: lawflow draft_s9b 근거 목록(3번 끝)은 마지막 답이 아니라 맺음 쪽
    return "a";
  }
  function parse(text) {
    let y = 0; const G = H().grouped && H().grouped(text) ? H().groupYs(text) : null;  // 12-07 밤 통합 초안: '□ (답변1·2)' 묶음 머리 글은 묶음 첫 요지로(hitl_core.grouped)
    return text.split("\n").map((raw, i) => {
      const kind = kindOf(raw); if (G) y = G[i][0] || 0; else if (kind === "q") y++;
      const refs = []; for (const m of raw.matchAll(REF)) for (const n of m[0].matchAll(/\d+/g)) refs.push(+n[0]);
      return { i, raw, kind, y: kind === "frame" ? 0 : y, refs: [...new Set(refs)] };
    });
  }
  // 48장(11-22): 맞춰 볼 문장(판단 문장인데 근거 번호가 없거나 사실 대조를 못 넘음)
  const riskOf = (r, y) => ((r && r.fill_risk) || {})[y] || [];
  const noneOf = (r, y) => ((r && r.fill_none) || {})[y] || [];  // 49장: 근거 구절을 못 찾은 채운 문장(칠하지 않음, 요지 할 일 '근거 확인'에만)

  // ── 사람 확인(HITL) 상태와 할 일(옛 hitl.js) ──
  const hitlBlank = () => ({ dec: {}, st: {}, q: {}, so: {}, kind: {}, fx: {}, rf: {}, log: [], fb: {}, prac: null, reread: null, t0: {}, shown: {} });
  const bodySig = (r) => H().sig((r.body || "") + "|" + (r.items || []).map((x) => x.summary).join("|"));
  const slotSig = (text, y) => H().sig(H().slotOf(text, y));
  // 모두 책임 항목(duty) — 확인창으로 넘기지 못하고 복사·제출을 막음. 눌러도 확인되지 않고 판단 자리로 감(goto)
  function hitlFindings(r, text, S) {
    const HI = H(), out = [], q = S.q[r.id];
    const goBody = (sel) => ({ to: "body", sel });
    if (S.prac && S.prac.cid === r.id) out.push({ must: true, duty: true, label: "연습 중(복사·제출 안 됨)", title: "연습 화면이에요. 머리 줄의 '연습 끝'을 누르면 실제 초안으로 돌아가요", key: "hitl-prac", goto: { to: "none" } });
    if (!(q && q.sig === bodySig(r) && ["없음", "더함"].includes(q.value))) out.push({ must: true, duty: true, label: "빠진 물음 확인", title: "원문을 먼저 읽고 AI가 잡은 물음(요지)에 빠진 것이 없는지 판단해 주세요", key: "hitl-q", goto: goBody("#hitl-q") });
    if (!S.so[r.id]) out.push({ must: true, duty: true, label: "소관 확인", title: "우리 일인지(소관) 업무분장 원문 줄을 보고 정해 주세요", key: "hitl-so", goto: goBody("#hitl-so") });
    // 요지 판단 순서: 판정기가 짚은 것이 많은 요지부터(7 고칠 것 7-4 '판정기는 순서를 정하는 데'), 같으면 번호 순
    // 12-05(반대검토_1205 위험 6): 업무 외 초안은 '(민원 요지)' 답 칸이 없는 정형 안내라, 빈 답 칸을 요지 수만큼(C047 26개) 판단하게 하던 것을 뺀다.
    // 업무 외가 맞는지는 소관 판단('업무 외가 맞음', 위 hitl-so)과 처리하지 않는 사유·갈 곳(아래 hitl-out)이 맡는다. 답 칸이 있는 요지는 그대로 판단한다.
    const outCase = r.group === "업무 외";
    (r.items || []).map((_, i) => i + 1).sort((a, b) => HI.riskOf(r, text, b) - HI.riskOf(r, text, a) || a - b).forEach((y) => { const d = (S.dec[r.id] || {})[y], sg = slotSig(text, y);
      if (outCase && !HI.slotOf(text, y).trim()) return;
      if (d && d.sig === sg && HI.settles(d.value)) return;
      out.push({ must: true, duty: true, y, label: `요지 ${y} 판단`, key: "hitl-y" + y, goto: { to: "ev", y },
        title: d && d.sig !== sg ? "판단한 뒤 이 요지 답이 바뀌어 다시 판단해야 해요" : d ? `'${d.value}'(${d.reason || "까닭 없음"}) — 맞음이나 고침이 돼야 보낼 수 있어요` : "요지 카드에서 근거와 맞춰 보고 결정해 주세요" }); });
    HI.fixes(r, text).forEach((fx) => { if (!fx.at) return; const st = (S.fx[r.id] || {})[fx.id]; if (st && st.v === "무시" && fx.ignorable) return;
      out.push({ must: true, duty: true, y: fx.y || null, label: `고칠 안: ${fx.kind}`, title: fx.say, key: "hitl-fx" + fx.id, goto: { to: "ev", y: fx.y || 1 } }); });
    HI.refusals(r, text).forEach((f) => { const st = (S.rf[r.id] || {})[f.y]; if (f.hasRemedy || (st && st.sig === slotSig(text, f.y))) return;
      out.push({ must: true, duty: true, y: f.y, label: `요지 ${f.y} 거절 답 확인`, key: "hitl-rf" + f.y, goto: { to: "ev", y: f.y },
        title: `"${f.hit}" — 거부라면 거부 이유와 구제절차를 함께 알려야 해요(민원 처리에 관한 법률 제27조③). 요지 카드에서 구제절차 문구를 넣거나 거부가 아님을 적어 주세요` }); });
    const o = HI.outReason(r, text), ost = (S.rf[r.id] || {}).out;
    if (o && !(o.reason && o.where) && !(ost && ost.sig === HI.sig(text))) out.push({ must: true, duty: true, label: "처리하지 않는 사유·갈 곳", key: "hitl-out", goto: goBody("#hitl-out"),
      title: `업무 외로 답할 때는 처리하지 않는 사유${o.reason ? "" : "(없음)"}와 민원인이 갈 곳${o.where ? "" : "(없음)"}을 알려야 해요` });
    return out;
  }

  // ── 할 일: 보낼 글에서 기계로 찾는 것(막음) + 손으로 확인할 것(옛 staff.js) ──
  // ctx.seen: 그 민원의 확인 표시(SEEN[r.id]), ctx.contact: 연락처 칸 값, ctx.hitl: 사람 확인 상태(있으면 그 할 일이 요지 근거 확인·근거에 없는 것·거절 R2를 맡음)
  function findings(text, r, ctx) {
    const seenR = (ctx && ctx.seen) || {}, HS = (ctx && ctx.hitl) || null, Sd = SEND();
    const out = []; const lines = parse(text);
    const blanksOf = (L, k) => L.filter((x) => x.y === k).reduce((n, x) => n + [...x.raw.matchAll(NEED)].length, 0), orig = parse(r.draft || "");
    const out_ = r.group === "업무 외", slotsOf = (L) => Object.fromEntries((r.items || []).map((_, i) => [i + 1, L.filter((x) => x.y === i + 1 && x.kind === "a").map((x) => x.raw.replace(/^\s*(?:-|□)?\s*\(답변[^)]*\)/, "")).join("\n")]));
    // 50장 3순위(11-22 조사: 재민원 원인 1위가 물음 놓침): 처음 초안에 글이 있던 요지의 답이 고친 글에서 없어졌으면 확인(다른 답에 합쳤으면 눌러 넘김)
    const dropped = out_ ? [] : Sd.droppedAnswers(slotsOf(orig), slotsOf(lines));
    dropped.forEach((k) => { const key = "drop" + k, ok = !!seenR[key];
      out.push({ must: !ok, label: `요지 ${k} 답이 없어졌어요`, title: `처음 초안에 있던 요지 ${k}의 답이 보낼 글에서 빠졌어요. 다른 답에 합쳤거나 일부러 뺐으면 눌러 주세요`, key, confirm: true }); });
    for (let k = 1; k <= (r.items || []).length; k++) if (!dropped.includes(k) && blanksOf(lines, k) < blanksOf(orig, k)) {  // 처음 초안보다 빈칸이 줄었으면 답을 썼는지 한 번 확인
      const key = "del" + k, ok = !!seenR[key];
      out.push({ must: !ok, label: `요지 ${k} 지운 빈칸 확인`, title: "빈칸은 채우는 곳입니다. 답을 썼거나 필요 없다고 판단했으면 눌러 확인하세요", key, confirm: true });
    }
    const NK = needKinds(lines, r);
    lines.forEach((L) => {
      const tag = L.y ? `요지 ${L.y} ` : "";
      for (const m of L.raw.matchAll(NEED)) out.push({ must: true, label: FILLK(m[0]) === "직접 채우기" ? "직접 채울 곳" : `${tag}${FILLK(m[0]) || NK(L)}`, title: FILLK(m[0]) === "직접 채우기" ? "AI가 근거로 정하지 못해 비워 둔 곳이에요. 누르면 그 요지의 빈칸 작성으로 가요" : m[0], line: L.i, at: [m.index, m.index + m[0].length],
        ...(HS && FILLK(m[0]) === "직접 채우기" && L.y ? { goto: { to: "ev", y: L.y, need: m[0], line: L.i, at: [m.index, m.index + m[0].length] } } : {}) });  // 12-04 빈칸 작성 가이드  // 11-22: 직접 채울 곳은 요지별로 나누지 않고 한 항목(할 일 줄 넘침)
      const inNeed = (k) => [...L.raw.matchAll(NEED)].some((n) => k >= n.index && k < n.index + n[0].length);  // 빈칸 괄호 안의 말은 빈칸이 맡음
      for (const m of L.raw.matchAll(INTERNAL())) if (!inNeed(m.index)) out.push({ must: true, label: `${tag}내부용 문장 지우기`, title: m[0], line: L.i, at: [m.index, m.index + m[0].length] });
      for (const m of L.raw.matchAll(/\[전화번호\]/g)) out.push({ must: true, label: `${tag}[전화번호] 고치기`, line: L.i, at: [m.index, m.index + m[0].length] });
      for (const m of L.raw.matchAll(/\[(?:이름|직원|이메일|민원번호|주소)\]|(?<!\[(?:담당 부서|담당자)\]\()\[전화\]/g)) out.push({ must: true, label: `${tag}가림 표시 ${m[0]} 고치기`, line: L.i, at: [m.index, m.index + m[0].length] });
    });
    // 11-18 순서표 21번(사람 개입 설계): 숫자·조문이 든 요지 답은 근거 원문과 대조했다고 눌러야 복사할 때 묻지 않는다(고위험 문장 대조 강제)
    const RISK = /제\s*\d+\s*조(?:\s*의\s*\d+)?|\d+(?:\.\d+)?\s*(?:일|개월|년|%|원|시간|kg|g|두|마리|회|번)/;
    // 12-02 어긋남 점검 3-1: 그 요지 칸을 고쳤으면(고친 글은 다시 대조하지 못하므로) 짚은 문장을 그대로 남겨 확인을 받는다. 확인은 그때의 칸 글에 묶는다(sig) — 확인 뒤 고치면 다시 확인.
    // 책임 문장(duty): 근거 확인·근거에 없는 것·거절 답(R2). 사람 검토 결정 1(12-02 사용자 "권장대로"): 이것은 확인창으로 넘기지 못하고 복사를 막는다.
    const s0 = slotsOf(orig), s1 = slotsOf(lines), edited = (k) => k ? (s0[k] || "") !== (s1[k] || "") : text !== (r.draft || "");
    // 12-04 plan_1204: 사람 확인 상태가 있으면 '요지 근거 확인' 단추·근거에 없는 것(fact)·거절 R2를 요지 결정·고칠 안·거절 고정 문구가 맡는다(누르기만으로 확인되던 길을 닫음)
    if (HS) out.push(...hitlFindings(r, text, HS));
    for (let k = 1; !HS && k <= (r.items || []).length; k++) {
      const here = (x) => lines.some((L) => L.y === k && L.raw.includes(x.s)) || edited(k);
      const fr = riskOf(r, k).filter(here);  // 48장: 맞춰 볼 문장(칸을 고쳤으면 다시 대조 못 하니 남김, 12-02)
      const nr = noneOf(r, k).filter(here);  // 49장(11-22 사용자 '1번 권장대로'): 근거 구절을 못 찾은 문장은 칠하지 않고 이 할 일 하나에 모음
      // 12-02 plan T1: 가드레일(20.3) 대조를 못 넘은 채운 문장 — 위 둘·수·조문에 안 걸려 확인 없이 복사되던 41문장(verify/dbg/guard_cover.py)
      const gf = ((r.fill_fail || {})[k] || []).filter(here).filter((x) => !fr.some((y) => y.s === x.s) && !nr.some((y) => y.s === x.s));
      const risky = fr.length || nr.length || gf.length || lines.some((L) => L.y === k && RISK.test(L.raw.replace(NEED, "")));
      if (!risky) continue;
      const key = "cmp" + k, sg = sig(s1[k]), ok = seenR[key] === sg;  // 요지마다 하나(48장: '숫자·조문 대조'와 '맞춰 볼 문장'을 합침)
      const gone = [...fr, ...nr, ...gf].filter((x) => !lines.some((L) => L.y === k && L.raw.includes(x.s))).length;
      out.push({ must: !ok, label: `요지 ${k} 근거 확인`, title: [fr.length ? `빨간 점선 문장 ${fr.length}개는 근거와 어긋날 수 있어요.` : "", nr.length ? `AI가 쓴 문장 ${nr.length}개는 근거에서 받쳐 주는 구절을 찾지 못했어요(“${nr[0].s.slice(0, 40)}…”${nr.length > 1 ? " 등" : ""}).` : "", gf.length ? `AI가 채운 문장 ${gf.length}개는 코드 대조(근거에 없는 조문·법령명·대상 등)를 넘지 못했어요(“${gf[0].s.slice(0, 40)}…”${gf.length > 1 ? " 등" : ""}).` : "", gone ? `그중 ${gone}개는 고치셔서 다시 대조하지 못했어요.` : "", !fr.length && !nr.length && !gf.length ? "숫자나 조문이 들어 있어요." : "", "근거와 맞춰 보신 뒤 눌러 주세요"].filter(Boolean).join(" "), key, sig: sg, ok, y: k, duty: true, confirm: true, sents: [...fr, ...nr, ...gf].map((x) => x.s) });
    }
    // 11-30 검증 쪽 ①(verify/fact_check.py): 보낼 글의 판단 문장이 붙은 근거 글에 없는 수·조문·날짜·기관·대상자를 담음. 코드 대조라 '틀렸다'가 아니라 '근거에 없다'로만 말함(시험 0 Q7).
    // 처음 초안 기준. 12-02: 문장이 바뀌었어도 그 칸(요지 없으면 글 전체)을 고쳤으면 남긴다(고친 글은 다시 대조하지 않음)
    const FK = { "수": "수", "비교어": "이상·이하", "날짜": "날짜", "인용": "조문", "기관": "기관", "수범자": "대상자" };
    (HS ? [] : r.fact || []).forEach((x, i) => {
      // 리뷰(12-02) 5번: 짚은 문장이 답 칸 밖(예: C111 물음 줄)일 수 있어, 남김은 글 전체를 고쳤는지로·확인은 그 문장이 든 줄(없으면 글 전체)에 묶음
      const at = lines.find((L) => L.raw.includes(x.s)), still = !!at;
      if (!still && !edited(0)) return;
      const key = "fact" + i, sg = sig(x.s + "\n" + (at ? at.raw : text)), ok = seenR[key] === sg, tag = x.y ? `요지 ${x.y} ` : "";
      const kinds = [...new Set(x.f.map((g) => FK[g.kind] || g.kind))].join("·");
      out.push({ must: !ok, label: `${tag}근거에 없는 ${kinds}`, title: `${still ? "" : "(고친 문장 — 다시 대조하지 못함) "}“${x.s.slice(0, 60)}${x.s.length > 60 ? "…" : ""}” — ${x.f.map((g) => `${g.item}: ${g.why}`).join(" / ")}. 근거 원문과 맞춰 고치거나, 받치는 근거가 따로 있으면 확인한 뒤 눌러 주세요`, key, sig: sg, ok, y: x.y, duty: true, confirm: true, sents: [x.s] });
    });
    // 11-30 틀 v1(이력법 제17·18·26조): 초안이 단 조문이 그 물음의 칸에 해당하지 않을 수 있음(해당 없음 = 할 일), 민원 글로 모르는 조건이 있음(조건부 = 참고)
    const artOf = (x) => `「${x.law}」 제${x.no}조${x.hang ? `제${x.hang}항` : ""}`;
    // 12-01 반드시 할 일에서 참고로 내림: 해당 없음 37개를 손으로 보니 진짜 잘못 단 것 1·반쯤 5·헛경보 31(verify/frame/memo/LEDGER.md 실험 1)
    const nohit = (r.cite || []).filter((x) => x["판정"] === "해당 없음");
    if (nohit.length) out.push({ must: false, label: `조문 다시 보기 ${nohit.length}개(참고)`, title: `기계가 이 물음과 칸이 안 맞는다고 본 조문이에요. 기계 판정이라 헛경보가 많아 참고로만 보여 드려요. 조문이 그 문장 내용을 정말 말하는지만 보세요: ` + nohit.slice(0, 3).map((x) => `${x.y ? `요지 ${x.y} ` : ""}${artOf(x)}`).join(" / ") + (nohit.length > 3 ? ` 외 ${nohit.length - 3}개` : ""), key: "citenohit" });
    const cond = (r.cite || []).filter((x) => x["판정"] === "조건부");  // 기계가 정한 참고는 접어 민원당 하나로(사람 확인 설계 Q3)
    if (cond.length) out.push({ must: false, label: `조문 조건 ${cond.length}개 보기`, title: `민원 글만으로는 알 수 없는 조건이 있는 조문이에요. 답에 '~라면' 조건을 적었는지 보세요: ` + cond.slice(0, 3).map((x) => `${artOf(x)} — ${x["까닭"] || ""}`).join(" / ") + (cond.length > 3 ? ` 외 ${cond.length - 3}개` : ""), key: "citecond" });
    // 50장 1~2순위(11-22 조사): 법정 요건·막다른 답. 막는 것은 요청 거부인데 구제절차가 없는 것(R2) 하나, 나머지는 눌러 넘기는 표시. 규칙 원본 pipeline/legal_check.SCREEN
    const sl = slotsOf(lines);
    Sd.legalChecks(out_ ? [] : Object.keys(sl).sort((a, b) => a - b).map((k) => sl[k]), text, out_).filter((v) => !(HS && v.rule === "R2")).forEach((v, i) => {
      const key = `law${v.rule}${v.y || ""}${v.rule === "R8" ? i : ""}`, sg = v.rule === "R2" ? sig(sl[v.y]) : null, ok = sg ? seenR[key] === sg : !!seenR[key], tag = v.y ? `요지 ${v.y} ` : "";  // R2는 책임 문장(12-02): 확인을 그 칸 글에 묶음
      const L = { R2: [`${tag}거절하는 답 확인`, `요청을 들어드릴 수 없다는 답("${v.hit}")이에요. 정말 거부라면 그 이유(근거 조문)와 이의를 낼 수 있는 길(이의신청·행정심판 등)을 함께 알려야 해요(민원 처리에 관한 법률 제27조). 거부가 아니거나 써 넣었으면 눌러 주세요`],
                  G1: [`${tag}갈 곳 안내 보기`, `"${v.hit}"로 끝나는데, 그럼 어디에 무엇을 물으면 되는지가 없어요. 다른 기관이나 다른 방법이 있으면 같이 적어 주세요. 확인했으면 눌러 주세요`],
                  R4: ["갈 곳 안내 보기", "다른 기관 소관이라고 답했는데 어느 기관에 물으면 되는지가 없어요. 소관 기관이나 문의처를 적어 주세요(민원 처리에 관한 법률 제16조: 다른 기관 소관이면 그 기관으로 이송). 확인했으면 눌러 주세요"],  // 12-07 바로잡음(plan_1207b T1): 제21조는 아홉 가지 처리 예외용
                  R6: ["이송 받는 기관 적기", `'${v.hit}' 가까이에 받는 기관 이름이 없어요. 어느 기관으로 보냈는지 적어 주세요`],
                  R8: ["날짜·시각 꼴 보기", `'${v.hit}' → 공문서는 날짜를 '2026. 11. 16.' 꼴로, 시각은 24시각제(15:00)로 써요`] }[v.rule];
      out.push({ must: v.must && !ok, label: L[0], title: L[1], key, confirm: v.must, ...(sg ? { sig: sg, ok, duty: true, y: v.y } : {}) });
    });
    // 12-09 사용자 1: '내 연락처 넣기' 할 일 뺌(연락처는 계정에서)
    // 11-12 사용자: '첨부에 업무 물음 없음 확인'·'업무 외 맞는지 확인'·'근거와 대조해 읽기'·'첨부 n개 확인'·'놓쳤을 수 있는 요구'·초안 검사 남은 것·'요지 n 답 쓰기/근거 확인'(여백 표지 포함) 뺌. 업무 외 확인은 정형 안내 끝 [검토 필요] 표시가 복사를 막아 맡음
    return out;
  }

  // ── 복사 기록(옛 staff.js trail·log) ──
  // 12-02 사람 검토 결정 3(담당자 결정을 판정기 사람 정답으로)·어긋남 점검 5: 누가·어떤 판·그때 남은 할 일·책임 문장마다 확인했는지·근거를 띄웠는지·보낸 글에서 그 문장이 어떻게 됐는지.
  // 문장 운명: 보낸 글에 그대로 / 글자 겹침 절반 넘는 문장이 있으면 고침 / 없으면 뺌(코드로 잼, 사람 판단은 '확인'이 맡음)
  function fateOf(s, final) {
    const RT = SEND().REFTAG, N = (t) => (t || "").replace(RT, "").replace(/\s+/g, ""), a = N(s), F = N(final); if (!a) return "뺌"; if (F.includes(a)) return "그대로";
    const bg = (t) => new Set([...t].map((_, i) => t.slice(i, i + 2)).filter((x) => x.length === 2)), A = bg(a);
    const best = Math.max(0, ...(final || "").split(/(?<=[.다])\s+|\n+/).map((x) => { const B = bg(N(x)); let n = 0; A.forEach((g) => { if (B.has(g)) n++; }); return n / Math.max(1, A.size); }));
    return best >= 0.5 ? "고침" : "뺌";
  }
  // ctx.ev: 요지별 근거를 띄운 시각(EVSEEN[r.id]), ctx.opened: 민원을 처음 연 시각(OPENED[r.id]), ctx.meta: STAFF_META
  function trail(text, final, r, ctx) {
    const f = findings(text, r, ctx), ev = ctx.ev || {}, t0 = ctx.opened || Date.now(), c = ctx.contact || {}, M = ctx.meta || {};
    return { who: { dept: c.dept, name: c.name }, ver: { run: M.run, draft: stampOf(r), built: M.started || null }, edited: text !== (r.draft || ""),
      left: [...f.filter((x) => x.must).map((x) => ({ key: x.key || null, label: x.label })), ...SEND().sendableText(text, c).left.map((label) => ({ key: "send", label }))],  // 리뷰 9번: 보낼 글 검사에서 남은 것도
      duty: f.filter((x) => x.duty).map((x) => ({ key: x.key, y: x.y || null, ok: !!x.ok, ev_secs: x.y && ev[x.y] ? Math.round((ev[x.y] - t0) / 1000) : null, sents: (x.sents || []).map((s) => ({ s, fate: fateOf(s, final) })) })),
      cites: (r.cite || []).map((x) => ({ y: x.y || null, law: x.law, no: x.no, hang: x.hang || null, mark: x["판정"] })) };
  }
  const noV = (o) => { const { _v, ...rest } = o || {}; return rest; };  // 리뷰 11번: 판 도장은 근거 판단표에 섞지 않음(판은 ver 칸)
  // 복사·안 씀 기록 한 건(서버 /api/feedback 또는 시연판 staff:log). ctx.text: 지금 판면 글, ctx.reasons: 안 씀 까닭(체크한 값), ctx.refv: 근거 판단(REFV[r.id]).
  // 사람 확인 판단(hitl)은 화면이 dump로 붙인다.
  function logRecord(decision, final, note, r, ctx) {
    const rec = { cid: r.id, run: (ctx.meta || {}).run, decision, final, note: note || "", draft: r.draft, ...trail(ctx.text, final, r, ctx),
      reasons: ctx.reasons || [], refs: noV(ctx.refv), seen: noV(ctx.seen), secs: Math.round((Date.now() - (ctx.opened || Date.now())) / 1000) };
    { const P0 = parse(r.draft || ""), P1 = parse(final || ""), J = (P, k) => P.filter((x) => x.y === k).map((x) => x.raw).join("\n"),
        RT = SEND().REFTAG, N = (s) => s.replace(RT, "").replace(/\s+/g, " ").trim();  // 11-19(43.3): 보낼 글은 [참고 n]을 지운 글이라 양쪽 다 표시를 떼고 비교(전에는 표시 있는 칸이 늘 '고침')  // 11-18 21번: 칸 단위 기록(그대로/고침)
      rec.slots = {}; for (let k = 1; k <= (r.items || []).length; k++) rec.slots[k] = N(J(P0, k)) === N(J(P1, k)) ? "그대로" : "고침"; }
    return rec;
  }

  // ── 판단 기록(옛 hitl.js) ──
  // 판단 한 건. base: {role, cid, stamp}, o: 카드·값·까닭 등(HITL.record 칸) + pastUids(그 주장이 기댄 지난 답 uid)
  const record = (base, o) => { const r = H().record({ ...base, ...o }); if (o.pastUids) r.pastUids = o.pastUids; return r; };
  // 복사 기록에 붙는 그 민원의 판단 묶음. ctx.raw: 판면 글, ctx.role: 지금 역할
  function dump(S, cid, decision, ctx) { return { decision, raw: ctx.raw, role: ctx.role, shown_at: S.t0[cid] ? new Date(S.t0[cid]).toISOString() : null, copied_at: new Date().toISOString(), overall: { "그대로 씀": "보냄", "고쳐 씀": "고쳐 보냄", "안 씀": "돌려보냄", "남은 채 복사": "남은 채 복사" }[decision] || decision, q: S.q[cid] || null, so: S.so[cid] || null, kind: S.kind[cid] ?? 0, dec: S.dec[cid] || {}, records: S.log.filter((x) => x.cid === cid) }; }
  // 환류 들여오기 꼴(site/hwanryu.py ingest_payload): records + cases{cid: {refs(요지별 지난 답 uid = 계보), texts[ai·dept·final + 역할·시각·seeded]}}.
  // 세 판은 시연판 흐름(F = DEMO_FLOW.S)의 제출안·최종안. 가상 시작 상태(seeded)는 표시만 하고 들여오기에서 빠진다. 흐름이 없으면(서버판 혼자 쓰기) 복사 기록(logs = staff:log)의 원문을 최종으로
  function cases(S, D, F, logs, role) {
    const out = {}, iso = (t) => new Date(t).toISOString();
    const ids = new Set([...S.log.map((x) => x.cid), ...(F ? Object.keys(F.items).filter((k) => F.items[k].sub || F.items[k].final) : [])]);
    ids.forEach((cid) => { const r = D.find((x) => x.id === cid); if (!r) return;
      // 계보 = 초안이 실제로 기댄 지난 답([참고 n] 번호가 있는 것)만. 번호 없는 줄은 화면용 추가 재료(refs_more)라 초안 입력이 아님(12-04 끝에서 끝까지 점검: C012가 화면용 C002-1로 G4에 잘못 걸림)
      const refs = Object.fromEntries(Object.entries(r.refs || {}).map(([y, L]) => [y, L.filter((u) => u.n != null).map((u) => u.uid)]));
      const texts = [{ kind: "ai", text: r.draft || "", at: new Date(0).toISOString() }], it = F && F.items[cid];
      if (it && it.sub) texts.push({ kind: "dept", text: it.sub.text, role: it.dept || "", at: iso(it.sub.at), seeded: !!it.sub.seeded });
      if (it && it.final) texts.push({ kind: "final", text: it.final.text, role: (S.log.slice().reverse().find((x) => x.cid === cid && x.card === "확정" && x.value === "확정") || {}).role || "고객소통처", at: iso(it.final.at), seeded: !!it.final.seeded });
      else if (!F) { const l = (logs || []).filter((x) => x.cid === cid && x.hitl && x.hitl.raw).pop(); if (l) texts.push({ kind: "final", text: l.hitl.raw, role: l.hitl.role || role, at: iso(l.at) }); }
      out[cid] = { refs, texts }; });
    return out;
  }

  return { sig, stampOf, CT_SLOTS, REF, NEED, FILLK, needKind, needKinds, INTERNAL, kindOf, parse, riskOf, noneOf,
    hitlBlank, bodySig, slotSig, hitlFindings, findings, fateOf, trail, logRecord, record, dump, cases };
})();
if (typeof module !== "undefined") module.exports = STAFF_CORE;
