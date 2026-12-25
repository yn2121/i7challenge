(function () {
  'use strict';

  // =====================================================
  // 設定
  // =====================================================
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbz8FDKHU5oPwLT6Z_AhU9nzNwwi5i3xXOdeXq0fqyL_kmnu4Xs_8Y4r1o50bWuz6u4SOQ/exec';
  var CLIENT_ID = '464379591833-6pq6rdoid80rp1ftnepc9mm5b3vrku0i.apps.googleusercontent.com';

  var DIFFS = [
    { key: 'EASY', bg: '#7dbb5d', tint: '#eaf6e4', mid: '#7dbb5d' },
    { key: 'NORMAL', bg: '#5dbbaf', tint: '#e4f6f4', mid: '#5dbbaf' },
    { key: 'HARD', bg: '#5d80bb', tint: '#e4ebf6', mid: '#5d80bb' },
    { key: 'EXPERT', bg: '#bb5d7d', tint: '#f6e4ea', mid: '#bb5d7d' },
    { key: 'MASTER', bg: '#945dbb', tint: '#efe4f6', mid: '#945dbb' }
  ];
  var KINDS = ['レインボーシティ編', '1部', '2部', '3部', '4部', '5部', '6部', '特別曲', 'ソロ曲'];
  var UNITS = ['IDOLiSH7', 'TRIGGER', 'Re:vale', 'ŹOOĻ', 'MEZZO"', 'その他'];
  var ALL_DIFF = '全難易度';
  var REMS = ['ステータス', '未達成あり', 'スコア未達成', 'コンボ未達成', '回数未達成', 'フルコン未達成', 'パフェコン未達成', '未プレイ'];
  var COMBO = ['未', 'クリア', 'フルコン', 'パフェコン'];
  // プルダウンでの表示だけ短くする(値はシートと同じ)
  var SHORT_LABELS = { 'レインボーシティ編': 'レインボー' };

  var GUEST_KEY = 'i7challenge.progress.v1';   // ログインしていないときの記録
  var USER_KEY = 'i7challenge.user.v1';        // ログイン中の人 { id, name, token }
  var CACHE_KEY = 'i7challenge.cache.v1';      // ログイン中の記録の控え
  var PENDING_KEY = 'i7challenge.pending.v1';  // まだサーバーに保存できていない変更
  var SONGS_KEY = 'i7challenge.songs.v1';      // 曲データの控え
  var VIEW_KEY = 'i7challenge.view.v1';
  var EMPTY = { s: 0, p: 0, c: 0, n: 0 };
  var SAVE_DELAY = 1200;
  var RETRY_MS = 30000;

  // =====================================================
  // 状態
  // =====================================================
  var songs = [];
  var user = readJSON(USER_KEY, null);
  var progress = user ? readJSON(CACHE_KEY, {}) : readJSON(GUEST_KEY, {});
  var pending = user ? readJSON(PENDING_KEY, {}) : {};
  var serverLoaded = false;
  var saving = false;
  var saveTimer = null;
  var retryTimer = null;
  // 開くたびに「すべて・全難易度・ステータス(全部)」から始める
  var view = { cat: 'すべて', diff: ALL_DIFF, rem: 'ステータス' };
  try { localStorage.removeItem(VIEW_KEY); } catch (e) {}
  var openId = null;
  var openTab = 'MASTER';

  var $ = function (id) { return document.getElementById(id); };

  function readJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }
  function writeJSON(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      return true;
    } catch (e) {
      return false;
    }
  }
  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) { /* 何もしない */ }
  }
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function isEmptyObj(obj) {
    for (var k in obj) if (Object.prototype.hasOwnProperty.call(obj, k)) return false;
    return true;
  }

  // =====================================================
  // サーバーとの通信
  // =====================================================
  function callApi(body, keepalive) {
    return fetch(GAS_URL, { method: 'POST', body: JSON.stringify(body), keepalive: !!keepalive })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.ok) {
          var err = new Error(data.error || '通信に失敗しました');
          err.code = data.code;
          throw err;
        }
        return data;
      });
  }

  function setSaveStatus(text) { $('saveStatus').textContent = text; }
  function setNotice(text) {
    $('notice').textContent = text || '';
    $('notice').hidden = !text;
  }

  // =====================================================
  // 記録の読み書き
  // =====================================================
  function diffOf(key) {
    for (var i = 0; i < DIFFS.length; i++) if (DIFFS[i].key === key) return DIFFS[i];
    return DIFFS[DIFFS.length - 1];
  }
  function get(id, diff) { return progress[id + '-' + diff] || EMPTY; }
  function isDone(v) { return !!(v.s && v.p && v.c >= 1); }
  function isPlayed(v) { return v.n > 0 || v.s || v.p || v.c > 0; }

  function update(id, diff, patch) {
    var key = id + '-' + diff;
    var next = Object.assign({}, get(id, diff), patch);
    progress[key] = next;
    if (user) {
      pending[key] = next;
      writeJSON(CACHE_KEY, progress);
      writeJSON(PENDING_KEY, pending);
      scheduleSave();
    } else {
      setSaveStatus(writeJSON(GUEST_KEY, progress) ? '保存済み' : '未保存');
    }
    render();
    renderSheet();
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    setSaveStatus('保存待ち');
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }

  // 未保存の変更をまとめて送る。失敗したら端末に残して、あとでやり直す
  function saveNow() {
    if (!user || !serverLoaded || saving) return;
    if (isEmptyObj(pending)) { setSaveStatus('保存済み'); return; }
    saving = true;
    var sending = pending;
    pending = {};
    writeJSON(PENDING_KEY, pending);
    setSaveStatus('保存中…');
    callApi({ action: 'patch', token: user.token, data: sending })
      .then(function () {
        saving = false;
        clearTimeout(retryTimer);
        setNotice('');
        if (!isEmptyObj(pending)) saveNow();
        else setSaveStatus('保存済み');
      })
      .catch(function (err) {
        saving = false;
        // 送れなかった分を戻す(その間に変わったものは新しいほうを残す)
        pending = Object.assign({}, sending, pending);
        writeJSON(PENDING_KEY, pending);
        if (err.code === 'auth') {
          if (adoptStoredLogin()) { saveNow(); return; }
          becomeGuest('ログインの期限が切れました。もう一度ログインしてください。保存できていない記録は、ログインし直すと送ります。', true);
          return;
        }
        setSaveStatus('未保存');
        setNotice('サーバーに保存できませんでした。記録はこの端末に残っていて、つながったら自動で保存します。');
        clearTimeout(retryTimer);
        retryTimer = setTimeout(saveNow, RETRY_MS);
      });
  }

  function loadServerData() {
    setSaveStatus('読み込み中…');
    return callApi({ action: 'load', token: user.token })
      .then(function (data) {
        var server = data.myData || {};
        var guest = readJSON(GUEST_KEY, {});
        // 初めてログインした人は、ログイン前にこの端末で記録した分を引き継ぐ
        if (isEmptyObj(server) && !isEmptyObj(guest)) {
          pending = Object.assign({}, guest, pending);
        }
        progress = Object.assign({}, server, pending);
        serverLoaded = true;
        writeJSON(CACHE_KEY, progress);
        writeJSON(PENDING_KEY, pending);
        setNotice('');
        render();
        renderSheet();
        if (!isEmptyObj(pending)) saveNow();
        else setSaveStatus('保存済み');
      })
      .catch(function (err) {
        if (err.code === 'auth') {
          if (adoptStoredLogin()) { loadServerData(); return; }
          becomeGuest('ログインの期限が切れました。もう一度ログインしてください。', true);
          return;
        }
        setSaveStatus('未保存');
        setNotice('サーバーから記録を読み込めませんでした。前回の記録を表示しています。');
        clearTimeout(retryTimer);
        retryTimer = setTimeout(function () { if (user && !serverLoaded) loadServerData(); }, RETRY_MS);
      });
  }

  // =====================================================
  // ログイン
  // =====================================================
  function closeMenu() {
    $('headMenu').classList.remove('open');
    $('menuBtn').setAttribute('aria-expanded', 'false');
  }

  function updateAccountUI() {
    $('userName').textContent = user ? user.name : '';
    $('userName').hidden = !user;
    $('logoutBtn').hidden = !user;
    $('loginOpenBtn').hidden = !!user;
  }

  function openLogin() {
    $('loginMessage').textContent = '';
    $('loginSheet').hidden = false;
    document.body.classList.add('sheet-open');
    if (!window.google || !window.google.accounts || !window.google.accounts.id) {
      $('loginMessage').textContent = 'Googleの読み込み中です。少し待ってから開き直してください。';
      return;
    }
    // i7cardと同じく、ログインの案内(prompt)とGoogleのボタンの両方を出す
    google.accounts.id.initialize({ client_id: CLIENT_ID, callback: handleCredential, auto_select: true });
    google.accounts.id.prompt();
    google.accounts.id.renderButton($('googleBtn'), { locale: 'ja', text: 'signin_with', shape: 'rectangular' });
  }
  function closeLogin() {
    $('loginSheet').hidden = true;
    document.body.classList.remove('sheet-open');
  }

  function parseJwt(token) {
    var base64 = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    var json = decodeURIComponent(atob(base64).split('').map(function (c) {
      return '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2);
    }).join(''));
    return JSON.parse(json);
  }

  function handleCredential(response) {
    $('loginMessage').textContent = 'ログイン中…';
    callApi({ action: 'login', idToken: response.credential })
      .then(function (data) {
        var payload = parseJwt(response.credential);
        var nextUser = { id: String(payload.sub), name: payload.name || 'ログイン中', token: data.token };
        // 期限切れで残っていた未保存の記録は、同じ人がログインし直したときだけ送る
        var prev = readJSON(USER_KEY + '.last', null);
        var keep = prev && prev === nextUser.id;
        user = nextUser;
        writeJSON(USER_KEY, user);
        writeJSON(USER_KEY + '.last', user.id);
        pending = keep ? readJSON(PENDING_KEY, {}) : {};
        progress = keep ? readJSON(CACHE_KEY, {}) : {};
        if (!keep) { removeKey(CACHE_KEY); removeKey(PENDING_KEY); }
        serverLoaded = false;
        setNotice('');
        closeLogin();
        updateAccountUI();
        render();
        loadServerData();
      })
      .catch(function () {
        $('loginMessage').textContent = 'ログインできませんでした。時間をおいてもう一度お試しください。';
      });
  }


  // 期限切れと言われても、別のタブでログインし直した合鍵が端末にあれば、それに切り替えて続ける
  function adoptStoredLogin() {
    var stored = readJSON(USER_KEY, null);
    if (stored && stored.token && (!user || stored.token !== user.token)) {
      user = stored;
      updateAccountUI();
      return true;
    }
    return false;
  }

  // ログアウト、または期限切れ。keepPending が true なら未保存の変更は端末に残す
  function becomeGuest(message, keepPending) {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    var failed = user;
    user = null;
    serverLoaded = false;
    // 別のタブで新しくログインした分まで消さないよう、自分の合鍵のときだけ消す
    var stored = readJSON(USER_KEY, null);
    if (!stored || !failed || stored.token === failed.token) removeKey(USER_KEY);
    if (!keepPending) {
      removeKey(CACHE_KEY);
      removeKey(PENDING_KEY);
      removeKey(USER_KEY + '.last');
    }
    pending = {};
    progress = readJSON(GUEST_KEY, {});
    updateAccountUI();
    setSaveStatus('');
    setNotice(message || '');
    render();
    renderSheet();
  }

  function logout() {
    var msg = isEmptyObj(pending)
      ? 'ログアウトしますか?'
      : 'まだ保存できていない記録があります。ログアウトすると、その記録は消えます。ログアウトしますか?';
    if (!confirm(msg)) return;
    callApi({ action: 'logout', token: user.token }, true).catch(function () { /* 何もしない */ });
    if (window.google && google.accounts && google.accounts.id) google.accounts.id.disableAutoSelect();
    becomeGuest('', false);
  }

  // =====================================================
  // 表示
  // =====================================================
  function fillSelect(el, options, value) {
    el.innerHTML = options.map(function (o) {
      return '<option value="' + esc(o) + '"' + (o === value ? ' selected' : '') + '>' + esc(SHORT_LABELS[o] || o) + '</option>';
    }).join('');
  }

  function matchesRem(v) {
    switch (view.rem) {
      case '未達成あり': return !isDone(v);
      case 'スコア未達成': return !v.s;
      case 'コンボ未達成': return v.c < 1;
      case '回数未達成': return !v.p;
      case 'フルコン未達成': return v.c < 2;
      case 'パフェコン未達成': return v.c < 3;
      case '未プレイ': return v.n < 1;
      default: return true;
    }
  }

  var CHECK_SVG = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.8 7.2l2.2 2.2 4.2-4.6" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var LOOP_MIN = 10; // これより曲が少ないときはループしない
  var COPIES = 4;
  var lastBtn = null;
  var listHTML = '', listKey = '', canLoop = false, copyH = 0, rendered = false;

  function render() {
    if (!songs.length) return; // 曲がそろうまでは「–」のまま
    var diffs = view.diff === ALL_DIFF ? DIFFS.map(function (d) { return d.key; }) : [view.diff];

    var total = songs.length * diffs.length;
    var done = 0;
    songs.forEach(function (song) {
      diffs.forEach(function (d) { if (isDone(get(song.id, d))) done++; });
    });
    var rate = total ? Math.floor((done / total) * 100) : 0;
    $('doneCount').textContent = done;
    $('totalCount').textContent = total;
    $('totalUnit').textContent = view.diff === ALL_DIFF ? '譜面' : '曲';
    $('doneRate').textContent = rate + '%';
    var bar = $('doneBar');
    bar.style.width = (total ? (done / total) * 100 : 0) + '%';
    bar.style.background = view.diff === ALL_DIFF ? 'var(--accent)' : diffOf(view.diff).bg;

    var rows = songs.filter(function (song) {
      if (view.cat !== 'すべて') {
        if (KINDS.indexOf(view.cat) >= 0) { if (song.kinds.indexOf(view.cat) < 0) return false; }
        else if (song.filter !== view.cat) return false;
      }
      return diffs.some(function (d) { return matchesRem(get(song.id, d)); });
    });

    // 曲数は絞り込んだときだけ出す。場所は空けたままにして、一覧がずれないようにする
    var filtered = view.cat !== 'すべて' || view.rem !== 'ステータス';
    $('listCount').textContent = filtered ? '絞り込み結果 ' + rows.length + '曲' : '';
    $('listCount').style.visibility = filtered ? '' : 'hidden';
    $('emptyText').hidden = rows.length > 0 || !songs.length;
    listHTML = rows.map(function (song) {
      return '<li><button type="button" class="song-btn" data-id="' + song.id + '">' +
        '<span class="song-main"><span class="song-title">' + esc(song.title) + '</span>' +
        '<span class="song-unit">' + esc(song.unit) + '</span></span>' +
        '<span class="song-side">' + sideHTML(song) + '</span>' +
        '</button></li>';
    }).join('');
    // 本家のように一覧を上下どちらにもループさせる。
    // 同じ一覧を COPIES 回並べ、いつも2周目あたりが見えるように位置を付け替える
    var key = view.cat + '|' + view.diff + '|' + view.rem;
    var changed = key !== listKey;
    listKey = key;
    canLoop = rows.length >= LOOP_MIN;
    var keep = window.scrollY;
    var html = '';
    for (var i = 0; i < (canLoop ? COPIES : 1); i++) html += listHTML;
    $('songList').innerHTML = html;
    measureLoop();
    if (changed || !rendered) {
      window.scrollTo(0, canLoop ? copyH : 0); // 1曲目が絞り込みのすぐ下に来る位置
      rendered = true;
    } else {
      window.scrollTo(0, keep);
    }
  }

  // 1周分の高さを測る
  function measureLoop() {
    copyH = 0;
    if (!canLoop) return;
    var items = $('songList').children;
    var n = items.length / COPIES;
    copyH = items[n].offsetTop - items[0].offsetTop;
  }

  // 1周目の前半や3周目に入りかけたら、1周分ずらして見た目を変えずに戻す
  function keepInLoop() {
    if (!canLoop || !copyH) return;
    var y = window.scrollY;
    if (y < copyH * 0.5) window.scrollTo(0, y + copyH);
    else if (y > copyH * 1.5) window.scrollTo(0, y - copyH);
  }

  function sideHTML(song) {
    if (view.diff !== ALL_DIFF) {
      var d = diffOf(view.diff);
      var v = get(song.id, d.key);
      if (isDone(v)) return '<span class="status is-done" style="background:' + d.bg + '">全達成</span>';
      if (isPlayed(v)) return '<span class="status is-playing">プレイ中</span>';
      return ''; // 未プレイは何も出さない(ほとんどの行が未プレイなので)
    }
    var labels = [];
    var dots = DIFFS.map(function (d) {
      var v = get(song.id, d.key);
      var st = isDone(v) ? 2 : isPlayed(v) ? 1 : 0;
      labels.push(d.key + ['未プレイ', 'プレイ中', '全達成'][st]);
      // 全達成は濃い色にチェック、プレイ中は薄い色、未プレイは灰色
      if (st === 2) return '<span class="dot is-done" style="background:' + d.bg + '">' + CHECK_SVG + '</span>';
      return '<span class="dot" style="background:' + ['#e1e4ea', d.mid][st] + '"></span>';
    }).join('');
    return '<span class="song-side" role="img" aria-label="' + esc(labels.join('、')) + '">' + dots + '</span>';
  }

  function songById(id) {
    for (var i = 0; i < songs.length; i++) if (songs[i].id === id) return songs[i];
    return null;
  }

  function renderSheet() {
    var song = songById(openId);
    if (!song) return;
    $('sheetTitle').textContent = song.title;
    $('sheetUnit').textContent = song.unit + ' ・ ' + song.kinds.join(' / ');

    // ボタンを作り直すと、入力の確定と同時に押したタップが消えるので、中身だけ書き換える
    var tabs = $('diffTabs');
    if (!tabs.children.length) {
      tabs.innerHTML = DIFFS.map(function (d) {
        return '<button type="button" class="diff-tab" data-diff="' + d.key + '"><b>' + d.key + '</b><small></small></button>';
      }).join('');
    }
    DIFFS.forEach(function (d, i) {
      var v = get(song.id, d.key);
      var on = d.key === openTab;
      var btn = tabs.children[i];
      btn.setAttribute('aria-pressed', String(on));
      btn.style.background = on ? d.bg : d.tint;
      btn.querySelector('small').textContent = isDone(v) ? '全達成' : v.n > 0 ? v.n + '回' : '—';
    });

    var v = get(song.id, openTab);
    var score = $('scoreBtn');
    score.textContent = v.s ? 'クリア' : '未';
    score.className = v.s ? 'is-on' : '';
    score.setAttribute('aria-label', 'スコア ' + score.textContent);

    var combo = $('comboBtn');
    // コンボはクリア以上なら常に「クリア」。フルコン・パフェコンは下に小さく添える
    combo.innerHTML = v.c ? 'クリア' + (v.c >= 2 ? '<small>★ ' + COMBO[v.c] + '</small>' : '') : '未';
    combo.className = v.c ? 'c' + v.c : '';
    combo.setAttribute('aria-label', 'コンボ ' + COMBO[v.c]);

    var play = $('playBtn');
    play.textContent = v.p ? 'クリア' : '未';
    play.className = v.p ? 'is-on' : '';
    play.setAttribute('aria-label', '回数 ' + play.textContent);

    var input = $('countInput');
    if (document.activeElement !== input) input.value = v.n;
  }

  function openSheet(id) {
    openId = id;
    openTab = view.diff === ALL_DIFF ? 'MASTER' : view.diff;
    renderSheet();
    $('sheet').hidden = false;
    document.body.classList.add('sheet-open');
    $('closeBtn').focus();
  }
  function closeSheet() {
    var id = openId;
    openId = null;
    $('sheet').hidden = true;
    document.body.classList.remove('sheet-open');
    // 一覧は同じ曲が何周分も並ぶので、押したボタンそのものに戻す。位置は動かさない
    var btn = lastBtn && document.body.contains(lastBtn) ? lastBtn : null;
    if (btn) btn.focus({ preventScroll: true });
  }

  function saveView() {}

  // =====================================================
  // 曲データ(GASから。つながらないときは前回の控えか同梱のデータ)
  // =====================================================
  function setSongs(list) {
    songs = list;
    render();
    renderSheet();
  }

  function loadSongs() {
    var cached = readJSON(SONGS_KEY, null);
    if (cached && cached.length) setSongs(cached);
    else $('listCount').textContent = '曲を読み込み中…';

    fetch(GAS_URL + '?action=songs')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.ok || !data.songs || !data.songs.length) throw new Error(data.error || 'empty');
        writeJSON(SONGS_KEY, data.songs);
        setSongs(data.songs);
      })
      .catch(function () {
        if (songs.length) return;
        fetch('data/songs.json', { cache: 'no-cache' })
          .then(function (res) { return res.json(); })
          .then(setSongs)
          .catch(function () {
            $('listCount').textContent = '曲データを読み込めませんでした。時間をおいて開き直してください。';
          });
      });
  }

  // =====================================================
  // 操作
  // =====================================================
  function bind() {
    $('catSelect').addEventListener('change', function (e) { view.cat = e.target.value; saveView(); render(); });
    $('diffSelect').addEventListener('change', function (e) { view.diff = e.target.value; saveView(); render(); });
    $('remSelect').addEventListener('change', function (e) { view.rem = e.target.value; saveView(); render(); });

    window.addEventListener('scroll', keepInLoop, { passive: true });
    // フォントが届くと行の高さが少し変わるので、測り直して1曲目の位置に合わせ直す
    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(function () {
        var before = copyH;
        var atStart = Math.abs(window.scrollY - before) < 4;
        measureLoop();
        if (atStart && canLoop) window.scrollTo(0, copyH);
      });
    }
    window.addEventListener('resize', function () { measureLoop(); keepInLoop(); });

    $('songList').addEventListener('click', function (e) {
      var btn = e.target.closest('.song-btn');
      if (btn) { lastBtn = btn; openSheet(Number(btn.getAttribute('data-id'))); }
    });
    $('diffTabs').addEventListener('click', function (e) {
      var tab = e.target.closest('.diff-tab');
      if (tab) { openTab = tab.getAttribute('data-diff'); renderSheet(); }
    });

    $('sheetBackdrop').addEventListener('click', closeSheet);
    $('closeBtn').addEventListener('click', closeSheet);
    $('loginOpenBtn').addEventListener('click', openLogin);
    $('loginBackdrop').addEventListener('click', closeLogin);
    $('loginCloseBtn').addEventListener('click', closeLogin);
    $('logoutBtn').addEventListener('click', function () { closeMenu(); logout(); });

    // スマホでは、使い方などを「…」メニューにまとめる(i7cardと同じ)
    $('menuBtn').addEventListener('click', function (e) {
      e.stopPropagation();
      var open = !$('headMenu').classList.contains('open');
      $('headMenu').classList.toggle('open', open);
      $('menuBtn').setAttribute('aria-expanded', String(open));
    });
    document.addEventListener('click', function (e) {
      if (!e.target.closest('#headMenu')) closeMenu();
    });
    document.addEventListener('keydown', function (e) {
      if (e.key !== 'Escape') return;
      if (document.activeElement === $('countInput')) { $('countInput').blur(); return; }
      if (!$('loginSheet').hidden) closeLogin();
      else if (openId !== null) closeSheet();
    });

    $('scoreBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { s: v.s ? 0 : 1 }); });
    $('playBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { p: v.p ? 0 : 1 }); });
    $('comboBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { c: (v.c + 1) % 4 }); });
    $('minusBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { n: Math.max(0, v.n - 1) }); });
    $('plusBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { n: v.n + 1 }); });

    // プレイ回数は直接入力もできる(確定したときに保存)
    $('countInput').addEventListener('change', function (e) {
      var n = Math.floor(Number(e.target.value));
      if (!isFinite(n) || n < 0) n = 0;
      if (n > 9999) n = 9999;
      e.target.value = n;
      if (openId !== null && n !== get(openId, openTab).n) update(openId, openTab, { n: n });
    });
    $('countInput').addEventListener('focus', function (e) { e.target.select(); });
    $('countInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') e.target.blur();
    });

    // 画面を離れる前に、未保存の変更を送っておく
    // 別のタブでログイン・ログアウトしたら、このタブもそろえる
    window.addEventListener('storage', function (e) {
      if (e.key !== USER_KEY) return;
      var stored = readJSON(USER_KEY, null);
      if (stored && (!user || stored.token !== user.token)) {
        user = stored;
        serverLoaded = false;
        setNotice('');
        updateAccountUI();
        loadServerData();
      } else if (!stored && user) {
        becomeGuest('', true);
      }
    });

    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState !== 'hidden') {
        // 戻ってきたとき、ほかのタブでログインし直していたらそれに合わせる
        var stored = readJSON(USER_KEY, null);
        if (stored && (!user || stored.token !== user.token)) {
          user = stored; serverLoaded = false; setNotice(''); updateAccountUI(); loadServerData();
        }
        return;
      }
      if (user && serverLoaded && !saving && !isEmptyObj(pending)) {
        clearTimeout(saveTimer);
        saveNow();
      }
    });
  }

  function init() {
    var cats = ['すべて'].concat(KINDS, UNITS);
    var diffOpts = [ALL_DIFF].concat(DIFFS.map(function (d) { return d.key; }));
    if (cats.indexOf(view.cat) < 0) view.cat = 'すべて';
    if (diffOpts.indexOf(view.diff) < 0) view.diff = 'MASTER';
    if (REMS.indexOf(view.rem) < 0) view.rem = 'ステータス';
    fillSelect($('catSelect'), cats, view.cat);
    fillSelect($('diffSelect'), diffOpts, view.diff);
    fillSelect($('remSelect'), REMS, view.rem);
    bind();
    updateAccountUI();
    loadSongs();
    if (user) loadServerData();
  }

  init();
})();
