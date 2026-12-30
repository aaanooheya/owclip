// OWクリップ（スマホ用）: 見る・★を付ける・カテゴリを付ける・いる / いらない を選ぶ
// データの取り先（B）は2つ: PC（Tailscale 経由）と、Google ドライブ（cloud.js。PC が切れていても見られる）
// いらない は、すぐには消さずに「いらない候補」へ。整理タブの「いらない候補を見直す」で本当に消す
const $ = (s) => document.querySelector(s);
const enc = encodeURIComponent;
const post = (u, body) => fetch(u, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.ok);
const B = window.OWBackend || {
  async load() {
    const r = await fetch("/api/data", { cache: "no-store" });
    if (!r.ok) throw new Error(`読み込めませんでした（${r.status}）`);
    return r.json();
  },
  thumb: (id) => `/api/clips/${enc(id)}/thumb`,
  video: (id) => `/api/clips/${enc(id)}/video`,
  fav: (id, on) => post(`/api/clips/${enc(id)}/fav`, { on }),
  keep: (id, on) => post(`/api/clips/${enc(id)}/keep`, { on }),
  reject: (id, on) => post(`/api/clips/${enc(id)}/reject`, { on }),
  tag: (id, tag, on) => post(`/api/clips/${enc(id)}/tag`, { tag, on }),
  del: (id) => fetch(`/api/clips/${enc(id)}`, { method: "DELETE", keepalive: true }).then((r) => r.ok),
  shortAsset: (name) => `/api/short/assets/${enc(name)}`,
  used: (ids, on) => post("/api/used", { ids, on }),
};
// URL か Promise<URL> を img / video に入れる（ドライブは読み込んでから URL ができる）
function setSrc(el, src) {
  if (typeof src === "string") { el.src = src; return Promise.resolve(); }
  const token = (el._tok = (el._tok || 0) + 1);
  return src.then((u) => { if (el._tok === token && u) el.src = u; });
}
const st = {
  tab: localStorage.getItem("owm.tab") || "match", data: null, open: null, list: [], i: 0, cur: null,
  review: false, recheck: false, slide: false, prev: null, decided: { yes: 0, no: 0 },
  mode: localStorage.getItem("owm.mode") || "next",          // 整理のとき: next = 終わったら次へ / loop = 1本を繰り返す
  cat: localStorage.getItem("owm.cat") || "",
};

// 新着: まだ開いていないクリップ（この端末で）。初めて使ったときより前のものは新着にしない
const NEW_KEY = "owm.seen", BASE_KEY = "owm.seenBase";
const seen = new Set(JSON.parse(localStorage.getItem(NEW_KEY) || "[]"));
if (!localStorage.getItem(BASE_KEY)) localStorage.setItem(BASE_KEY, String(Date.now() / 1000));
const seenBase = parseFloat(localStorage.getItem(BASE_KEY));
const madeAt = (id) => { const m = /^(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})/.exec(id || ""); return m ? new Date(+m[1], m[2] - 1, +m[3], +m[4], +m[5], +m[6]).getTime() / 1000 : 0; };
const isNew = (c) => !seen.has(c.id) && madeAt(c.id) > seenBase;
function markSeen(c) {
  if (!c || !isNew(c)) return;
  seen.add(c.id);
  localStorage.setItem(NEW_KEY, JSON.stringify([...seen].slice(-3000)));
}

const pending = new Map();   // 消すと決めたクリップ → 消すまでのタイマー（5秒は元に戻せる）

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const fmtDay = (t) => { const d = new Date(t * 1000); return `${d.getMonth() + 1}/${d.getDate()}（${"日月火水木金土"[d.getDay()]}）`; };
const fmtTime = (t) => { const d = new Date(t * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const resText = (r) => ({ VICTORY: "勝ち", DEFEAT: "負け", DRAW: "引き分け" }[r] || "");
const resBadge = (r) => r ? `<span class="res ${r === "VICTORY" ? "win" : "lose"}">${resText(r)}</span>` : "";
const cats = () => (st.data && st.data.categories) || [];

function assistText(m) {
  const s = m.stats;
  if (m.stats_from === "game") return s.assist;
  if (m.stats_from === "board") return s.assist_final ? s.assist : `${s.assist}以上`;
  return "−";
}

// 上に出るお知らせ（「元に戻す」付き）
function note(msg, undo) {
  const u = $("#undo");
  u.querySelector("span").textContent = msg;
  const b = u.querySelector("button");
  b.classList.toggle("hidden", !undo);
  b.onclick = () => { u.classList.add("hidden"); if (undo) undo(); };
  u.classList.remove("hidden");
  clearTimeout(u.h);
  u.h = setTimeout(() => u.classList.add("hidden"), 5000);
}

async function load() {
  try {
    st.data = await B.load();
  } catch (e) {
    if (!st.data) $("#list").innerHTML = `<p class="empty">${esc(e.message)}</p>`;
    return;
  }
  render();
}

function clipCard(c, list) {
  const el = document.createElement("div");
  el.className = "clip" + (c.used ? " used" : "");
  el.innerHTML = `<img loading="lazy" alt="">
    ${c.used ? `<i class="usedb">使用済み</i>` : ""}${isNew(c) ? `<i class="newb">NEW</i>` : ""}${c.fav ? `<i class="star">★</i>` : ""}${c.kept ? `<i class="kept">✓</i>` : ""}${c.light ? "" : `<i class="heavy">高画質・重い</i>`}
    <div class="cap"><b>${esc(c.label)}</b><span>${Math.round(c.duration)}秒</span></div>
    ${(c.tags || []).length ? `<div class="ctags">${c.tags.map(esc).join("・")}</div>` : ""}`;
  setSrc(el.querySelector("img"), B.thumb(c.id));
  el.onclick = () => play(list, list.indexOf(c));
  return el;
}

function grid(list) {
  const g = document.createElement("div");
  g.className = "grid";
  list.forEach((c) => g.appendChild(clipCard(c, list)));
  return g;
}

function shuffle(list) {
  for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
  return list;
}

// いま出ているクリップを、続けて流す
function slideButton(list, all = list, cat = "") {
  const b = document.createElement("button");
  b.className = "slidebtn";
  b.textContent = `▶ スライドショー（${list.length}本）`;
  b.onclick = () => slideStart(all, cat);
  return b;
}

function render() {
  if (!st.data) return;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === st.tab));
  const box = $("#list");
  box.innerHTML = "";
  const clips = [...st.data.clips].filter((c) => !pending.has(c.id)).sort((a, b) => b.at - a.at);
  const normal = clips.filter((c) => !c.rejected);                     // いらない候補は、ふだんの一覧には出さない
  if (st.tab === "short") { renderShort(box); return; }
  if (st.tab === "review") {
    const all = localStorage.getItem("owm.rvAll") === "1";
    const todo = normal.filter((c) => !c.fav && (all || !c.kept));       // ★は残すと決めたもの。整理には出さない
    const rej = clips.filter((c) => c.rejected);
    box.innerHTML = `<div class="rv"><div class="hint">まだ選んでいないクリップ</div><div class="big">${normal.filter((c) => !c.fav && !c.kept).length} 本</div>
      <p class="hint">「いる / いらない」を押していきます。順番は毎回ばらばらです。★のクリップは出しません。いらないものは「いらない候補」に入ります（すぐには消えません）。</p>
      <button id="rvStart" ${todo.length ? "" : "disabled"}>▶ 見ながら整理を始める</button>
      <label><input type="checkbox" id="rvAll" ${all ? "checked" : ""}> 整理済み（✓）も出す（いる・いらない・未設定の印が付きます）</label>
      <div class="modes"><button data-m="next" class="${st.mode === "next" ? "on" : ""}">⏭ 次々再生</button><button data-m="loop" class="${st.mode === "loop" ? "on" : ""}">🔁 繰り返し</button></div></div>
      <div class="rv rej"><div class="hint">いらない候補</div><div class="big">${rej.length} 本</div>
      <p class="hint">もう一度見て、本当にいらないものだけ消せます。消したものは PC のごみ箱へ入ります。</p>
      <button id="rjStart" ${rej.length ? "" : "disabled"}>▶ いらない候補を見直す</button>
      <button id="rjAll" class="danger" ${rej.length ? "" : "disabled"}>🗑 全部消す</button></div>`;
    $("#rvAll").onchange = (e) => { localStorage.setItem("owm.rvAll", e.target.checked ? "1" : "0"); render(); };
    box.querySelectorAll(".modes button").forEach((b) => (b.onclick = () => { st.mode = b.dataset.m; localStorage.setItem("owm.mode", st.mode); render(); }));
    $("#rvStart").onclick = () => { st.decided = { yes: 0, no: 0 }; play(shuffle(todo.slice()), 0, "review"); };
    $("#rjStart").onclick = () => { st.decided = { yes: 0, no: 0 }; play(shuffle(rej.slice()), 0, "recheck"); };
    $("#rjAll").onclick = () => {
      if (!confirm(`いらない候補の ${rej.length} 本を消しますか？（PC のごみ箱へ入ります）`)) return;
      for (const c of rej) pending.set(c.id, setTimeout(() => realDelete(c.id), 5000));
      note(`${rej.length} 本を消しました`, () => { for (const c of rej) { clearTimeout(pending.get(c.id)); pending.delete(c.id); } render(); });
      render();
    };
    return;
  }
  if (st.tab !== "match") {
    let list = st.tab === "fav" ? normal.filter((c) => c.fav) : normal;
    const whole = list;
    if (cats().length) {
      const used = cats().filter((t) => list.some((c) => (c.tags || []).includes(t)));
      if (st.cat && !used.includes(st.cat)) used.unshift(st.cat);
      if (used.length) {
        const bar = document.createElement("div");
        bar.className = "catbar";
        bar.innerHTML = `<button class="${st.cat ? "" : "on"}" data-c="">すべて</button>` + used.map((t) => `<button class="${t === st.cat ? "on" : ""}" data-c="${esc(t)}">${esc(t)}</button>`).join("");
        bar.querySelectorAll("button").forEach((b) => (b.onclick = () => { st.cat = b.dataset.c; localStorage.setItem("owm.cat", st.cat); render(); }));
        box.appendChild(bar);
      }
      if (st.cat) list = list.filter((c) => (c.tags || []).includes(st.cat));
    }
    if (!list.length) { box.insertAdjacentHTML("beforeend", `<p class="empty">${st.cat ? "このカテゴリのクリップはありません" : st.tab === "fav" ? "★を付けたクリップはまだありません" : "クリップはまだありません"}</p>`); return; }
    box.appendChild(slideButton(list, whole, st.cat));
    let day = "";
    let chunk = [];
    const flush = () => { if (chunk.length) { box.appendChild(grid(chunk.slice())); chunk = []; } };
    for (const c of list) {
      const d = fmtDay(c.at);
      if (d !== day) { flush(); day = d; box.insertAdjacentHTML("beforeend", `<div class="day">${d}</div>`); }
      chunk.push(c);
    }
    flush();
    return;
  }
  // 試合ごと
  const by = new Map();
  for (const c of normal) {
    if (!by.has(c.source)) by.set(c.source, []);
    by.get(c.source).push(c);
  }
  const ms = st.data.matches.filter((m) => by.has(m.source));
  if (!ms.length) { box.innerHTML = `<p class="empty">クリップはまだありません</p>`; return; }
  box.appendChild(slideButton(normal));
  let day = "";
  for (const m of ms) {
    const list = by.get(m.source).sort((a, b) => a.at - b.at);
    const d = fmtDay(m.started);
    if (d !== day) { day = d; box.insertAdjacentHTML("beforeend", `<div class="day">${d}</div>`); }
    const s = m.stats;
    const el = document.createElement("div");
    el.className = "match";
    el.innerHTML = `<div class="mhead"><img loading="lazy" alt="">
      <div class="minfo"><div class="mtop"><b>${fmtTime(m.started)}</b><span>${esc(m.map || "マップ不明")}</span>${resBadge(m.result)}${list.some(isNew) ? `<i class="newb in">NEW ${list.filter(isNew).length}</i>` : ""}</div>
      <div class="stats">${s ? `キル <b>${s.kill}</b>・アシスト <b>${assistText(m)}</b>・デス <b>${s.death}</b>` : ""}</div>
      <div class="stats">クリップ ${list.length} 本${m.duration ? `・${Math.round(m.duration / 60)}分` : ""}</div></div></div>`;
    setSrc(el.querySelector(".mhead img"), B.thumb(list[0].id));
    const g = grid(list);
    const todo = list.filter((c) => !c.fav);
    const rb = document.createElement("button");
    rb.className = "mreview";
    rb.textContent = "✂ この試合を整理";
    rb.onclick = (e) => {
      e.stopPropagation();
      const all = localStorage.getItem("owm.rvAll") === "1";
      const l = todo.filter((c) => all || !c.kept);
      if (!l.length) return note("この試合は整理済みです（整理タブの「整理済みも出す」で、もう一度見られます）");
      st.decided = { yes: 0, no: 0 };
      play(shuffle(l), 0, "review");
    };
    g.prepend(rb);
    if (st.open !== m.source) g.classList.add("hidden");
    el.querySelector(".mhead").onclick = () => {
      st.open = st.open === m.source ? null : m.source;
      document.querySelectorAll(".match .grid").forEach((x) => x.classList.add("hidden"));
      if (st.open) g.classList.remove("hidden");
    };
    el.appendChild(g);
    box.appendChild(el);
  }
}

// ---------- 再生 ----------
// kind: "" = ふつうに見る / "review" = 見ながら整理 / "recheck" = いらない候補の見直し / "slide" = スライドショー
function play(list, i, kind = "") {
  st.slide = kind === "slide";
  st.review = !!kind && !st.slide;
  st.recheck = kind === "recheck";
  st.prev = null;
  st.list = list;
  st.i = i;
  st.cur = null;
  $("#player").classList.remove("hidden");
  $("#tagRow").classList.add("hidden");
  show();
}

const stateOf = (c) => (c.rejected ? "rej" : c.kept || c.fav ? "keep" : "none");
const STATE_TEXT = { keep: "いる", rej: "いらない", none: "未設定" };

// 動画を入れ替えるのは、クリップが変わったときだけ（★やカテゴリを押しても読み直さない）
function show() {
  const c = st.list[st.i];
  if (!c) return close();
  if (st.cur !== c) {
    st.cur = c;
    markSeen(c);
    const v = $("#video");
    v.removeAttribute("src");
    v.loop = st.review && st.mode === "loop";
    $("#player").classList.add("loading");
    $("#prog i").style.width = "0";
    setSrc(v, st.slide ? slideSrc(c) : B.video(c.id)).then(() => { if (st.cur !== c) return; $("#player").classList.remove("loading"); if (st.range) v.currentTime = st.range.a; v.play().catch(() => $("#player").classList.add("paused")); },
      (e) => { if (st.cur !== c) return; if (st.slide) return slideBad(); $("#player").classList.remove("loading"); $("#pSub").textContent = "再生できません: " + e.message; });
    if (B.prefetch && st.list[st.i + 1]) B.prefetch(st.list[st.i + 1].id);
  }
  ui();
}

function ui() {
  const c = st.list[st.i];
  if (!c) return;
  $("#pTitle").textContent = st.slide ? `${st.i + 1}/${st.list.length} ${c.label}` : `${c.label}（${st.i + 1}/${st.list.length}）`;
  $("#pSub").textContent = `${fmtDay(c.at)} ${fmtTime(c.at)}${c.map ? "・" + c.map : ""}${c.result ? "・" + resText(c.result) : ""}${(c.tags || []).length ? "・🏷 " + c.tags.join("・") : ""}`;
  document.querySelector(".decide").classList.toggle("hidden", !st.review);   // いる / いらない は整理のときだけ（ふだん見ているときに押しまちがえないように）
  $("#pNo").textContent = st.recheck ? "🗑 消す" : "✕ いらない";
  $("#pFav").textContent = c.fav ? "★" : "☆";
  $("#pFav").classList.toggle("on", !!c.fav);
  $("#pTag").classList.toggle("on", (c.tags || []).length > 0);
  $("#pPrev").disabled = !st.slide && st.i === 0;
  $("#pNext").disabled = !st.slide && st.i >= st.list.length - 1;
  $("#slTop").classList.toggle("hidden", !st.slide);
  $("#pOrder").textContent = sl.random ? "🔀 ランダム" : "🔢 順番";
  const showMark = st.recheck || (st.review && localStorage.getItem("owm.rvAll") === "1");
  const m = $("#pMark"), k = stateOf(c);
  m.className = "pmark " + k + (showMark ? "" : " hidden");
  m.textContent = STATE_TEXT[k];
  renderTagRow(c);
  renderAsk();
}

function renderTagRow(c) {
  const row = $("#tagRow");
  row.innerHTML = cats().length ? cats().map((t) => `<button class="${(c.tags || []).includes(t) ? "on" : ""}">${esc(t)}</button>`).join("") : `<span class="hint">カテゴリは PC の設定で足せます</span>`;
  row.querySelectorAll("button").forEach((b, i) => (b.onclick = async () => {
    const t = cats()[i], on = !(c.tags || []).includes(t);
    if (await B.tag(c.id, t, on)) {
      c.tags = [...(c.tags || []).filter((x) => x !== t), ...(on ? [t] : [])];
      note(on ? `🏷 「${t}」を付けました` : `「${t}」を外しました`);
      ui();
    } else note("うまく保存できませんでした");
  }));
}

// 「さっきの動画どう？」: 決めずに次へ進んだとき、次の動画を流したまま前の動画を決められる
function renderAsk() {
  const box = $("#ask"), c = st.prev;
  if (!st.review || !c || !st.list.includes(c) || c._decided) { box.classList.add("hidden"); return; }
  box.classList.remove("hidden");
  box.innerHTML = `<img alt=""><div class="q"><b>さっきの動画どう？</b><small>${esc(c.label)}</small></div>
    <button class="no">${st.recheck ? "消す" : "いらない"}</button><button class="yes">いる</button><button class="x">✕</button>`;
  setSrc(box.querySelector("img"), B.thumb(c.id));
  box.querySelector(".yes").onclick = () => { st.prev = null; decideYes(c, false); };
  box.querySelector(".no").onclick = () => { st.prev = null; decideNo(c, false); };
  box.querySelector(".x").onclick = () => { st.prev = null; renderAsk(); };
}

function close() {
  if (st.review && (st.decided.yes || st.decided.no)) {
    const { yes, no } = st.decided;
    setTimeout(() => alert(`整理しました: いる ${yes} 本・${st.recheck ? "消す" : "いらない候補"} ${no} 本`), 50);
  }
  st.review = false;
  st.slide = false;
  slideDrop();
  st.prev = null;
  st.cur = null;
  st.range = null;
  const v = $("#video");
  v.pause();
  v.removeAttribute("src");
  v.load();
  $("#player").classList.add("hidden");
  $("#ask").classList.add("hidden");
  render();
}

$("#video").onended = () => {
  if (st.slide) return slideMove(1);
  if (st.review && st.mode === "loop") return;
  if (st.i < st.list.length - 1) {
    const c = st.list[st.i];
    if (st.review && !c._decided) st.prev = c;          // 決めずに流れた動画は、次の動画の上で決められる
    st.i++;
    show();
  }
};

// ---------- スライドショー: 一覧に出ているクリップを続けて流す（順番 / ランダム。最後まで流したら最初から） ----------
// 動画の枠は1つのまま使う（iPhone は、さわって再生した枠でないと音つきで続けて流せない）。代わりに、次の1本を先に読んでおく
const sl = { all: [], cat: "", random: localStorage.getItem("owm.slRandom") === "1", errs: 0, id: null, url: null, ctl: null, used: null, h: null };

const NOTAG = "__notag__";
const slideHas = (c, t) => !t || (t === NOTAG ? !(c.tags || []).length : (c.tags || []).includes(t));
const slidePick = () => sl.all.filter((c) => slideHas(c, sl.cat));

function slideStart(all, cat = "") {
  sl.all = all.slice();
  sl.cat = cat;
  sl.errs = 0;
  slideCats();
  const list = slidePick();
  play(sl.random ? shuffle(list) : list, 0, "slide");
}

// カテゴリの選択肢。1本もないカテゴリは出さない
function slideCats() {
  const n = (t) => sl.all.filter((c) => slideHas(c, t)).length;
  const opt = (v, name) => (n(v) || v === sl.cat ? `<option value="${esc(v)}" ${v === sl.cat ? "selected" : ""}>${esc(name)}（${n(v)}本）</option>` : "");
  $("#pCat").innerHTML = opt("", "🏷 すべて") + cats().map((t) => opt(t, t)).join("") + opt(NOTAG, "カテゴリなし");
  $("#pCat").classList.toggle("on", !!sl.cat);
}

$("#pCat").onchange = (e) => {
  if (!st.slide) return;
  const was = sl.cat, c = st.list[st.i];
  sl.cat = e.target.value;
  const list = slidePick();
  if (!list.length) { sl.cat = was; slideCats(); return note("このカテゴリのクリップはありません"); }
  slideCats();
  sl.errs = 0;
  const keep = list.includes(c);                       // いま流しているものが当てはまるなら、流したまま続ける
  st.list = !sl.random ? list : keep ? [c, ...shuffle(list.filter((x) => x !== c))] : shuffle(list);
  st.i = keep ? st.list.indexOf(c) : 0;
  if (keep) { ui(); slidePreload(); } else show();
};

function slideMove(d) {
  const last = st.list[st.i], n = st.list.length;
  st.i += d;
  if (st.i < 0) st.i = n - 1;
  else if (st.i >= n) {                                // ひと回りした。ランダムなら混ぜ直す（同じものは続けて流さない）
    st.i = 0;
    if (sl.random) {
      shuffle(st.list);
      if (n > 1 && st.list[0] === last) st.list.push(st.list.shift());
    }
  }
  st.cur = null;                                       // 1本だけのときも、もう一度流す
  show();
}

// 順番 ⇔ ランダム。いま流しているものは、流したまま続ける
$("#pOrder").onclick = () => {
  const c = st.list[st.i];
  if (!st.slide || !c) return;
  sl.random = !sl.random;
  localStorage.setItem("owm.slRandom", sl.random ? "1" : "");
  const list = slidePick().filter((x) => x !== c);
  st.list = sl.random ? [c, ...shuffle(list)] : sl.all.filter((x) => x === c || list.includes(x));
  st.i = st.list.indexOf(c);
  ui();
  slidePreload();
};

function slideDrop() {                                 // 先に読んだ分を捨てる
  clearTimeout(sl.h);
  if (sl.ctl) sl.ctl.abort();
  for (const u of [sl.url, sl.used]) if (u) URL.revokeObjectURL(u);
  sl.id = sl.url = sl.ctl = sl.used = null;
}

function slideSrc(c) {
  const u = sl.id === c.id ? sl.url : null;
  if (u) sl.url = null;
  slideDrop();
  sl.used = u;
  return u || B.video(c.id);                           // 読み終わっていなければ、ふつうに流しながら読む
}

function slidePreload() {
  if (!st.slide) return;
  const c = st.list[st.i + 1] || (sl.random ? null : st.list[0]);
  if (!c || c === st.cur) return;
  if (B.prefetch) return B.prefetch(c.id);
  if (!c.light || sl.id === c.id) return;              // 軽い版がまだ無いもの（1本 300MB ほど）は、先に読まない
  if (sl.ctl) sl.ctl.abort();
  if (sl.url) URL.revokeObjectURL(sl.url);
  sl.url = null;
  sl.id = c.id;
  sl.ctl = new AbortController();
  fetch(B.video(c.id), { signal: sl.ctl.signal }).then((r) => (r.ok ? r.blob() : Promise.reject(new Error(r.status))))
    .then((b) => { if (sl.id === c.id) sl.url = URL.createObjectURL(b); }).catch(() => { if (sl.id === c.id) sl.id = null; });
}

// 消えた・読めないクリップは飛ばす。続けて読めなければ止める
function slideBad() {
  if (++sl.errs >= Math.min(5, st.list.length)) { close(); note("クリップを再生できませんでした"); } else slideMove(1);
}
$("#video").onerror = () => { if (st.slide && $("#video").getAttribute("src")) slideBad(); };
$("#video").onplaying = () => {
  if (!st.slide) return;
  sl.errs = 0;
  clearTimeout(sl.h);
  sl.h = setTimeout(slidePreload, 1500);               // いまの1本が流れ始めてから読む
};

function next() {
  if (st.i < st.list.length - 1) { st.i++; show(); } else close();
}

function realDelete(id) {
  pending.delete(id);
  return B.del(id).then((ok) => {
    if (ok && st.data) st.data.clips = st.data.clips.filter((c) => c.id !== id);
  });
}

// いる: 整理済みにする（いらない候補から戻すときも）
async function decideYes(c, advance = true) {
  const was = { kept: !!c.kept, rejected: !!c.rejected };
  if (!(await B.keep(c.id, true))) return note("うまく保存できませんでした");
  c.kept = true; c.rejected = false; c._decided = true;
  st.decided.yes++;
  note(st.recheck ? "いらない候補から戻しました" : "いる にしました", async () => {
    await B.keep(c.id, was.kept);
    if (was.rejected) await B.reject(c.id, true);
    Object.assign(c, was); c._decided = false;
    st.decided.yes--;
    const j = st.list.indexOf(c);
    if (j >= 0) { st.i = j; show(); }
  });
  if (advance) next(); else ui();
}

// いらない: ふだんは「いらない候補」へ。見直しのときは本当に消す（5秒は元に戻せる）
async function decideNo(c, advance = true) {
  if (!st.recheck) {
    if (!(await B.reject(c.id, true))) return note("うまく保存できませんでした");
    const was = !!c.kept;
    c.rejected = true; c.kept = false; c._decided = true;
    st.decided.no++;
    note("いらない候補に入れました", async () => {
      await B.reject(c.id, false);
      if (was) await B.keep(c.id, true);
      c.rejected = false; c.kept = was; c._decided = false;
      st.decided.no--;
      const j = st.list.indexOf(c);
      if (j >= 0) { st.i = j; show(); }
    });
    if (advance) next(); else ui();
    return;
  }
  const at = st.list.indexOf(c);
  pending.set(c.id, setTimeout(() => realDelete(c.id), 5000));
  st.decided.no++;
  c._decided = true;
  st.list = st.list.filter((x) => x !== c);
  if (at < st.i) st.i--;
  note("消しました", () => {                         // 押しまちがえ: 消さずに、そのクリップに戻る
    clearTimeout(pending.get(c.id));
    pending.delete(c.id);
    st.decided.no--;
    c._decided = false;
    st.list.splice(at, 0, c);
    st.i = at;
    st.review = true; st.recheck = true; st.slide = false;
    $("#player").classList.remove("hidden");
    st.cur = null;
    show();
  });
  if (!advance) return ui();
  if (st.i >= st.list.length) return close();      // 最後の1本だった（「元に戻す」は閉じた後も出ている）
  show();
}

$("#pYes").onclick = () => { const c = st.list[st.i]; if (c && st.review) decideYes(c); };
$("#pNo").onclick = () => { const c = st.list[st.i]; if (c && st.review) decideNo(c); };

// 動画をさわると 一時停止 / 再生（黒い操作パネルは出さない）。下の線で好きな所へ
const vid = $("#video");
vid.onclick = () => { if (vid.paused) vid.play().catch(() => {}); else vid.pause(); };
vid.onplay = () => $("#player").classList.remove("paused");
vid.onpause = () => $("#player").classList.add("paused");
vid.ontimeupdate = () => {
  if (st.range && (vid.currentTime >= st.range.b || vid.currentTime < st.range.a - 0.3)) vid.currentTime = st.range.a;   // ショートの範囲だけを繰り返す
  if (vid.duration) $("#prog i").style.width = `${(100 * vid.currentTime / vid.duration).toFixed(1)}%`;
};
$("#prog").onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  if (vid.duration) vid.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * vid.duration;
};
$("#bigPlay").onclick = () => vid.play().catch(() => {});

window.addEventListener("pagehide", () => { for (const id of [...pending.keys()]) { clearTimeout(pending.get(id)); realDelete(id); } });
$("#pPrev").onclick = () => { if (st.slide) return slideMove(-1); if (st.i > 0) { st.i--; show(); } };
$("#pNext").onclick = () => {
  if (st.slide) return slideMove(1);
  if (st.i < st.list.length - 1) {
    const c = st.list[st.i];
    if (st.review && !c._decided) st.prev = c;
    st.i++; show();
  }
};
$("#pClose").onclick = close;
$("#pTag").onclick = () => $("#tagRow").classList.toggle("hidden");
$("#pShort").onclick = () => { const c = st.list[st.i]; if (c) shAdd(c); };
$("#pFav").onclick = async () => {
  const c = st.list[st.i];
  if (!c) return;
  const on = !c.fav;
  if (!(await B.fav(c.id, on))) return note("うまく保存できませんでした");
  c.fav = on;
  ui();                                              // 動画は読み直さない
  note(on ? "★ お気に入りにしました" : "★ を外しました", async () => { if (await B.fav(c.id, !on)) { c.fav = !on; ui(); } });
};
document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => {
  st.tab = b.dataset.tab;
  localStorage.setItem("owm.tab", st.tab);
  render();
  window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && $("#player").classList.contains("hidden") && !B.noReload) load(); });
if (B.start) B.start(load); else load();

// ---------- ショート動画（スマホの中で作る。PC が切れていても作れる） ----------
// いつもの型（黒背景・上に2行の文字・真ん中にクリップ・下にホグ君・ジムノペディ）で縦の動画にする。型の寸法と素材は PC が用意する（short.json など）。
// 下書きはこのスマホに置く。作るときは、画面に描きながらクリップを順に流して、そのまま録画する（動画の長さくらいかかる）。
// クリップを読み込んでいる間は、録画と曲を止めておく（待ち時間は動画に入らない）
const SHK = "owm.short";
const sh = { d: null, busy: null, out: null, canvas: null };
function shDraft() {
  if (!sh.d) {
    try { sh.d = JSON.parse(localStorage.getItem(SHK) || "null"); } catch { sh.d = null; }
    if (!sh.d || !Array.isArray(sh.d.items)) sh.d = { title1: "", title2: "フック{n}選", name: "", items: [] };
  }
  return sh.d;
}
const shSave = () => localStorage.setItem(SHK, JSON.stringify(sh.d));
const fmtSec = (x) => `${(+x).toFixed(1)}秒`;
const r1 = (x) => Math.round(x * 10) / 10;
const shClips = () => new Map(((st.data && st.data.clips) || []).map((c) => [c.id, c]));
const shItems = () => { const m = shClips(); return shDraft().items.filter((it) => m.has(it.id)); };   // 消したクリップは使わない
const shLen = (items) => items.reduce((s, it) => s + it.b - it.a + 0.1, 0);
const shTitle2 = (d, n) => d.title2.replaceAll("{n}", n);
const shAsset = async (name, ver) => { const u = B.shortAsset(name, ver); return typeof u === "string" ? u : await u; };

// はじめの範囲: 最初のキルの 3 秒前 〜 最後のキルの 1.5 秒後
function shRange(c) {
  const dur = c.duration || 0, ts = (c.events || []).map((e) => e.t).filter((t) => typeof t === "number");
  if (!ts.length) return [0, r1(dur)];
  return [r1(Math.max(0, Math.min(...ts) - 3)), r1(Math.min(dur, Math.max(...ts) + 1.5))];
}

function shAdd(c) {
  const d = shDraft();
  if (d.items.some((it) => it.id === c.id)) return note("もうショートに入っています");
  if (d.items.length >= 30) return note("入れられるのは 30 本までです");
  const [a, b] = shRange(c);
  d.items.push({ id: c.id, a, b, dur: c.duration });
  shSave();
  const items = shItems();
  note(`🎬 ショートに入れました（${items.length} 本・${Math.round(shLen(items))}秒）`, () => { d.items = d.items.filter((x) => x.id !== c.id); shSave(); });
}

function shInfo() {
  const d = shDraft(), items = shItems(), len = shLen(items);
  const el = $("#shLen");
  if (el) { el.textContent = `${items.length} 本・${len.toFixed(1)} 秒`; el.classList.toggle("over", len > 60); }
  const t2 = $("#shT2prev");
  if (t2) t2.textContent = shTitle2(d, items.length);
}

function renderShort(box) {
  if (sh.busy) return shMakingView();
  const d = shDraft(), byId = shClips(), items = shItems(), usedN = (st.data ? st.data.clips : []).filter((c) => c.used).length;
  const o = sh.out;
  box.innerHTML = `<div class="sh">
    ${o ? `<div class="shout"><div class="day">できた動画</div><video src="${o.url}" controls playsinline></video>
      <div class="shoutbar"><b>${esc(o.name)}</b><small>${(o.blob.size / 1e6).toFixed(1)}MB</small></div>
      <button id="shShare" class="go">📤 スマホに保存・共有</button><a class="sub dl" href="${o.url}" download="${esc(o.name)}">⬇ ファイルとして保存</a>
      <button id="shOutX" class="sub">閉じる</button></div>` : ""}
    <label>上の行（黄色）<input id="shT1" value="${esc(d.title1)}" placeholder="例: わざとじゃないのに"></label>
    <label>下の行（赤）<input id="shT2" value="${esc(d.title2)}" placeholder="例: 敵が壊れるULT {n}選"></label>
    <div class="hint">{n} は入れた本数になります → <b id="shT2prev"></b></div>
    <label>ファイル名（空なら日時）<input id="shName" value="${esc(d.name)}" placeholder="例: ult"></label>
    <div class="shlen">合計 <b id="shLen"></b>（目安 60 秒まで）</div>
    <div id="shItems"></div>
    ${items.length ? "" : `<p class="empty">クリップを再生して、下の 🎬 で入れてください</p>`}
    <button id="shGo" class="go" ${items.length ? "" : "disabled"}>🎬 動画にする</button>
    <p class="hint">このスマホの中で作ります（PC が切れていても作れます）。作っている間は画面を開いたままにしてください（動画の長さくらいかかります）。</p>
    ${window.OWBackend ? "" : `<button id="shPc" class="sub" ${items.length ? "" : "disabled"}>🖥 PC の AviUtl2 で高画質に作る</button>`}
    <button id="shClear" class="sub" ${d.items.length ? "" : "disabled"}>空にする</button>
    ${usedN ? `<div class="shused">使用済み（動画に使ったクリップ） ${usedN} 本 <button id="shUsedDel" class="sub danger">🗑 使用済みを消す</button></div>` : ""}
  </div>`;
  const list = $("#shItems");
  items.forEach((it, i) => {
    const c = byId.get(it.id), dur = c.duration || it.dur || it.b;
    const row = document.createElement("div");
    row.className = "shit";
    row.innerHTML = `<img alt=""><div class="shmid"><b>${i + 1}. ${esc(c.label || "")}</b><small>${c.at ? fmtDay(c.at) + " " + fmtTime(c.at) : ""}・全 ${fmtSec(dur)}</small>
      <div class="rng"><span class="rr"><span>始め</span><button data-k="a" data-d="-0.5">−</button><b>${fmtSec(it.a)}</b><button data-k="a" data-d="0.5">＋</button></span>
      <span class="rr"><span>終わり</span><button data-k="b" data-d="-0.5">−</button><b>${fmtSec(it.b)}</b><button data-k="b" data-d="0.5">＋</button><small>（${fmtSec(it.b - it.a)}）</small></span></div></div>
      <div class="shbtn"><button class="pv">▶</button><button class="up" ${i ? "" : "disabled"}>↑</button><button class="dn" ${i < items.length - 1 ? "" : "disabled"}>↓</button><button class="rm">✕</button></div>`;
    setSrc(row.querySelector("img"), B.thumb(it.id));
    const all = d.items, at = () => all.indexOf(it);
    const swap = (k) => { const x = at(), y = all.indexOf(items[i + k]); [all[x], all[y]] = [all[y], all[x]]; shSave(); renderShort(box); };
    row.querySelectorAll(".rng button").forEach((b) => (b.onclick = () => {
      const k = b.dataset.k, v = r1(it[k] + parseFloat(b.dataset.d));
      if (k === "a") it.a = Math.max(0, Math.min(v, r1(it.b - 0.5))); else it.b = Math.min(r1(dur), Math.max(v, r1(it.a + 0.5)));
      shSave(); renderShort(box);
    }));
    row.querySelector(".pv").onclick = () => { st.range = { a: it.a, b: it.b }; play([c], 0); };
    row.querySelector(".up").onclick = () => swap(-1);
    row.querySelector(".dn").onclick = () => swap(1);
    row.querySelector(".rm").onclick = () => {
      const x = at(); all.splice(x, 1); shSave(); renderShort(box);
      note("ショートから外しました", () => { all.splice(x, 0, it); shSave(); renderShort(box); });
    };
    list.appendChild(row);
  });
  shInfo();
  $("#shT1").oninput = (e) => { d.title1 = e.target.value; shSave(); };
  $("#shT2").oninput = (e) => { d.title2 = e.target.value; shSave(); shInfo(); };
  $("#shName").oninput = (e) => { d.name = e.target.value; shSave(); };
  $("#shClear").onclick = () => {
    if (!confirm("ショートに入れたクリップを全部外しますか？（クリップ自体は消えません）")) return;
    const was = d.items; d.items = []; shSave(); renderShort(box);
    note("空にしました", () => { d.items = was; shSave(); renderShort(box); });
  };
  $("#shGo").onclick = () => shMake();
  if ($("#shUsedDel")) $("#shUsedDel").onclick = async () => {
    const ids = st.data.clips.filter((c) => c.used).map((c) => c.id);
    if (!ids.length || !confirm(`使用済みの ${ids.length} 本を消しますか？（PC のごみ箱へ入ります${window.OWBackend ? "。PC が動いたときに消えます" : ""}）`)) return;
    for (const id of ids) await realDelete(id);
    d.items = d.items.filter((it) => !ids.includes(it.id)); shSave();
    note(`使用済みの ${ids.length} 本を消しました`); renderShort(box);
  };
  if ($("#shPc")) $("#shPc").onclick = async () => {
    const r = await fetch("/api/talkcut", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids: items.map((it) => it.id), ranges: items.map((it) => [it.a, it.b]), short: { title1: d.title1, title2: d.title2 } }) })
      .then((r) => r.json().then((j) => ({ ok: r.ok, j }))).catch(() => ({ ok: false, j: { detail: "PC につながりません" } }));
    note(r.ok ? "PC に送りました（PC の OWクリップの「書き出し待ち」から AviUtl2 で開けます）" : String(r.j.detail || "送れませんでした"));
  };
  if (o) {
    $("#shShare").onclick = async () => {
      const f = new File([o.blob], o.name, { type: o.type });
      if (navigator.canShare && navigator.canShare({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch { /* やめた */ } }
      else note("この端末では共有できません。「⬇ ファイルとして保存」を使ってください");
    };
    $("#shOutX").onclick = () => { URL.revokeObjectURL(o.url); sh.out = null; renderShort(box); };
  }
}

// 作っている間の画面（描いている画面をそのまま小さく見せる）
function shMakingView() {
  if (st.tab !== "short" || !sh.busy) return;
  const box = $("#list");
  if (!box.querySelector(".making")) {
    box.innerHTML = `<div class="sh making"><p class="hint">動画を作っています。<b>終わるまで画面を開いたまま</b>にしてください。</p>
      <div id="shStage"></div><div class="shjob"><div class="bar"><i></i></div><span id="shMsg"></span></div>
      <button id="shStop" class="sub">中止する</button></div>`;
    $("#shStop").onclick = () => { if (sh.busy) sh.busy.stop = true; };
  }
  if (sh.canvas && !sh.canvas.isConnected) $("#shStage").appendChild(sh.canvas);
  shMakingProg();
}
function shMakingProg() {
  const j = sh.busy;
  if (!j) return;
  const i = document.querySelector(".making .bar i"), m = $("#shMsg");
  if (i) i.style.width = `${Math.round(j.f * 100)}%`;
  if (m) m.textContent = `${j.msg}（${Math.round(j.f * 100)}%）`;
}

const shOnce = (el, ev) => new Promise((res, rej) => {
  const ok = () => { el.removeEventListener("error", ng); res(); }, ng = () => { el.removeEventListener(ev, ok); rej(new Error("動画を読み込めませんでした")); };
  el.addEventListener(ev, ok, { once: true }); el.addEventListener("error", ng, { once: true });
});
const shImg = (u) => new Promise((res, rej) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => rej(new Error("ホグ君の絵を読み込めませんでした")); im.src = u; });
const shMime = () => ["video/mp4;codecs=avc1.640028,mp4a.40.2", "video/mp4;codecs=avc1,mp4a.40.2", "video/mp4", "video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"]
  .find((m) => window.MediaRecorder && MediaRecorder.isTypeSupported(m)) || "";

async function shMake() {
  const d = shDraft(), items = shItems().map((it) => ({ ...it }));
  if (!items.length || sh.busy) return;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC || !window.MediaRecorder || !HTMLCanvasElement.prototype.captureStream) return note("このブラウザでは作れません（新しい Chrome か Safari で開いてください）");
  const ac = new AC();                                   // ボタンを押したときに作る（音を出す許可のため）
  const job = (sh.busy = { f: 0, msg: "準備しています", stop: false });
  if (sh.out) { URL.revokeObjectURL(sh.out.url); sh.out = null; }
  shMakingView();
  let wake = null, rec = null;
  const v = document.createElement("video"), tmp = [];
  v.muted = true; v.playsInline = true; v.preload = "auto";
  v.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0;pointer-events:none";
  document.body.appendChild(v);
  try {
    try { wake = await navigator.wakeLock.request("screen"); } catch { /* 画面を消さない設定ができない端末 */ }
    const meta = await (await fetch(await shAsset("short.json"))).json();
    const T = meta.template, V = meta.versions || {}, G = meta.gif;
    job.msg = "素材を読み込んでいます"; shMakingProg();
    const [fontUrl, hogUrl, bgmUrl] = await Promise.all(["font.woff2", "hog.png", "bgm.mp3"].map((n) => shAsset(n, V[n])));
    const font = new FontFace("OWShortFont", `url(${fontUrl})`);
    await font.load(); document.fonts.add(font);
    const hog = await shImg(hogUrl);
    const bgm = await ac.decodeAudioData(await (await fetch(bgmUrl)).arrayBuffer());
    const W = T.width, H = T.height, total = shLen(items), titles = [d.title1, shTitle2(d, items.length)];
    const cv = (sh.canvas = document.createElement("canvas"));
    cv.width = W; cv.height = H;
    const g = cv.getContext("2d");
    shMakingView();
    await ac.suspend();
    const t0 = ac.currentTime;                             // 出力の時刻 = 曲が進んだ時間（読み込み中は止まっている）
    const draw = (vid) => {
      g.fillStyle = "#000"; g.fillRect(0, 0, W, H);
      if (vid && vid.videoWidth) {                         // 横長の真ん中を正方形に切って置く
        const vw = vid.videoWidth, vh = vid.videoHeight, s = Math.min(vw, vh);
        g.drawImage(vid, (vw - s) / 2, (vh - s) / 2, s, s, 0, T.band_y, W, W);
      }
      g.textAlign = "center"; g.textBaseline = "top"; g.lineJoin = "round"; g.lineWidth = T.title_border * 2;
      g.font = `${T.title_size}px OWShortFont`;
      titles.forEach((tx, k) => {
        if (!tx) return;
        g.fillStyle = g.strokeStyle = T.title_colors[k];
        g.strokeText(tx, W / 2, T.title_y[k], W - 20); g.fillText(tx, W / 2, T.title_y[k], W - 20);
      });
      const fr = Math.floor((ac.currentTime - t0) * G.fps) % G.frames;
      g.drawImage(hog, fr * G.w, 0, G.w, G.h, (W - G.w) / 2, T.gif_cy - G.h / 2, G.w, G.h);
    };
    const dest = ac.createMediaStreamDestination();
    const mime = shMime();
    rec = new MediaRecorder(new MediaStream([...cv.captureStream(T.fps).getVideoTracks(), ...dest.stream.getAudioTracks()]),
      { ...(mime ? { mimeType: mime } : {}), videoBitsPerSecond: 12e6, audioBitsPerSecond: 192000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
    const stopped = new Promise((r) => (rec.onstop = r));
    const bg = ac.createGain(), bs = ac.createBufferSource();
    bs.buffer = bgm; bs.connect(bg); bg.connect(dest);
    bg.gain.setValueAtTime(T.bgm_volume, t0);
    bg.gain.setValueAtTime(T.bgm_volume, t0 + Math.max(0, total - T.bgm_fade));
    bg.gain.linearRampToValueAtTime(0, t0 + total);
    bs.start(t0);
    const frames = (until) => new Promise((res) => {     // 止まるまで描き続ける
      const k = () => { if (job.stop) return res(); draw(until.v); job.f = Math.min(0.99, (ac.currentTime - t0) / total); shMakingProg(); if (until.done()) res(); else setTimeout(k, 16); };   // 画面の更新（rAF）に頼らない: 止まりにくい
      k();
    });
    for (let i = 0; i < items.length; i++) {
      if (job.stop) break;
      const it = items[i];
      job.msg = `${i + 1} / ${items.length} 本目を読み込んでいます`; shMakingProg();
      const src = B.video(it.id), u = typeof src === "string" ? src : await src;
      const blob = await (await fetch(u)).blob();
      const bu = URL.createObjectURL(blob); tmp.push(bu);
      const ab = await ac.decodeAudioData(await blob.arrayBuffer()).catch(() => null);   // クリップの音
      v.src = bu; await shOnce(v, "loadeddata");
      v.currentTime = it.a; await shOnce(v, "seeked");
      draw(v);
      if (rec.state === "inactive") rec.start(1000); else rec.resume();
      await ac.resume();
      const ts = ac.currentTime, len = it.b - it.a;
      if (ab) { const s = ac.createBufferSource(); s.buffer = ab; s.connect(dest); s.start(ts, it.a, len); }
      await v.play().catch(() => {});
      job.msg = `${i + 1} / ${items.length} 本目を録っています`;
      await frames({ v, done: () => v.ended || v.currentTime >= it.b - 0.01 || ac.currentTime - ts >= len });
      v.pause();
      const tg = ac.currentTime;                           // つなぎ目の黒
      await frames({ v: null, done: () => ac.currentTime - tg >= T.gap });
      rec.pause(); await ac.suspend();
      URL.revokeObjectURL(bu);
    }
    rec.stop();
    await stopped;
    if (job.stop) throw new Error("中止しました");
    const type = (rec.mimeType || mime || "video/webm").split(";")[0];
    const out = new Blob(chunks, { type });
    const now = new Date(), stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    sh.out = { url: URL.createObjectURL(out), blob: out, type, name: `${(d.name || "").trim() || "short-" + stamp}.${type.includes("mp4") ? "mp4" : "webm"}` };
    note("🎬 できました（使ったクリップは「使用済み」にしました）");
    const ids = items.map((it) => it.id);                 // 使ったクリップに印（「使用済みを消す」でまとめて消せる）
    if (B.used && (await B.used(ids, true).catch(() => false))) for (const c of st.data.clips) if (ids.includes(c.id)) c.used = true;
  } catch (e) {
    if (rec && rec.state !== "inactive") { try { rec.stop(); } catch { /* なし */ } }
    note(e.message || "作れませんでした");
  } finally {
    sh.busy = null; sh.canvas = null;
    tmp.forEach((x) => URL.revokeObjectURL(x));
    v.remove();
    try { if (wake) await wake.release(); } catch { /* なし */ }
    try { await ac.close(); } catch { /* なし */ }
    if (st.tab === "short") renderShort($("#list"));
  }
}
