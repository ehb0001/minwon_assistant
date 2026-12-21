// 사람 확인(HITL) 규칙(12-04 tasks/plan_1204.md). 화면 없이 도는 순수 함수 — hitl.js(화면)와 hitl.test.js가 같이 쓴다.
// 설계 원본: research_notes/판단 카드 설계 근거/0_카드설계.md + 7_반대검토.md 5절(권장 나눔, 0과 다르면 이쪽), 법정 요건: research_notes/민원 처리 요소/정답 정의_1204.md
const HITL = (() => {
  const REF = /\s?\[(?:참고|자료|법)\s*\d+(?:\s*,\s*(?:참고|자료|법)?\s*\d+)*\]/g;
  const NEED = /\[(?:확인\s*필요|담당자\s*기입)[^\]]*\]/g;
  const ANS = /^\s*(?:-|□)?\s*\(답변[^)]*\)\s*/;
  const sig = (s) => { let h = 0; s = s || ""; for (let i = 0; i < s.length; i++) h = (Math.imul(h, 31) + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  // 마침표 뒤에 붙은 [참고 n]·(「법」 제n조) 표시까지 한 문장으로 보고 그 뒤에서 끊음(12-04 화면 확인: "…있습니다.[참고 2] 따라서 …"가 한 덩어리였음)
  const sents = (t) => (t || "").split(/(?<=[.?!다](?:\s?\[(?:참고|자료|법)[^\]]*\]|\([^)]*\))*)\s+|\n+/).map((s) => s.trim()).filter((s) => s.length > 1);
  const norm = (s) => String(s || "").replace(REF, "").replace(NEED, "").replace(/\s+/g, "").replace(/[.。]$/, "");
  const same = (a, b) => { const x = norm(a), y = norm(b); if (!x || !y) return false; return x === y || x.includes(y.slice(0, 30)) || y.includes(x.slice(0, 30)); };
  const hangul = (s) => (s.match(/[가-힣]/g) || []).length;

  // ── J1 빠진 물음: 원문 문장마다 걸린 요지 번호, 안 걸린 문장, '답변 방식' 요청 ──
  const GREET = /^(?:안녕|수고|감사|고맙|잘\s*부탁|부탁\s*드립니다|읽어\s*주셔서)/;
  function qmap(body, items) {
    const out = [], re = /[^.?!\n]+(?:[.?!]+|\n|$)/g; let m;
    while ((m = re.exec(body || ""))) {
      const t = m[0].trim(); if (!t) continue;
      const a = m.index + m[0].indexOf(t), b = a + t.length, ys = [];
      (items || []).forEach((it, i) => (it.quotes || []).forEach((q) => (q.spans || []).forEach((sp) => {
        if (sp.f === "body" && sp.a < b && sp.b > a && !ys.includes(i + 1)) ys.push(i + 1); })));
      out.push({ a, b, t, ys, minor: hangul(t) < 6 || GREET.test(t) });
    }
    const howto = []; (items || []).forEach((it, i) => (it.quotes || []).forEach((q) => { if (q.role === "답변 방식" && q.text) howto.push({ y: i + 1, text: q.text }); }));
    return { sents: out, unlinked: out.filter((s) => !s.ys.length && !s.minor), howto };
  }

  // ── 요지 답 칸: 문장 나누기와 책임 주장 ──
  // 책임 주장(0 §1.1): 결론(된다·안 된다·해야 한다)·조문·숫자·기한·의무자·거절. 애매하면 책임 주장 쪽(7 고칠 것 4-3)
  const NONRESP = /(?:안녕|감사합니다|궁금하신\s*사항|문의하여\s*주시|문의해\s*주시|연락\s*주시|도움이\s*되|양해|참고하시기\s*바랍니다|확인하시기\s*바랍니다|바랍니다\.?$)/;
  const STRONG = /제\s*\d+\s*조|\d|됩니다|되지\s*않|않습니다|아닙니다|없습니다|있습니다|해야|하여야|대상|의무|금지|불가|해당|가능|필요|과태료|처벌/;
  const CONCL = /(?:됩니다|되지\s*않습니다|않습니다|아닙니다|없습니다|있습니다|해야\s*합니다|하여야\s*합니다|대상(?:입니다|이\s*아닙니다)|해당(?:합니다|하지\s*않습니다|됩니다))[.)\]\s]*$/;
  // '소관'을 말하는 문장(기관 안내)은 책임 주장·결론으로 본다(빈칸 가이드 설계 2판 9: 기관 안내 문장이 카드 검사를 그냥 지나가던 것)
  const isResp = (s) => /소관/.test(s) || (!(NONRESP.test(s) && !/제\s*\d+\s*조|\d/.test(s)) && STRONG.test(s));
  const isConcl = (s) => /소관/.test(s) || CONCL.test(s.replace(REF, "").replace(/\s*\([^)]*\)\s*$/, "").trim());
  // 12-07 밤 통합 초안(u2, pipeline/unified): '(질의)' 줄 없이 '□ (답변1·2)' 묶음 머리로 쓴 답. 그런 글에서만 묶음 번호로 요지를 가른다.
  // '(질의/민원 요지)' 줄이 하나라도 있으면 옛 규칙 그대로(옛 초안·담당자 답은 바뀌지 않음). 묶음 하나가 여러 요지를 함께 답하면 그 요지들 칸에 같은 글이 보인다.
  const QHEAD = /^\s*(?:-|□)?\s*\((?:질문|질의|민원\s*요지)[^)]*\)/;
  const GHEAD = /^\s*□\s*\(답변\s*([\d·,\s]*)\)/;
  const grouped = (text) => { const L = String(text || "").split("\n"); return !L.some((l) => QHEAD.test(l)) && L.some((l) => GHEAD.test(l)); };
  function groupYs(text) {  // 줄마다 그 줄이 속한 요지 번호들(틀 줄·첫 머리 앞은 [])
    let cur = [];
    return String(text || "").split("\n").map((raw) => {
      const m = raw.match(GHEAD);
      if (m) cur = (m[1].match(/\d+/g) || ["1"]).map(Number); else if (/^\s*[1-4]\.\s/.test(raw)) cur = [];
      return cur;
    });
  }
  function slotOf(text, y) {  // 요지 y의 (답변) 칸 글. staff.js parse()와 같은 규칙: '(질의/민원 요지)' 줄마다 y가 하나씩 오름
    if (grouped(text)) { const G = groupYs(text); return String(text).split("\n").filter((raw, i) => G[i].includes(y)).map((raw) => raw.replace(ANS, "")).join("\n"); }
    let k = 0; const out = [];
    (text || "").split("\n").forEach((raw) => {
      if (/^\s*(?:-|□)?\s*\((?:질문|질의|민원\s*요지)[^)]*\)/.test(raw)) { k++; return; }
      if (/^\s*[1-4]\.\s/.test(raw)) return;
      if (k === y) out.push(raw.replace(ANS, ""));
    });
    return out.join("\n");
  }
  const NUM = /\d+(?:[.,]\d+)*\s*(?:개월|년|일|시간|%|퍼센트|만\s*원|원|kg|g|두|마리|회|번|명|㎡|개)?/g;
  const numsOf = (s) => [...String(s || "").replace(REF, "").replace(/제\s*\d+\s*조(?:의\s*\d+)?(?:\s*제?\s*\d+\s*항)?(?:\s*제?\s*\d+\s*호)?/g, "").matchAll(NUM)].map((m) => m[0].replace(/\s+/g, "")).filter((n) => /\d/.test(n));
  const refNos = (s) => { const o = []; for (const m of String(s).matchAll(REF)) for (const n of m[0].matchAll(/\d+/g)) o.push(+n[0]); return [...new Set(o)]; };

  // 문장 하나의 판정(코드가 아는 것만): ok = 판정기가 받침 구절을 찾음, none = 못 찾음, red = 반대·지어낸 조문, na = 판정기가 보지 않음(58%, 12-04 잼)
  function verdictOf(r, y, s) {
    const k = String(y), f = (a) => ((r[a] || {})[k] || []).find((x) => same(x.s, s));
    const red = f("fill_risk"); if (red) return { v: "red", why: red.why || "" };
    const ok = f("fill_ok"); if (ok) return { v: "ok", q: ok.q || "", src: ok.src || "" };
    if (f("fill_none")) return { v: "none" };
    return { v: "na" };
  }
  // 출처(0 §3): 과거 답 [참고 n] → 번호·날짜·상태·그대로/숫자만 다름/고쳐 옴, 조문 인용, 없으면 AI
  function sourceOf(r, y, s) {
    const refs = ((r.refs || {})[String(y)] || []), ns = refNos(s), out = [];
    ns.forEach((n) => { const u = refs.find((x) => x.n === n); if (!u) return;
      const st = ((r.pstat || {})[u.uid] || {}).s || "";
      const hit = sents(u.a || "").find((x) => norm(x) === norm(s)), near = hit ? null : sents(u.a || "").find((x) => same(x, s));
      const how = hit ? "그대로" : near ? (norm(near).replace(/\d/g, "") === norm(s).replace(/\d/g, "") ? "숫자만 다름" : "고쳐 옴") : "고쳐 옴";
      out.push({ kind: "past", n, uid: u.uid, date: u.date || "", status: st, how, q: u.q || "" }); });
    const law = [...String(s).matchAll(/「([^」]{2,40})」\s*제\s*(\d+)\s*조(?:의\s*(\d+))?/g)].map((m) => ({ kind: "law", law: m[1], no: m[2] + (m[3] ? "의" + m[3] : "") }));
    return [...out, ...law];
  }
  // 요지 하나의 주장 목록
  function claims(r, text, y) {
    const slot = slotOf(text, y).replace(NEED, " ");
    return sents(slot).filter((s) => hangul(s) >= 6).map((s, i) => {
      const resp = isResp(s), concl = resp && isConcl(s), v = verdictOf(r, y, s), src = sourceOf(r, y, s);
      const qNums = v.q ? numsOf(v.q) : [];
      const nums = numsOf(s).map((n) => ({ n, inQuote: qNums.includes(n) }));
      // 사람이 받침 구절을 직접 골라야 하는 주장(7 막음 2: "요지 안의 주장은 모두 근거와 함께 보이게, 단추는 짚힌 주장에만", 막음 2-3: 법적 결론은 구절을 직접 고름):
      // 법적 결론 + 짚힌 주장(반대 판정·보류된 지난 답에서 옴). 나머지는 판정 범주와 함께 보이고 요지 결정 하나에 묶임. 조문은 판단 재료(기계 확인), 숫자는 고칠 안이 따로 맡음.
      // 12-04 잼: 책임 주장 전부에 고르기를 걸면 요지당 3.32개(민원당 약 7.6)라 실패선('더 귀찮게 보임')에 걸림 → 이 규칙으로 요지당 2.00, 민원당 중앙 4·상위 10% 9
      const pick = resp && (concl || v.v === "red" || src.some((x) => x.kind === "past" && x.status === "보류"));
      const { src: qsrc, ...vv } = v;  // 판정기가 찾은 구절의 출처(qsrc)와 문장의 출처 목록(src)을 가름
      return { i, s, id: sig(s), resp, concl, ...vv, qsrc: qsrc || "", src, nums, pick };
    });
  }
  // 받쳐 줄 수 있는 원문 구절 후보(고르기 목록). 판정기가 찾은 구절은 맨 앞이되 미리 고르지 않는다(도장 찍기 방지, 7 막음 2)
  function passages(r, y) {
    const k = String(y), out = [], seen = new Set(), add = (p) => { const key = norm(p.text); if (!key || seen.has(key)) return; seen.add(key); out.push({ ...p, id: sig(p.src + "|" + p.text) }); };
    ((r.fill_ok || {})[k] || []).forEach((x) => x.q && add({ kind: "AI가 찾은 구절", src: x.src || "", text: x.q }));
    const m = (r.mat || {})[k];
    (m ? m.arts : []).forEach((a) => String(a.clause || "").split("\n").map((l) => l.trim()).filter((l) => hangul(l) >= 6).forEach((l) => add({ kind: "조문", src: `「${a.law}」 제${a.no}조${a.hang ? `제${a.hang}항` : ""}`, text: l, eff: a.eff || "" })));
    (r.laws || []).forEach((a) => String(a.text || "").split("\n").map((l) => l.trim()).filter((l) => hangul(l) >= 6).slice(0, 8).forEach((l) => add({ kind: "조문 후보", src: `「${a.law}」 제${String(a.no).replace(/^(\d+)의(\d+)$/, "$1조의$2").replace(/^(\d+)$/, "$1조")}`, text: l, eff: "" })));  // 빈칸 가이드에서 고른 조문 후보를 카드 받침으로 이을 수 있게(설계 2판 9)
    // 12-07: 동료 조문 나무 검색 줄(r.tree, 요지 글이 같은 요지만). 이미 있는 줄이면 꼬리(tree·why·top)만 붙이고, 없으면 '조문 후보'로 더함. 순서는 lib/cite.ts
    ((r.tree || {})[k] || []).forEach((t) => {
      const key = norm(t.line), old = out.find((o) => norm(o.text) === key && (o.kind === "조문" || o.kind === "조문 후보"));
      if (old) { if (!old.tree || (t.label === "직접" && old.tree !== "직접")) Object.assign(old, { tree: t.label, why: t.why, top: !!t.top }); return; }
      if (out.some((o) => o.treeOnly && norm(o.text) === key)) return;
      const src = `「${t.law}」 제${String(t.no).replace(/^(\d+)의(\d+)$/, "$1조의$2").replace(/^(\d+)$/, "$1조")}`;  // AI가 찾은 구절과 글이 같아도 조문 칸에 따로 둠(조문 고르기 후보)
      seen.add(key); out.push({ kind: "조문 후보", src, text: t.line, eff: "", tree: t.label, why: t.why, top: !!t.top, treeOnly: true, id: sig("tree|" + src + "|" + t.line) });
    });
    ((r.refs || {})[k] || []).forEach((u) => sents(u.a || "").filter((s) => hangul(s) >= 8).slice(0, 6).forEach((s) => add({ kind: "과거 답", src: `${u.uid} (${u.date || "날짜 없음"})${((r.pstat || {})[u.uid] || {}).s ? " " + r.pstat[u.uid].s : ""}`, text: s, uid: u.uid })));
    return out;
  }
  // 과거 답 "같은 경우인가"(7 막음 3-2): 요지마다 한 번, 과거 물음을 이번 요지 옆에
  // a1 = 그때 답의 첫 문장(0 J2 "같은 물음의 과거 답 결론 한 줄과 날짜")
  const pastOf = (r, y) => ((r.refs || {})[String(y)] || []).map((u) => ({ n: u.n, uid: u.uid, date: u.date || "", q: u.q || "", a1: (sents(u.a || "").find((s) => hangul(s) >= 8) || "").slice(0, 160), concl: String(u.concl || "").slice(0, 200), status: ((r.pstat || {})[u.uid] || {}).s || "", why: ((r.pstat || {})[u.uid] || {}).w || [] }));
  // 판정기 결과는 순서를 정하는 데만 씀(7 고칠 것 7-4): 반대 > 못 찾음·검사 안 한 결론 > 나머지
  const riskOf = (r, text, y) => claims(r, text, y).reduce((n, x) => n + (x.v === "red" ? 100 : 0) + (x.resp && x.concl && x.v !== "ok" ? 10 : 0) + (x.resp && x.v !== "ok" ? 1 : 0), 0);

  // 단서를 잘라 낸 인용(7 고칠 것 10): 인용한 항에 '다만'이 있는데 그 항을 단 문장에 단서가 없음
  function provisoCuts(r, text, y) {
    const m = (r.mat || {})[String(y)]; if (!m) return [];
    const slot = slotOf(text, y), out = [];
    m.arts.forEach((a) => { const pm = String(a.clause || "").match(/다만[,，]?\s*([^.]{4,120})/); if (!pm) return;
      const hit = sents(slot).find((s) => s.includes(`제${a.no}조`) && (!a.hang || s.replace(/\s/g, "").includes(`제${a.hang}항`)));
      if (hit && !/다만|단서|예외|그러하지\s*아니/.test(slot)) out.push({ art: `「${a.law}」 제${a.no}조${a.hang ? `제${a.hang}항` : ""}`, proviso: "다만, " + pm[1].trim(), s: hit, id: sig(a.law + a.no + a.hang + hit) }); });
    return out;
  }
  // 판을 모르는 인용(7 고칠 것 9): 고시·지침·말뭉치 밖은 닫힌 쪽 — 사람이 원문을 보고 시행일을 적어야 함
  const unknownEd = (r, y) => (((r.mat || {})[String(y)] || {}).arts || []).filter((a) => a.out).map((a) => ({ art: `「${a.law}」 제${a.no}조${a.hang ? `제${a.hang}항` : ""}`, why: a.why_bad || "", id: sig("ed" + a.law + a.no + a.hang) }));

  // ── 요지 결정(7 막음 2: 요지마다 결정 하나) ──
  const VALUES = ["맞음", "고침", "틀림", "모름"];
  // 받침 구절을 골라야 하는 주장: pick 표시된 것 + 지난 답이 '다른 경우'면 그 답에서 온 책임 주장 전부
  // 받침을 고르는 것은 큰 사고만: AI 검사가 근거와 반대일 수 있다고 본 책임 주장과 틀림 후보(보류) 지난 답에서 온 주장(옛 '가벼운 판').
  //   12-11 사용자 1: 두 판(가벼움·빡셈) 갈래와 빡센 판 전용 '읽은 자리 짚기'·시행일 확인은 지움(옛 판은 verify site/staff에 남음)
  const lightPick = (x) => x.resp && (x.v === "red" || x.src.some((z) => z.kind === "past" && z.status === "보류"));
  const needPick = (c, st) => c.filter((x) => lightPick(x) || (x.resp && st.pastSame === "다름" && x.src.some((z) => z.kind === "past")));
  // st = { picks: {claimId: passageId|"del"}, pastSame: "같음|다름|안 씀", ed: {id: "YYYY-MM-DD"}, prov: {id: true} }
  // opt.blanks: 그 요지 칸에 남은 [담당자 기입] 수(빈칸 먼저, 두 번 판단하지 않게), opt.P: 받침 후보(결론 주장의 받침으로 지난 답은 안 됨 — 정답 정의_1204)
  function validate(value, reason, c, st, past, prov, ed, edited, opt = {}) {
    if (!VALUES.includes(value)) return "결정을 골라 주세요";
    if ((value === "틀림" || value === "모름") && !(reason || "").trim()) return `${value}은 까닭을 적어 주세요`;
    if (value === "고침" && !edited) return "고침은 이 요지 답을 고친 뒤에 고를 수 있어요";
    if ((value === "맞음" || value === "고침") && opt.blanks) return `이 요지 답에 빈칸 ${opt.blanks}개가 남아 있어요. 빈칸을 먼저 채워 주세요`;
    if ((value === "맞음" || value === "고침") && opt.P) { const kindOf = (id) => (opt.P.find((p) => p.id === id) || {}).kind;
      const bad = c.filter((x) => x.concl && kindOf((st.picks || {})[x.id]) === "과거 답"); if (bad.length) return `결론 ${bad.length}개의 받침이 지난 답이에요. 지난 답은 참고일 뿐 결론 근거가 아니니 조문을 골라 주세요`; }
    if (value === "맞음" || value === "고침") {
      if (past.length && !(st.pastSame)) return "지난 답이 이번 물음과 같은 경우인지 먼저 골라 주세요";
      const left = needPick(c, st).filter((x) => !(st.picks || {})[x.id]);
      if (left.length) return `받쳐 주는 구절을 고르지 않은 주장이 ${left.length}개 있어요`;
      const pl = prov.filter((p) => !(st.prov || {})[p.id]); if (pl.length) return `단서(다만 …)를 확인하지 않은 인용이 ${pl.length}개 있어요`;
    }
    return null;
  }
  const settles = (value) => value === "맞음" || value === "고침";  // 복사·제출을 막지 않는 결정. 틀림·모름은 남음

  // ── 고칠 안 줄(7 고칠 것 1): 적용 / 무시(사유). 법령 이름 불명은 무시 못 함(memoQ '오류는 무시 못 함') ──
  const LAYER = { "시행령": "시행령", "시행규칙": "시행규칙", "법": "" };
  function fixes(r, text) {
    const out = [];
    (r.fact || []).forEach((x) => x.f.forEach((g) => {
      const at = text.includes(x.s);
      if (g.kind === "인용" && /법령명 불명/.test(g.why || "")) {
        const no = ((g.item || "").match(/제(\d+(?:의\d+)?)조/) || [])[1], lay = /시행규칙/.test(g.item) ? "시행규칙" : /시행령/.test(g.item) ? "시행령" : "법";
        const arts = Object.values(r.mat || {}).flatMap((m) => m.arts || []);
        const cand = arts.find((a) => String(a.no) === no && (lay === "법" ? !/시행령|시행규칙/.test(a.law) : a.law.endsWith(lay)));
        const from = (x.s.match(/(?:동법|같은\s*법|법)\s*(?:시행령|시행규칙)?(?=\s*제\s*\d)/) || [])[0];
        out.push({ kind: "법령 이름", y: x.y, s: x.s, from: from || "", to: cand ? `「${cand.law}」` : "", at, ignorable: false, id: sig("fx" + x.s + g.item),
          say: cand && from ? `'${from}'를 '「${cand.law}」'로 고칠 안이 있어요` : `어느 법령인지 이름이 분명하지 않아요(${g.item}). 정식 이름으로 고쳐 주세요` });
      } else if (g.kind === "수" || g.kind === "비교어") {
        out.push({ kind: "숫자", y: x.y, s: x.s, from: g.item, to: "", hint: g.why, at, ignorable: true, id: sig("fx" + x.s + g.item), say: `'${g.item}' — ${g.why}` });
      } else {
        out.push({ kind: "근거에 없음", y: x.y, s: x.s, from: g.item, to: "", hint: g.why, at, ignorable: true, id: sig("fx" + x.s + g.item), say: `'${g.item}' — ${g.why}` });
      }
    }));
    // 같은 문장 두 번 → 뒤 문장 지움
    const seen = {}; sents(text.replace(NEED, "")).filter((s) => hangul(s) >= 10).forEach((s) => { const k = norm(s); if (seen[k]) out.push({ kind: "같은 문장 두 번", y: 0, s, from: s, to: "", at: true, ignorable: true, id: sig("dup" + k), say: "같은 문장이 두 번 있어요. 뒤 문장을 지울 안이 있어요" }); seen[k] = true; });
    return out;
  }
  function applyFix(text, fx) {  // 적용: 법령 이름은 그 문장 안에서만 바꿈, 같은 문장 두 번은 마지막 것을 지움
    if (fx.kind === "법령 이름" && fx.from && fx.to && text.includes(fx.s)) return text.replace(fx.s, fx.s.replace(fx.from, fx.to));
    if (fx.kind === "같은 문장 두 번") { const i = text.lastIndexOf(fx.s); if (i > text.indexOf(fx.s)) return text.slice(0, i) + text.slice(i + fx.s.length).replace(/^\s/, ""); }
    return null;
  }

  // ── 거절(7 고칠 것 11): 넓게 알아보고, 구제절차는 고정 문구 ──
  const REFUSE = /할\s*수\s*없|어렵습니다|어려운\s*점|불가|해당하지\s*않|대상이\s*아니|대상에\s*해당하지|허용되지\s*않|인정되지\s*않|수용하기\s*어렵|반영하기\s*어렵|받아들이기\s*어렵|처리할\s*수\s*없/;
  // 민원처리법 제27조③ "거부하는 경우에는 거부 이유와 구제절차를 함께 통지". 질의·건의 민원의 구제절차 문구는 법령·내규에 없음(정답 정의_1204 5절, 기관에 물음) → 기관 확인 전 임시 문구
  const REMEDY = "이 답변에 다른 의견이 있으시면 국민신문고나 우리 원 고객소통처로 다시 문의하실 수 있으며, 이 답변이 처분에 해당하는 경우에는 「행정심판법」에 따른 행정심판이나 「행정소송법」에 따른 행정소송을 청구하실 수 있습니다.";
  const REMEDY_NOTE = "기관 확인 전 임시 문구(질의·건의 민원을 거부할 때 안내할 구제절차는 법령·내규에 정해진 문구가 없어 기관에 묻는 중)";
  function refusals(r, text) {
    if (r.group === "업무 외") return [];
    const out = []; (r.items || []).forEach((_, i) => { const y = i + 1, slot = slotOf(text, y), m = slot.match(REFUSE);
      if (m) out.push({ y, hit: m[0], hasRemedy: norm(text).includes(norm(REMEDY)), id: "ref" + y }); });
    return out;
  }
  // 업무 외로 처리하지 않을 때(법 제21조 처리 예외는 사유 통지, 소관 아님은 이송·안내): 사유와 갈 곳이 글에 있나
  const outReason = (r, text) => r.group !== "업무 외" ? null : { reason: /소관|업무(?:가|\s*범위)?\s*아니|업무에\s*해당하지|처리하지\s*아니|처리할\s*수\s*없/.test(text), where: /기관|부처|청|원|센터|공단|시청|군청|구청|도청|☎|전화|누리집|홈페이지/.test(text.replace(/우리\s*원/g, "")) };

  // ── 처리기간(시행령 제14·15·16조, 법 제19조②: 6일 이상은 일 단위·첫날 산입·토요일·공휴일 제외) ──
  const KINDS = [
    { k: "질의(제도·절차)", days: 7, law: "시행령 제14조제2호" },
    { k: "질의(법령 해석)", days: 14, law: "시행령 제14조제1호" },
    { k: "건의", days: 14, law: "시행령 제15조" },
    { k: "고충", days: 7, law: "시행령 제16조①" },
  ];
  function dueOf(received, days) {  // 공휴일 목록은 넣지 않았음 → 화면에 '공휴일은 달력으로 확인' 표시
    const d = new Date(String(received).slice(0, 10) + "T00:00:00Z"); if (isNaN(d)) return "";
    let n = 0; for (;;) { const w = d.getUTCDay(); if (w !== 0 && w !== 6) { n++; if (n === days) break; } d.setUTCDate(d.getUTCDate() + 1); }
    return d.toISOString().slice(0, 10);
  }
  // 연장 사유(시행령 제21조①, 2026-05-06): 넷 중 하나. ② 단순 업무과중·담당자 지정 지연·부재는 안 됨. ③ 연장 사유와 처리완료 예정일을 문서로 통지
  const EXT_REASONS = ["관계 기관·부서의 협조가 필요한 경우", "사실관계 또는 현장 확인이 필요한 경우", "천재지변이나 그 밖의 불가항력적인 사유가 발생한 경우", "그 밖에 위 세 가지에 준하는 사유가 있는 경우"];
  const EXT_BANNED = /업무\s*(?:과중|량|가\s*많|폭주)|바빠|일이\s*많|인력\s*부족|담당자\s*(?:지정|부재|공석|휴가|출장|교체|없)|지정\s*지연|부재/;
  function extCheck(code, detail) {
    if (!EXT_REASONS[code]) return "연장 사유를 법령이 정한 네 가지 중에서 선택하십시오(시행령 제21조①)";
    if (!(detail || "").trim()) return "구체적 연장 사유를 입력하십시오";
    if (EXT_BANNED.test(detail)) return "단순 업무과중, 담당자 지정 지연·부재는 연장 사유가 될 수 없습니다(시행령 제21조②, 2026-05-06 신설)";
    return null;
  }
  const extNotice = (code, detail, until) => `귀하의 민원은 「${EXT_REASONS[code]}」(${detail.trim()})에 해당하여 처리기간을 연장하게 되었습니다. 처리완료 예정일은 ${until}입니다.`;

  // ── 기록(0 §5) ──
  function record(o) {
    const req = ["role", "cid", "card", "value"]; for (const k of req) if (o[k] == null || o[k] === "") throw new Error("기록 칸 빠짐: " + k);
    return { at: o.at || new Date().toISOString(), role: o.role, cid: o.cid, y: o.y ?? null, card: o.card, value: o.value, reason: o.reason || "", edited: o.edited || "",
      shown: o.shown || null, secs: o.secs ?? null, stamp: o.stamp || "", why: o.why || "", target: o.target || "", fills: o.fills ?? null, sig: o.sig || "" };  // sig: 요지 결정이 묶인 칸 글 서명(환류 G2, 반대검토 막음 1)
  }
  // 확정자(고객소통처)는 예외만(7 고칠 것 5): 틀림·모름·고침, 무시한 고칠 안, AI→제출 차이. 같은 역할이 쓰고 확정하면 '독립 확인 없음'
  function exceptions(recs, cid, confirmRole) {
    const mine = recs.filter((x) => x.cid === cid);
    const last = {}; mine.forEach((x) => { last[x.card + "|" + (x.y ?? "") + "|" + (x.target || "")] = x; });
    const L = Object.values(last);
    const writers = new Set(mine.filter((x) => x.card !== "확정").map((x) => x.role));
    return { items: L.filter((x) => ["틀림", "모름", "고침", "무시", "돌려보냄", "미룸", "필요 없음"].includes(x.value)), independent: !(writers.size && [...writers].every((w) => w === confirmRole)), writers: [...writers] };
  }
  // 환류(7 고칠 것 8): 과거 답에서 온 주장이 틀림이면 그 과거 답을 고객소통처 승인 대기로
  const feedback = (recs) => [...new Set(recs.filter((x) => x.card === "요지" && x.value === "틀림" && Array.isArray(x.pastUids)).flatMap((x) => x.pastUids))];
  // 무작위 다시 보기(0 §6, 7 막음 3-4: 드러난 문제를 찾는 읽기로만): 날짜 씨앗으로 완료 건 하나
  const pickRandom = (ids, seed) => ids.length ? ids.slice().sort()[parseInt(sig(String(seed)), 36) % ids.length] : null;

  // ── 연습(7 고칠 것 12: 심은 오류는 연습 화면에서만, 그 자리에서 결과를 알림) ──
  function plant(text, seed) {  // 조 번호 하나를 바꾼다(없으면 숫자 하나). 돌려줌: { text, y, from, to } 또는 null
    const cands = []; let k = 0; const G = grouped(text) ? groupYs(text) : null;
    (text || "").split("\n").forEach((raw, li) => { if (G) k = G[li][0] || 0; else if (/^\s*(?:-|□)?\s*\((?:질문|질의|민원\s*요지)/.test(raw)) { k++; return; } if (!k || /^\s*[1-4]\.\s/.test(raw)) return;
      for (const m of raw.matchAll(/제\s*(\d+)\s*조/g)) cands.push({ li, a: m.index, s: m[0], n: +m[1], y: k, t: "조" }); });
    if (!cands.length) return null;
    const c = cands[parseInt(sig(String(seed)), 36) % cands.length], to = `제${c.n + 3}조`;
    const lines = text.split("\n"); lines[c.li] = lines[c.li].slice(0, c.a) + to + lines[c.li].slice(c.a + c.s.length);
    return { text: lines.join("\n"), y: c.y, from: c.s, to };
  }
  // ── 빈칸 작성 가이드(12-04 research_notes/빈칸 작성 가이드/설계_1204.md 2판) ──
  // 대상은 [담당자 기입: …] 363칸. 업무 외 메모 [확인 필요: …]는 기존 처리. 판단은 사람, 글쓰기는 틀. 기본 종류·기본 값·볼 곳 순위는 두지 않는다(반대검토: 기본 탭 27/46, 볼 곳 쓸 만함 5/20).
  const BLANK = /\[담당자\s*(?:기입|작성)\s*[:：]?\s*((?:[^\[\]]|\[[^\[\]]*\])*)\]/g;  // 작성 = lawflow 양식 이름, 안의 [2-8] 같은 대괄호 한 겹은 품음
  function blanksOf(text) {
    const out = [], lines = String(text || "").split("\n"); let k = 0; const G = grouped(text) ? groupYs(text) : null;
    lines.forEach((raw, li) => {
      if (G) k = G[li][0] || 0;
      else if (/^\s*(?:-|□)?\s*\((?:질문|질의|민원\s*요지)[^)]*\)/.test(raw)) { k++; return; }
      for (const m of raw.matchAll(BLANK)) {
        const pre = raw.slice(0, m.index).replace(ANS, "").trim(), post = raw.slice(m.index + m[0].length).trim();
        const inSentence = /^[가-힣(「]/.test(post) || (pre !== "" && !/[.?!다)\]]$/.test(pre));  // 같은 문장 안에 빈칸 앞뒤 글이 있으면 값만 넣음(반대검토 막음 2)
        const S = sents(slotOf(text, k).replace(NEED, (x) => x === m[0] ? "■" : x)), j = S.findIndex((s) => s.includes("■"));
        out.push({ y: k, line: li, at: [m.index, m.index + m[0].length], raw: m[0], what: m[1].trim(), id: sig(k + "|" + m[1]), inSentence,
          before: j > 0 ? S[j - 1].replace(/■/g, "") : "", after: j >= 0 && j < S.length - 1 ? S[j + 1].replace(/■/g, "") : "" });
      }
    });
    return out;
  }
  const KINDS_B = ["판단", "기관", "절차·값", "기관 안 사실", "정할 수 없음", "필요 없음"];
  const NORM_VALS = [  // [보기, 문장 끝, 문장 속 값] — 담당자 첫 결론 꼴(의무 74·가능 61·아님 43·불가 20)과 분류형 16.5%(조사_1204·반대검토)
    ["의무 있음", "하여야 합니다", "의무 대상"], ["할 수 있음", "할 수 있습니다", "가능"], ["할 수 없음·금지", "할 수 없습니다", "불가"],
    ["의무 없음·대상 아님", "하지 않아도 됩니다", "의무 대상이 아님"], ["해당함", "에 해당합니다", "해당"], ["조건에 따라 다름", "", "조건에 따라 다름"]];
  const AGENCIES = [["식품의약품안전처", "식품의약품안전처|식약처|식품의약품안전청|식약청"], ["국립농산물품질관리원", "국립농산물품질관리원|농산물품질관리원|농관원"], ["농림축산검역본부", "농림축산검역본부|검역본부|수의과학검역원"],
    ["농림축산식품부", "농림축산식품부|농식품부|농림부"], ["관할 시·군·구(지자체)", "지방자치단체|지자체|시·도|시·군·구|시장·군수|구청장|도청|(?:시|군|구)청"], ["관세청", "관세청|세관"], ["한국소비자원", "한국소비자원|소비자원|1372"],
    ["국민권익위원회", "국민권익위원회|권익위"], ["개인정보보호위원회", "개인정보\\s?보호위원회|개인정보침해\\s?신고센터|한국인터넷진흥원"], ["한국식품안전관리인증원", "식품안전관리인증원|축산물안전관리인증원"], ["식품안전정보원", "식품안전정보원"],
    ["가축위생방역지원본부", "가축위생방역지원본부|방역본부|동물위생시험소"], ["축산업협동조합 등 축산단체", "축산업협동조합|축협|농업협동조합|농협|종축개량협회|한우협회|한돈협회|양돈협회|양계협회"], ["농촌진흥청", "농촌진흥청|농진청|국립축산과학원"],
    ["경찰", "경찰|수사기관"], ["공정거래위원회", "공정거래위원회|공정위"], ["국세청", "국세청|세무서"], ["기후에너지환경부", "기후에너지환경부|환경부|환경청"], ["해양수산부", "해양수산부|국립수산물품질관리원"]];  // /workspace/data/jurisdiction/기관사전.json 19곳(11-10 고정)
  const AGENCY_NOTE = { "축산업협동조합 등 축산단체": "축협 등이 이력관리 위탁기관으로서 한 일이면 우리 원 일이에요(반대검토: 표본 4/12). 단체 자체 일일 때만 안내하세요." };
  function agenciesFor(r, b) {  // 빈칸·요지·둘레·조문에 이름이 나온 기관을 위로(순위가 아니라 '글에 나온 곳'), 나머지는 아래
    const hay = [b.what, b.before, b.after, ((r.items || [])[b.y - 1] || {}).summary || "", ...((((r.mat || {})[String(b.y)] || {}).arts) || []).map((a) => a.law + " " + (a.clause || ""))].join(" ");
    const named = AGENCIES.filter(([, p]) => new RegExp(p).test(hay)).map(([n]) => n);
    return { named, rest: AGENCIES.map(([n]) => n).filter((n) => !named.includes(n)) };
  }
  function blankArts(r, y) {  // 그 요지에 걸린 조문 전부(순위 없음): 판단 재료의 기계 확인 조문 + 조문 후보. 지난 답은 넣지 않음(결론 근거 아님)
    const out = [], seen = new Set();
    ((((r.mat || {})[String(y)] || {}).arts) || []).filter((a) => a.ok).forEach((a) => { const src = `「${a.law}」 제${a.no}조${a.hang ? `제${a.hang}항` : ""}`; if (seen.has(src)) return; seen.add(src); out.push({ id: sig("ba" + src), src, text: a.clause || "", from: "판단 재료(기계 확인)", eff: a.eff || "" }); });
    (r.laws || []).forEach((a) => { const src = `「${a.law}」 제${String(a.no).replace(/^(\d+)의(\d+)$/, "$1조의$2").replace(/^(\d+)$/, "$1조")}`; if (seen.has(src) || [...seen].some((s) => src.startsWith(s.replace(/제\d+항$/, "")))) return; seen.add(src); out.push({ id: sig("ba" + src), src, text: String(a.text || "").slice(0, 600), from: a.after ? "조문 후보(현행판: 접수 뒤 시행)" : "조문 후보", eff: "" }); });
    return out;
  }
  const endDot = (s) => { s = String(s || "").trim(); return s && !/[.?!]$/.test(s) ? s + "." : s; };
  // 문장 만들기: 입력이 다 차야 글을 돌려줌(틀에 빈 칸을 남기지 않음 — 반대검토 막음 3). 돌려줌 { text } 또는 { err }
  function compose(kind, inp, inSentence) {
    const need = (ks) => ks.find((k) => !String(inp[k] || "").trim());
    const cite = inp.art ? inp.art.src : "";
    if (kind === "판단") {
      if (!inp.art) return { err: "받쳐 주는 조문을 먼저 골라 주세요" };
      const v = NORM_VALS.find((x) => x[0] === inp.val); if (!v) return { err: "값을 골라 주세요" };
      if (inSentence) return { text: `${v[2]}(${cite})` };
      if (v[0] === "조건에 따라 다름") { const m = need(["cond", "yes", "no"]); if (m) return { err: "조건·그때 답·그 밖의 답을 모두 적어 주세요" }; return { text: `${endDot(`${inp.cond.trim()}인 경우에는 ${cite}에 따라 ${inp.yes.trim().replace(/[.]$/, "")}`)} 그 밖의 경우에는 ${endDot(inp.no)}` }; }
      const m = need(["who", "what"]); if (m) return { err: "누가·무엇을 칸을 채워 주세요" };
      // '무엇을'은 '…을 기재'처럼 '하다' 앞말까지 받아 붙여 씀: 기재하여야 합니다 / 기재할 수 있습니다 / 기재하지 않아도 됩니다(띄어 붙이면 '…적어야 하여야 합니다' 꼴이 됨, 12-04 시험에서 찾음)
      return { text: v[0] === "해당함" ? `${inp.who.trim()} ${cite}에 따른 ${inp.what.trim()}${v[1]}.` : `${inp.who.trim()} ${cite}에 따라 ${inp.what.trim()}${v[1]}.` };
    }
    if (kind === "기관") {
      if (!String(inp.agency || "").trim()) return { err: "기관을 골라 주세요" };
      if (!String(inp.basis || "").trim()) return { err: "그 기관 소관이라는 근거(법령·직제)를 적어 주세요" };
      const a = inp.agency.trim(), tel = String(inp.tel || "").trim();
      return { text: inSentence ? `${a} 소관` : `이 사항은 ${a} 소관이므로 ${a}${tel ? `(☎ ${tel})` : ""}에 문의하시기 바랍니다.` };
    }
    if (kind === "절차·값") { if (!String(inp.value || "").trim()) return { err: "절차·값을 적어 주세요" }; return { text: inSentence ? inp.value.trim() : endDot(cite ? `${cite}에 따라 ${inp.value.trim()}` : inp.value.trim()) }; }
    if (kind === "기관 안 사실") { const m = need(["fact", "where"]); if (m) return { err: "확인한 사실과 확인한 곳을 적어 주세요" }; return { text: inSentence ? inp.fact.trim() : endDot(`확인 결과, ${inp.fact.trim()}`) }; }
    if (kind === "필요 없음") { if (!String(inp.why || "").trim()) return { err: "빈칸이 필요 없는 까닭을 적어 주세요" }; return { text: "" }; }
    return { err: "지금 정할 수 없으면 빈칸을 그대로 두고 아래 길 가운데 하나를 고르세요" };  // 정할 수 없음은 빈칸을 풀지 않음(반대검토 막음 4)
  }
  function fillBlank(text, b, s) {  // 그 줄의 그 빈칸 하나만 바꿈. 빈 글이면 빈칸과 앞 빈칸 하나를 지움
    const ls = String(text).split("\n"), L = ls[b.line]; if (L == null || L.slice(b.at[0], b.at[1]) !== b.raw) return null;
    ls[b.line] = (L.slice(0, b.at[0]) + s + L.slice(b.at[1])).replace(/ {2,}/g, " ").replace(/\s+([.,])/g, "$1"); return ls.join("\n");
  }
  // 나누기(설계 2판·반대검토: 기본은 한 줄, 사람이 누를 때만). '근거 법령·조항' 같은 꼬리 조각은 앞 조각에 붙임(반대검토 쪼개기 틀림 6 중 2)
  function splitParts(what) {
    const raw = String(what || "").split(/\s*,\s*|\s+그리고\s+|(?<=여부|절차|서류|결과|기간|방법|기준|범위|대상)(?:와|과|\s*및)\s+/).map((s) => s.trim()).filter(Boolean), out = [];
    raw.forEach((s) => { if (out.length && /^(?:근거|해당)?\s*(?:법령|조항|조문|근거)(?:\s*조항)?$/.test(s)) out[out.length - 1] += "와 " + s; else out.push(s); });  // 짧은 조각('서류' 등)은 따로 정할 것이라 붙이지 않음
    return out;
  }
  function splitBlank(text, b) {  // 그 빈칸을 조각마다 하나씩 빈칸으로(글은 그대로, 칸만 나눔)
    const parts = splitParts(b.what); if (parts.length < 2) return null;
    return fillBlank(text, b, parts.map((s) => `[담당자 기입: ${s}]`).join(" "));
  }
  const DEFER = [["기간 안에 확인 가능", "빈칸을 그대로 두고 확인 중으로 기록해요. 확인되면 다시 채워 주세요."], ["처리기간 안에 못 함 → 기한 연장", "머리 줄의 기한 연장(시행령 제21조① 사유 넷 중 고름, ③ 연장 사유·처리완료 예정일 통지)을 써 주세요. 빈칸은 그대로 남아요."], ["민원인에게 받을 것이 있음 → 보완 요구", "민원처리법 제22조 보완 요구로 처리해요(이 답변 글에 넣지 않음). 빈칸은 그대로 남아요."]];


  return { sig, sents, norm, same, qmap, slotOf, grouped, groupYs, BLANK, blanksOf, KINDS_B, NORM_VALS, AGENCIES, AGENCY_NOTE, agenciesFor, blankArts, compose, fillBlank, splitParts, splitBlank, DEFER, isResp, isConcl, numsOf, verdictOf, sourceOf, claims, passages, pastOf, riskOf, provisoCuts, unknownEd,
    VALUES, needPick, validate, settles, fixes, applyFix, REFUSE, REMEDY, REMEDY_NOTE, refusals, outReason, KINDS, dueOf, EXT_REASONS, EXT_BANNED, extCheck, extNotice,
    record, exceptions, feedback, pickRandom, plant };
})();
if (typeof module !== "undefined") module.exports = HITL;
