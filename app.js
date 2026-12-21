(function () {
  'use strict';

  var DIFFS = [
    { key: 'EASY', bg: '#3f7d1c', tint: '#dcefcf', mid: '#a5cf86' },
    { key: 'NORMAL', bg: '#0f7d72', tint: '#cdeeea', mid: '#86cfc6' },
    { key: 'HARD', bg: '#2459b3', tint: '#d6e3f8', mid: '#9fbbeb' },
    { key: 'EXPERT', bg: '#c2416b', tint: '#f9d9e3', mid: '#ec9db6' },
    { key: 'MASTER', bg: '#7a3fb0', tint: '#e9dcf6', mid: '#c4a3e6' }
  ];
  var KINDS = ['レインボーシティ編', '1部', '2部', '3部', '4部', '5部', '6部', '特別曲', 'ソロ曲'];
  var UNITS = ['IDOLiSH7', 'TRIGGER', 'Re:vale', 'ŹOOĻ', 'MEZZO"', 'その他'];
  var ALL_DIFF = '全難易度';
  var REMS = ['ステータス', '未達成あり', 'スコア未達成', 'コンボ未達成', '回数未達成', 'フルコン未達成', 'パフェコン未達成', '未プレイ'];
  var COMBO = ['未', 'クリア', 'フルコン', 'パフェコン'];
  // プルダウンでの表示だけ短くする(値はシートと同じ)
  var SHORT_LABELS = { 'レインボーシティ編': 'レインボー' };
  var STORE_KEY = 'i7challenge.progress.v1';
  var VIEW_KEY = 'i7challenge.view.v1';
  var EMPTY = { s: 0, p: 0, c: 0, n: 0 };

  var songs = [];
  var progress = readJSON(STORE_KEY, {});
  var view = Object.assign({ cat: 'すべて', diff: 'MASTER', rem: 'ステータス' }, readJSON(VIEW_KEY, {}));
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
  function esc(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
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
    if (!next.s && !next.p && !next.c && !next.n) delete progress[key];
    else progress[key] = next;
    var ok = writeJSON(STORE_KEY, progress);
    $('saveStatus').textContent = ok ? '保存済み' : '保存できませんでした';
    render();
    renderSheet();
  }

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

  function render() {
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
    bar.style.background = view.diff === ALL_DIFF ? '#2563eb' : diffOf(view.diff).bg;

    var rows = songs.filter(function (song) {
      if (view.cat !== 'すべて') {
        if (KINDS.indexOf(view.cat) >= 0) { if (song.kinds.indexOf(view.cat) < 0) return false; }
        else if (song.filter !== view.cat) return false;
      }
      return diffs.some(function (d) { return matchesRem(get(song.id, d)); });
    });

    $('listCount').textContent = rows.length + '曲';
    $('emptyText').hidden = rows.length > 0;
    $('songList').innerHTML = rows.map(function (song) {
      return '<li><button type="button" class="song-btn" data-id="' + song.id + '">' +
        '<span class="song-main"><span class="song-title">' + esc(song.title) + '</span>' +
        '<span class="song-unit">' + esc(song.unit) + '</span></span>' +
        '<span class="song-side">' + sideHTML(song) + '</span>' +
        '</button></li>';
    }).join('');
  }

  function sideHTML(song) {
    if (view.diff !== ALL_DIFF) {
      var d = diffOf(view.diff);
      var v = get(song.id, d.key);
      if (isDone(v)) return '<span class="status is-done" style="background:' + d.bg + '">全達成</span>';
      if (isPlayed(v)) return '<span class="status is-playing">プレイ中</span>';
      return '<span class="status">未プレイ</span>';
    }
    var count = 0;
    var labels = [];
    var dots = DIFFS.map(function (d) {
      var v = get(song.id, d.key);
      var st = isDone(v) ? 2 : isPlayed(v) ? 1 : 0;
      if (st === 2) count++;
      labels.push(d.key + ['未プレイ', 'プレイ中', '全達成'][st]);
      return '<span class="dot" style="background:' + ['#e1e4ea', d.mid, d.bg][st] + '"></span>';
    }).join('');
    return '<span class="dots-text">全達成 ' + count + '/5</span>' +
      '<span class="song-side" role="img" aria-label="' + esc(labels.join('、')) + '">' + dots + '</span>';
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

    $('diffTabs').innerHTML = DIFFS.map(function (d) {
      var v = get(song.id, d.key);
      var on = d.key === openTab;
      var sub = isDone(v) ? '全達成' : v.n > 0 ? v.n + '回' : '—';
      return '<button type="button" class="diff-tab" data-diff="' + d.key + '" aria-pressed="' + on + '" style="background:' + (on ? d.bg : d.tint) + '">' +
        '<b>' + d.key + '</b><small>' + sub + '</small></button>';
    }).join('');

    var v = get(song.id, openTab);
    var score = $('scoreBtn');
    score.textContent = v.s ? '済' : '未';
    score.className = v.s ? 'is-on' : '';
    score.setAttribute('aria-label', 'スコア ' + score.textContent);

    var combo = $('comboBtn');
    combo.textContent = COMBO[v.c];
    combo.className = v.c ? 'c' + v.c : '';
    combo.setAttribute('aria-label', 'コンボ ' + combo.textContent);

    var play = $('playBtn');
    play.textContent = v.p ? '済' : '未';
    play.className = v.p ? 'is-on' : '';
    play.setAttribute('aria-label', '回数 ' + play.textContent);

    $('countText').textContent = v.n + '回';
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
    var btn = document.querySelector('.song-btn[data-id="' + id + '"]');
    if (btn) btn.focus();
  }

  function saveView() { writeJSON(VIEW_KEY, view); }

  function bind() {
    $('catSelect').addEventListener('change', function (e) { view.cat = e.target.value; saveView(); render(); });
    $('diffSelect').addEventListener('change', function (e) { view.diff = e.target.value; saveView(); render(); });
    $('remSelect').addEventListener('change', function (e) { view.rem = e.target.value; saveView(); render(); });

    $('songList').addEventListener('click', function (e) {
      var btn = e.target.closest('.song-btn');
      if (btn) openSheet(Number(btn.getAttribute('data-id')));
    });
    $('diffTabs').addEventListener('click', function (e) {
      var tab = e.target.closest('.diff-tab');
      if (tab) { openTab = tab.getAttribute('data-diff'); renderSheet(); }
    });

    $('sheetBackdrop').addEventListener('click', closeSheet);
    $('closeBtn').addEventListener('click', closeSheet);
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && openId !== null) closeSheet();
    });

    $('scoreBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { s: v.s ? 0 : 1 }); });
    $('playBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { p: v.p ? 0 : 1 }); });
    $('comboBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { c: (v.c + 1) % 4 }); });
    $('minusBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { n: Math.max(0, v.n - 1) }); });
    $('plusBtn').addEventListener('click', function () { var v = get(openId, openTab); update(openId, openTab, { n: v.n + 1 }); });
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

    fetch('data/songs.json', { cache: 'no-cache' })
      .then(function (res) { if (!res.ok) throw new Error(res.status); return res.json(); })
      .then(function (data) { songs = data; render(); })
      .catch(function () {
        $('listCount').textContent = '曲データを読み込めませんでした。時間をおいて開き直してください。';
      });
  }

  init();
})();
