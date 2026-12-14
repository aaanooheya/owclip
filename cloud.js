// OWクリップ（ドライブ版）: PC が切れていても、Google ドライブに送ったクリップを同じ画面で見る
// - Google でログインして、自分のドライブの「OWクリップ」フォルダを読む（他の人には見えない）
// - 一覧は PC が置いた _data/clips.json、サムネイルは _data/thumbs/<id>.jpg
// - ★ / いる / いらない候補 / カテゴリ / 消す は _data/phone_actions.json に書いておき、PC が動いたときに反映する
(() => {
  const CFG = window.OW_CFG || {};
  const SCOPE = "https://www.googleapis.com/auth/drive";
  const API = "https://www.googleapis.com/drive/v3";
  const UP = "https://www.googleapis.com/upload/drive/v3";
  const FOLDER_MIME = "application/vnd.google-apps.folder";
  const $ = (s) => document.querySelector(s);

  // ---------- ログイン ----------
  let token = null, exp = 0, client = null, waiters = [];
  try {
    const s = JSON.parse(sessionStorage.getItem("owc.tok") || "null");
    if (s && s.exp > Date.now() + 60000) { token = s.t; exp = s.exp; }
  } catch { /* なし */ }

  function getClient() {
    if (client) return client;
    client = google.accounts.oauth2.initTokenClient({
      client_id: CFG.clientId,
      scope: SCOPE,
      callback: (r) => {
        const w = waiters; waiters = [];
        if (r.error) { w.forEach((x) => x.rej(new Error("ログインできませんでした: " + r.error))); return; }
        token = r.access_token;
        exp = Date.now() + (Number(r.expires_in || 3600) - 60) * 1000;
        sessionStorage.setItem("owc.tok", JSON.stringify({ t: token, exp }));
        w.forEach((x) => x.res(token));
      },
      error_callback: (e) => { const w = waiters; waiters = []; w.forEach((x) => x.rej(new Error("ログインを中止しました" + (e && e.type ? `（${e.type}）` : "")))); },
    });
    return client;
  }
  function login(prompt = "") {
    return new Promise((res, rej) => { waiters.push({ res, rej }); getClient().requestAccessToken({ prompt }); });
  }
  async function tok() {
    if (token && Date.now() < exp) return token;
    return login("");
  }
  async function api(url, opt = {}, raw = false, retry = true) {
    const t = await tok();
    const r = await fetch(url.startsWith("http") ? url : API + url, { ...opt, headers: { ...(opt.headers || {}), Authorization: "Bearer " + t } });
    if (r.status === 401 && retry) {
      token = null; sessionStorage.removeItem("owc.tok");
      return api(url, opt, raw, false);
    }
    if (!r.ok) throw new Error(`ドライブから読めませんでした（${r.status}）`);
    return raw ? r : r.json();
  }
  const q = (s) => encodeURIComponent(s);
  async function list(query) {
    let out = [], page = "";
    do {
      const r = await api(`/files?q=${q(query)}&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&spaces=drive${page ? "&pageToken=" + page : ""}`);
      out = out.concat(r.files || []);
      page = r.nextPageToken;
    } while (page);
    return out;
  }
  const children = (id) => list(`'${id}' in parents and trashed=false`);

  // ---------- 読み込み ----------
  const d = { folder: null, data: null, files: new Map(), thumbs: new Map(), byId: new Map(), actFile: null, acts: [], applied: new Set() };

  async function locate() {
    const fs = await list(`name='OWクリップ' and mimeType='${FOLDER_MIME}' and trashed=false`);
    for (const f of fs) {
      const meta = (await children(f.id)).find((x) => x.name === "_data" && x.mimeType === FOLDER_MIME);
      if (meta) { d.folder = f.id; d.meta = meta.id; return; }
    }
    throw new Error("ドライブに「OWクリップ」が見つかりません。PC の OWクリップで「☁ 全部送る」を押してください");
  }

  function applyActions(data) {
    const clips = new Map(data.clips.map((c) => [c.id, c]));
    for (const a of d.acts.slice().sort((x, y) => x.t - y.t)) {
      if (d.applied.has(a.k)) continue;
      const c = clips.get(a.id);
      if (!c) continue;
      if (a.a === "fav" || a.a === "unfav") c.fav = a.a === "fav";
      else if (a.a === "keep" || a.a === "unkeep") { c.kept = a.a === "keep"; if (c.kept) c.rejected = false; }
      else if (a.a === "rej" || a.a === "unrej") { c.rejected = a.a === "rej"; if (c.rejected) c.kept = false; }
      else if ((a.a === "tag" || a.a === "untag") && a.v) c.tags = [...(c.tags || []).filter((x) => x !== a.v), ...(a.a === "tag" ? [a.v] : [])];
      else if (a.a === "used" || a.a === "unused") c.used = a.a === "used";
      else if (a.a === "del") clips.delete(a.id);
    }
    data.clips = [...clips.values()].filter((c) => d.files.has(c.file)).map((c) => ({ ...c, light: true }));
    return data;
  }

  async function load() {
    if (!d.folder) await locate();
    const [vids, meta] = await Promise.all([children(d.folder), children(d.meta)]);
    d.files = new Map(vids.filter((f) => f.name.endsWith(".mp4")).map((f) => [f.name, f.id]));
    const cj = meta.find((f) => f.name === "clips.json");
    if (!cj) throw new Error("一覧がまだありません。PC の OWクリップで「☁ 全部送る」か「一覧を更新」を押してください");
    const th = meta.find((f) => f.name === "thumbs" && f.mimeType === FOLDER_MIME);
    const af = meta.find((f) => f.name === "phone_actions.json");
    const ap = meta.find((f) => f.name === "applied.json");
    const [data, thumbs, acts, applied] = await Promise.all([
      api(`/files/${cj.id}?alt=media`),
      th ? children(th.id) : [],
      af ? api(`/files/${af.id}?alt=media`).catch(() => ({})) : {},
      ap ? api(`/files/${ap.id}?alt=media`).catch(() => ({})) : {},
    ]);
    d.thumbs = new Map(thumbs.map((f) => [f.name.replace(/\.jpg$/, ""), f.id]));
    d.actFile = af ? af.id : null;
    d.acts = acts.actions || [];
    d.applied = new Set(applied.applied || []);
    const out = applyActions(data);
    d.byId = new Map(out.clips.map((c) => [c.id, c]));
    return out;
  }

  // ---------- サムネイルと動画（読み込んでから URL にする） ----------
  const thumbCache = new Map();
  let running = 0;
  const queue = [];
  function limited(fn) {                       // サムネイルは同時に 6 枚まで
    return new Promise((res, rej) => {
      const go = () => { running++; fn().then(res, rej).finally(() => { running--; const n = queue.shift(); if (n) n(); }); };
      running < 6 ? go() : queue.push(go);
    });
  }
  function thumb(id) {
    if (thumbCache.has(id)) return thumbCache.get(id);
    const fid = d.thumbs.get(id);
    const p = fid ? limited(() => api(`/files/${fid}?alt=media`, {}, true).then((r) => r.blob()).then((b) => URL.createObjectURL(b))).catch(() => "") : Promise.resolve("");
    thumbCache.set(id, p);
    return p;
  }

  const vidCache = new Map();                  // 最近の 3 本だけ覚えておく
  function video(id) {
    if (vidCache.has(id)) { const p = vidCache.get(id); vidCache.delete(id); vidCache.set(id, p); return p; }
    const c = d.byId.get(id);
    const fid = c && d.files.get(c.file);
    if (!fid) return Promise.reject(new Error("ドライブに動画がありません"));
    const p = api(`/files/${fid}?alt=media`, {}, true).then((r) => r.blob()).then((b) => URL.createObjectURL(new Blob([b], { type: "video/mp4" })));
    p.catch(() => vidCache.delete(id));
    vidCache.set(id, p);
    while (vidCache.size > 3) {
      const [old, op] = vidCache.entries().next().value;
      vidCache.delete(old);
      op.then((u) => setTimeout(() => URL.revokeObjectURL(u), 60000)).catch(() => {});
    }
    return p;
  }

  // ---------- ショート動画の素材（PC が _data/short に置いた 曲・ホグ君・フォント・型） ----------
  // 一度読んだものはスマホに覚えておく（版が同じなら読み直さない）
  let shortDir = null;
  async function shortFiles() {
    if (!shortDir) {
      const f = (await children(d.meta)).find((x) => x.name === "short" && x.mimeType === FOLDER_MIME);
      if (!f) throw new Error("ショート動画の素材がドライブにまだありません。PC の OWクリップを一度起動してください");
      shortDir = new Map((await children(f.id)).map((x) => [x.name, x.id]));
    }
    return shortDir;
  }
  async function shortAsset(name, ver) {
    const fid = (await shortFiles()).get(name);
    if (!fid) { shortDir = null; throw new Error(`ショート動画の素材（${name}）がドライブにありません`); }
    const key = `https://owclip.cache/short/${name}?v=${ver || ""}`;
    let cache = null;
    if (ver && window.caches) {
      try { cache = await caches.open("owshort"); const hit = await cache.match(key); if (hit) return URL.createObjectURL(await hit.blob()); } catch { cache = null; }
    }
    const b = await (await api(`/files/${fid}?alt=media`, {}, true)).blob();
    if (cache) { try { await cache.put(key, new Response(b)); } catch { /* 覚えられなくても使える */ } }
    return URL.createObjectURL(b);
  }

  // ---------- ★ / いる / いらない（ドライブに書いておき、PC が反映する） ----------
  let writing = Promise.resolve();
  function action(id, a, v) {
    d.acts = d.acts.filter((x) => !d.applied.has(x.k));
    d.acts.push({ k: (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()), id, a, t: Date.now() / 1000, ...(v ? { v } : {}) });
    const body = JSON.stringify({ actions: d.acts });
    writing = writing.then(async () => {
      if (d.actFile) {
        await api(`${UP}/files/${d.actFile}?uploadType=media`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body });
      } else {
        const boundary = "owc" + Date.now();
        const meta = JSON.stringify({ name: "phone_actions.json", parents: [d.meta], mimeType: "application/json" });
        const multi = `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: application/json\r\n\r\n${body}\r\n--${boundary}--`;
        const r = await api(`${UP}/files?uploadType=multipart&fields=id`, { method: "POST", headers: { "Content-Type": `multipart/related; boundary=${boundary}` }, body: multi });
        d.actFile = r.id;
      }
    });
    return writing.then(() => true, () => false);
  }

  // ---------- 最初の画面 ----------
  function start(load) {
    const note = document.createElement("p");
    note.className = "note";
    note.textContent = "ドライブ版（PC が切れていても見られます。★・整理は PC が動いたときに反映されます）";
    document.querySelector("header").appendChild(note);
    if (!CFG.clientId) { $("#list").innerHTML = `<p class="empty">設定（ログイン用の ID）がまだです</p>`; return; }
    const go = async () => {
      $("#list").innerHTML = `<p class="hint">ドライブから読み込んでいます…</p>`;
      try { await tok(); } catch (e) { showLogin(e.message); return; }
      await load();
    };
    const showLogin = (msg = "") => {
      $("#list").innerHTML = `<div class="login"><p>自分の Google ドライブに送ったクリップを見ます。</p>
        <button id="gLogin">Google でログインして見る</button>${msg ? `<p class="hint">${msg}</p>` : ""}</div>`;
      $("#gLogin").onclick = () => { login("").then(go, (e) => showLogin(e.message)); };
    };
    const ready = () => (token && Date.now() < exp ? go() : showLogin());
    if (window.google && google.accounts) ready();
    else window.addEventListener("load", ready);
  }

  window.OWBackend = {
    load, thumb, video, prefetch: (id) => { video(id).catch(() => {}); }, shortAsset,
    fav: (id, on) => action(id, on ? "fav" : "unfav"),
    keep: (id, on) => action(id, on ? "keep" : "unkeep"),
    del: (id) => action(id, "del"),
    reject: (id, on) => action(id, on ? "rej" : "unrej"),
    tag: (id, t, on) => action(id, on ? "tag" : "untag", t),
    used: async (ids, on) => { for (const id of ids) if (!(await action(id, on ? "used" : "unused"))) return false; return true; },
    start, noReload: true,
  };
})();
