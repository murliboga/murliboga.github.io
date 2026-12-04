(function () {
  'use strict';
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var ACC = { lagoon: '#1b7f8c', reef: '#2a9d9a', tide: '#4e8fb5', deep: '#0d4a5a', abyss: '#072a36', coral: '#e07a5f', terracotta: '#c9775e', gold: '#b99b63' };
  var FORMS = { sketch: 'Pencil sketch', chalk: 'Chalk', water: 'Watercolour', oil: 'Oil paint', digital: 'Digital', digital2: 'Digital (alt)', paper: 'Paper', clay: 'Clay', photo: 'Photograph', slides: 'Slides' };
  var RESERVED = ['top', 'hall', 'message', 'gallery', 'about', 'room', 'modal', 'scene', 'nav', 'dots', 'admin', 'img', 'c'];
  var API = (window.AFH_API || '').replace(/\/$/, '');   // empty = the local admin app; set in config.js for the online one
  var state = { data: null, tab: 'art', cat: '', dirty: false, saving: false, online: false };
  var TOKEN = sessionStorage.getItem('afh_token') || '';
  var localImg = {};   // pictures uploaded this session: shown from memory until the live site has them
  var saveTimer = null;

  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }

  function api(method, path, body, raw) {
    var o = { method: method, headers: API ? {} : { 'X-Requested-With': 'afh' }, credentials: API ? 'omit' : 'same-origin' };   // online: the bearer token protects it, and an extra header would need a CORS preflight
    if (TOKEN) o.headers.Authorization = 'Bearer ' + TOKEN;
    if (body !== undefined) {
      if (raw) { o.body = body; o.headers['Content-Type'] = 'application/octet-stream'; }
      else { o.body = JSON.stringify(body); o.headers['Content-Type'] = 'application/json'; }
    }
    return fetch(API + path, o).then(function (r) {
      return r.json().catch(function () { return {}; }).then(function (j) {
        if (!r.ok) { var e = new Error(j.error || ('Error ' + r.status)); e.status = r.status; e.body = j; throw e; }
        return j;
      });
    });
  }

  function status(msg, cls) { var s = $('#status'); s.textContent = msg; s.className = 'status ' + (cls || ''); }

  // ---------- auth ----------
  function showLogin() { $('#app').hidden = true; $('#login').hidden = false; $('#lUser').focus(); }
  function showApp() { $('#login').hidden = true; $('#app').hidden = false; }
  function boot() {
    api('GET', '/api/me').then(function (m) { state.online = m.mode === 'online'; document.body.classList.toggle('online', state.online); return load(); }).then(function () { showApp(); render(); })
      .catch(function (e) { if (e.status === 401) showLogin(); else { showLogin(); $('#lErr').textContent = 'Cannot reach the admin service. Check your internet and try again.'; } });
  }
  function load() { return api('GET', '/api/data').then(function (d) { state.data = d; state.dirty = false; }); }

  $('#loginForm').addEventListener('submit', function (e) {
    e.preventDefault();
    $('#lErr').textContent = '';
    api('POST', '/api/login', { username: $('#lUser').value.trim(), password: $('#lPass').value })
      .then(function (r) { if (r.token) { TOKEN = r.token; sessionStorage.setItem('afh_token', TOKEN); } $('#lPass').value = ''; return api('GET', '/api/me'); })
      .then(function (m) { state.online = m.mode === 'online'; document.body.classList.toggle('online', state.online); return load(); })
      .then(function () { showApp(); render(); })
      .catch(function (err) { $('#lErr').textContent = err.message; });
  });
  $('#logout').addEventListener('click', function () {
    if (state.dirty && state.online && !confirm('You have changes that are not published yet. Log out and lose them?')) return;
    state.dirty = false; var out = function () { TOKEN = ''; sessionStorage.removeItem('afh_token'); showLogin(); };
    api('POST', '/api/logout', {}).then(out, out);
  });

  // ---------- saving ----------
  // local app: every change saves by itself. online app: changes wait until you press Publish.
  function touch() {
    state.dirty = true; $('#pubTop').hidden = !state.online;
    if (state.online) { status('Changes not published yet', 'bad'); return; }
    status('Unsaved changes…'); clearTimeout(saveTimer); saveTimer = setTimeout(flush, 700);
  }
  function flush() {
    clearTimeout(saveTimer);
    if (!state.dirty) return Promise.resolve();
    state.dirty = false; status(state.online ? 'Publishing…' : 'Saving…');
    $('#pubTop').disabled = true;
    return api('PUT', '/api/data', state.data).then(function () {
      $('#pubTop').disabled = false; $('#pubTop').hidden = true;
      status(state.online ? 'Published ✓ The site updates in about a minute.' : 'Saved ✓', 'ok');
    }).catch(function (e) {
      $('#pubTop').disabled = false; state.dirty = true; status('Not ' + (state.online ? 'published' : 'saved') + ': ' + e.message, 'bad'); throw e;
    });
  }
  $('#pubTop').addEventListener('click', function () { flush().catch(function () {}); });
  window.addEventListener('beforeunload', function (e) { if (state.dirty) { e.preventDefault(); e.returnValue = ''; } });

  // ---------- helpers ----------
  function cats() { return state.data.categories; }
  function catByKey(k) { return cats().filter(function (c) { return c.key === k; })[0]; }
  function slug(s) { return s.toLowerCase().normalize('NFKD').replace(/[^\w\s-]/g, '').trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').slice(0, 40).replace(/^-+|-+$/g, ''); }
  function img(f) { return localImg[f] || ('../img/' + encodeURIComponent(f)); }
  function openDrawer(html) { $('#drawer').innerHTML = html; $('#drawer').hidden = false; $('#scrim').hidden = false; }
  function closeDrawer() { $('#drawer').hidden = true; $('#scrim').hidden = true; $('#drawer').innerHTML = ''; }
  $('#scrim').addEventListener('click', closeDrawer);
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape' && !$('#drawer').hidden) closeDrawer(); });

  $('#side').addEventListener('click', function (e) {
    var b = e.target.closest('button'); if (!b) return;
    state.tab = b.dataset.tab;
    [].forEach.call($('#side').children, function (x) { x.classList.toggle('on', x === b); });
    render();
  });

  function render() {
    var v = $('#view');
    if (state.tab === 'art') return renderArt(v);
    if (state.tab === 'cats') return renderCats(v);
    if (state.tab === 'pub') return renderPub(v);
    return renderAcct(v);
  }

  function catOptions(sel, withAll) {
    return (withAll ? '<option value="">All categories</option>' : '') + cats().map(function (c) {
      return '<option value="' + esc(c.key) + '"' + (c.key === sel ? ' selected' : '') + '>' + esc(c.title) + (c.visible ? '' : ' (hidden)') + '</option>';
    }).join('');
  }

  // shrink a picture in the browser before it is sent (keeps uploads small and works the same online and locally)
  function shrink(file, longest) {
    if (!window.createImageBitmap) return Promise.reject(new Error('This browser cannot resize pictures. Use a recent Chrome, Safari or Edge.'));
    return createImageBitmap(file, { imageOrientation: 'from-image' }).then(function (bm) {
      var k = Math.min(1, longest / Math.max(bm.width, bm.height)), w = Math.round(bm.width * k), h = Math.round(bm.height * k);
      var c = document.createElement('canvas'); c.width = w; c.height = h; c.getContext('2d').drawImage(bm, 0, 0, w, h);
      return new Promise(function (res, rej) { c.toBlob(function (b) { b ? res({ blob: b, w: w, h: h }) : rej(new Error('Could not process this picture.')); }, 'image/jpeg', 0.86); });
    }, function () { throw new Error('Could not read this picture. Try a JPG, PNG or WEBP.'); });
  }
  function sendPicture(file, kind) {
    return shrink(file, kind === 'banner' ? 2400 : 1800).then(function (s) {
      return api('POST', '/api/upload?kind=' + kind + '&w=' + s.w + '&h=' + s.h, s.blob, true).then(function (r) { localImg[r.f] = URL.createObjectURL(s.blob); return r; });
    });
  }

  // ---------- artworks ----------
  var queue = [];
  function renderArt(v) {
    var list = [];
    cats().forEach(function (c) { if (!state.cat || state.cat === c.key) c.items.forEach(function (it) { list.push({ c: c, it: it }); }); });
    v.innerHTML = '<h2>Artworks</h2><p class="sub">Add pictures, pick a category, give each a name and description. They appear in frames on the main page once the category is shown.</p>' +
      '<div class="bar"><select id="fCat" aria-label="Filter by category">' + catOptions(state.cat, true) + '</select>' +
      '<button class="btn primary" id="addBtn">+ Add pictures</button><span class="status">' + list.length + ' artworks</span></div>' +
      '<div id="upPanel"></div>' +
      (list.length ? '<div class="grid">' + list.map(function (x, i) {
        return '<button class="card" data-i="' + i + '"><span class="im"><img loading="lazy" src="' + img(x.it.f) + '" alt=""></span><span class="tx"><b>' + esc(x.it.t || 'Untitled') + '</b><small>' + esc(x.c.title) + '</small></span></button>';
      }).join('') + '</div>' : '<div class="empty">No artworks here yet.</div>');
    $('#fCat').onchange = function () { state.cat = this.value; renderArt(v); };
    $('#addBtn').onclick = function () { openUpload(v); };
    [].forEach.call(v.querySelectorAll('.card'), function (b) { b.onclick = function () { editArt(list[+b.dataset.i]); }; });
    if (queue.length) drawQueue();
  }

  function openUpload(v) {
    var p = $('#upPanel');
    var firstVisible = state.cat || (cats()[0] && cats()[0].key) || '';
    p.innerHTML = '<div class="panel"><div class="two"><label>Category<select id="uCat">' + catOptions(firstVisible) + '</select></label><span></span></div>' +
      '<div class="drop" id="drop" tabindex="0" style="margin-top:1rem">Drop pictures here or click to choose<br><small>JPG, PNG, WEBP or HEIC · many at once</small></div>' +
      '<input type="file" id="pick" accept="image/*,.heic" multiple hidden><div class="queue" id="queue"></div>' +
      '<div class="actions" style="margin-top:1rem"><button class="btn primary" id="uploadAll" disabled>Upload all</button><button class="btn ghost" id="cancelUp">Close</button></div></div>';
    var drop = $('#drop'), pick = $('#pick');
    drop.onclick = function () { pick.click(); };
    drop.onkeydown = function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick.click(); } };
    drop.ondragover = function (e) { e.preventDefault(); drop.classList.add('over'); };
    drop.ondragleave = function () { drop.classList.remove('over'); };
    drop.ondrop = function (e) { e.preventDefault(); drop.classList.remove('over'); addFiles(e.dataTransfer.files); };
    pick.onchange = function () { addFiles(pick.files); pick.value = ''; };
    $('#cancelUp').onclick = function () { queue = []; p.innerHTML = ''; };
    $('#uploadAll').onclick = uploadAll;
    drawQueue();
  }

  function addFiles(files) {
    [].forEach.call(files, function (f) {
      var base = f.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
      queue.push({ file: f, t: /^(img|dsc|image|photo|pxl|screenshot)[ \d]*/i.test(base) ? '' : base, d: '', m: '', y: '', s: '', st: '', url: URL.createObjectURL(f), done: false });
    });
    drawQueue();
  }

  function drawQueue() {
    var q = $('#queue'); if (!q) return;
    q.innerHTML = queue.map(function (x, i) {
      return '<div class="q" data-i="' + i + '"><div class="im">' + (/heic/i.test(x.file.type + x.file.name) ? 'HEIC' : '<img src="' + x.url + '" alt="">') + '</div><div class="f">' +
        '<label class="w">Name<input data-k="t" value="' + esc(x.t) + '" placeholder="Name of the artwork"></label>' +
        '<label class="w">Description<textarea data-k="d" style="min-height:70px" placeholder="Story, inspiration, notes…">' + esc(x.d) + '</textarea></label>' +
        '<label>Medium<input data-k="m" value="' + esc(x.m) + '" placeholder="e.g. Oil on canvas"></label>' +
        '<label>Year<input data-k="y" value="' + esc(x.y) + '" placeholder="e.g. 2024"></label>' +
        '<label class="w">Size<input data-k="s" value="' + esc(x.s) + '" placeholder="e.g. 24 × 30 in"></label>' +
        '<div class="st ' + (x.done ? 'ok' : x.err ? 'bad' : '') + '">' + esc(x.st) + '</div>' +
        (x.done ? '' : '<button class="btn ghost sm" data-rm="' + i + '">Remove</button>') + '</div></div>';
    }).join('');
    $('#uploadAll').disabled = !queue.some(function (x) { return !x.done; });
    [].forEach.call(q.querySelectorAll('[data-k]'), function (el) {
      el.oninput = function () { queue[+el.closest('.q').dataset.i][el.dataset.k] = el.value; };
    });
    [].forEach.call(q.querySelectorAll('[data-rm]'), function (b) { b.onclick = function () { queue.splice(+b.dataset.rm, 1); drawQueue(); }; });
  }

  function uploadAll() {
    var key = $('#uCat').value, c = catByKey(key);
    if (!c) { status('Pick a category first.', 'bad'); return; }
    $('#uploadAll').disabled = true;
    var chain = Promise.resolve();
    queue.forEach(function (x) {
      if (x.done) return;
      chain = chain.then(function () {
        x.st = 'Uploading…'; x.err = false; drawQueue();
        return sendPicture(x.file, 'art').then(function (r) {
          c.items.push({ id: r.id, f: r.f, t: x.t.trim(), d: x.d.trim(), m: x.m.trim(), y: x.y.trim(), s: x.s.trim(), w: r.w, h: r.h });
          x.done = true; x.st = 'Added ✓'; touch(); drawQueue();
        }).catch(function (e) { x.err = true; x.st = 'Failed: ' + e.message; drawQueue(); });
      });
    });
    chain.then(function () {
      return state.online ? 0 : flush().catch(function () {});
    }).then(function () {
      var failed = queue.filter(function (x) { return !x.done; });
      queue = failed;
      if (!failed.length) { if (!state.online) status('All uploaded and saved ✓', 'ok'); var v = $('#view'); renderArt(v); }
      else { $('#uploadAll').disabled = false; }
    });
  }

  function editArt(x) {
    var it = x.it, c = x.c;
    openDrawer('<h3>Edit artwork</h3><div class="pv"><img src="' + img(it.f) + '" alt=""></div>' +
      '<label>Name<input id="eT" value="' + esc(it.t) + '"></label>' +
      '<label>Description<textarea id="eD">' + esc(it.d) + '</textarea></label>' +
      '<div class="two"><label>Medium<input id="eM" value="' + esc(it.m) + '"></label><label>Year<input id="eY" value="' + esc(it.y) + '"></label></div>' +
      '<label>Size<input id="eS" value="' + esc(it.s) + '"></label>' +
      '<label>Category<select id="eC">' + catOptions(c.key) + '</select></label>' +
      '<div class="actions"><button class="btn primary" id="eSave">Save</button><button class="btn ghost sm" id="eUp">Move earlier</button><button class="btn ghost sm" id="eDn">Move later</button><button class="btn danger sm" id="eDel">Delete</button><button class="btn ghost" id="eX">Close</button></div>');
    $('#eX').onclick = closeDrawer;
    $('#eSave').onclick = function () {
      it.t = $('#eT').value.trim(); it.d = $('#eD').value.trim(); it.m = $('#eM').value.trim(); it.y = $('#eY').value.trim(); it.s = $('#eS').value.trim();
      var nk = $('#eC').value;
      if (nk !== c.key) { c.items.splice(c.items.indexOf(it), 1); catByKey(nk).items.push(it); }
      touch(); closeDrawer(); renderArt($('#view'));
    };
    function move(d) { var a = c.items, i = a.indexOf(it), j = i + d; if (j < 0 || j >= a.length) return; a.splice(i, 1); a.splice(j, 0, it); touch(); closeDrawer(); renderArt($('#view')); }
    $('#eUp').onclick = function () { move(-1); };
    $('#eDn').onclick = function () { move(1); };
    $('#eDel').onclick = function () {
      if (!confirm('Delete this artwork from the site? Uploaded pictures are removed from the site folder (your original is kept in art-from-heart-originals).')) return;
      c.items.splice(c.items.indexOf(it), 1); touch(); closeDrawer(); renderArt($('#view'));
    };
  }

  // ---------- categories ----------
  function renderCats(v) {
    v.innerHTML = '<h2>Categories</h2><p class="sub">Each category becomes a room on the main page. Give it a banner and a colour, add artworks, then switch it on. A category needs at least one artwork to appear.</p>' +
      '<div class="bar"><button class="btn primary" id="newCat">+ New category</button></div><div class="rows">' +
      cats().map(function (c, i) {
        var n = c.items.length;
        var badge = c.visible ? (n ? '<span class="badge live">On main page</span>' : '<span class="badge warn">On, but empty</span>') : '<span class="badge hid">Hidden</span>';
        return '<div class="row" data-i="' + i + '"><div class="bn" style="--c:' + (ACC[c.accent] || ACC.lagoon) + '">' + (c.banner ? '<img src="' + img(c.banner) + '" alt="">' : '') + '<i></i></div>' +
          '<div><h3>' + esc(c.title) + badge + '</h3><small style="color:var(--soft)">' + n + ' artworks · ' + esc(c.tag || 'no tagline') + '</small></div>' +
          '<div class="act"><button class="btn ghost sm" data-a="up">↑</button><button class="btn ghost sm" data-a="dn">↓</button><button class="btn sm" data-a="edit">Edit</button></div></div>';
      }).join('') + '</div>';
    $('#newCat').onclick = newCat;
    [].forEach.call(v.querySelectorAll('.row'), function (r) {
      var i = +r.dataset.i;
      r.querySelector('[data-a=edit]').onclick = function () { editCat(cats()[i]); };
      r.querySelector('[data-a=up]').onclick = function () { moveCat(i, -1); };
      r.querySelector('[data-a=dn]').onclick = function () { moveCat(i, 1); };
    });
  }
  function moveCat(i, d) { var a = cats(), j = i + d; if (j < 0 || j >= a.length) return; var t = a[i]; a[i] = a[j]; a[j] = t; touch(); renderCats($('#view')); }

  function newCat() {
    var c = { key: '', title: '', tag: '', desc: '', type: '', date: '', place: '', form: 'sketch', accent: 'lagoon', banner: '', visible: false, items: [], _new: true };
    editCat(c);
  }

  function editCat(c) {
    var isNew = !!c._new, banner = c.banner, accent = c.accent;
    var oldKey = c.key;
    openDrawer('<h3>' + (isNew ? 'New category' : 'Edit category') + '</h3>' +
      '<label>Title<input id="cT" value="' + esc(c.title) + '" placeholder="e.g. Pastel Studies"></label>' +
      (isNew ? '<label>Web address name<input id="cK" placeholder="auto from title" value=""></label>' : '') +
      '<label>Tagline (one line)<input id="cG" value="' + esc(c.tag) + '"></label>' +
      '<label>Description<textarea id="cD">' + esc(c.desc) + '</textarea></label>' +
      '<div class="two"><label>Medium / type<input id="cY" value="' + esc(c.type) + '"></label><label>Period<input id="cDt" value="' + esc(c.date) + '"></label></div>' +
      '<label>Place<input id="cP" value="' + esc(c.place) + '"></label>' +
      '<div><label>Banner picture</label><div class="pv" id="cBn" style="margin-top:.4rem"></div><div class="actions" style="margin-top:.5rem"><button class="btn sm" id="cBnUp">Upload banner</button><button class="btn ghost sm" id="cBnRm">Remove banner</button></div><input type="file" id="cBnF" accept="image/*,.heic" hidden>' +
      '<small class="note">Wide pictures work best. The banner slowly pans behind the room title. Without one, the room uses an animated drawing style.</small></div>' +
      '<label>Animation style (used when there is no banner)<select id="cF">' + Object.keys(FORMS).map(function (k) { return '<option value="' + k + '"' + (k === c.form ? ' selected' : '') + '>' + FORMS[k] + '</option>'; }).join('') + '</select></label>' +
      '<div><label>Accent colour</label><div class="sw" id="cA" style="margin-top:.4rem">' + Object.keys(ACC).map(function (k) { return '<button type="button" title="' + k + '" data-k="' + k + '" style="--c:' + ACC[k] + '" class="' + (k === accent ? 'on' : '') + '"></button>'; }).join('') + '</div></div>' +
      '<label class="chk"><input type="checkbox" id="cV"' + (c.visible ? ' checked' : '') + '> Show this room on the main page</label>' +
      '<div class="actions"><button class="btn primary" id="cSave">Save</button>' + (isNew ? '' : '<button class="btn danger sm" id="cDel">Delete category</button>') + '<button class="btn ghost" id="cX">Close</button></div><p class="err" id="cErr"></p>');
    function drawBn() { $('#cBn').innerHTML = banner ? '<img src="' + img(banner) + '" alt="">' : '<span style="color:var(--soft);font-size:.8rem">No banner</span>'; }
    drawBn();
    $('#cX').onclick = closeDrawer;
    $('#cBnUp').onclick = function () { $('#cBnF').click(); };
    $('#cBnRm').onclick = function () { banner = ''; drawBn(); };
    $('#cBnF').onchange = function () {
      var f = this.files[0]; if (!f) return;
      $('#cErr').textContent = 'Uploading banner…';
      sendPicture(f, 'banner').then(function (r) { banner = r.f; drawBn(); $('#cErr').textContent = ''; })
        .catch(function (e) { $('#cErr').textContent = e.message; });
    };
    $('#cA').onclick = function (e) {
      var b = e.target.closest('button'); if (!b) return; accent = b.dataset.k;
      [].forEach.call($('#cA').children, function (x) { x.classList.toggle('on', x === b); });
    };
    $('#cSave').onclick = function () {
      var title = $('#cT').value.trim();
      if (!title) { $('#cErr').textContent = 'Give the category a title.'; return; }
      if (isNew) {
        var k = slug($('#cK').value.trim() || title);
        if (!k || RESERVED.indexOf(k) >= 0) k = (k || 'room') + '-art';
        var base = k, n = 2; while (catByKey(k)) k = base + '-' + (n++);
        c.key = k; delete c._new; cats().push(c);
      }
      c.title = title; c.tag = $('#cG').value.trim(); c.desc = $('#cD').value.trim(); c.type = $('#cY').value.trim(); c.date = $('#cDt').value.trim();
      c.place = $('#cP').value.trim(); c.form = $('#cF').value; c.accent = accent; c.banner = banner; c.visible = $('#cV').checked;
      touch(); closeDrawer(); renderCats($('#view'));
    };
    if (!isNew) $('#cDel').onclick = function () {
      var msg = c.items.length ? 'Delete "' + c.title + '" and its ' + c.items.length + ' artworks from the site? Your original files are kept in art-from-heart-originals. This cannot be undone from here.' : 'Delete "' + c.title + '"?';
      if (!confirm(msg)) return;
      cats().splice(cats().indexOf(c), 1); touch(); closeDrawer(); renderCats($('#view'));
    };
  }

  // ---------- publish ----------
  function renderPub(v) {
    if (state.online) {
      v.innerHTML = '<h2>Publish</h2><p class="sub">Pictures are stored as soon as you upload them. Your edits (names, descriptions, categories, order) go live when you press Publish. The public site refreshes about a minute later.</p>' +
        '<div class="actions"><a class="btn" href="../" target="_blank" rel="noopener">Open the site ↗</a><button class="btn primary" id="pubBtn">Publish to site</button></div><p class="note" style="margin-top:1rem">' + (state.dirty ? 'You have changes waiting.' : 'Nothing waiting. The site is up to date.') + '</p>';
      $('#pubBtn').onclick = function () { flush().then(function () { renderPub(v); }, function () {}); };
      return;
    }
    v.innerHTML = '<h2>Publish</h2><p class="sub">Changes save to this computer instantly and show on the local site. Publishing sends them to GitHub so the public website updates.</p>' +
      '<div class="actions"><a class="btn" href="/" target="_blank" rel="noopener">Preview site ↗</a><button class="btn primary" id="pubBtn">Publish to GitHub</button></div><pre class="log" id="pubLog" hidden></pre>';
    $('#pubBtn').onclick = function () {
      var b = this; b.disabled = true; var log = $('#pubLog'); log.hidden = false; log.textContent = 'Publishing…';
      flush().then(function () { return api('POST', '/api/publish', {}); })
        .then(function (r) { log.textContent = r.log || 'Done.'; status('Published ✓', 'ok'); })
        .catch(function (e) { log.textContent = e.message + (e.body && e.body.log ? '\n\n' + e.body.log : ''); })
        .then(function () { b.disabled = false; });
    };
  }

  // ---------- account ----------
  function renderAcct(v) {
    if (state.online) {
      v.innerHTML = '<h2>Account</h2><p class="sub">You are signed in. Sessions end after 12 hours or when you log out. The online password is changed in Cloudflare, not here. Ask whoever set the site up, or follow worker/SETUP.md.</p>';
      return;
    }
    v.innerHTML = '<h2>Account</h2><p class="sub">Change your password. You will be logged out afterwards. Use at least 10 characters.</p>' +
      '<form class="panel" id="pw" style="max-width:420px;display:grid;gap:1rem"><label>Current password<input type="password" id="pC" autocomplete="current-password" required></label>' +
      '<label>New password<input type="password" id="pN" autocomplete="new-password" minlength="10" required></label>' +
      '<button class="btn primary" type="submit">Change password</button><p class="err" id="pE"></p></form>';
    $('#pw').onsubmit = function (e) {
      e.preventDefault();
      api('POST', '/api/password', { current: $('#pC').value, new: $('#pN').value }).then(function () { showLogin(); $('#lErr').textContent = 'Password changed. Log in again.'; })
        .catch(function (er) { $('#pE').textContent = er.message; });
    };
  }

  boot();
})();
