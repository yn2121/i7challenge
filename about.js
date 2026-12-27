// 「このサイトについて」の、記録の削除。ログインの情報は app.js と同じものを使う
(function () {
  'use strict';

  var GAS_URL = 'https://script.google.com/macros/s/AKfycbz8FDKHU5oPwLT6Z_AhU9nzNwwi5i3xXOdeXq0fqyL_kmnu4Xs_8Y4r1o50bWuz6u4SOQ/exec';
  var GUEST_KEY = 'i7challenge.progress.v1';
  var USER_KEY = 'i7challenge.user.v1';
  var USER_DATA_KEYS = ['i7challenge.cache.v1', 'i7challenge.pending.v1', 'i7challenge.bulk.v1']; // 後ろに _ユーザーID が付く
  var deleting = false;

  function $(id) { return document.getElementById(id); }
  function readJSON(key) {
    try { return JSON.parse(localStorage.getItem(key)); } catch (e) { return null; }
  }
  function removeKey(key) {
    try { localStorage.removeItem(key); } catch (e) { /* 保存できない端末 */ }
  }
  function getUser() {
    var user = readJSON(USER_KEY);
    return user && user.token ? user : null;
  }
  function callApi(body) {
    return fetch(GAS_URL, { method: 'POST', body: JSON.stringify(body) })
      .then(function (res) { return res.json(); })
      .then(function (data) {
        if (data.ok) return data;
        var err = new Error(data.error || '通信に失敗しました');
        err.code = data.code;
        throw err;
      });
  }
  function countRecords(records) {
    return Object.keys(records || {}).filter(function (key) {
      var v = records[key];
      return v && (v.s || v.p || v.c || v.n);
    }).length;
  }

  function updateSection() {
    var user = getUser();
    $('deleteOpenBtn').hidden = !user;
    $('deleteGuest').hidden = !!user || !$('deleteDone').hidden;
  }
  function canRun() { return !deleting && $('deleteWord').value.trim() === '削除'; }
  function updateRunButton() { $('deleteRunBtn').disabled = !canRun(); }

  function openDelete() {
    var user = getUser();
    if (!user) { updateSection(); return; }
    $('deleteWord').value = '';
    $('deleteCount').textContent = '';
    $('deleteMessage').textContent = '';
    $('deleteGuestToo').hidden = !countRecords(readJSON(GUEST_KEY));
    updateRunButton();
    $('deleteModal').hidden = false;
    $('deleteCancelBtn').focus();
    // 数は、分かったときだけ出す
    callApi({ action: 'load', token: user.token }).then(function (data) {
      var count = countRecords(data.myData);
      if (count) $('deleteCount').textContent = count.toLocaleString() + '譜面分の';
    }).catch(function () {});
  }
  function closeDelete() {
    if (deleting || $('deleteModal').hidden) return;
    $('deleteModal').hidden = true;
    if (!$('deleteOpenBtn').hidden) $('deleteOpenBtn').focus();
  }

  function setDeleting(on) {
    deleting = on;
    $('deleteRunBtn').textContent = on ? '削除中…' : '削除する';
    $('deleteCancelBtn').disabled = on;
    $('deleteWord').readOnly = on;
    updateRunButton();
  }
  function runDelete() {
    var user = getUser();
    if (!user || !canRun()) return;
    $('deleteMessage').textContent = '';
    setDeleting(true);
    callApi({ action: 'delete', token: user.token }).then(function () {
      // この端末の分も消す。ゲストモードの記録を残すと、次のログインで引き継がれて元に戻ってしまう
      USER_DATA_KEYS.forEach(function (key) { removeKey(key + '_' + user.id); });
      removeKey(GUEST_KEY);
      removeKey(USER_KEY); // 開いているほかのタブは、これを合図にログアウトする
      setDeleting(false);
      $('deleteDone').hidden = false;
      updateSection();
      closeDelete();
    }).catch(function (err) {
      setDeleting(false);
      $('deleteMessage').textContent = err.code === 'auth'
        ? 'ログインの期限が切れています。曲一覧でログインし直してください'
        : '削除できませんでした。時間をおいてもう一度お試しください';
    });
  }

  $('deleteOpenBtn').addEventListener('click', openDelete);
  $('deleteCancelBtn').addEventListener('click', closeDelete);
  $('deleteRunBtn').addEventListener('click', runDelete);
  $('deleteWord').addEventListener('input', updateRunButton);
  $('deleteModal').addEventListener('click', function (e) { if (e.target === e.currentTarget) closeDelete(); });
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !e.isComposing) closeDelete(); });
  window.addEventListener('storage', updateSection);
  window.addEventListener('pageshow', updateSection);
  updateSection();
})();
