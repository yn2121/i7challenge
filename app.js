(function () {
  'use strict';

  // =====================================================
  // 設定
  // =====================================================
  var GAS_URL = 'https://script.google.com/macros/s/AKfycbz8FDKHU5oPwLT6Z_AhU9nzNwwi5i3xXOdeXq0fqyL_kmnu4Xs_8Y4r1o50bWuz6u4SOQ/exec';
  var CLIENT_ID = '464379591833-6pq6rdoid80rp1ftnepc9mm5b3vrku0i.apps.googleusercontent.com';

  // goal:回数のチャレンジをクリアするのに必要なプレイ回数
  var DIFFS = [
    { key: 'EASY', goal: 15, bg: '#7dbb5d', tint: '#eaf6e4', mid: '#7dbb5d' },
    { key: 'NORMAL', goal: 30, bg: '#5dbbaf', tint: '#e4f6f4', mid: '#5dbbaf' },
    { key: 'HARD', goal: 60, bg: '#5d80bb', tint: '#e4ebf6', mid: '#5d80bb' },
    { key: 'EXPERT', goal: 80, bg: '#bb5d7d', tint: '#f6e4ea', mid: '#bb5d7d' },
    { key: 'MASTER', goal: 80, bg: '#945dbb', tint: '#efe4f6', mid: '#945dbb' }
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
  var CACHE_KEY = 'i7challenge.cache.v1';      // ログイン中の記録の控え(後ろに _ユーザーID が付く)
  var PENDING_KEY = 'i7challenge.pending.v1';  // まだサーバーに保存できていない変更(同じく _ユーザーID 付き)
  var SONGS_KEY = 'i7challenge.songs.v1';      // 曲データの控え
  var VIEW_KEY = 'i7challenge.view.v1';
  var EMPTY = { s: 0, p: 0, c: 0, n: 0 };
  var SAVE_DELAY = 1200;
  var RETRY_MS = 30000;
  var TIMEOUT_MS = 45000;  // 返事が来ないまま、保存がずっと止まるのを防ぐ
  var RETURN_MS = 10000;   // 画面に戻ったとき、前の読み込みからこれより経っていたら読み直す
  var STALE_MS = 60000;    // 保存する前に、前の読み込みからこれより経っていたら先に読み直す
  var MAX_COUNT = 9999;

  // =====================================================
  // 状態
  // =====================================================
  var songs = [];
  var user = readJSON(USER_KEY, null);
  moveOldKeys();
  var progress = user ? readJSON(cacheKey(), {}) : readJSON(GUEST_KEY, {});
  var pending = user ? readJSON(pendingKey(), {}) : {};  // 変えた項目だけを持つ(例: {"34-MASTER": {"s": 1}})
  var serverLoaded = false;
  var saving = false;
  var loading = false;
  var loadNo = 0;      // 人が切り替わったあとに届いた、古い返事を無視するため
  var savedCount = 0;  // 読み込み中に保存が終わったかを見分けるため
  var lastSyncAt = 0;
  var saveTimer = null;
  var retryTimer = null;
  // 開くたびに「すべて・全難易度・ステータス(全部)」から始める
  var view = { cat: 'すべて', diff: ALL_DIFF, rem: 'ステータス' };
  try { localStorage.removeItem(VIEW_KEY); } catch (e) {}
  var openId = null;
  var openTab = 'MASTER';
  var raisedFrom = {};    // 自動で上げる前のプレイ回数(パネルを開いている間だけ)
  var countTyped = false; // プレイ回数を入力中(まだ記録していない)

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
  function cacheKey() { return CACHE_KEY + '_' + user.id; }
  function pendingKey() { return PENDING_KEY + '_' + user.id; }

  // 前の形(人ごとに分かれていない控え)が残っていたら、その人の分として移す
  function moveOldKeys() {
    var owner = user ? user.id : readJSON(USER_KEY + '.last', null);
    var oldPending = readJSON(PENDING_KEY, null);
    var oldCache = readJSON(CACHE_KEY, null);
    if (owner && oldPending && !isEmptyObj(oldPending)) {
      var key = PENDING_KEY + '_' + owner;
      if (!writeJSON(key, Object.assign({}, oldPending, readJSON(key, {})))) return;
    }
    if (owner && oldCache && !readJSON(CACHE_KEY + '_' + owner, null)) writeJSON(CACHE_KEY + '_' + owner, oldCache);
    removeKey(PENDING_KEY);
    removeKey(CACHE_KEY);
    removeKey(USER_KEY + '.last');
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
    var stop = window.AbortController ? new AbortController() : null;
    var timer = setTimeout(function () { if (stop) stop.abort(); }, TIMEOUT_MS);
    var text = JSON.stringify(body);
    var options = { method: 'POST', body: text, keepalive: !!keepalive && text.length < 60000 }; // keepalive は64KBまで
    if (stop) options.signal = stop.signal;
    return fetch(GAS_URL, options)
      .then(function (res) { return res.json(); })
      .then(function (data) { clearTimeout(timer); return data; }, function (err) { clearTimeout(timer); throw err; })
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
    progress[key] = Object.assign({}, get(id, diff), patch);
    if (user) {
      addPending(key, patch);
      writeJSON(cacheKey(), progress);
      scheduleSave();
    } else {
      setSaveStatus(writeJSON(GUEST_KEY, progress) ? '保存済み' : '未保存');
    }
    renderAfterEdit(id);
    renderSheet();
  }

  // 未保存の変更は、保存できたと分かるまで端末に残す。
  // 別のタブの分を消さないよう、端末の控えは自分が変えた所だけ書き換える
  function addPending(key, patch) {
    pending[key] = Object.assign({}, pending[key], patch);
    var stored = readJSON(pendingKey(), {});
    stored[key] = Object.assign({}, stored[key], patch);
    writeJSON(pendingKey(), stored);
  }
  function clearPending(sent) {
    var stored = readJSON(pendingKey(), {});
    Object.keys(sent).forEach(function (key) {
      if (pending[key] === sent[key]) delete pending[key]; // 送っている間に変わったものは残す
      if (JSON.stringify(stored[key]) === JSON.stringify(sent[key])) delete stored[key];
    });
    writeJSON(pendingKey(), stored);
  }
  // サーバーの記録に、未保存の変更を項目ごとに重ねる
  function withPending(server) {
    var merged = Object.assign({}, server);
    Object.keys(pending).forEach(function (key) {
      merged[key] = Object.assign({}, EMPTY, merged[key], pending[key]);
    });
    return merged;
  }

  function scheduleSave() {
    clearTimeout(saveTimer);
    setSaveStatus('保存待ち');
    saveTimer = setTimeout(saveNow, SAVE_DELAY);
  }
  function retryLater() {
    clearTimeout(retryTimer);
    retryTimer = setTimeout(function () {
      if (!user) return;
      if (serverLoaded) saveNow(); else loadServerData();
    }, RETRY_MS);
  }

  // 未保存の変更をまとめて送る。失敗したら端末に残して、あとでやり直す
  // leaving:画面を離れるとき。読み直す時間がないので、そのまま送る
  function saveNow(leaving) {
    if (!user || !serverLoaded || saving || loading) return;
    clearTimeout(saveTimer);
    if (isEmptyObj(pending)) { setSaveStatus('保存済み'); return; }
    // ほかの端末の変更を古い内容で上書きしないよう、時間が経っていたら先に読み直す(終わると続けて保存する)
    if (leaving !== true && Date.now() - lastSyncAt > STALE_MS) { loadServerData(); return; }

    saving = true;
    var who = user.id;
    var sent = Object.assign({}, pending);
    var data = {};
    Object.keys(sent).forEach(function (key) { data[key] = progress[key]; });
    setSaveStatus('保存中…');
    callApi({ action: 'patch', token: user.token, data: data }, leaving === true)
      .then(function () {
        saving = false;
        savedCount++;
        if (!user) return;
        if (user.id !== who) { saveNow(); return; }
        clearTimeout(retryTimer);
        clearPending(sent);
        setNotice('');
        if (!isEmptyObj(pending)) saveNow();
        else setSaveStatus('保存済み');
      })
      .catch(function (err) {
        saving = false;
        if (!user) return;
        if (user.id !== who) { saveNow(); return; }
        if (err.code === 'auth') { loginExpired(); return; }
        setSaveStatus('未保存');
        setNotice('サーバーに保存できませんでした。記録はこの端末に残っていて、つながったら自動で保存します。');
        retryLater();
      });
  }

  function loadServerData() {
    if (!user || loading) return;
    loading = true;
    var no = ++loadNo;
    var saved = savedCount;
    if (!serverLoaded) setSaveStatus('読み込み中…');
    callApi({ action: 'load', token: user.token })
      .then(function (data) {
        if (no !== loadNo) return;
        loading = false;
        if (saved !== savedCount) { loadServerData(); return; } // 保存前の内容かもしれないので読み直す
        var server = data.myData || {};
        var guest = readJSON(GUEST_KEY, {});
        // 初めてログインした人は、ログイン前にこの端末で記録した分を引き継ぐ
        if (isEmptyObj(server) && !isEmptyObj(guest)) {
          Object.keys(guest).forEach(function (key) {
            addPending(key, Object.assign({}, guest[key], pending[key]));
          });
        }
        var before = JSON.stringify(progress);
        progress = withPending(server);
        serverLoaded = true;
        lastSyncAt = Date.now();
        writeJSON(cacheKey(), progress);
        setNotice('');
        if (JSON.stringify(progress) !== before) {
          render();
          renderSheet();
        }
        if (!isEmptyObj(pending)) saveNow();
        else setSaveStatus('保存済み');
      })
      .catch(function (err) {
        if (no !== loadNo) return;
        loading = false;
        if (err.code === 'auth') { loginExpired(); return; }
        if (serverLoaded && isEmptyObj(pending)) return; // 読み直しだけの失敗。次に戻ってきたときにまた試す
        setSaveStatus('未保存');
        setNotice(serverLoaded
          ? 'サーバーに保存できませんでした。記録はこの端末に残っていて、つながったら自動で保存します。'
          : 'サーバーから記録を読み込めませんでした。前回の記録を表示しています。');
        retryLater();
      });
  }

  // 画面に戻ってきたとき、ほかの端末やタブの変更を取り込む
  function refreshOnReturn() {
    if (adoptStoredLogin() || !user || !serverLoaded || saving) return;
    if (Date.now() - lastSyncAt > RETURN_MS) loadServerData();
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
        writeJSON(USER_KEY, nextUser);
        closeLogin();
        switchUser(nextUser);
      })
      .catch(function () {
        $('loginMessage').textContent = 'ログインできませんでした。時間をおいてもう一度お試しください。';
      });
  }

  // ログインした人に切り替える。未保存の変更は人ごとに控えてあるので、ほかの人の分とは混ざらない
  function switchUser(next) {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    user = next;
    pending = readJSON(pendingKey(), {});
    progress = withPending(readJSON(cacheKey(), {}));
    serverLoaded = false;
    loading = false;
    loadNo++;
    setNotice('');
    updateAccountUI();
    render();
    renderSheet();
    loadServerData();
  }

  // 別のタブでログインし直した合鍵が端末にあれば、それに切り替えて続ける
  function adoptStoredLogin() {
    var stored = readJSON(USER_KEY, null);
    if (stored && stored.token && (!user || stored.token !== user.token)) {
      switchUser(stored);
      return true;
    }
    return false;
  }

  function loginExpired() {
    if (adoptStoredLogin()) return;
    becomeGuest('ログインの期限が切れました。もう一度ログインしてください。' +
      (isEmptyObj(pending) ? '' : '保存できていない記録は、ログインし直すと送ります。'), true);
  }

  // ログアウト、または期限切れ。keepPending が true なら未保存の変更は端末に残す
  function becomeGuest(message, keepPending) {
    clearTimeout(saveTimer);
    clearTimeout(retryTimer);
    if (!keepPending) {
      removeKey(cacheKey());
      removeKey(pendingKey());
    }
    // 別のタブで新しくログインした分まで消さないよう、自分の合鍵のときだけ消す
    var stored = readJSON(USER_KEY, null);
    if (!stored || stored.token === user.token) removeKey(USER_KEY);
    user = null;
    serverLoaded = false;
    loading = false;
    loadNo++;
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
    if (!confirm(msg) || !user) return;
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
      case '未プレイ': return !isPlayed(v);
      default: return true;
    }
  }

  var CHECK_SVG = '<svg viewBox="0 0 14 14" aria-hidden="true"><path d="M3.8 7.2l2.2 2.2 4.2-4.6" fill="none" stroke="#fff" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"/></svg>';
  var LOOP_MIN = 10; // これより曲が少ないときはループしない
  var COPIES = 4;
  var lastBtn = null;
  var listIds = [], listHTML = '', listKey = '', canLoop = false, copyH = 0, rendered = false, listDirty = false;

  function shownDiffs() {
    return view.diff === ALL_DIFF ? DIFFS.map(function (d) { return d.key; }) : [view.diff];
  }

  function isListed(song) {
    if (view.cat !== 'すべて') {
      if (KINDS.indexOf(view.cat) >= 0) { if (song.kinds.indexOf(view.cat) < 0) return false; }
      else if (song.filter !== view.cat) return false;
    }
    return shownDiffs().some(function (d) { return matchesRem(get(song.id, d)); });
  }

  function renderProgress() {
    var diffs = shownDiffs();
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

  }

  // 記録したとき。一覧を全部作り直すと重いので、その曲の行だけ書き換える。
  // 絞り込みの条件から外れた曲は、パネルを閉じたときに一覧から消す
  function renderAfterEdit(id) {
    renderProgress();
    var song = songById(id);
    $('songList').querySelectorAll('.song-btn[data-id="' + id + '"] > .song-side').forEach(function (el) {
      el.innerHTML = sideHTML(song);
    });
    if (!isListed(song)) listDirty = true;
  }

  function render() {
    if (!songs.length) return; // 曲がそろうまでは「–」のまま
    listDirty = false;
    renderProgress();
    var rows = songs.filter(isListed);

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
    var anchor = changed || !rendered ? null : findAnchor();
    var html = '';
    for (var i = 0; i < (canLoop ? COPIES : 1); i++) html += listHTML;
    $('songList').innerHTML = html;
    listIds = rows.map(function (song) { return song.id; });
    measureLoop();
    if (changed || !rendered) {
      window.scrollTo(0, canLoop ? copyH : 0); // 1曲目が絞り込みのすぐ下に来る位置
      rendered = true;
    } else {
      restoreAnchor(anchor);
    }
  }

  // 描き直す前に、一番上に見えている曲と、その位置を覚えておく
  function findAnchor() {
    var items = $('songList').children;
    var edge = document.querySelector('.sticky-top').getBoundingClientRect().bottom;
    for (var i = 0; i < items.length; i++) {
      var box = items[i].getBoundingClientRect();
      if (box.bottom > edge + 1) return { ids: listIds, index: i, top: box.top };
    }
    return null;
  }
  // 同じ曲を同じ位置に戻す。その曲が一覧から消えていたら、次の曲をそこに置く
  function restoreAnchor(anchor) {
    var ids = anchor ? anchor.ids : [];
    for (var i = 0; i < ids.length; i++) {
      var at = anchor.index + i;
      var pos = listIds.indexOf(ids[at % ids.length]);
      if (pos < 0) continue;
      var row = $('songList').children[(canLoop ? Math.floor(at / ids.length) % COPIES : 0) * listIds.length + pos];
      window.scrollTo(0, window.scrollY + row.getBoundingClientRect().top - anchor.top);
      keepInLoop();
      return;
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
    raisedFrom = {};
    openTab = view.diff === ALL_DIFF ? 'MASTER' : view.diff;
    renderSheet();
    $('sheet').hidden = false;
    document.body.classList.add('sheet-open');
    $('closeBtn').focus();
  }
  function closeSheet() {
    commitCount();
    openId = null;
    $('sheet').hidden = true;
    document.body.classList.remove('sheet-open');
    if (listDirty) render();
    // 一覧は同じ曲が何周分も並ぶので、押したボタンそのものに戻す。位置は動かさない
    var btn = lastBtn && document.body.contains(lastBtn) ? lastBtn : null;
    if (btn) btn.focus({ preventScroll: true });
  }

  // 入力中のプレイ回数を、今開いている曲と難易度に記録する。
  // iPhoneはボタンを押しても入力が確定しないことがあるので、難易度の切り替えや閉じる前にも呼ぶ
  function commitCount() {
    if (openId === null || !countTyped) return;
    countTyped = false;
    var input = $('countInput');
    var n = Math.floor(Number(input.value));
    if (!isFinite(n) || n < 0) n = 0;
    if (n > MAX_COUNT) n = MAX_COUNT;
    input.value = n;
    if (n !== get(openId, openTab).n) update(openId, openTab, { n: n });
  }
  // 回数を「クリア」にしたら、プレイ回数をその難易度の必要回数まで上げる(すでに多ければそのまま)。
  // 押し間違えて「未」に戻したときは、上げる前の数字に戻す
  function togglePlay() {
    commitCount();
    var key = openId + '-' + openTab;
    var v = get(openId, openTab);
    var goal = diffOf(openTab).goal;
    var n = v.n;
    if (!v.p && n < goal) {
      raisedFrom[key] = n;
      n = goal;
    } else if (v.p && n === goal && key in raisedFrom) {
      n = raisedFrom[key];
    }
    if (v.p) delete raisedFrom[key];
    $('countInput').value = n;
    update(openId, openTab, n === v.n ? { p: v.p ? 0 : 1 } : { p: v.p ? 0 : 1, n: n });
  }
  function stepCount(step) {
    commitCount();
    var n = Math.min(MAX_COUNT, Math.max(0, get(openId, openTab).n + step));
    $('countInput').value = n;
    if (n !== get(openId, openTab).n) update(openId, openTab, { n: n });
  }

  // =====================================================
  // 曲データ(GASから。つながらないときは前回の控えか同梱のデータ)
  // =====================================================
  function setSongs(list) {
    if (JSON.stringify(list) === JSON.stringify(songs)) return;
    // まだ動かしていなければ、曲が増えても1曲目から見せる
    if (rendered && Math.abs(window.scrollY - (canLoop ? copyH : 0)) < 4) rendered = false;
    songs = list;
    render();
    renderSheet();
  }

  function loadSongs() {
    var cached = readJSON(SONGS_KEY, null);
    var fromServer = false;
    var backup = Promise.resolve();
    if (cached && cached.length) {
      setSongs(cached);
    } else {
      // 初めて開いた人を待たせないよう、GASの返事が来るまで同梱のデータを出しておく
      $('listCount').textContent = '曲を読み込み中…';
      backup = fetch('data/songs.json', { cache: 'no-cache' })
        .then(function (res) { return res.json(); })
        .then(function (list) { if (!fromServer) setSongs(list); })
        .catch(function () { /* GASのほうを待つ */ });
    }

    fetch(GAS_URL + '?action=songs')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (!data.ok || !data.songs || !data.songs.length) throw new Error(data.error || 'empty');
        fromServer = true;
        writeJSON(SONGS_KEY, data.songs);
        setSongs(data.songs);
      })
      .catch(function () {
        backup.then(function () {
          if (!songs.length) $('listCount').textContent = '曲データを読み込めませんでした。時間をおいて開き直してください。';
        });
      });
  }

  // =====================================================
  // 操作
  // =====================================================
  function bind() {
    $('catSelect').addEventListener('change', function (e) { view.cat = e.target.value; render(); });
    $('diffSelect').addEventListener('change', function (e) { view.diff = e.target.value; render(); });
    $('remSelect').addEventListener('change', function (e) { view.rem = e.target.value; render(); });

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
      if (!tab) return;
      commitCount();
      openTab = tab.getAttribute('data-diff');
      $('countInput').value = get(openId, openTab).n;
      renderSheet();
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
    $('playBtn').addEventListener('click', togglePlay);
    $('comboBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { c: (v.c + 1) % 4 }); });
    $('minusBtn').addEventListener('click', function () { stepCount(-1); });
    $('plusBtn').addEventListener('click', function () { stepCount(1); });

    // プレイ回数は直接入力もできる(確定したときに保存)
    $('countInput').addEventListener('input', function () { countTyped = true; });
    $('countInput').addEventListener('change', commitCount);
    $('countInput').addEventListener('focus', function (e) { e.target.select(); });
    $('countInput').addEventListener('keydown', function (e) {
      if (e.key === 'Enter') e.target.blur();
    });

    // 別のタブでログイン・ログアウトしたら、このタブもそろえる
    window.addEventListener('storage', function (e) {
      if (e.key !== USER_KEY) return;
      if (!adoptStoredLogin() && user && !readJSON(USER_KEY, null)) becomeGuest('', true);
    });

    // 画面を離れる前に未保存の変更を送り、戻ってきたら読み直す
    document.addEventListener('visibilitychange', function () {
      if (document.visibilityState === 'hidden') { commitCount(); saveNow(true); }
      else refreshOnReturn();
    });
    window.addEventListener('pagehide', function () { commitCount(); saveNow(true); });
    window.addEventListener('focus', refreshOnReturn);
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
