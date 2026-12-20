/* MY WORLD JOURNEY
 * 訪問した国・地域を世界地図で見せるためのアプリ(ビルド不要・サーバー不要)
 *
 * 構成
 *   1. 定数・マスタ        6. 地図(Canvas: 地球儀/平面・回転・ズーム)
 *   2. 保存・状態管理       7. 閲覧画面(統計・詳細・一覧)
 *   3. 集計                 8. 編集画面(検索・絞り込み・チェック)
 *   4. UI部品(toast/modal)  9. データ管理(書き出し・復元・引き継ぎ・リセット)
 *   5. 画面遷移            10. 起動処理
 */
(() => {
  'use strict';

  const WORLD = window.MWJ_WORLD;
  if (!WORLD || !window.MWJ_GEO || !window.MWJLib) {
    document.body.textContent = '地図データを読み込めませんでした。ページを再読み込みしてください。';
    return;
  }

  /* ------------------------------------------------------------------
   * 1. 定数・マスタ
   * ---------------------------------------------------------------- */
  const APP_NAME = 'MY WORLD JOURNEY';
  const APP_VERSION = '1.1.0';
  const SCHEMA = 1;
  const KEY = 'mwj:v1:data';
  const KEY_SNAP = 'mwj:v1:snapshot';
  const KEY_META = 'mwj:v1:meta';
  const KEY_CORRUPT = 'mwj:v1:corrupt:';

  const CONT = {
    AS: { n: 'アジア', e: 'Asia' },
    EU: { n: 'ヨーロッパ', e: 'Europe' },
    NA: { n: '北アメリカ', e: 'North America' },
    SA: { n: '南アメリカ', e: 'South America' },
    AF: { n: 'アフリカ', e: 'Africa' },
    OC: { n: 'オセアニア', e: 'Oceania' },
    AN: { n: '南極', e: 'Antarctica' },
  };
  const CONT_ORDER = ['AS', 'EU', 'NA', 'SA', 'AF', 'OC', 'AN'];

  const ENT = WORLD.entities;
  const BY_ID = new Map(ENT.map((e) => [e.id, e]));
  const TOTAL_C = ENT.filter((e) => e.k === 'c').length;
  const TOTAL_R = ENT.filter((e) => e.k === 'r').length;
  const collator = new Intl.Collator('ja');
  const SORTED = [...ENT].sort((a, b) => collator.compare(a.y, b.y) || a.id.localeCompare(b.id));

  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

  const ICONS = {
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 9l6 6 6-6" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    close: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" stroke="currentColor" stroke-width="2" stroke-linecap="round" fill="none"/></svg>',
    pin: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 21s7-6.2 7-11.5A7 7 0 0 0 5 9.5C5 14.8 12 21 12 21z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="9.5" r="2.4" fill="none" stroke="currentColor" stroke-width="1.8"/></svg>',
  };
  const icon = (name) => {
    const t = document.createElement('template');
    t.innerHTML = ICONS[name];
    return t.content.firstChild;
  };

  /** 安全なDOM生成(ユーザー入力は常にtextContent経由) */
  function h(tag, props, ...kids) {
    const el = document.createElement(tag);
    if (props) {
      for (const [k, v] of Object.entries(props)) {
        if (v == null || v === false) continue;
        if (k === 'class') el.className = v;
        else if (k === 'text') el.textContent = v;
        else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
        else if (v === true) el.setAttribute(k, '');
        else el.setAttribute(k, v);
      }
    }
    for (const kid of kids.flat()) {
      if (kid == null || kid === false) continue;
      el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
    }
    return el;
  }

  const norm = (s) =>
    String(s)
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[\u30a1-\u30f6]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0x60))
      .replace(/[\s・･\-_.,、。()（）]/g, '');

  const pad2 = (n) => String(n).padStart(2, '0');
  const stamp = (d = new Date()) =>
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}-${pad2(d.getHours())}${pad2(d.getMinutes())}`;
  const fmtDate = (ts) => {
    const d = new Date(ts);
    return `${d.getFullYear()}/${pad2(d.getMonth() + 1)}/${pad2(d.getDate())} ${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };

  /* ------------------------------------------------------------------
   * 2. 保存・状態管理
   * ---------------------------------------------------------------- */
  let storageOK = true;
  const lsGet = (k) => { try { return localStorage.getItem(k); } catch (_) { storageOK = false; return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); return true; } catch (_) { storageOK = false; return false; } };

  /** @type {Record<string,{visited:boolean,years:number[],cities:string,memo:string}>} */
  let entries = {};
  let meta = { hintDismissed: false, lastExport: null, noteSnoozeUntil: 0, map: { mode: 'globe', auto: false } };
  let revCounter = 0;
  let currentRev = 0;
  const history = [];

  const emptyEntry = () => ({ visited: false, years: [], cities: '', memo: '' });
  const hasDetails = (en) => en.years.length > 0 || !!en.cities || !!en.memo;
  const isVisited = (id) => !!(entries[id] && entries[id].visited);

  function parseYears(str) {
    const m = String(str).normalize('NFKC').match(/(?:19|20)\d{2}/g) || [];
    return [...new Set(m.map(Number))].filter((y) => y >= 1900 && y <= 2100).sort((a, b) => a - b);
  }

  /** 外部入力(保存データ・バックアップ)を検証して正規化する */
  function sanitizeEntries(raw) {
    const out = {};
    let unknown = 0;
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { entries: out, unknown };
    for (const [key, val] of Object.entries(raw)) {
      const id = String(key).toUpperCase();
      if (!BY_ID.has(id)) { unknown++; continue; }
      let v = val;
      if (v === true) v = { visited: true };
      if (!v || typeof v !== 'object') { unknown++; continue; }
      const en = {
        visited: v.visited !== false,
        years: Array.isArray(v.years) ? parseYears(v.years.join(' ')) : [],
        cities: typeof v.cities === 'string' ? v.cities.slice(0, 200) : '',
        memo: typeof v.memo === 'string' ? v.memo.slice(0, 2000) : '',
      };
      if (en.visited || hasDetails(en)) out[id] = en;
    }
    return { entries: out, unknown };
  }

  const cleanEntries = () => {
    for (const id of Object.keys(entries)) {
      const en = entries[id];
      if (!en.visited && !hasDetails(en)) delete entries[id];
    }
  };

  const serialize = () =>
    JSON.stringify({ app: APP_NAME, schema: SCHEMA, appVersion: APP_VERSION, savedAt: new Date().toISOString(), entries });

  let saveTimer = 0;
  function persist() {
    clearTimeout(saveTimer);
    saveTimer = 0;
    if (!lsSet(KEY, serialize())) showBanner('この環境では端末内に保存できません(プライベートブラウズや容量不足など)。「編集」→「データ管理」からバックアップを書き出してください。');
  }
  function persistSoon() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(persist, 350);
  }
  const flushSave = () => { if (saveTimer) persist(); };

  function saveMeta() { lsSet(KEY_META, JSON.stringify(meta)); }
  function loadMeta() {
    try {
      const m = JSON.parse(lsGet(KEY_META) || 'null');
      if (m && typeof m === 'object') meta = { ...meta, ...m };
    } catch (_) { /* 既定値のまま */ }
    const mp = meta.map && typeof meta.map === 'object' ? meta.map : {};
    meta.map = { mode: mp.mode === 'flat' ? 'flat' : 'globe', auto: mp.auto === true };
  }

  function saveSnapshot(reason, snapEntries = entries) {
    lsSet(KEY_SNAP, JSON.stringify({ ts: Date.now(), reason, entries: snapEntries }));
  }
  function loadSnapshot() {
    try {
      const s = JSON.parse(lsGet(KEY_SNAP) || 'null');
      if (s && s.entries) return { ts: s.ts, reason: s.reason, entries: sanitizeEntries(s.entries).entries };
    } catch (_) { /* 無効 */ }
    return null;
  }

  /** 保存データの読み込み。初回は初期データ(日本のみ訪問済み)を用意する */
  function loadState() {
    loadMeta();
    const raw = lsGet(KEY);
    if (raw == null) {
      entries = { JP: { visited: true, years: [], cities: '', memo: '' } };
      persist();
      return 'seed';
    }
    try {
      entries = sanitizeEntries(JSON.parse(raw).entries).entries;
      return 'ok';
    } catch (_) {
      lsSet(KEY_CORRUPT + Date.now(), raw); // 壊れたデータも消さずに退避する
      entries = {};
      return 'corrupt';
    }
  }

  /** 変更はすべてこの関数を通す(元に戻す履歴・保存・再描画を一括で行う) */
  function mutate(label, fn) {
    const before = JSON.stringify(entries);
    const beforeRev = currentRev;
    fn();
    cleanEntries();
    if (JSON.stringify(entries) === before) return false;
    currentRev = ++revCounter;
    history.push({ label, before, beforeRev, afterRev: currentRev });
    if (history.length > 50) history.shift();
    persist();
    refreshAll();
    return true;
  }

  const canUndo = () => {
    const top = history[history.length - 1];
    return !!top && top.afterRev === currentRev;
  };

  function undo() {
    const top = history[history.length - 1];
    if (!top || top.afterRev !== currentRev) {
      toast('これ以上は元に戻せません(詳細の入力などで状態が変わっています)');
      return false;
    }
    entries = JSON.parse(top.before);
    history.pop();
    currentRev = top.beforeRev;
    persist();
    refreshAll();
    toast(`「${top.label}」を元に戻しました`);
    return true;
  }

  function updateDetail(id, patch) {
    const en = entries[id];
    if (!en || !en.visited) return;
    Object.assign(en, patch);
    currentRev = ++revCounter; // 以前の「元に戻す」は無効にする(入力内容を巻き戻さないため)
    persistSoon();
    updateUndoButton();
    if (selectedId === id) renderDetail();
  }

  function setVisited(ids, value, label) {
    return mutate(label, () => {
      for (const id of ids) {
        if (value) {
          const en = entries[id] || (entries[id] = emptyEntry());
          en.visited = true;
        } else if (entries[id]) {
          entries[id].visited = false; // 入力済みの詳細は保持する
        }
      }
    });
  }

  /* ------------------------------------------------------------------
   * 3. 集計(地図・数値・一覧はすべてここから得た同じ状態を表示する)
   * ---------------------------------------------------------------- */
  function computeStats() {
    let countries = 0;
    let regions = 0;
    const conts = new Set();
    for (const e of ENT) {
      if (!isVisited(e.id)) continue;
      if (e.k === 'c') countries++; else regions++;
      conts.add(e.c);
    }
    return { countries, regions, continents: conts.size };
  }

  /** 地図の色・数値・一覧が一致しているかを検証する(テスト・デバッグ用)。地図は同期的に描き直してから比較する */
  function selfCheck() {
    render();
    const s = computeStats();
    const stateVisited = ENT.filter((e) => isVisited(e.id)).map((e) => e.id);
    const drawn = [...drawnVisited];
    const diff = [
      ...stateVisited.filter((id) => !drawnVisited.has(id)),
      ...drawn.filter((id) => !isVisited(id)),
    ];
    const dom = {
      countries: drawn.filter((id) => BY_ID.get(id).k === 'c').length,
      regions: drawn.filter((id) => BY_ID.get(id).k === 'r').length,
    };
    const ui = {
      countries: Number($('#st-countries').textContent),
      regions: Number($('#st-regions').textContent),
      continents: Number($('#st-continents').textContent),
    };
    const chips = $$('#visited-groups .vchip').length;
    const checked = SORTED.filter((e) => rowEls.get(e.id)?.input.checked).length;
    const ok =
      diff.length === 0 &&
      dom.countries === s.countries && dom.regions === s.regions &&
      ui.countries === s.countries && ui.regions === s.regions && ui.continents === s.continents &&
      chips === s.countries + s.regions &&
      checked === s.countries + s.regions;
    return { ok, stats: s, dom, ui, chips, checked, diff };
  }

  /* ------------------------------------------------------------------
   * 4. UI部品(toast / banner / modal)
   * ---------------------------------------------------------------- */
  let toastTimer = 0;
  function hideToast() { $('#toast').hidden = true; }
  function toast(msg, opts = {}) {
    const el = $('#toast');
    el.replaceChildren(h('span', { text: msg }));
    if (opts.undo) {
      el.append(h('button', { type: 'button', text: '元に戻す', onclick: () => { hideToast(); undo(); } }));
    }
    el.style.animation = 'none';
    void el.offsetWidth;
    el.style.animation = '';
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(hideToast, opts.undo ? 7000 : 3200);
  }

  function showBanner(msg) {
    const b = $('#banner');
    b.textContent = msg;
    b.hidden = false;
  }

  /** @returns {Promise<string|null>} 押されたボタンのid(×や外側タップ・Escはnull) */
  function openModal({ title, body, actions, onMount }) {
    return new Promise((resolve) => {
      const prevFocus = document.activeElement;
      const btns = new Map();
      let back;
      const onKey = (ev) => {
        if (ev.key === 'Escape') { ev.preventDefault(); close(null); }
        if (ev.key === 'Tab') {
          const f = $$('button:not([disabled]), input, [tabindex]:not([tabindex="-1"])', back);
          if (!f.length) return;
          const first = f[0];
          const last = f[f.length - 1];
          if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
          else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
        }
      };
      function close(val) {
        document.removeEventListener('keydown', onKey, true);
        back.remove();
        document.body.style.overflow = '';
        if (prevFocus && prevFocus.focus) prevFocus.focus();
        resolve(val);
      }
      const variantClass = { primary: 'btn-primary', danger: 'btn-danger', ghost: 'btn-ghost' };
      const actionEls = actions.map((a) => {
        const b = h('button', { type: 'button', class: `btn ${variantClass[a.variant] || 'btn-ghost'}`, text: a.label, disabled: !!a.disabled, onclick: () => close(a.id) });
        btns.set(a.id, b);
        return b;
      });
      const modal = h('div', { class: 'modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': title },
        h('h3', { text: title }),
        h('div', { class: 'modal-body' }, body),
        h('div', { class: 'modal-actions' }, actionEls));
      back = h('div', { class: 'modal-back', onclick: (ev) => { if (ev.target === back) close(null); } }, modal);
      $('#modal-root').append(back);
      document.body.style.overflow = 'hidden';
      document.addEventListener('keydown', onKey, true);
      if (onMount) onMount({ setDisabled: (id, v) => { btns.get(id).disabled = v; } });
      const firstBtn = actionEls.find((b) => !b.disabled) || actionEls[0];
      firstBtn && firstBtn.focus();
    });
  }

  const infoModal = (title, text) =>
    openModal({ title, body: h('p', { text }), actions: [{ id: 'ok', label: '閉じる', variant: 'primary' }] });

  /* ------------------------------------------------------------------
   * 5. 画面遷移
   * ---------------------------------------------------------------- */
  const app = $('#app');
  let currentScreen = 'view';

  function route() {
    const parts = location.hash.replace(/^#\/?/, '').split('/');
    if (parts[0] === 'import') {
      const code = parts[1] || '';
      window.history.replaceState(null, '', `${location.pathname}${location.search}#/`); // 再読み込みで二重に取り込まないよう消す
      setScreen('view');
      handleShareImport(code);
      return;
    }
    const isEdit = parts[0] === 'edit';
    setScreen(isEdit ? 'edit' : 'view', parts[1] === 'data' ? 'data' : 'list');
  }

  function setScreen(name, tab) {
    const changed = name !== currentScreen;
    if (changed) flushSave();
    currentScreen = name;
    app.dataset.screen = name;
    $('#screen-view').hidden = name !== 'view';
    $('#screen-edit').hidden = name !== 'edit';
    $('#btn-edit').hidden = name === 'edit';
    $('#btn-done').hidden = name !== 'edit';
    $('#btn-undo').hidden = name !== 'edit';
    if (name === 'edit') {
      setTab(tab);
    } else {
      measureMap();
      refreshAll();
    }
    if (changed) window.scrollTo(0, 0);
  }

  function setTab(tab) {
    const isData = tab === 'data';
    $('#tab-list').hidden = isData;
    $('#tab-data').hidden = !isData;
    $('#search-box').hidden = isData;
    $('#tab-btn-list').setAttribute('aria-selected', String(!isData));
    $('#tab-btn-data').setAttribute('aria-selected', String(isData));
    if (isData) renderDataPanel(); else applyFilters();
  }

  /* ------------------------------------------------------------------
   * 6. 地図(Canvas: 地球儀 / 平面)
   *   - 地球儀: 正射図法。ドラッグで回転(慣性あり)、ピンチ/ホイールで拡大縮小
   *   - 平面: イコールアース図法。経度を回して日本を中心にできる(左右は無限に回せる)
   *   - 国の判定は「隠しCanvasに国ごとの色で塗って1ピクセル読む」方式
   * ---------------------------------------------------------------- */
  const GL = window.MWJLib;
  const GEO = window.MWJ_GEO;
  const NS = 'http://www.w3.org/2000/svg';
  const canvas = $('#map');
  const mapWrap = $('#map-wrap');
  const ctx = canvas.getContext('2d');
  const pickCanvas = document.createElement('canvas');
  const pctx = pickCanvas.getContext('2d', { willReadFrequently: true });

  const MAX_K = 40;
  const MARK_PX = 9; // 画面上でこれより小さい国・地域は丸マーカーを併用する
  const HOME = { lon: 138, lat: 35 }; // 日本
  const AUTO_SPEED = 0.006; // 自動回転: 度/ms (=6度/秒)
  const COL = {
    land: '#3b414d', visited: '#22d3c5', border: '#0a1628', grat: 'rgba(140, 170, 215, 0.12)',
    flatOcean: '#0c1c34', mkOff: 'rgba(120, 130, 150, 0.6)', accent: '34, 211, 197',
  };

  const FEAT = new Map(); // id -> GeoJSON Feature
  let DRAW = [];          // 形状を持つ国・地域(大きい順に描く)
  const V = { mode: 'globe', lon: HOME.lon, lat: HOME.lat, k: 1, ty: 0 };
  let cw = 0; let ch = 0; let dpr = 1; let flatS0 = 1; let flatH = 0;
  let proj = null; let pxPerDeg = 1;
  let selectedId = null;
  let pickValid = false;
  const hits = [];
  const drawnVisited = new Set();
  const GRAT = GL.geoGraticule().step([30, 30])();
  const SPHERE = { type: 'Sphere' };

  // 背景の星(固定の乱数で毎回同じ配置)
  const STARS = (() => {
    let s = 20261220;
    const rnd = () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    return Array.from({ length: 70 }, () => [rnd(), rnd(), 0.4 + rnd() * 0.9, 0.2 + rnd() * 0.5]);
  })();

  const normLon = (l) => ((((l + 180) % 360) + 360) % 360) - 180;
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const globeR = () => (Math.min(cw, ch) / 2) * 0.92;
  const reduceMotion = !!(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  function attachGeometry() {
    const fc = GL.feature(GEO, GEO.objects.e);
    for (const f of fc.features) if (BY_ID.has(f.id)) FEAT.set(f.id, f);
    DRAW = ENT.filter((e) => FEAT.has(e.id)).sort((a, b) => b.z - a.z);
  }

  /** 画面サイズに合わせてCanvasの大きさを決める。変化があればtrue */
  function layoutMap() {
    const w = Math.floor(mapWrap.clientWidth);
    if (!w) return false;
    const fit = GL.geoEqualEarth().fitWidth(w - 8, SPHERE);
    flatS0 = fit.scale();
    const b = GL.geoPath(fit).bounds(SPHERE);
    flatH = b[1][1] - b[0][1];
    const h = V.mode === 'globe' ? Math.round(Math.min(w, 560)) : Math.ceil(flatH) + 8;
    const d = Math.min(window.devicePixelRatio || 1, 3);
    if (w === cw && h === ch && d === dpr) return false;
    cw = w; ch = h; dpr = d;
    canvas.width = Math.round(w * d);
    canvas.height = Math.round(h * d);
    canvas.style.height = `${h}px`;
    return true;
  }

  function makeProj() {
    if (V.mode === 'globe') {
      return GL.geoOrthographic().translate([cw / 2, ch / 2]).scale(globeR() * V.k).rotate([-V.lon, -V.lat]).clipAngle(90).precision(0.6);
    }
    return GL.geoEqualEarth().translate([cw / 2, ch / 2 + V.ty]).scale(flatS0 * V.k).rotate([-V.lon, 0]).precision(0.6);
  }

  function clampView() {
    V.k = clamp(V.k, 1, MAX_K);
    V.lon = normLon(V.lon);
    V.lat = clamp(V.lat, -90, 90);
    if (V.mode === 'flat') {
      const maxTy = Math.max(0, (flatH * V.k - ch) / 2);
      V.ty = clamp(V.ty, -maxTy, maxTy);
    } else {
      V.ty = 0;
    }
  }

  function render() {
    if (!cw) return;
    clampView();
    proj = makeProj();
    const globe = V.mode === 'globe';
    const c = ctx;
    const path = GL.geoPath(proj, c);
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, cw, ch);
    hits.length = 0;
    drawnVisited.clear();

    // --- 背景・海
    const sc = proj.scale();
    const [tx, ty] = proj.translate();
    if (globe) {
      for (const [fx, fy, r, a] of STARS) {
        c.fillStyle = `rgba(200, 220, 255, ${a})`;
        c.beginPath(); c.arc(fx * cw, fy * ch, r, 0, 6.2832); c.fill();
      }
      if (sc < Math.max(cw, ch) * 1.4) { // 大気の光(拡大しすぎたら省略)
        const g = c.createRadialGradient(tx, ty, sc * 0.97, tx, ty, sc * 1.12);
        g.addColorStop(0, `rgba(${COL.accent}, 0.42)`);
        g.addColorStop(1, `rgba(${COL.accent}, 0)`);
        c.fillStyle = g;
        c.beginPath(); c.arc(tx, ty, sc * 1.12, 0, 6.2832); c.fill();
      }
      const og = c.createRadialGradient(tx - sc * 0.32, ty - sc * 0.38, sc * 0.08, tx, ty, sc * 1.05);
      og.addColorStop(0, '#173a68');
      og.addColorStop(1, '#091628');
      c.fillStyle = og;
      c.beginPath(); c.arc(tx, ty, sc, 0, 6.2832); c.fill();
    } else {
      c.fillStyle = COL.flatOcean;
      c.beginPath(); path(SPHERE); c.fill();
    }

    // --- 経緯線
    c.strokeStyle = COL.grat; c.lineWidth = 0.6;
    c.beginPath(); path(GRAT); c.stroke();

    // --- 国・地域
    c.lineWidth = 0.6; c.lineJoin = 'round'; c.strokeStyle = COL.border;
    for (const e of DRAW) {
      const v = isVisited(e.id);
      c.fillStyle = v ? COL.visited : COL.land;
      c.beginPath(); path(FEAT.get(e.id)); c.fill(); c.stroke();
      if (v) drawnVisited.add(e.id);
    }
    if (selectedId && FEAT.has(selectedId)) {
      c.strokeStyle = '#ffffff'; c.lineWidth = 1.8;
      c.beginPath(); path(FEAT.get(selectedId)); c.stroke();
    }

    // --- 画面上の大きさ(1度あたりのpx)
    if (globe) {
      const a = proj([V.lon, V.lat]); const b = proj([V.lon, V.lat + (V.lat > 85 ? -1 : 1)]);
      pxPerDeg = a && b ? Math.abs(b[1] - a[1]) : 1;
    } else {
      const a = proj([V.lon, 0]); const b = proj([V.lon + 1, 0]);
      pxPerDeg = a && b ? Math.abs(b[0] - a[0]) : 1;
    }

    // --- 小さな国・地域のマーカー(大きさは画面上で一定)
    const off = []; const on = [];
    for (const e of ENT) {
      if (FEAT.has(e.id) && e.z * pxPerDeg >= MARK_PX) continue;
      if (globe && GL.geoDistance([V.lon, V.lat], e.g) > Math.PI / 2 - 0.02) continue; // 裏側
      const p = proj(e.g);
      if (!p || p[0] < -20 || p[0] > cw + 20 || p[1] < -20 || p[1] > ch + 20) continue;
      const v = isVisited(e.id);
      (v ? on : off).push([e, p[0], p[1]]);
      hits.push({ id: e.id, x: p[0], y: p[1], r: v ? 10 : 6 });
      if (v) drawnVisited.add(e.id);
    }
    c.fillStyle = COL.mkOff;
    for (const [, x, y] of off) { c.beginPath(); c.arc(x, y, 1.9, 0, 6.2832); c.fill(); }
    for (const [, x, y] of on) {
      c.fillStyle = `rgba(${COL.accent}, 0.3)`;
      c.beginPath(); c.arc(x, y, 10, 0, 6.2832); c.fill();
      c.fillStyle = COL.visited; c.strokeStyle = '#fff'; c.lineWidth = 1;
      c.beginPath(); c.arc(x, y, 4.6, 0, 6.2832); c.fill(); c.stroke();
    }
    if (selectedId) {
      const h = hits.find((q) => q.id === selectedId);
      if (h) { c.strokeStyle = '#fff'; c.lineWidth = 1.8; c.beginPath(); c.arc(h.x, h.y, 8.5, 0, 6.2832); c.stroke(); }
    }
    pickValid = false;
  }

  // ---- 描画のスケジュールとアニメーション(慣性・自動回転・移動)
  let dirty = false; let loopId = 0; let lastT = 0;
  let anim = null; let inertia = null; let lastInteract = 0;

  const canAutoRotate = (now) =>
    meta.map.auto && V.mode === 'globe' && currentScreen === 'view' && !document.hidden &&
    !gesture && !anim && !inertia && !selectedId && V.k <= 2.5 && now - lastInteract > 2500;

  function kick() {
    if (loopId) return;
    lastT = performance.now();
    loopId = requestAnimationFrame(tick);
  }
  function invalidate() { dirty = true; kick(); }

  function tick(now) {
    loopId = 0;
    const dt = Math.min(64, Math.max(0, now - lastT));
    lastT = now;
    if (anim) {
      const p = Math.min(1, (now - anim.t0) / anim.ms);
      const e = 1 - Math.pow(1 - p, 3);
      V.lon = anim.s.lon + anim.dLon * e;
      V.lat = anim.s.lat + (anim.t.lat - anim.s.lat) * e;
      V.k = anim.s.k + (anim.t.k - anim.s.k) * e;
      V.ty = anim.s.ty + (anim.t.ty - anim.s.ty) * e;
      if (p >= 1) anim = null;
      dirty = true;
    }
    if (inertia) {
      V.lon += inertia.vLon * dt;
      V.lat += inertia.vLat * dt;
      const f = Math.exp(-dt / 350);
      inertia.vLon *= f; inertia.vLat *= f;
      if (Math.hypot(inertia.vLon, inertia.vLat) < 0.004) inertia = null;
      dirty = true;
    }
    if (canAutoRotate(now)) { V.lon += AUTO_SPEED * dt; dirty = true; }
    if (dirty) { dirty = false; render(); }
    if (anim || inertia || (meta.map.auto && V.mode === 'globe' && currentScreen === 'view' && !document.hidden)) kick();
  }
  document.addEventListener('visibilitychange', () => { if (!document.hidden) kick(); });

  function stopMotion() { anim = null; inertia = null; }
  const noteInteract = () => { lastInteract = performance.now(); };

  function animateTo(target, ms = 500) {
    const t = { lon: V.lon, lat: V.lat, k: V.k, ty: V.ty, ...target };
    t.k = clamp(t.k, 1, MAX_K);
    if (reduceMotion || !cw) { Object.assign(V, t); invalidate(); return; }
    inertia = null;
    anim = { s: { lon: V.lon, lat: V.lat, k: V.k, ty: V.ty }, t, ms, t0: performance.now(), dLon: ((t.lon - V.lon + 540) % 360) - 180 };
    kick();
  }

  // ---- 平面モード: 指定した地点が画面上の指定位置に来るように経度・縦位置を調整する
  function anchorFlat(geo, x, y) {
    for (let i = 0; i < 3; i++) {
      const pr = makeProj();
      const a = pr(geo); const b = pr([geo[0] + 0.5, geo[1]]);
      if (!a || !b) return;
      const d = (b[0] - a[0]) / 0.5;
      if (Math.abs(d) < 1e-6) return;
      V.lon = normLon(V.lon - (x - a[0]) / d);
      V.ty += y - a[1];
      clampView();
    }
  }
  function solveFlat(geo, x, y, k) {
    const save = { ...V };
    V.k = clamp(k, 1, MAX_K);
    anchorFlat(geo, x, y);
    const out = { lon: V.lon, ty: V.ty, k: V.k };
    Object.assign(V, save);
    return out;
  }

  function zoomButton(factor) {
    const k = clamp(V.k * factor, 1, MAX_K);
    animateTo({ k, ty: V.ty * (k / V.k) }, 240);
    noteInteract();
  }

  function goHome() {
    noteInteract();
    animateTo({ lon: HOME.lon, lat: V.mode === 'globe' ? HOME.lat : V.lat, k: 1, ty: 0 }, 650);
  }

  function zoomToEntity(id) {
    const e = BY_ID.get(id);
    if (!e || !cw) return;
    const sz = e.z || 0;
    const globe = V.mode === 'globe';
    const k = sz > 0 ? clamp((globe ? 56 : 147) / sz, 1, MAX_K) : 24;
    if (globe) {
      animateTo({ lon: e.g[0], lat: e.g[1], k }, 750);
    } else {
      const save = { ...V };
      V.k = k; V.ty = 0; V.lon = e.g[0];
      const p = makeProj()(e.g);
      const target = { lon: e.g[0], k, ty: p ? ch / 2 - p[1] : 0 };
      Object.assign(V, save);
      const maxTy = Math.max(0, (flatH * k - ch) / 2);
      target.ty = clamp(target.ty, -maxTy, maxTy);
      animateTo(target, 750);
    }
  }

  function setMode(mode) {
    if (mode === V.mode) return;
    stopMotion();
    V.mode = mode; V.k = 1; V.ty = 0;
    if (mode === 'flat') V.lat = HOME.lat;
    meta.map.mode = mode; saveMeta();
    layoutMap();
    syncMapUI();
    invalidate();
  }
  function setAuto(on) {
    meta.map.auto = on; saveMeta();
    noteInteract();
    syncMapUI();
    kick();
  }
  function syncMapUI() {
    const globe = V.mode === 'globe';
    $('#mode-globe').setAttribute('aria-pressed', String(globe));
    $('#mode-flat').setAttribute('aria-pressed', String(!globe));
    $('#auto-rotate').hidden = !globe;
    mapWrap.classList.toggle('is-flat', !globe);
    $('#auto-rotate').setAttribute('aria-pressed', String(!!meta.map.auto));
    const ta = globe || V.k > 1.02 ? 'none' : 'pan-y'; // 平面の等倍時は縦スクロールをページに譲る
    canvas.style.touchAction = ta;
    mapWrap.style.touchAction = ta;
  }

  function select(id, opts = {}) {
    selectedId = id && BY_ID.has(id) ? id : null;
    renderDetail();
    invalidate();
    if (selectedId && opts.zoom) zoomToEntity(selectedId);
  }

  /** 訪問状態を地図に反映する(集計と同じ isVisited を参照) */
  function paintMap() { invalidate(); }

  // ---- 当たり判定(マーカー優先 → 隠しCanvasの色で国を判定)
  function ensurePick() {
    if (pickValid) return;
    if (pickCanvas.width !== cw || pickCanvas.height !== ch) { pickCanvas.width = cw; pickCanvas.height = ch; }
    pctx.setTransform(1, 0, 0, 1, 0, 0);
    pctx.clearRect(0, 0, cw, ch);
    const path = GL.geoPath(proj, pctx);
    DRAW.forEach((e, i) => {
      const n = i + 1;
      pctx.fillStyle = `rgb(${n},${(n * 97 + 13) & 255},${(n * 57 + 201) & 255})`;
      pctx.beginPath(); path(FEAT.get(e.id)); pctx.fill();
    });
    pickValid = true;
  }
  /** 優先順: ①マーカーのすぐ近く → ②その位置にある国の形 → ③形が無い場所では広めにマーカーを探す。
   *  (小国のマーカーが、隣の大きな国のタップを奪わないようにするため) */
  function entityAt(x, y, touch) {
    if (!proj) return null;
    const nearest = (extra, wide) => {
      let best = null; let bd = Infinity;
      for (const h of hits) {
        const d = Math.hypot(h.x - x, h.y - y);
        if (d <= (wide ? extra : h.r + extra) && d < bd) { best = h; bd = d; }
      }
      return best && best.id;
    };
    const near = nearest(touch ? 2 : 0, false);
    if (near) return near;
    if (x >= 0 && y >= 0 && x < cw && y < ch) {
      ensurePick();
      const px = pctx.getImageData(Math.floor(x), Math.floor(y), 1, 1).data;
      const n = px[0];
      if (px[3] === 255 && n >= 1 && n <= DRAW.length && px[1] === ((n * 97 + 13) & 255) && px[2] === ((n * 57 + 201) & 255)) return DRAW[n - 1].id;
    }
    return nearest(touch ? 18 : 12, true);
  }

  // ---- ポインター操作(ドラッグ回転 / ピンチ / タップ / ダブルタップ / ホイール)
  const ptrs = new Map();
  let gesture = null;
  let lastTap = { t: 0, x: 0, y: 0 };
  const rel = (ev) => { const r = canvas.getBoundingClientRect(); return { x: ((ev.clientX - r.left) * cw) / r.width, y: ((ev.clientY - r.top) * ch) / r.height }; };
  const geoAt = (x, y) => (proj ? proj.invert([x, y]) : null);

  function handleTap(p) {
    const now = performance.now();
    const dbl = now - lastTap.t < 320 && Math.hypot(p.x - lastTap.x, p.y - lastTap.y) < 30;
    lastTap = dbl ? { t: 0, x: 0, y: 0 } : { t: now, x: p.x, y: p.y };
    if (dbl) {
      const k = clamp(V.k * 2.2, 1, MAX_K);
      const geo = geoAt(p.x, p.y);
      if (V.mode === 'flat' && geo) animateTo(solveFlat(geo, p.x, p.y, k), 280);
      else animateTo({ k }, 280);
      return;
    }
    select(entityAt(p.x, p.y, true));
  }

  canvas.addEventListener('pointerdown', (ev) => {
    if (ev.pointerType === 'mouse' && ev.button !== 0) return;
    stopMotion();
    noteInteract();
    try { canvas.setPointerCapture(ev.pointerId); } catch (_) { /* 無視 */ }
    const p = rel(ev);
    ptrs.set(ev.pointerId, p);
    tip.hidden = true;
    if (ptrs.size === 1) {
      gesture = { type: 'drag', sx: p.x, sy: p.y, lon0: V.lon, lat0: V.lat, geo0: geoAt(p.x, p.y), t: performance.now(), moved: false, samples: [{ t: performance.now(), lon: V.lon, lat: V.lat }] };
    } else if (ptrs.size === 2) {
      const [a, b] = [...ptrs.values()];
      const m = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture = { type: 'pinch', d0: Math.hypot(a.x - b.x, a.y - b.y) || 1, k0: V.k, geo: geoAt(m.x, m.y) };
    }
  });

  canvas.addEventListener('pointermove', (ev) => {
    if (!ptrs.has(ev.pointerId)) { hover(ev); return; }
    const p = rel(ev);
    ptrs.set(ev.pointerId, p);
    if (!gesture) return;
    noteInteract();
    if (gesture.type === 'drag') {
      if (!gesture.moved && Math.hypot(p.x - gesture.sx, p.y - gesture.sy) > 6) { gesture.moved = true; canvas.classList.add('dragging'); }
      if (!gesture.moved) return;
      if (V.mode === 'globe') {
        const degPerPx = 180 / (Math.PI * globeR() * V.k);
        V.lon = gesture.lon0 - (p.x - gesture.sx) * degPerPx;
        V.lat = clamp(gesture.lat0 + (p.y - gesture.sy) * degPerPx, -90, 90);
      } else if (gesture.geo0) {
        anchorFlat(gesture.geo0, p.x, p.y);
      }
      const now = performance.now();
      gesture.samples.push({ t: now, lon: V.lon, lat: V.lat });
      while (gesture.samples.length > 2 && now - gesture.samples[0].t > 100) gesture.samples.shift();
      invalidate();
    } else if (gesture.type === 'pinch' && ptrs.size >= 2) {
      const [a, b] = [...ptrs.values()];
      V.k = clamp(gesture.k0 * (Math.hypot(a.x - b.x, a.y - b.y) / gesture.d0), 1, MAX_K);
      if (V.mode === 'flat' && gesture.geo) anchorFlat(gesture.geo, (a.x + b.x) / 2, (a.y + b.y) / 2);
      syncMapUI();
      invalidate();
    }
  });

  function endPointer(ev, cancelled) {
    if (!ptrs.has(ev.pointerId)) return;
    const p = rel(ev);
    ptrs.delete(ev.pointerId);
    if (!gesture) return;
    if (gesture.type === 'drag' && ptrs.size === 0) {
      const g = gesture;
      gesture = null;
      canvas.classList.remove('dragging');
      const now = performance.now();
      if (!cancelled && !g.moved && now - g.t < 600) { handleTap(p); return; }
      if (!cancelled && g.moved && !reduceMotion) {
        const s0 = g.samples[0]; const dt = now - s0.t;
        if (dt > 8 && now - g.samples[g.samples.length - 1].t < 80) {
          const vLon = normLon(V.lon - s0.lon) / dt;
          const vLat = V.mode === 'globe' ? (V.lat - s0.lat) / dt : 0;
          if (Math.hypot(vLon, vLat) > 0.02) { inertia = { vLon, vLat }; kick(); }
        }
      }
      noteInteract();
      syncMapUI();
    } else if (gesture.type === 'pinch') {
      if (ptrs.size === 1) {
        const [q] = [...ptrs.values()];
        gesture = { type: 'drag', sx: q.x, sy: q.y, lon0: V.lon, lat0: V.lat, geo0: geoAt(q.x, q.y), t: performance.now(), moved: true, samples: [{ t: performance.now(), lon: V.lon, lat: V.lat }] };
      } else if (ptrs.size === 0) {
        gesture = null;
      }
      syncMapUI();
    }
  }
  canvas.addEventListener('pointerup', (ev) => endPointer(ev, false));
  canvas.addEventListener('pointercancel', (ev) => endPointer(ev, true));
  canvas.addEventListener('lostpointercapture', (ev) => { if (ptrs.has(ev.pointerId)) endPointer(ev, true); });

  canvas.addEventListener('wheel', (ev) => {
    ev.preventDefault();
    stopMotion();
    noteInteract();
    const dy = ev.deltaMode === 1 ? ev.deltaY * 16 : ev.deltaY;
    const p = rel(ev);
    const geo = V.mode === 'flat' ? geoAt(p.x, p.y) : null;
    V.k = clamp(V.k * Math.exp(-dy * (ev.ctrlKey ? 0.01 : 0.0016)), 1, MAX_K);
    if (geo) anchorFlat(geo, p.x, p.y);
    syncMapUI();
    invalidate();
  }, { passive: false });

  // キーボード操作(矢印で回転、+/-で拡大縮小)
  canvas.tabIndex = 0;
  canvas.addEventListener('keydown', (ev) => {
    const step = 12 / V.k;
    const k = ev.key;
    if (k === 'ArrowLeft') V.lon -= step;
    else if (k === 'ArrowRight') V.lon += step;
    else if (k === 'ArrowUp') { if (V.mode === 'globe') V.lat += step; else V.ty += 20; }
    else if (k === 'ArrowDown') { if (V.mode === 'globe') V.lat -= step; else V.ty -= 20; }
    else if (k === '+' || k === '=') V.k *= 1.4;
    else if (k === '-') V.k /= 1.4;
    else return;
    ev.preventDefault();
    stopMotion(); noteInteract(); syncMapUI(); invalidate();
  });

  // PCのマウスホバーで国名を表示
  let tip; let hoverRaf = 0;
  function hover(ev) {
    if (ev.pointerType !== 'mouse' || hoverRaf) return;
    hoverRaf = requestAnimationFrame(() => {
      hoverRaf = 0;
      const p = rel(ev);
      const id = entityAt(p.x, p.y, false);
      if (!id) { tip.hidden = true; return; }
      const e = BY_ID.get(id);
      tip.textContent = `${e.f} ${e.n}`;
      tip.classList.toggle('v', isVisited(id));
      tip.style.left = `${Math.min(cw - 150, p.x + 14)}px`;
      tip.style.top = `${Math.max(4, p.y - 34)}px`;
      tip.hidden = false;
    });
  }
  canvas.addEventListener('pointerleave', () => { if (tip) tip.hidden = true; });

  $('#zoom-in').addEventListener('click', () => zoomButton(1.8));
  $('#zoom-out').addEventListener('click', () => zoomButton(1 / 1.8));
  $('#zoom-reset').addEventListener('click', goHome);
  $('#mode-globe').addEventListener('click', () => setMode('globe'));
  $('#mode-flat').addEventListener('click', () => setMode('flat'));
  $('#auto-rotate').addEventListener('click', () => setAuto(!meta.map.auto));

  function buildMap() {
    attachGeometry();
    tip = h('div', { class: 'map-tip', hidden: true, 'aria-hidden': 'true' });
    mapWrap.append(tip);
    V.mode = meta.map.mode;
    layoutMap();
    syncMapUI();
    render();
  }
  function measureMap() {
    if (layoutMap()) invalidate(); else if (cw) invalidate();
  }
  if ('ResizeObserver' in window) new ResizeObserver(() => { if (currentScreen === 'view') measureMap(); }).observe(mapWrap);
  window.addEventListener('resize', () => { if (currentScreen === 'view') measureMap(); });

  /* ------------------------------------------------------------------
   * 7. 閲覧画面
   * ---------------------------------------------------------------- */
  function renderStats() {
    const s = computeStats();
    $('#st-countries').textContent = s.countries;
    $('#st-regions').textContent = s.regions;
    $('#st-continents').textContent = s.continents;
    $('#st-countries-total').textContent = `/ ${TOTAL_C}`;
    $('#st-regions-total').textContent = `/ ${TOTAL_R}`;
    $('#st-continents-total').textContent = `/ ${CONT_ORDER.length}`;
  }

  const kindLabel = (e) => (e.k === 'r' ? '地域' : e.ob ? '国(国連オブザーバー)' : '国');

  function renderDetail() {
    const box = $('#detail');
    box.replaceChildren();
    const e = selectedId && BY_ID.get(selectedId);
    if (!e) {
      box.append(h('div', { class: 'detail-empty' }, icon('pin'),
        h('span', { text: '地図の国・地域をタップすると、ここに詳細が表示されます。ピンチやドラッグで拡大・移動できます。' })));
      return;
    }
    const en = entries[e.id];
    const visited = !!(en && en.visited);
    const body = h('div', { class: 'detail-body' },
      h('span', { class: 'flag detail-flag', 'aria-hidden': 'true', text: e.f }),
      h('div', {},
        h('div', { class: 'detail-name', text: e.n }),
        h('div', { class: 'detail-en', text: e.e })),
      h('button', { type: 'button', class: 'detail-close', 'aria-label': '詳細を閉じる', onclick: () => select(null) }, icon('close')),
      h('div', { class: 'detail-meta' },
        h('span', { class: `pill ${visited ? 'pill-visited' : ''}`, text: visited ? '訪問済み' : '未訪問' }),
        h('span', { class: 'pill pill-muted', text: kindLabel(e) }),
        h('span', { class: 'pill pill-muted', text: CONT[e.c].n })));
    if (visited) {
      const rows = [];
      if (en.years.length) rows.push(['訪問年', en.years.join('・')]);
      if (en.cities) rows.push(['訪問地', en.cities]);
      if (en.memo) rows.push(['メモ', en.memo]);
      if (rows.length) {
        body.append(h('dl', { class: 'detail-info' }, rows.flatMap(([k, v]) => [h('dt', { text: k }), h('dd', { text: v })])));
      }
    }
    box.append(body);
  }

  function renderVisitedList() {
    const s = computeStats();
    $('#visited-count').textContent = `国 ${s.countries} ・ 地域 ${s.regions}`;
    const root = $('#visited-groups');
    root.replaceChildren();

    const visitedCount = s.countries + s.regions;
    if (visitedCount <= 1 && !meta.hintDismissed) {
      root.append(h('div', { class: 'hint-card' },
        h('p', { text: 'はじめに: 右上の「編集」で行ったことのある国・地域にチェックを入れると、地図がターコイズブルーに染まります。(初期データとして日本だけ登録してあります)' }),
        h('button', { type: 'button', class: 'btn btn-soft', text: 'OK', onclick: () => { meta.hintDismissed = true; saveMeta(); renderVisitedList(); } })));
    }
    if (visitedCount === 0) {
      root.append(h('p', { class: 'empty', text: 'まだ訪問した国・地域が登録されていません。「編集」から追加できます。' }));
      return;
    }
    for (const c of CONT_ORDER) {
      const list = SORTED.filter((e) => e.c === c && isVisited(e.id));
      if (!list.length) continue;
      root.append(h('div', { class: 'vgroup' },
        h('h3', {}, CONT[c].n, h('em', { text: String(list.length) })),
        h('div', { class: 'vgrid' }, list.map((e) =>
          h('button', { type: 'button', class: `vchip ${e.k === 'r' ? 'region' : ''}`, onclick: () => focusEntity(e.id) },
            h('span', { class: 'flag', 'aria-hidden': 'true', text: e.f }),
            h('span', { class: 'vname' },
              h('b', { text: e.n }),
              h('small', { text: e.k === 'r' ? `${e.e} ・ 地域` : e.e })))))));
    }
  }

  function focusEntity(id) {
    select(id, { zoom: true });
    const r = $('#map-card').getBoundingClientRect();
    const top = 64;
    if (r.top < top || r.bottom > window.innerHeight) {
      window.scrollTo({ top: window.scrollY + r.top - top - 8, behavior: reduceMotion ? 'auto' : 'smooth' });
    }
  }

  /* ------------------------------------------------------------------
   * 8. 編集画面
   * ---------------------------------------------------------------- */
  const rowEls = new Map();
  const filters = { q: '', cont: '', kind: '', status: '' };
  const expanded = new Set();

  function buildRows() {
    const ul = $('#rows');
    const frag = document.createDocumentFragment();
    for (const e of SORTED) {
      const input = h('input', { type: 'checkbox', 'aria-label': `${e.n}を訪問済みにする` });
      input.addEventListener('change', () => {
        const val = input.checked;
        const ok = setVisited([e.id], val, val ? `${e.n}を訪問済みに` : `${e.n}の訪問を解除`);
        if (ok) toast(val ? `${e.n}を訪問済みにしました` : `${e.n}の訪問を解除しました`, { undo: true });
      });
      const names = h('span', { class: 'row-names' },
        h('b', { text: e.n }),
        h('small', { text: `${e.e} ・ ${CONT[e.c].n}` }));
      const badges = [];
      if (e.k === 'r') badges.push(h('span', { class: 'badge', text: '地域' }));
      if (e.ob) badges.push(h('span', { class: 'badge obs', text: 'オブザーバー' }));
      const label = h('label', { class: 'row-label' }, input,
        h('span', { class: 'box' }, icon('check')),
        h('span', { class: 'flag', 'aria-hidden': 'true', text: e.f }),
        names, badges);
      const expand = h('button', { type: 'button', class: 'expand', 'aria-expanded': 'false', 'aria-label': `${e.n}の訪問年・都市・メモを入力`, disabled: true }, icon('chevron'));
      const li = h('li', { class: 'row', 'data-id': e.id }, h('div', { class: 'row-main' }, label, expand));
      const rec = { li, input, expand, detail: null, idx: norm(`${e.n} ${e.e} ${e.id} ${e.y} ${CONT[e.c].n} ${CONT[e.c].e} ${e.k === 'r' ? '地域' : '国'}`) };
      expand.addEventListener('click', () => toggleExpand(e.id));
      rowEls.set(e.id, rec);
      frag.append(li);
    }
    ul.append(frag);
  }

  function buildDetailFields(e, rec) {
    const en = entries[e.id] || emptyEntry();
    const years = h('input', { type: 'text', inputmode: 'text', autocomplete: 'off', placeholder: '例: 2019, 2023', value: en.years.join(', ') });
    const cities = h('input', { type: 'text', autocomplete: 'off', maxlength: '200', placeholder: '例: パリ, ニース', value: en.cities });
    const memo = h('textarea', { maxlength: '2000', placeholder: '思い出・おすすめなど', rows: '3' });
    memo.value = en.memo;
    years.addEventListener('input', () => updateDetail(e.id, { years: parseYears(years.value) }));
    years.addEventListener('blur', () => { years.value = parseYears(years.value).join(', '); });
    cities.addEventListener('input', () => updateDetail(e.id, { cities: cities.value.slice(0, 200) }));
    memo.addEventListener('input', () => updateDetail(e.id, { memo: memo.value.slice(0, 2000) }));
    return h('div', { class: 'row-detail' },
      h('label', { class: 'field' }, '訪問年(複数可)', years),
      h('label', { class: 'field' }, '訪問した都市・場所', cities),
      h('label', { class: 'field wide' }, 'メモ', memo));
  }

  function toggleExpand(id) {
    const rec = rowEls.get(id);
    if (!rec || !isVisited(id)) return;
    const open = !expanded.has(id);
    if (open) {
      expanded.add(id);
      if (!rec.detail) rec.detail = buildDetailFields(BY_ID.get(id), rec);
      rec.li.append(rec.detail);
    } else {
      expanded.delete(id);
      if (rec.detail) rec.detail.remove();
    }
    rec.expand.setAttribute('aria-expanded', String(open));
  }

  function syncRows() {
    for (const e of SORTED) {
      const rec = rowEls.get(e.id);
      const v = isVisited(e.id);
      rec.input.checked = v;
      rec.li.classList.toggle('on', v);
      rec.expand.disabled = !v;
      if (!v && expanded.has(e.id)) {
        expanded.delete(e.id);
        if (rec.detail) { rec.detail.remove(); rec.detail = null; }
        rec.expand.setAttribute('aria-expanded', 'false');
      }
    }
  }

  const DAY = 86400000;
  function renderBackupNote() {
    const box = $('#backup-note');
    box.replaceChildren();
    const s = computeStats();
    const stale = !meta.lastExport || Date.now() - meta.lastExport > 30 * DAY;
    if (s.countries + s.regions < 3 || !stale || Date.now() < (meta.noteSnoozeUntil || 0)) return;
    box.append(h('div', { class: 'hint-card', style: 'margin-top:14px' },
      h('p', { text: meta.lastExport ? 'バックアップを書き出してから30日以上たっています。端末の故障やブラウザのデータ消去に備えて、書き出しておくと安心です。' : 'まだバックアップを書き出していません。端末の故障やブラウザのデータ消去に備えて、書き出しておくと安心です。' }),
      h('div', { style: 'display:flex;flex-direction:column;gap:6px;flex:none' },
        h('button', { type: 'button', class: 'btn btn-soft', text: '書き出す', onclick: () => { location.hash = '#/edit/data'; } }),
        h('button', { type: 'button', class: 'link-btn', text: '1週間あとで', onclick: () => { meta.noteSnoozeUntil = Date.now() + 7 * DAY; saveMeta(); renderBackupNote(); } }))));
  }

  function renderEditSummary() {
    renderBackupNote();
    const s = computeStats();
    const box = $('#edit-summary');
    box.replaceChildren(
      h('span', {}, '訪問国 ', h('b', { text: String(s.countries) }), ` / ${TOTAL_C}`),
      h('span', {}, '訪問地域 ', h('b', { text: String(s.regions) })),
      h('span', {}, '訪問大陸 ', h('b', { text: String(s.continents) }), ` / ${CONT_ORDER.length}`));
  }

  function visibleIds() {
    return SORTED.filter((e) => !rowEls.get(e.id).li.hidden).map((e) => e.id);
  }

  function applyFilters() {
    const q = norm(filters.q);
    let shownC = 0;
    let shownR = 0;
    for (const e of SORTED) {
      const rec = rowEls.get(e.id);
      const v = isVisited(e.id);
      const match =
        (!q || rec.idx.includes(q)) &&
        (!filters.cont || e.c === filters.cont) &&
        (!filters.kind || e.k === filters.kind) &&
        (!filters.status || (filters.status === 'v' ? v : !v));
      rec.li.hidden = !match;
      if (match) { if (e.k === 'c') shownC++; else shownR++; }
    }
    const n = shownC + shownR;
    $('#shown-count').textContent = `表示中 ${n} 件(国 ${shownC} ・ 地域 ${shownR})`;
    $('#no-result').hidden = n > 0;
    $('#bulk-on').disabled = n === 0;
    $('#bulk-off').disabled = n === 0;
    $('#q-clear').hidden = !filters.q;
    $$('#f-cont .chip').forEach((c) => c.setAttribute('aria-pressed', String((c.dataset.cont || '') === filters.cont)));
  }

  function buildFilterChips() {
    const box = $('#f-cont');
    const mk = (val, label) => h('button', { type: 'button', class: 'chip', 'data-cont': val, 'aria-pressed': 'false', text: label, onclick: () => { filters.cont = val; applyFilters(); } });
    box.append(mk('', 'すべての大陸'), ...CONT_ORDER.map((c) => mk(c, CONT[c].n)));
  }

  let qRaf = 0;
  $('#q').addEventListener('input', (ev) => {
    filters.q = ev.target.value;
    cancelAnimationFrame(qRaf);
    qRaf = requestAnimationFrame(applyFilters);
  });
  $('#q-clear').addEventListener('click', () => { $('#q').value = ''; filters.q = ''; applyFilters(); $('#q').focus(); });
  $('#f-kind').addEventListener('change', (ev) => { filters.kind = ev.target.value; applyFilters(); });
  $('#f-status').addEventListener('change', (ev) => { filters.status = ev.target.value; applyFilters(); });
  $('#f-reset').addEventListener('click', () => {
    Object.assign(filters, { q: '', cont: '', kind: '', status: '' });
    $('#q').value = '';
    $('#f-kind').value = '';
    $('#f-status').value = '';
    applyFilters();
  });

  async function bulk(value) {
    const ids = visibleIds();
    const targets = ids.filter((id) => isVisited(id) !== value);
    if (!targets.length) {
      toast(value ? '表示中の国・地域はすべて訪問済みです' : '表示中の国・地域はすべて未訪問です');
      return;
    }
    const sample = targets.slice(0, 5).map((id) => BY_ID.get(id).n).join('、');
    const more = targets.length > 5 ? ` ほか${targets.length - 5}件` : '';
    const ans = await openModal({
      title: value ? `${targets.length}件を訪問済みにしますか?` : `${targets.length}件の訪問を解除しますか?`,
      body: [
        h('p', { text: `対象: ${sample}${more}` }),
        h('p', { text: value ? '検索・絞り込みで表示されている未訪問の国・地域がすべて訪問済みになります。' : '表示されている訪問済みの国・地域がすべて未訪問に戻ります。入力済みの訪問年・メモは残ります。' }),
        h('p', { text: '実行後も「元に戻す」で取り消せます。' }),
      ],
      actions: [
        { id: 'ok', label: value ? `${targets.length}件を訪問済みにする` : `${targets.length}件を解除する`, variant: value ? 'primary' : 'danger' },
        { id: 'cancel', label: 'キャンセル', variant: 'ghost' },
      ],
    });
    if (ans !== 'ok') return;
    const done = setVisited(targets, value, value ? `${targets.length}件をまとめて訪問済みに` : `${targets.length}件をまとめて解除`);
    if (done) toast(value ? `${targets.length}件を訪問済みにしました` : `${targets.length}件の訪問を解除しました`, { undo: true });
  }
  $('#bulk-on').addEventListener('click', () => bulk(true));
  $('#bulk-off').addEventListener('click', () => bulk(false));

  function updateUndoButton() {
    const b = $('#btn-undo');
    b.disabled = !canUndo();
    b.title = canUndo() ? `元に戻す: ${history[history.length - 1].label}` : '元に戻せる操作はありません';
  }
  $('#btn-undo').addEventListener('click', () => undo());

  /* ------------------------------------------------------------------
   * 9. データ管理(書き出し・復元・リセット)
   * ---------------------------------------------------------------- */
  function buildBackup() {
    const s = computeStats();
    const out = {};
    for (const e of SORTED) {
      const en = entries[e.id];
      if (!en) continue;
      out[e.id] = { name: e.n, visited: en.visited, years: en.years, cities: en.cities, memo: en.memo };
    }
    return {
      app: APP_NAME,
      schema: SCHEMA,
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      counts: { countries: s.countries, regions: s.regions, continents: s.continents },
      entries: out,
    };
  }

  function exportFile() {
    const json = JSON.stringify(buildBackup(), null, 2);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `my-world-journey-${stamp()}.json` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    meta.lastExport = Date.now();
    saveMeta();
    toast('バックアップファイルを書き出しました');
    renderDataPanel();
  }

  async function copyBackup() {
    const json = JSON.stringify(buildBackup(), null, 2);
    try {
      await navigator.clipboard.writeText(json);
    } catch (_) {
      const ta = h('textarea', { style: 'position:fixed;left:-9999px;top:0', readonly: true });
      ta.value = json;
      document.body.append(ta);
      ta.select();
      let ok = false;
      try { ok = document.execCommand('copy'); } catch (_) { /* 無視 */ }
      ta.remove();
      if (!ok) { await infoModal('コピーできませんでした', 'お使いのブラウザではコピーが許可されていません。「JSONファイルで書き出す」をご利用ください。'); return; }
    }
    meta.lastExport = Date.now();
    saveMeta();
    toast('バックアップをクリップボードにコピーしました');
    renderDataPanel();
  }

  function parseBackup(text) {
    let d;
    try { d = JSON.parse(text); } catch (_) { throw new Error('JSONとして読み込めませんでした。このアプリで書き出したバックアップファイルを選んでください。'); }
    if (!d || typeof d !== 'object') throw new Error('バックアップの形式が正しくありません。');
    if (typeof d.schema === 'number' && d.schema > SCHEMA) throw new Error('新しいバージョンのアプリで作られたファイルです。アプリを更新してから読み込んでください。');
    let raw = d.entries;
    if (!raw && Array.isArray(d.visited)) raw = Object.fromEntries(d.visited.map((id) => [id, { visited: true }]));
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('このアプリのバックアップ形式ではありません。');
    const { entries: parsed, unknown } = sanitizeEntries(raw);
    return { entries: parsed, unknown, exportedAt: d.exportedAt };
  }

  function summarize(en) {
    let c = 0; let r = 0; const conts = new Set();
    for (const [id, v] of Object.entries(en)) {
      if (!v.visited) continue;
      const e = BY_ID.get(id);
      if (e.k === 'c') c++; else r++;
      conts.add(e.c);
    }
    return { c, r, k: conts.size };
  }

  /** 取り込み内容の確認モーダル → 反映。バックアップ復元とリンク引き継ぎで共通 */
  async function confirmAndApply(parsed, opt) {
    const inc = summarize(parsed.entries);
    const cur = summarize(entries);
    const lines = [
      h('p', { text: opt.lead || 'この内容を現在のデータにどう反映しますか?' }),
      h('ul', {},
        h('li', { text: `受け取る内容: 国 ${inc.c} ・ 地域 ${inc.r} ・ 大陸 ${inc.k}${parsed.exportedAt ? `(${fmtDate(parsed.exportedAt)} 書き出し)` : ''}` }),
        h('li', { text: `現在の端末: 国 ${cur.c} ・ 地域 ${cur.r} ・ 大陸 ${cur.k}` })),
    ];
    if (parsed.unknown) lines.push(h('p', { text: `※ 認識できない国コードが ${parsed.unknown} 件あり、無視されます。` }));
    if (opt.note) lines.push(h('p', { text: opt.note }));
    lines.push(h('p', { text: '「置き換える」は現在の訪問国をこの内容に差し替えます(直前の状態は保存され、元に戻せます)。「統合する」は現在のデータを残したまま不足分を追加します。' }));
    const ans = await openModal({
      title: opt.title,
      body: lines,
      actions: [
        { id: 'replace', label: '置き換える', variant: 'primary' },
        { id: 'merge', label: '今のデータに統合する', variant: 'ghost' },
        { id: 'cancel', label: 'キャンセル', variant: 'ghost' },
      ],
    });
    if (ans !== 'replace' && ans !== 'merge') return false;
    saveSnapshot(opt.snapReason || '復元の直前', JSON.parse(JSON.stringify(entries)));
    const done = mutate(`${opt.short}(${ans === 'replace' ? '置き換え' : '統合'})`, () => {
      if (ans === 'replace') {
        const old = entries;
        entries = parsed.entries;
        if (opt.keepDetails) {
          for (const [id, en] of Object.entries(entries)) {
            const prev = old[id];
            if (prev) { en.years = prev.years; en.cities = prev.cities; en.memo = prev.memo; }
          }
        }
      } else {
        for (const [id, inE] of Object.entries(parsed.entries)) {
          const ex = entries[id];
          if (!ex) { entries[id] = inE; continue; }
          ex.visited = ex.visited || inE.visited;
          if (!ex.years.length) ex.years = inE.years;
          if (!ex.cities) ex.cities = inE.cities;
          if (!ex.memo) ex.memo = inE.memo;
        }
      }
    });
    toast(done ? `${opt.short}を反映しました` : '変更はありませんでした(すでに同じ内容です)', done ? { undo: true } : {});
    renderDataPanel();
    return true;
  }

  async function importText(text) {
    let parsed;
    try { parsed = parseBackup(text); } catch (err) { await infoModal('読み込めませんでした', err.message); return; }
    await confirmAndApply(parsed, { title: 'バックアップを復元', lead: 'このバックアップを現在のデータにどう反映しますか?', short: 'バックアップの復元' });
  }

  // ---- リンク/QRでの引き継ぎ(訪問国・地域のフラグだけを短いコードにする。サーバー不要)
  // 注意: ORDER は引き継ぎコードのビットの並び。国・地域のIDが増減したら、コードの版(先頭の1)を上げること
  const ORDER = ENT.map((e) => e.id).sort();
  const SHARE_VERSION = 1;
  const SHARE_BYTES = 34; // 版1 + 訪問フラグ32 + チェックサム1

  function encodeShare() {
    const b = new Uint8Array(SHARE_BYTES);
    b[0] = SHARE_VERSION;
    ORDER.forEach((id, i) => { if (isVisited(id)) b[1 + (i >> 3)] |= 1 << (i & 7); });
    let x = 0;
    for (let i = 0; i < SHARE_BYTES - 1; i++) x = (x + b[i] * (i + 1)) & 255;
    b[SHARE_BYTES - 1] = x;
    return btoa(String.fromCharCode(...b)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }
  function decodeShare(code) {
    if (!/^[A-Za-z0-9_-]{44,48}$/.test(code || '')) return null;
    let bin;
    try { bin = atob(code.replace(/-/g, '+').replace(/_/g, '/')); } catch (_) { return null; }
    if (bin.length !== SHARE_BYTES) return null;
    const b = Uint8Array.from(bin, (c) => c.charCodeAt(0));
    if (b[0] !== SHARE_VERSION) return null;
    let x = 0;
    for (let i = 0; i < SHARE_BYTES - 1; i++) x = (x + b[i] * (i + 1)) & 255;
    if (x !== b[SHARE_BYTES - 1]) return null;
    const out = {};
    ORDER.forEach((id, i) => { if (b[1 + (i >> 3)] & (1 << (i & 7))) out[id] = { visited: true, years: [], cities: '', memo: '' }; });
    return out;
  }
  const shareUrl = () => `${location.href.split('#')[0]}#/import/${encodeShare()}`;

  function qrSvg(text) {
    const qr = GL.qrcode(0, 'M');
    qr.addData(text);
    qr.make();
    const n = qr.getModuleCount();
    const m = 3;
    let d = '';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) d += `M${c + m} ${r + m}h1v1h-1z`;
    const svgEl = document.createElementNS(NS, 'svg');
    svgEl.setAttribute('viewBox', `0 0 ${n + m * 2} ${n + m * 2}`);
    svgEl.setAttribute('shape-rendering', 'crispEdges');
    svgEl.setAttribute('role', 'img');
    svgEl.setAttribute('aria-label', '引き継ぎ用のQRコード');
    const bg = document.createElementNS(NS, 'rect');
    bg.setAttribute('width', n + m * 2); bg.setAttribute('height', n + m * 2); bg.setAttribute('fill', '#ffffff');
    const path = document.createElementNS(NS, 'path');
    path.setAttribute('d', d); path.setAttribute('fill', '#0a1628');
    svgEl.append(bg, path);
    return svgEl;
  }

  async function showShare() {
    const url = shareUrl();
    const s = computeStats();
    const local = location.protocol === 'file:' || ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
    const body = [
      h('div', { class: 'qr-box' }, qrSvg(url)),
      h('p', { text: `訪問国 ${s.countries}・訪問地域 ${s.regions} を、別の端末に引き継ぐためのリンクです。別の端末でQRコードを読み取るか、リンクを開いてください。` }),
      h('div', { class: 'link-box', text: url }),
      h('p', { text: '※ 訪問年・都市・メモは含まれません(JSONバックアップで移せます)。リンクを知っている人は訪問国を見られるので、扱いにご注意ください。' }),
    ];
    if (local) body.push(h('p', { class: 'warn', text: 'いま開いているアドレスはこの端末でしか使えません。GitHub Pagesなどの公開URL(https://…)で開いて作成してください。' }));
    const actions = [{ id: 'copy', label: 'リンクをコピー', variant: 'primary' }];
    if (navigator.share) actions.push({ id: 'share', label: '共有する…', variant: 'ghost' });
    actions.push({ id: 'close', label: '閉じる', variant: 'ghost' });
    const ans = await openModal({ title: '他の端末に引き継ぐ', body, actions });
    if (ans === 'copy') {
      try { await navigator.clipboard.writeText(url); toast('リンクをコピーしました'); }
      catch (_) { toast('コピーできませんでした。リンクを長押しして選択してください'); }
    } else if (ans === 'share') {
      try { await navigator.share({ title: APP_NAME, url }); } catch (_) { /* キャンセル */ }
    }
  }

  async function handleShareImport(code) {
    const incoming = decodeShare(code);
    if (!incoming) {
      await infoModal('引き継ぎリンクを読み込めませんでした', 'リンクが途中で切れているか、形式が正しくありません。もう一度、引き継ぎ元の端末でリンクを作り直してください。');
      return;
    }
    await confirmAndApply({ entries: incoming, unknown: 0 }, {
      title: '引き継ぎデータを受け取る',
      lead: '引き継ぎリンクの訪問国・地域を、この端末に反映しますか?',
      note: 'リンクには訪問年・都市・メモは含まれません。「置き換える」でも、この端末に入力済みの詳細は残ります。',
      short: '引き継ぎ', snapReason: '引き継ぎの直前', keepDetails: true,
    });
  }

  const fileInput = $('#file-input');
  fileInput.addEventListener('change', async () => {
    const f = fileInput.files && fileInput.files[0];
    fileInput.value = '';
    if (!f) return;
    if (f.size > 5 * 1024 * 1024) { await infoModal('読み込めませんでした', 'ファイルが大きすぎます(5MBまで)。'); return; }
    importText(await f.text());
  });

  async function restoreSnapshot() {
    const snap = loadSnapshot();
    if (!snap) return;
    const s = summarize(snap.entries);
    const ans = await openModal({
      title: '直前の状態に戻しますか?',
      body: [
        h('p', { text: `${fmtDate(snap.ts)} に保存された状態(${snap.reason})に戻します。` }),
        h('p', { text: `その時点: 国 ${s.c} ・ 地域 ${s.r} ・ 大陸 ${s.k}` }),
        h('p', { text: '今のデータは入れ替わりに保存されるので、もう一度この操作で戻せます。' }),
      ],
      actions: [{ id: 'ok', label: '戻す', variant: 'primary' }, { id: 'cancel', label: 'キャンセル', variant: 'ghost' }],
    });
    if (ans !== 'ok') return;
    const current = JSON.parse(JSON.stringify(entries));
    mutate('直前の状態に復元', () => { entries = snap.entries; });
    saveSnapshot('復元の直前', current);
    toast('直前の状態に戻しました', { undo: true });
    renderDataPanel();
  }

  async function resetAll() {
    const s = computeStats();
    let agree;
    const ans = await openModal({
      title: 'すべてのデータを削除しますか?',
      body: [
        h('p', { text: `訪問国 ${s.countries}・訪問地域 ${s.regions} と、入力した訪問年・都市・メモがすべて消えます。` }),
        h('p', { text: '実行前の状態は端末内に1件だけ保存され、「直前の状態に戻す」で復元できます。念のためバックアップの書き出しをおすすめします。' }),
        h('label', { class: 'agree' }, agree = h('input', { type: 'checkbox' }), h('span', { text: '内容を理解したうえで、すべて削除します' })),
      ],
      actions: [{ id: 'ok', label: 'すべて削除する', variant: 'danger', disabled: true }, { id: 'cancel', label: 'キャンセル', variant: 'ghost' }],
      onMount: (ctx) => agree.addEventListener('change', () => ctx.setDisabled('ok', !agree.checked)),
    });
    if (ans !== 'ok') return;
    saveSnapshot('全削除の直前', JSON.parse(JSON.stringify(entries)));
    mutate('すべてリセット', () => { entries = {}; });
    select(null);
    toast('すべてのデータを削除しました', { undo: true });
    renderDataPanel();
  }

  function renderDataPanel() {
    const root = $('#data-panel');
    root.replaceChildren();
    const s = computeStats();
    const snap = loadSnapshot();
    const persistedEl = h('dd', { text: '確認中…' });
    if (navigator.storage && navigator.storage.persisted) {
      navigator.storage.persisted().then((p) => { persistedEl.textContent = p ? '保護されています(自動削除されにくい状態)' : '通常(ブラウザの判断で削除される場合があります)'; }).catch(() => { persistedEl.textContent = '不明'; });
    } else persistedEl.textContent = '不明';

    const panel = (cls, ...kids) => h('section', { class: `card panel ${cls || ''}` }, ...kids);
    root.append(
      panel('', h('h3', { text: '保存の状態' }),
        h('p', { text: 'データはこの端末のブラウザ内に自動保存されます。サーバーには送信されません。' }),
        h('dl', { class: 'kv' },
          h('dt', { text: '登録数' }), h('dd', { text: `国 ${s.countries} ・ 地域 ${s.regions} ・ 大陸 ${s.continents}` }),
          h('dt', { text: '保存' }), h('dd', { text: storageOK ? '自動保存が有効です' : '保存できません(バックアップをご利用ください)' }),
          h('dt', { text: '保護' }), persistedEl,
          h('dt', { text: '最終バックアップ' }), h('dd', { text: meta.lastExport ? fmtDate(meta.lastExport) : 'まだ書き出していません' }))),
      panel('', h('h3', { text: 'バックアップ(書き出し)' }),
        h('p', { text: '機種変更やブラウザのデータ消去に備えて、ときどき書き出しておくと安心です。' }),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-primary', text: 'JSONファイルで書き出す', onclick: exportFile }),
          h('button', { type: 'button', class: 'btn btn-ghost', text: 'クリップボードにコピー', onclick: copyBackup }))),
      panel('', h('h3', { text: '他の端末に引き継ぐ(リンク / QR)' }),
        h('p', { text: 'スマホとパソコンなど、別の端末にも同じ訪問国を表示したいときに使います。訪問国・地域だけを短いリンクにして、サーバーを使わずに移せます。' }),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-primary', text: 'リンクとQRコードを作る', onclick: showShare }))),
      panel('', h('h3', { text: '復元(読み込み)' }),
        h('p', { text: '書き出したJSONファイルを選びます。反映前に内容を確認できます。' }),
        h('div', { class: 'btn-row' },
          h('button', { type: 'button', class: 'btn btn-ghost', text: 'バックアップファイルを選ぶ', onclick: () => fileInput.click() }),
          snap ? h('button', { type: 'button', class: 'btn btn-ghost', text: `直前の状態に戻す(${fmtDate(snap.ts)})`, onclick: restoreSnapshot }) : null)),
      panel('danger', h('h3', { text: 'リセット' }),
        h('p', { text: 'すべての訪問記録を削除します。実行前に確認があり、直前の状態は復元できます。' }),
        h('div', { class: 'btn-row' }, h('button', { type: 'button', class: 'btn btn-danger', text: 'すべてのデータを削除…', onclick: resetAll }))),
      panel('', h('h3', { text: 'このアプリについて' }),
        h('p', { text: `${APP_NAME} v${APP_VERSION}` }),
        h('p', { text: 'ホーム画面に追加するとアプリのように使え、電波がなくても開けます。iPhone: Safariの共有ボタン →「ホーム画面に追加」 / Android・PC: ブラウザのメニュー →「アプリをインストール」。' }),
        h('p', { text: '地図: Natural Earth(パブリックドメイン) / 国旗: Twemoji(CC-BY 4.0) / 国・地域データ: mledoze/countries(ODbL)' })));
  }

  /* ------------------------------------------------------------------
   * 10. 全体の再描画・起動
   * ---------------------------------------------------------------- */
  function refreshAll() {
    paintMap();
    renderStats();
    renderDetail();
    renderVisitedList();
    syncRows();
    renderEditSummary();
    updateUndoButton();
  }

  $('#btn-edit').addEventListener('click', () => { location.hash = '#/edit'; });
  $('#btn-done').addEventListener('click', () => { location.hash = '#/'; });
  $('#tab-btn-list').addEventListener('click', () => { location.hash = '#/edit'; });
  $('#tab-btn-data').addEventListener('click', () => { location.hash = '#/edit/data'; });
  window.addEventListener('hashchange', route);

  window.addEventListener('pagehide', flushSave);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flushSave(); });
  // 別タブでデータが更新されたとき、古い内容で上書きしないよう取り込む
  window.addEventListener('storage', (ev) => {
    if (ev.key !== KEY || !ev.newValue) return;
    try {
      entries = sanitizeEntries(JSON.parse(ev.newValue).entries).entries;
      history.length = 0;
      currentRev = ++revCounter;
      refreshAll();
      toast('別のタブでの変更を反映しました');
    } catch (_) { /* 無視 */ }
  });

  function init() {
    // 保存先が使えるかを先に確認
    if (!lsSet('mwj:probe', '1')) storageOK = false; else try { localStorage.removeItem('mwj:probe'); } catch (_) { /* 無視 */ }
    const status = loadState();
    buildMap();
    buildFilterChips();
    buildRows();
    refreshAll();
    route();
    if (!storageOK) showBanner('この環境では端末内に保存できません(プライベートブラウズなど)。このまま使えますが、閉じると記録が消えます。「編集」→「データ管理」からバックアップを書き出してください。');
    if (status === 'corrupt') showBanner('保存されていたデータを読み込めませんでした。壊れたデータは端末内に退避してあります。バックアップファイルがあれば「編集」→「データ管理」から復元できます。');
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

    if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
      navigator.serviceWorker.register('sw.js').catch(() => { /* オフライン機能が使えないだけ */ });
    }
  }

  // テスト・デバッグ用API
  window.__mwj = {
    get entries() { return JSON.parse(JSON.stringify(entries)); },
    stats: computeStats,
    selfCheck,
    ids: () => ENT.map((e) => e.id),
    byId: (id) => BY_ID.get(id),
    view: (patch) => { if (patch) { stopMotion(); Object.assign(V, patch); clampView(); render(); } return { ...V, cw, ch, dpr }; },
    project: (id) => {
      const e = BY_ID.get(id);
      if (!proj || !e) return null;
      const p = proj(e.g);
      const front = V.mode === 'flat' || GL.geoDistance([V.lon, V.lat], e.g) < Math.PI / 2 - 0.02;
      return p ? { x: p[0], y: p[1], front } : null;
    },
    select,
    version: APP_VERSION,
  };

  init();
})();
