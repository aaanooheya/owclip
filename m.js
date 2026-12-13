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
};
// URL か Promise<URL> を img / video に入れる（ドライブは読み込んでから URL ができる）
function setSrc(el, src) {
  if (typeof src === "string") { el.src = src; return Promise.resolve(); }
  const token = (el._tok = (el._tok || 0) + 1);
  return src.then((u) => { if (el._tok === token && u) el.src = u; });
}
const st = {
  tab: localStorage.getItem("owm.tab") || "match", data: null, open: null, list: [], i: 0, cur: null,
  review: false, recheck: false, prev: null, decided: { yes: 0, no: 0 },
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
  el.className = "clip";
  el.innerHTML = `<img loading="lazy" alt="">
    ${isNew(c) ? `<i class="newb">NEW</i>` : ""}${c.fav ? `<i class="star">★</i>` : ""}${c.kept ? `<i class="kept">✓</i>` : ""}${c.light ? "" : `<i class="heavy">高画質・重い</i>`}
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

function render() {
  if (!st.data) return;
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === st.tab));
  const box = $("#list");
  box.innerHTML = "";
  const clips = [...st.data.clips].filter((c) => !pending.has(c.id)).sort((a, b) => b.at - a.at);
  const normal = clips.filter((c) => !c.rejected);                     // いらない候補は、ふだんの一覧には出さない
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
// kind: "" = ふつうに見る / "review" = 見ながら整理 / "recheck" = いらない候補の見直し
function play(list, i, kind = "") {
  st.review = !!kind;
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
    setSrc(v, B.video(c.id)).then(() => { $("#player").classList.remove("loading"); v.play().catch(() => $("#player").classList.add("paused")); },
      (e) => { $("#player").classList.remove("loading"); $("#pSub").textContent = "再生できません: " + e.message; });
    if (B.prefetch && st.list[st.i + 1]) B.prefetch(st.list[st.i + 1].id);
  }
  ui();
}

function ui() {
  const c = st.list[st.i];
  if (!c) return;
  $("#pTitle").textContent = `${c.label}（${st.i + 1}/${st.list.length}）`;
  $("#pSub").textContent = `${fmtDay(c.at)} ${fmtTime(c.at)}${c.map ? "・" + c.map : ""}${c.result ? "・" + resText(c.result) : ""}${(c.tags || []).length ? "・🏷 " + c.tags.join("・") : ""}`;
  document.querySelector(".decide").classList.toggle("hidden", !st.review);   // いる / いらない は整理のときだけ（ふだん見ているときに押しまちがえないように）
  $("#pNo").textContent = st.recheck ? "🗑 消す" : "✕ いらない";
  $("#pFav").textContent = c.fav ? "★" : "☆";
  $("#pFav").classList.toggle("on", !!c.fav);
  $("#pTag").classList.toggle("on", (c.tags || []).length > 0);
  $("#pPrev").disabled = st.i === 0;
  $("#pNext").disabled = st.i >= st.list.length - 1;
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
  st.prev = null;
  st.cur = null;
  const v = $("#video");
  v.pause();
  v.removeAttribute("src");
  v.load();
  $("#player").classList.add("hidden");
  $("#ask").classList.add("hidden");
  render();
}

$("#video").onended = () => {
  if (st.review && st.mode === "loop") return;
  if (st.i < st.list.length - 1) {
    const c = st.list[st.i];
    if (st.review && !c._decided) st.prev = c;          // 決めずに流れた動画は、次の動画の上で決められる
    st.i++;
    show();
  }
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
    st.review = true; st.recheck = true;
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
vid.ontimeupdate = () => { if (vid.duration) $("#prog i").style.width = `${(100 * vid.currentTime / vid.duration).toFixed(1)}%`; };
$("#prog").onclick = (e) => {
  const r = e.currentTarget.getBoundingClientRect();
  if (vid.duration) vid.currentTime = Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)) * vid.duration;
};
$("#bigPlay").onclick = () => vid.play().catch(() => {});

window.addEventListener("pagehide", () => { for (const id of [...pending.keys()]) { clearTimeout(pending.get(id)); realDelete(id); } });
$("#pPrev").onclick = () => { if (st.i > 0) { st.i--; show(); } };
$("#pNext").onclick = () => {
  if (st.i < st.list.length - 1) {
    const c = st.list[st.i];
    if (st.review && !c._decided) st.prev = c;
    st.i++; show();
  }
};
$("#pClose").onclick = close;
$("#pTag").onclick = () => $("#tagRow").classList.toggle("hidden");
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
