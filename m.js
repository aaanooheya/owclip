// OWクリップ（スマホ用）: 見る・★を付ける・いる / いらない を選ぶ
// データの取り先（B）は2つ: PC（Tailscale 経由）と、Google ドライブ（cloud.js。PC が切れていても見られる）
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
  del: (id) => fetch(`/api/clips/${enc(id)}`, { method: "DELETE", keepalive: true }).then((r) => r.ok),
};
// URL か Promise<URL> を img / video に入れる（ドライブは読み込んでから URL ができる）
function setSrc(el, src) {
  if (typeof src === "string") { el.src = src; return Promise.resolve(); }
  const token = (el._tok = (el._tok || 0) + 1);
  return src.then((u) => { if (el._tok === token && u) el.src = u; });
}
const st = { tab: localStorage.getItem("owm.tab") || "match", data: null, open: null, list: [], i: 0, review: false, decided: { yes: 0, no: 0 } };
const pending = new Map();   // いらない と押したクリップ → 消すまでのタイマー（5秒は元に戻せる）

const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const pad = (n) => String(n).padStart(2, "0");
const fmtDay = (t) => { const d = new Date(t * 1000); return `${d.getMonth() + 1}/${d.getDate()}（${"日月火水木金土"[d.getDay()]}）`; };
const fmtTime = (t) => { const d = new Date(t * 1000); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const resText = (r) => ({ VICTORY: "勝ち", DEFEAT: "負け", DRAW: "引き分け" }[r] || "");
const resBadge = (r) => r ? `<span class="res ${r === "VICTORY" ? "win" : "lose"}">${resText(r)}</span>` : "";

function assistText(m) {
  const s = m.stats;
  if (m.stats_from === "game") return s.assist;
  if (m.stats_from === "board") return s.assist_final ? s.assist : `${s.assist}以上`;
  return "−";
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
    ${c.fav ? `<i class="star">★</i>` : ""}${c.kept ? `<i class="kept">✓</i>` : ""}${c.light ? "" : `<i class="heavy">高画質・重い</i>`}
    <div class="cap"><b>${esc(c.label)}</b><span>${Math.round(c.duration)}秒</span></div>`;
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

function render() {
  document.querySelectorAll("#tabs button").forEach((b) => b.classList.toggle("on", b.dataset.tab === st.tab));
  const box = $("#list");
  box.innerHTML = "";
  const clips = [...st.data.clips].filter((c) => !pending.has(c.id)).sort((a, b) => b.at - a.at);
  if (st.tab === "review") {
    const all = localStorage.getItem("owm.rvAll") === "1";
    const todo = clips.filter((c) => !c.fav && (all || !c.kept));       // ★は残すと決めたもの。整理には出さない
    box.innerHTML = `<div class="rv"><div class="hint">まだ選んでいないクリップ</div><div class="big">${clips.filter((c) => !c.fav && !c.kept).length} 本</div>
      <p class="hint">次々に流れるので「いる / いらない」を押していきます。順番は毎回ばらばらです。★のクリップは出しません。いらないものは PC のごみ箱へ入ります。</p>
      <button id="rvStart" ${todo.length ? "" : "disabled"}>▶ 見ながら整理を始める</button>
      <label><input type="checkbox" id="rvAll" ${all ? "checked" : ""}> 整理済み（✓）も出す</label></div>`;
    $("#rvAll").onchange = (e) => { localStorage.setItem("owm.rvAll", e.target.checked ? "1" : "0"); render(); };
    $("#rvStart").onclick = () => {
      const list = todo.slice();
      for (let i = list.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [list[i], list[j]] = [list[j], list[i]]; }
      st.decided = { yes: 0, no: 0 };
      play(list, 0, true);
    };
    return;
  }
  if (st.tab !== "match") {
    const list = st.tab === "fav" ? clips.filter((c) => c.fav) : clips;
    if (!list.length) { box.innerHTML = `<p class="empty">${st.tab === "fav" ? "★を付けたクリップはまだありません" : "クリップはまだありません"}</p>`; return; }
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
  for (const c of clips) {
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
      <div class="minfo"><div class="mtop"><b>${fmtTime(m.started)}</b><span>${esc(m.map || "マップ不明")}</span>${resBadge(m.result)}</div>
      <div class="stats">${s ? `キル <b>${s.kill}</b>・アシスト <b>${assistText(m)}</b>・デス <b>${s.death}</b>` : ""}</div>
      <div class="stats">クリップ ${list.length} 本${m.duration ? `・${Math.round(m.duration / 60)}分` : ""}</div></div></div>`;
    setSrc(el.querySelector(".mhead img"), B.thumb(list[0].id));
    const g = grid(list);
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
function play(list, i, review = false) {
  st.review = review;
  st.list = list;
  st.i = i;
  $("#player").classList.remove("hidden");
  show();
}

function show() {
  const c = st.list[st.i];
  if (!c) return close();
  const v = $("#video");
  v.removeAttribute("src");
  $("#player").classList.add("loading");
  setSrc(v, B.video(c.id)).then(() => { $("#player").classList.remove("loading"); v.play().catch(() => {}); },
    (e) => { $("#player").classList.remove("loading"); $("#pSub").textContent = "再生できません: " + e.message; });
  if (B.prefetch && st.list[st.i + 1]) B.prefetch(st.list[st.i + 1].id);
  $("#pTitle").textContent = `${c.label}（${st.i + 1}/${st.list.length}）`;
  $("#pSub").textContent = `${fmtDay(c.at)} ${fmtTime(c.at)}${c.map ? "・" + c.map : ""}${c.result ? "・" + resText(c.result) : ""}`;
  document.querySelector(".decide").classList.toggle("hidden", !st.review);   // いる / いらない は「見ながら整理」のときだけ（ふだん見ているときに押しまちがえないように）
  $("#pFav").textContent = c.fav ? "★" : "☆";
  $("#pFav").classList.toggle("on", !!c.fav);
  $("#pPrev").disabled = st.i === 0;
  $("#pNext").disabled = st.i >= st.list.length - 1;
}

function close() {
  if (st.review && (st.decided.yes || st.decided.no)) {
    setTimeout(() => alert(`整理しました: いる ${st.decided.yes} 本・いらない ${st.decided.no} 本`), 50);
  }
  st.review = false;
  const v = $("#video");
  v.pause();
  v.removeAttribute("src");
  v.load();
  $("#player").classList.add("hidden");
  render();
}

$("#video").onended = () => { if (st.i < st.list.length - 1) { st.i++; show(); } };

function next() {
  if (st.i < st.list.length - 1) { st.i++; show(); } else close();
}

async function setKept(c, on) {
  const ok = await B.keep(c.id, on);
  if (ok) c.kept = on;
  return ok;
}

function realDelete(id) {
  pending.delete(id);
  return B.del(id).then((ok) => {
    if (ok && st.data) st.data.clips = st.data.clips.filter((c) => c.id !== id);
  });
}

$("#pYes").onclick = async () => {
  const c = st.list[st.i];
  if (!c || !st.review) return;
  if (await setKept(c, true)) st.decided.yes++;
  next();
};

$("#pNo").onclick = () => {
  const c = st.list[st.i];
  if (!c || !st.review) return;
  const at = st.i;
  pending.set(c.id, setTimeout(() => realDelete(c.id), 5000));
  st.decided.no++;
  st.list = st.list.filter((x) => x !== c);
  const u = $("#undo");
  u.classList.remove("hidden");
  clearTimeout(u.h);
  u.h = setTimeout(() => u.classList.add("hidden"), 5000);
  u.querySelector("button").onclick = () => {          // 押しまちがえ: 消さずに、そのクリップに戻る
    clearTimeout(pending.get(c.id));
    pending.delete(c.id);
    st.decided.no--;
    st.list.splice(at, 0, c);
    st.i = at;
    u.classList.add("hidden");
    if ($("#player").classList.contains("hidden")) $("#player").classList.remove("hidden");
    show();
  };
  if (st.i >= st.list.length) return close();      // 最後の1本だった（「元に戻す」は閉じた後も出ている）
  show();
};

window.addEventListener("pagehide", () => { for (const id of [...pending.keys()]) { clearTimeout(pending.get(id)); realDelete(id); } });
$("#pPrev").onclick = () => { if (st.i > 0) { st.i--; show(); } };
$("#pNext").onclick = () => { if (st.i < st.list.length - 1) { st.i++; show(); } };
$("#pClose").onclick = close;
$("#pFav").onclick = async () => {
  const c = st.list[st.i];
  const on = !c.fav;
  if (await B.fav(c.id, on)) { c.fav = on; show(); }
};
document.querySelectorAll("#tabs button").forEach((b) => b.onclick = () => {
  st.tab = b.dataset.tab;
  localStorage.setItem("owm.tab", st.tab);
  render();
  window.scrollTo(0, 0);
});
document.addEventListener("visibilitychange", () => { if (!document.hidden && $("#player").classList.contains("hidden") && !B.noReload) load(); });
if (B.start) B.start(load); else load();
