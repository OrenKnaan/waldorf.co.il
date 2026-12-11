/* store.js — WStore, backed by the D1 content API.
 *
 * Replaces two things that used to live in the browser: the hardcoded seed
 * arrays in data.js, and the per-browser localStorage overlay that sat on top
 * of them. Content now has one home — the D1 database behind
 * waldorf-content-api — so what an editor changes in the admin is the same
 * record the public pages render, instead of a copy in one person's browser.
 *
 * Keeping get() synchronous is deliberate. Every call site in dynamic.js and
 * the admin (admin/js/) was written against a synchronous store, so instead of making
 * them all async we load every collection once into memory and let get() read
 * from that cache. Callers wait on WStore.ready, which the renderers do for
 * them, so page code did not have to change.
 *
 * Writes are optimistic: the cache updates immediately so the admin redraws
 * without a round trip, and the request follows. If the server rejects it the
 * cache is reloaded and onError fires, so the screen cannot keep showing an
 * edit that did not save.
 *
 * A read of everything that crossed a write on the way is thrown away and asked
 * again (reload): it was answered from before the write, and showing it would
 * put the screen back to what the write just changed.
 */
(function () {
  'use strict';

  var API = 'https://waldorf-content-api.orenknaan.workers.dev';
  var KEY_ADMIN = 'waldorf-admin-key-v1';   // fallback key, for tooling
  var KEY_SESS  = 'waldorf-session-v1';     // login session: {token, user, expires}
  var MINE_KEY = 'waldorf-mockup-mine-v1';  // ids this browser submitted — genuinely per-device

  var cache = null;
  var listeners = [];

  function readLS(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } }
  function writeLS(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }

  function adminKey() { try { return localStorage.getItem(KEY_ADMIN) || ''; } catch (e) { return ''; } }
  function session() { return readLS(KEY_SESS); }
  // Credentials go only from the admin. The site shares its origin, and so its
  // localStorage, with the admin, so a signed-in editor's session used to ride
  // along on every public page too: the server answered with drafts, pending
  // posts and frozen items, and the editor checking a change on the site saw a
  // page no visitor sees. Public pages now always read as a visitor.
  //
  // The admin now has an origin of its own (admin-site/), so a session can no
  // longer sit in the public site's localStorage at all. Credentials go only from
  // that origin, or from localhost, where both are served together for testing.
  // On any other origin, anything an older admin left behind is cleared.
  var ADMIN_ORIGIN = 'https://admin.waldorf.co.il';
  var LOCAL = /^(localhost|127\.0\.0\.1)$/.test(location.hostname);
  var ADMIN_PAGE = /\/admin\//.test(location.pathname) && (location.origin === ADMIN_ORIGIN || LOCAL);
  if (location.origin !== ADMIN_ORIGIN && !LOCAL) {
    try { localStorage.removeItem(KEY_SESS); localStorage.removeItem(KEY_ADMIN); } catch (e) {}
  }
  function headers(extra) {
    var h = extra || {};
    if (!ADMIN_PAGE) return h;
    var s = session();
    if (s && s.token) h['authorization'] = 'Bearer ' + s.token;
    var k = adminKey();
    if (k) h['x-admin-key'] = k;
    return h;
  }

  function req(path, opts) {
    opts = opts || {};
    // `type` is for a body that is not JSON: a file on its way to /api/uploads.
    opts.headers = headers(opts.type ? { 'content-type': opts.type } : opts.body ? { 'content-type': 'application/json' } : {});
    return fetch(API + path, opts).then(function (r) {
      return r.json().catch(function () { return null; }).then(function (body) {
        // A 401 while holding a session means the server no longer knows it (expired
        // or revoked). Dropping it keeps isSignedIn() honest, which the login page
        // trusts: otherwise it bounces straight back to a dashboard that cannot save.
        if (r.status === 401 && session()) { try { localStorage.removeItem(KEY_SESS); } catch (e) {} }
        if (!r.ok) throw { status: r.status, body: body };
        return body;
      });
    });
  }

  function emit(err) { listeners.forEach(function (fn) { try { fn(err || null); } catch (e) {} }); }

  // Every request that changes content goes through write(), which counts it
  // while it is on its way, so reload() can tell a read that crossed one.
  var writing = 0, written = 0, idlers = [];
  function write(path, opts) {
    writing++; written++;
    var done = function () { if (!--writing) idlers.splice(0).forEach(function (fn) { fn(); }); };
    var p = req(path, opts);
    p.then(done, done);
    return p;
  }
  function idle() { return writing ? new Promise(function (ok) { idlers.push(ok); }) : Promise.resolve(); }

  var ready = req('/api/content')
    .then(function (data) { cache = data; return data; })
    .catch(function (err) {
      cache = null;             // no silent fall back to seed data — that is the thing we removed
      throw err;
    });

  function requireCache() {
    if (cache === null) throw new Error('WStore: content not loaded — wait on WStore.ready');
    return cache;
  }

  // A visitor's own post that still waits for a moderator is in no public
  // answer, so it is carried over from the old cache until an answer has it.
  function keepMine(next) {
    if (ADMIN_PAGE || !cache) return;
    Object.keys(next).forEach(function (col) {
      if (!Array.isArray(next[col]) || !Array.isArray(cache[col])) return;
      var have = {};
      next[col].forEach(function (it) { have[it.id] = true; });
      cache[col].filter(function (it) { return it.status === 'pending' && !have[it.id] && WStore.isMine(it.id); })
        .reverse().forEach(function (it) { next[col].unshift(it); });
    });
  }

  /** Re-fetch everything: after a failed write, so the screen matches the
   *  server, and on coming back to the tab. The admin does the second on every
   *  focus, and the read takes seconds, so a moderator can click before it is
   *  back: an answer that left before that click's write landed still says
   *  "pending" for the post just approved. Such an answer is dropped and the
   *  read repeated once nothing is being written. */
  function reload() {
    var at = written;
    return req('/api/content').then(function (d) {
      if (writing || written !== at) return idle().then(reload);
      keepMine(d);
      cache = d; emit(); return d;
    });
  }

  var WStore = {
    ready: ready,
    reload: reload,
    isLoaded: function () { return cache !== null; },
    onChange: function (fn) { listeners.push(fn); },

    /* ---- login ---- */
    currentUser: function () { var s = session(); return s ? s.user : null; },
    isSignedIn: function () { return Boolean(session()); },
    // Who the server says this browser is. A 401 here also drops a dead session (req).
    // The stored copy is what login returned, so a role changed since then is
    // written back here; until it was, a promoted editor kept an editor's screen.
    me: function () {
      return req('/api/auth/me').then(function (r) {
        var s = session();
        if (s && r && r.user) { s.user = r.user; writeLS(KEY_SESS, s); }
        return r;
      });
    },
    login: function (email, password) {
      return req('/api/auth/login', { method: 'POST', body: JSON.stringify({ email: email, password: password }) })
        .then(function (r) {
          writeLS(KEY_SESS, { token: r.token, user: r.user, savedAt: Date.now() });
          return reload().then(function () { return r.user; });
        });
    },
    // Step one of signing in: is there an account here, and can it be logged
    // into yet? Answers 'has_password' | 'needs_password' | 'unknown'.
    lookup: function (email) {
      return req('/api/auth/lookup', { method: 'POST', body: JSON.stringify({ email: email }) })
        .then(function (r) { return r.status; });
    },
    // Ask for a set-password link. Resolves either way: the server answers the
    // same for a known and an unknown address on purpose, so there is nothing
    // here to branch on except whether mail actually went out.
    requestReset: function (email) {
      return req('/api/auth/request-reset', { method: 'POST', body: JSON.stringify({ email: email }) });
    },
    setupToken: function (token) {
      return req('/api/auth/setup-token?token=' + encodeURIComponent(token));
    },
    setPassword: function (token, password) {
      return req('/api/auth/set-password', { method: 'POST', body: JSON.stringify({ token: token, password: password }) });
    },
    logout: function () {
      return req('/api/auth/logout', { method: 'POST' })
        .catch(function () {})
        .then(function () { try { localStorage.removeItem(KEY_SESS); } catch (e) {} return reload(); });
    },

    activity: function () { return req('/api/activity'); },
    newsletterStats: function () { return req('/api/newsletter/stats'); },

    /* ---- users ---- */
    users: function () { return req('/api/users'); },
    createUser: function (u) { return req('/api/users', { method: 'POST', body: JSON.stringify(u) }); },
    updateUser: function (id, patch) { return req('/api/users/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(patch) }); },
    deleteUser: function (id) { return req('/api/users/' + encodeURIComponent(id), { method: 'DELETE' }); },
    // Mint a set-password link for someone else. super_admin only, and the
    // delivery path that works while no mail provider is configured.
    inviteUser: function (id) { return req('/api/users/' + encodeURIComponent(id) + '/invite', { method: 'POST', body: '{}' }); },

    /* ---- singleton drafts & history ---- */
    aboutState: function () { return req('/api/singleton/about/draft'); },
    aboutVersions: function () { return req('/api/singleton/about/versions'); },
    saveAboutDraft: function (value, note) {
      return req('/api/singleton/about/draft', { method: 'PUT', body: JSON.stringify({ value: value, note: note }) });
    },
    publishAbout: function (value, note) {
      return write('/api/singleton/about', { method: 'PUT', body: JSON.stringify({ value: value, note: note }) })
        .then(function (r) { if (cache) cache.about = r.value; emit(); return r; });
    },
    restoreAbout: function (versionId) {
      return write('/api/singleton/about/restore', { method: 'POST', body: JSON.stringify({ versionId: versionId }) })
        .then(function (r) { if (cache) cache.about = r.value; emit(); return r; });
    },
    discardAboutDraft: function () { return req('/api/singleton/about/draft', { method: 'DELETE' }); },
    deleteAboutVersion: function (versionId) {
      return req('/api/singleton/about/versions/' + encodeURIComponent(versionId), { method: 'DELETE' });
    },

    // A file for a field that takes an address. The body is the file itself; the
    // answer is { url, name, size }, the address it is served at on the site.
    upload: function (file, kind) {
      return req('/api/uploads?kind=' + encodeURIComponent(kind) + '&name=' + encodeURIComponent(file.name),
        { method: 'POST', body: file, type: file.type || 'application/octet-stream' });
    },

    /* ---- moderation ---- */
    adminConfig: function () { return req('/api/admin/config'); },
    // A short-lived pass to one hidden work's page on the site (#preview=<token>).
    // One issue of the איגרת in full, with a mailed issue's HTML, which the
    // content load leaves out (it is the heavy part).
    newsletterPage: function (id) { return req('/api/content/newsletters/' + encodeURIComponent(id) + '/page'); },
    previewWork: function (id) { return req('/api/content/library/' + encodeURIComponent(id) + '/preview', { method: 'POST', body: '{}' }); },
    // Which submissions the signed-in user has opened, per moderated collection.
    reads: function () { return req('/api/reads'); },
    markRead: function (col, ids, read) {
      return req('/api/reads', { method: 'POST', body: JSON.stringify({ collection: col, ids: ids, read: read !== false }) });
    },
    // Not optimistic like update(): the answer says whether a notice was mailed,
    // and the admin words what happened from it.
    reject: function (col, id, notify, message) {
      return write('/api/content/' + col + '/' + encodeURIComponent(id) + '/reject',
        { method: 'POST', body: JSON.stringify({ notify: Boolean(notify), message: message || '' }) })
        .then(function (r) {
          (cache[col] || []).forEach(function (it, i, arr) { if (it.id === id) arr[i] = r.item; });
          emit();
          return r;
        });
    },

    hasAdminKey: function () { return Boolean(adminKey()); },
    setAdminKey: function (k) {
      try { k ? localStorage.setItem(KEY_ADMIN, k) : localStorage.removeItem(KEY_ADMIN); } catch (e) {}
      return reload();
    },

    get: function (col) {
      var all = requireCache();
      var v = Object.prototype.hasOwnProperty.call(all, col) ? all[col] : null;
      if (v == null) return col === 'about' ? null : [];
      return JSON.parse(JSON.stringify(v));
    },

    add: function (col, item) {
      var all = requireCache();
      var rec = JSON.parse(JSON.stringify(item));
      if (!rec.id) rec.id = 'tmp' + Date.now().toString(36);
      (all[col] = all[col] || []).unshift(rec);          // optimistic
      emit();
      write('/api/content/' + col, { method: 'POST', body: JSON.stringify(item) })
        .then(function (saved) {
          var arr = cache[col] || [];
          for (var i = 0; i < arr.length; i++) if (arr[i].id === rec.id) { arr[i] = saved; break; }
          rec.id = saved.id;                              // callers hold this for markMine
          emit();
        })
        .catch(function (e) { reload().finally(function () { emit(e); }); });
      return rec;
    },

    /** A visitor's post from a public form. Not optimistic like add(): the form
     *  has to say whether it went through, and the server may refuse it (too
     *  many posts from one address, 429). Resolves with the saved row. */
    submit: function (col, item) {
      return write('/api/content/' + col, { method: 'POST', body: JSON.stringify(item) }).then(function (saved) {
        if (cache) (cache[col] = cache[col] || []).unshift(saved);
        emit();
        return saved;
      });
    },

    update: function (col, id, patch) {
      var all = requireCache();
      (all[col] || []).forEach(function (it) { if (it.id === id) Object.assign(it, patch); });
      emit();
      write('/api/content/' + col + '/' + encodeURIComponent(id), { method: 'PATCH', body: JSON.stringify(patch) })
        .catch(function (e) { reload().finally(function () { emit(e); }); });
    },

    remove: function (col, id) {
      var all = requireCache();
      all[col] = (all[col] || []).filter(function (it) { return it.id !== id; });
      emit();
      write('/api/content/' + col + '/' + encodeURIComponent(id), { method: 'DELETE' })
        .catch(function (e) { reload().finally(function () { emit(e); }); });
    },

    /** Whole-collection replace, used by the admin's reorder/bulk paths. */
    set: function (col, val) {
      var all = requireCache();
      var before = all[col] || [];
      all[col] = val;
      emit();
      var byId = {};
      val.forEach(function (it, i) { byId[it.id] = i; });
      var ops = [];
      before.forEach(function (it) {
        if (!(it.id in byId)) ops.push(write('/api/content/' + col + '/' + encodeURIComponent(it.id), { method: 'DELETE' }));
      });
      val.forEach(function (it, i) {
        var patch = JSON.parse(JSON.stringify(it)); patch.position = i; delete patch.id;
        ops.push(write('/api/content/' + col + '/' + encodeURIComponent(it.id), { method: 'PATCH', body: JSON.stringify(patch) }));
      });
      Promise.all(ops).catch(function (e) { reload().finally(function () { emit(e); }); });
    },

    /** "אודות הפורום" is a single document rather than a list. */
    setSingleton: function (key, value) {
      var all = requireCache();
      all[key] = value;
      emit();
      return write('/api/singleton/' + key, { method: 'PUT', body: JSON.stringify(value) })
        .catch(function (e) { reload().finally(function () { emit(e); }); });
    },

    // Which submissions came from this browser is a device fact, not content,
    // so it stays local — the server has no identity to attach it to.
    markMine: function (id) { var m = readLS(MINE_KEY) || []; m.push(id); writeLS(MINE_KEY, m); },
    isMine: function (id) { return (readLS(MINE_KEY) || []).indexOf(id) !== -1; },

    reset: function () { try { localStorage.removeItem(MINE_KEY); } catch (e) {} return reload(); },
    apiBase: API
  };

  window.WStore = WStore;
})();
