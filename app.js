fetch('data.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (data) {
(function () {
  'use strict';
  /* accent colours an admin can pick (all sea shades) */
  var PAL = { lagoon: '#1b7f8c', reef: '#2a9d9a', tide: '#4e8fb5', deep: '#0d4a5a', abyss: '#072a36', coral: '#e07a5f', terracotta: '#c9775e', gold: '#b99b63' };
  /* only visible rooms that hold at least one work appear on the page */
  var G = (data.categories || []).filter(function (c) { return c.visible !== false && c.items && c.items.length; });
  G.forEach(function (c, i) { c.no = ('0' + (i + 1)).slice(-2); });
  var $ = function (s, r) { return (r || document).querySelector(s); };
  var rnd = function (a, b) { return a + Math.random() * (b - a); };
  var pick = function (a) { return a[Math.floor(Math.random() * a.length)]; };
  var reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  var IMG = 'img/';

  /* ---------- HERO: letters filled with paintings ---------- */
  var fillPool = [];
  G.forEach(function (c) {
    if (['oil', 'water', 'chalk', 'digital', 'digital2', 'clay'].indexOf(c.key) > -1) {
      c.items.forEach(function (it) { fillPool.push(it.f); });
    }
  });
  var duos = [['#1b7f8c', '#6cc3c0'], ['#0d4a5a', '#a9d3ea'], ['#2a9d9a', '#e9dcc2'], ['#4e8fb5', '#bfe4de'], ['#0d4a5a', '#f1cdbd'], ['#1b7f8c', '#e9b872']];
  var seeds = ['oil-008.jpg', 'water-010.jpg', 'digital-005.jpg'];
  function paint(span) {
    var f = pick(fillPool);
    span.style.setProperty('--bg', 'url(' + IMG + f + ')');
    span.style.setProperty('--bp', Math.round(rnd(10, 90)) + '% ' + Math.round(rnd(10, 90)) + '%');
    span.style.setProperty('--bs', Math.round(rnd(220, 380)) + '%');
    var g = pick(duos); span.style.setProperty('--g1', g[0]); span.style.setProperty('--g2', g[1]);
  }
  function letters(host, word, offset) {
    word.split('').forEach(function (ch, i) {
      var s = document.createElement('span');
      s.className = 'ch';
      s.textContent = ch;
      s.style.setProperty('--i', i + offset);
      paint(s);
      if (offset === 0 && i === 0) s.style.setProperty('--bg', 'url(' + IMG + seeds[0] + ')');
      // hover: drift the painting and, after the next one has fully loaded, swap it. Never swap mid-load (that blanked the letter = flicker)
      var busy = 0;
      s.addEventListener('pointerenter', function () {
        var now = Date.now(); if (now - busy < 900) return; busy = now;
        s.style.setProperty('--bp', Math.round(rnd(10, 90)) + '% ' + Math.round(rnd(10, 90)) + '%');
        var f = pick(fillPool), im = new Image();
        im.onload = function () { s.style.setProperty('--bg', 'url(' + IMG + f + ')'); };
        im.src = IMG + f;
      });
      host.appendChild(s);
    });
  }
  letters($('#lineArt'), 'Art', 0);
  letters($('#lineHeart'), 'Heart', 4);

  /* ---------- HERO: brush trail ---------- */
  (function () {
    var cv = $('#trail'), hero = $('#heroStage');
    if (!cv || reduced || matchMedia('(pointer: coarse)').matches) return;
    var ctx = cv.getContext('2d'), w, h, last = null, active = false, idle = 0;
    var cols = ['#1b7f8c', '#6cc3c0', '#4e8fb5', '#2a9d9a', '#e9b872'];
    var col = cols[0];
    function size() { w = cv.width = hero.clientWidth; h = cv.height = hero.clientHeight; }
    size(); addEventListener('resize', size);
    hero.addEventListener('pointermove', function (e) {
      var r = hero.getBoundingClientRect(), x = e.clientX - r.left, y = e.clientY - r.top;
      if (last) {
        var d = Math.hypot(x - last.x, y - last.y);
        ctx.globalCompositeOperation = 'source-over';
        ctx.strokeStyle = col; ctx.lineCap = 'round';
        ctx.lineWidth = Math.max(4, 26 - d * 0.35);
        ctx.globalAlpha = .55;
        ctx.beginPath(); ctx.moveTo(last.x, last.y); ctx.lineTo(x, y); ctx.stroke();
      }
      last = { x: x, y: y }; active = true; idle = 0;
    });
    hero.addEventListener('pointerdown', function () { col = pick(cols); });
    hero.addEventListener('pointerleave', function () { last = null; });
    (function loop() {
      if (active) {
        ctx.globalCompositeOperation = 'destination-out';
        ctx.globalAlpha = 1; ctx.fillStyle = 'rgba(0,0,0,.025)';
        ctx.fillRect(0, 0, w, h);
        if (++idle > 400) active = false;
      }
      requestAnimationFrame(loop);
    })();
  })();


  /* ---------- SCROLL STAGES: zoom through the heart, then walk the hall ---------- */
  function clamp01(x) { return Math.max(0, Math.min(1, x)); }
  function sm(x, a0, b0) { var t = clamp01((x - a0) / (b0 - a0)); return t * t * (3 - 2 * t); }
  function prog(wrap) { var r = wrap.getBoundingClientRect(), h = wrap.offsetHeight - innerHeight; return h > 0 ? clamp01(-r.top / h) : 0; }

  var hallScene = $('#scene'), hallWrap = $('#hall');
  (function buildHall() {
    var lw = $('#lw'), rw = $('#rw');
    G.forEach(function (c, i) {
      var it = c.items[0], left = i % 2 === 0, dist = 760 + i * 640;
      var a = document.createElement('a');
      a.className = 'hf'; a.href = '#' + c.key;
      a.style.cssText = '--fh:calc(var(--hh)*.92);--ar:' + it.w + '/' + it.h + ';' + (left ? 'left:' : 'right:') + dist + 'px';
      a.innerHTML = '<span class="fr"><span class="mt"><img src="' + IMG + it.f + '" alt="' + c.title + '" loading="lazy" decoding="async"></span></span><b>' + c.title + '</b><i>Room ' + c.no + '</i>';
      a.dataset.d = dist;
      (left ? lw : rw).appendChild(a);
    });

    // The browser's own 3D hit-testing misses the left wall, so work out which frame is under the pointer ourselves.
    var space = $('.space'), sceneEl = $('#scene');
    function frameAt(x, y) {
      var m = /translate3d\([^,]+,[^,]+,\s*(-?[\d.]+)px/.exec(sceneEl.style.transform || ''), T = m ? parseFloat(m[1]) : 0, best = null, bw = 0;
      document.querySelectorAll('#scene .hf').forEach(function (f) {
        if (T - parseFloat(f.dataset.d) > 650) return;          // already behind the viewer
        var r = f.getBoundingClientRect();
        if (r.width < 4 || x < r.left || x > r.right || y < r.top || y > r.bottom) return;
        if (r.width > bw) { bw = r.width; best = f; }            // the nearest (largest) one wins
      });
      return best;
    }
    space.addEventListener('click', function (e) {
      if (e.target.closest && e.target.closest('.hf')) return;   // the right wall already works natively
      var f = frameAt(e.clientX, e.clientY);
      if (f) { e.preventDefault(); location.hash = f.getAttribute('href'); }
    });
    space.addEventListener('mousemove', function (e) { space.style.cursor = frameAt(e.clientX, e.clientY) ? 'pointer' : ''; });
  })();

  var heroWrap = $('#top'), heroBg = $('#heroBg'), titleWrap = $('#titleWrap'), veil = $('#veil'), cue = $('#cue'), haze = $('#haze'), hallNote = $('#hallNote');
  var ticking = false;
  function update() {
    ticking = false;
    var p = prog(heroWrap);
    heroBg.style.transform = 'scale(' + Math.exp(p * Math.log(11)).toFixed(3) + ')';
    titleWrap.style.transform = 'scale(' + (1 + p * 2.6).toFixed(3) + ')';
    titleWrap.style.opacity = (1 - sm(p, .05, .4)).toFixed(3);
    cue.style.opacity = (1 - sm(p, 0, .08)).toFixed(3);
    veil.style.opacity = sm(p, .62, .95).toFixed(3);
    var q = prog(hallWrap);
    hallScene.style.transform = 'translate3d(0,0,' + (q * 6700).toFixed(1) + 'px)';
    haze.style.opacity = (1 - sm(q, 0, .06)).toFixed(3);
    hallNote.style.opacity = (1 - sm(q, .08, .16)).toFixed(3);
  }
  if (!reduced) {
    addEventListener('scroll', function () { if (!ticking) { ticking = true; requestAnimationFrame(update); } }, { passive: true });
    addEventListener('resize', update);
    update();
  }

  /* ---------- MESSAGE reveal ---------- */
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (e) { if (e.isIntersecting) { e.target.classList.add('show'); io.unobserve(e.target); } });
  }, { threshold: .6 });
  document.querySelectorAll('#msg p').forEach(function (p) { io.observe(p); });

  /* ---------- FORMS: one animated "form" per medium ---------- */
  function svgPath(d, i, extra) { return '<path pathLength="1" style="--i:' + i + ';' + (extra || '') + '" d="' + d + '"/>'; }
  function wave(n, w, h) {
    var pts = [], i; for (i = 0; i <= n; i++) pts.push([i * w / n, rnd(.1, .9) * h]);
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (i = 1; i < pts.length; i++) {
      var mx = (pts[i - 1][0] + pts[i][0]) / 2;
      d += ' C' + mx + ' ' + pts[i - 1][1] + ' ' + mx + ' ' + pts[i][1] + ' ' + pts[i][0] + ' ' + pts[i][1];
    }
    return d;
  }
  var forms = {
    sketch: function () {
      var s = '<svg viewBox="0 0 1000 200" preserveAspectRatio="none">', i;
      for (i = 0; i < 5; i++) s += svgPath(wave(8, 1000, 200), i);
      for (i = 0; i < 26; i++) { var x = 120 + i * 6, y = 30 + (i % 3) * 3; s += svgPath('M' + x + ' ' + y + ' L' + (x - 36) + ' ' + (y + 130), 5 + i * .25, 'stroke-width:1'); }
      for (i = 0; i < 3; i++) { var cx = rnd(500, 900), cy = rnd(60, 140), r = rnd(30, 60), dd = 'M' + cx + ' ' + cy; for (var a = 0; a < 6.3 * 3; a += .4) dd += ' L' + (cx + Math.cos(a) * r * (1 + a / 20)) + ' ' + (cy + Math.sin(a) * r * (1 + a / 20) * .7); s += svgPath(dd, 3 + i); }
      return s + '</svg>';
    },
    chalk: function () {
      var cols = ['#6cc3c0', '#bfe4de', '#a9d3ea', '#4e8fb5', '#e9dcc2', '#e07a5f'], s = '<svg viewBox="0 0 1000 200" preserveAspectRatio="none">';
      cols.forEach(function (c, i) { s += svgPath(wave(7, 1000, 200), i, 'stroke:' + c); });
      s += svgPath('M60 170 Q500 150 940 175', 5, 'stroke:#2a9d9a;stroke-width:3');
      return s + '</svg>';
    },
    water: function () {
      var cols = ['#6cc3c0', '#a9d3ea', '#2a9d9a', '#bfe4de', '#e9dcc2', '#f1cdbd', '#4e8fb5', '#e9b872', '#1b7f8c'], s = '', i;
      for (i = 0; i < 9; i++) {
        var z = rnd(110, 230);
        s += '<div style="--i:' + i + ';left:' + (i * 11 - 4) + '%;top:' + rnd(-5, 40) + '%;width:' + z + 'px;height:' + z * rnd(.7, 1) + 'px;background:radial-gradient(circle,' + cols[i] + ' 0%,' + cols[i] + '88 45%,transparent 72%)"></div>';
      }
      return s;
    },
    oil: function () {
      var c = [['#0d4a5a', '#4e8fb5'], ['#1b7f8c', '#6cc3c0'], ['#e9dcc2', '#f1cdbd'], ['#e07a5f', '#f1cdbd'], ['#2a9d9a', '#bfe4de'], ['#072a36', '#0d4a5a'], ['#a9d3ea', '#eaf4f2']], s = '';
      c.forEach(function (p, i) { s += '<div style="--i:' + i + ';--c1:' + p[0] + ';--c2:' + p[1] + ';top:' + (i * 14 - 2) + '%;transform-origin:' + (i % 2 ? 'right' : 'left') + '"></div>'; });
      return s;
    },
    digital: function () {
      var s = '', i; for (i = 0; i < 28 * 7; i++) s += '<i style="--d:' + Math.round(rnd(0, 3000)) + ';background:hsl(' + Math.round(rnd(165, 215)) + ',90%,' + Math.round(rnd(50, 78)) + '%)"></i>';
      return s;
    },
    digital2: function () {
      var g = ['#a9d3ea', '#6cc3c0', '#f1cdbd'], s = '';
      g.forEach(function (c, i) { s += '<div style="width:34vw;height:34vw;left:' + (i * 26) + '%;top:-10vw;background:' + c + ';animation-delay:' + (i * -3) + 's;opacity:.7"></div>'; });
      return s;
    },
    paper: function () {
      var c = ['#2a9d9a', '#6cc3c0', '#e9dcc2', '#f1cdbd', '#1b7f8c', '#e07a5f'], s = '';
      c.forEach(function (x, i) { s += '<div style="--i:' + i + ';left:' + (i * 16 - 2) + '%;background:' + x + ';filter:drop-shadow(0 8px 6px #0004);top:' + (i % 2 ? 22 : 8) + '%"></div>'; });
      return s;
    },
    clay: function () {
      var c = ['#e9dcc2', '#e07a5f', '#6cc3c0', '#1b7f8c', '#f1cdbd', '#a9d3ea'], s = '';
      c.forEach(function (x, i) { var z = rnd(70, 130); s += '<div style="--i:' + i + ';--c:' + x + ';--w:' + z + 'px;left:' + (i * 16 + 2) + '%;top:' + rnd(8, 40) + '%"></div>'; });
      return s;
    },
    photo: function () {
      var s = '<svg viewBox="0 0 1000 200" preserveAspectRatio="xMidYMid slice"><circle cx="500" cy="100" r="96" fill="#000" stroke="#555" stroke-width="3"/>', i;
      for (i = 0; i < 6; i++) s += '<g transform="rotate(' + i * 60 + ' 500 100)"><polygon class="blade" points="500,100 630,-30 640,60" fill="hsl(195,50%,' + (20 + i * 3) + '%)" stroke="#888" stroke-width="1.5"/></g>';
      return s + '<circle cx="500" cy="100" r="96" fill="none" stroke="#888" stroke-width="5"/></svg>';
    },
    slides: function () {
      var s = '', i; for (i = 0; i < 5; i++) s += '<div style="--i:' + i + ';--x:0px;left:' + (3 + i * 19) + '%;top:' + (i % 2 ? 22 : 8) + '%;transform:translateX(120vw) rotate(' + (i % 2 ? 2 : -2) + 'deg)"></div>';
      return s;
    }
  };

  /* ---------- ROOMS ---------- */
  var main = $('#gallery'), dots = $('#dots');
  G.forEach(function (c) {
    var sec = document.createElement('section');
    sec.className = 'cat'; sec.id = c.key; sec.dataset.key = c.key;
    if (PAL[c.accent]) sec.style.setProperty('--acc', PAL[c.accent]);
    var fk = c.banner ? 'banner' : (forms[c.form] ? c.form : 'sketch');
    sec.innerHTML =
      '<div class="cat-head"><span class="no">' + c.no + '</span>' +
      '<div><h2><a href="#/c/' + c.key + '">' + c.title + '</a></h2><p class="tag">' + c.tag + '</p></div>' +
      '<a class="enter" href="#/c/' + c.key + '">Enter the room · ' + c.items.length + ' works</a></div>' +
      '<div class="form f-' + fk + '" aria-hidden="true">' + (fk === 'banner' ? '<img src="' + IMG + c.banner + '" alt="">' : forms[fk]()) + '</div>' +
      '<p class="hint">Drag or use the arrows · click a work to read about it</p>' +
      '<div class="carousel"><div class="track" tabindex="0" aria-label="' + c.title + ' carousel"></div>' +
      '<div class="arrows"><button class="pv" aria-label="Previous">‹</button><button class="nx" aria-label="Next">›</button></div></div>';
    var track = $('.track', sec);
    c.items.forEach(function (it, i) {
      var fig = document.createElement('figure');
      fig.className = 'frame';
      var label = it.t || (c.title + ' · ' + (i + 1));
      fig.innerHTML = '<button aria-label="Open ' + label.replace(/"/g, '') + '"><span class="mat"><img loading="lazy" decoding="async" width="' + it.w + '" height="' + it.h + '" style="--ar:' + it.w + '/' + it.h + '" src="' + IMG + it.f + '" alt="' + label.replace(/"/g, '&quot;') + '"></span></button><figcaption>' + label + '</figcaption>';
      fig.firstChild.addEventListener('click', function () { openModal(c, i); });
      track.appendChild(fig);
    });
    main.appendChild(sec);
    wireTrack(sec, track);

    var a = document.createElement('a');
    a.href = '#' + c.key; a.innerHTML = '<span>' + c.title + '</span>';
    dots.appendChild(a);
  });

  function wireTrack(sec, track) {
    $('.pv', sec).onclick = function () { track.scrollBy({ left: -track.clientWidth * .8, behavior: 'smooth' }); };
    $('.nx', sec).onclick = function () { track.scrollBy({ left: track.clientWidth * .8, behavior: 'smooth' }); };
    var down = false, sx = 0, sl = 0, moved = false;
    track.addEventListener('pointerdown', function (e) { if (e.pointerType === 'touch') return; down = true; moved = false; sx = e.clientX; sl = track.scrollLeft; });
    addEventListener('pointermove', function (e) {
      if (!down) return;
      var dx = e.clientX - sx;
      if (Math.abs(dx) > 6) { moved = true; track.classList.add('drag'); }
      if (moved) track.scrollLeft = sl - dx;
    });
    addEventListener('pointerup', function () { down = false; track.classList.remove('drag'); });
    track.addEventListener('click', function (e) { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    var raf = 0;
    function scale() {
      raf = 0;
      var r = track.getBoundingClientRect(), mid = r.left + r.width / 2;
      track.querySelectorAll('.frame').forEach(function (f) {
        var b = f.getBoundingClientRect();
        if (b.right < r.left - 200 || b.left > r.right + 200) return;
        var sd = (b.left + b.width / 2 - mid) / (r.width * .75), d = Math.min(Math.abs(sd), 1);
        f.style.setProperty('--s', (1 - d * .05).toFixed(3));
        f.style.setProperty('--ry', (-Math.max(-1, Math.min(1, sd)) * 9).toFixed(1) + 'deg');
      });
    }
    track.addEventListener('scroll', function () { if (!raf) raf = requestAnimationFrame(scale); }, { passive: true });
    scale();
  }

  /* scroll-in: start each room's animation, track current room */
  var cats = [].slice.call(document.querySelectorAll('.cat')), dotLinks = [].slice.call(dots.children);
  var catIO = new IntersectionObserver(function (es) {
    es.forEach(function (e) {
      if (e.isIntersecting) {
        e.target.classList.add('in');
        var i = cats.indexOf(e.target);
        dotLinks.forEach(function (d, j) { d.classList.toggle('cur', i === j); });
      }
    });
  }, { threshold: .35 });
  cats.forEach(function (c) { catIO.observe(c); });
  var galIO = new IntersectionObserver(function (es) { dots.classList.toggle('on', es[0].isIntersecting); }, { threshold: 0 });
  galIO.observe(main);

  /* about: shade card + reveal */
  var sh = $('#shades'), shades = [['Abyss', '#072a36'], ['Deep current', '#0d4a5a'], ['Lagoon', '#1b7f8c'], ['Reef', '#2a9d9a'], ['Open sea', '#4e8fb5'], ['Clear water', '#6cc3c0'], ['Horizon', '#a9d3ea'], ['Shallows', '#bfe4de'], ['Mist', '#eaf4f2'], ['Sand', '#e9dcc2'], ['Shell', '#f1cdbd'], ['Sun on water', '#e9b872'], ['Coral', '#e07a5f']];
  shades.forEach(function (c, i) { var e = document.createElement('i'); e.style.cssText = 'background:' + c[1] + ';--i:' + i; e.title = c[0] + ' ' + c[1]; sh.appendChild(e); });
  var aboutIO = new IntersectionObserver(function (es) { if (es[0].isIntersecting) $('#about').classList.add('in'); }, { threshold: .15 });
  aboutIO.observe($('#about'));

  /* ---------- ROOM overlay (category detail) ---------- */
  var room = $('#room');
  function byKey(k) { return G.filter(function (c) { return c.key === k; })[0]; }
  function openRoom(k) {
    var c = byKey(k); if (!c) return;
    $('#roomNo').textContent = 'Room ' + c.no + ' · ' + c.items.length + ' works';
    $('#roomTitle').textContent = c.title;
    $('#roomMeta').textContent = [c.type, c.date, c.place].filter(Boolean).join(' · ') || c.tag;
    $('#roomDesc').textContent = c.desc;
    $('#roomCount').textContent = c.title;
    var g = $('#roomGrid'); g.innerHTML = '';
    c.items.forEach(function (it, i) {
      var b = document.createElement('button');
      var label = it.t || (c.title + ' · ' + (i + 1));
      b.innerHTML = '<img loading="lazy" decoding="async" width="' + it.w + '" height="' + it.h + '" style="--ar:' + it.w + '/' + it.h + '" src="' + IMG + it.f + '" alt="' + label.replace(/"/g, '&quot;') + '"><span>' + label + '</span>';
      b.onclick = function () { openModal(c, i); };
      g.appendChild(b);
    });
    room.hidden = false; room.scrollTop = 0; lock();
    room.dataset.key = k;
  }
  function closeRoom() { room.hidden = true; unlock(); }
  $('#roomClose').onclick = function () { var k = room.dataset.key; location.hash = '#' + (k || 'gallery'); };

  /* ---------- MODAL ---------- */
  var modal = $('#modal'), cur = { c: null, i: 0 };
  function openModal(c, i) {
    cur.c = c; cur.i = (i + c.items.length) % c.items.length;
    var it = c.items[cur.i], label = it.t || (c.title + ' · ' + (cur.i + 1));
    var img = $('#mImg'); img.src = IMG + it.f; img.alt = label;
    $('#mCat').textContent = c.title;
    $('#mTitle').textContent = label;
    var rows = [['Medium', it.m || c.type || c.title], ['Year', it.y || c.date], ['Size', it.s], ['Place', c.place]].filter(function (r) { return r[1]; });
    $('#mMeta').innerHTML = rows.map(function (r) { return '<dt>' + r[0] + '</dt><dd>' + r[1] + '</dd>'; }).join('');
    $('#mDesc').textContent = it.d || (c.tag + ' ' + c.desc);
    $('#mCount').textContent = (cur.i + 1) + ' / ' + c.items.length;
    modal.hidden = false; lock();
    [1, -1].forEach(function (d) { var n = c.items[(cur.i + d + c.items.length) % c.items.length]; (new Image()).src = IMG + n.f; });
  }
  function closeModal() { var v = $('#viewer'); if (v) v.hidden = true; modal.hidden = true; if (room.hidden) unlock(); }
  $('#mClose').onclick = closeModal;
  $('#mPrev').onclick = function () { openModal(cur.c, cur.i - 1); };
  $('#mNext').onclick = function () { openModal(cur.c, cur.i + 1); };
  modal.addEventListener('click', function (e) { if (e.target === modal || e.target.classList.contains('mwrap') || e.target.classList.contains('mimg')) closeModal(); });
  // full-screen viewer: click the picture (or the Full screen button) in the details panel
  var viewer = $('#viewer'), vImg = $('#vImg');
  function openViewer() { vImg.src = $('#mImg').src; vImg.alt = $('#mImg').alt; viewer.classList.remove('zoomed'); $('#vScroll').scrollTo(0, 0); viewer.hidden = false; }
  function closeViewer() { viewer.hidden = true; viewer.classList.remove('zoomed'); }
  function stepViewer(d) { (d < 0 ? $('#mPrev') : $('#mNext')).click(); openViewer(); }
  $('#mImg').addEventListener('click', openViewer);
  $('#mExpand').addEventListener('click', openViewer);
  $('#vClose').onclick = closeViewer;
  $('#vPrev').onclick = function () { stepViewer(-1); };
  $('#vNext').onclick = function () { stepViewer(1); };
  vImg.addEventListener('click', function (e) {
    e.stopPropagation(); var z = viewer.classList.toggle('zoomed'), sc = $('#vScroll');
    if (z) { var r = vImg.getBoundingClientRect(); sc.scrollLeft = (sc.scrollWidth - sc.clientWidth) * ((e.clientX - r.left) / Math.max(r.width, 1)); sc.scrollTop = (sc.scrollHeight - sc.clientHeight) * ((e.clientY - r.top) / Math.max(r.height, 1)); }
  });
  $('#vScroll').addEventListener('click', function (e) { if (e.target === this) closeViewer(); });
  addEventListener('keydown', function (e) {
    if (!viewer.hidden) {
      if (e.key === 'Escape') closeViewer(); else if (e.key === 'ArrowLeft') stepViewer(-1); else if (e.key === 'ArrowRight') stepViewer(1);
      e.stopImmediatePropagation(); return;
    }
    if (!modal.hidden) {
      if (e.key === 'Escape') closeModal();
      else if (e.key === 'ArrowLeft') $('#mPrev').click();
      else if (e.key === 'ArrowRight') $('#mNext').click();
    } else if (!room.hidden && e.key === 'Escape') $('#roomClose').click();
  });
  var locked = 0;
  function lock() { document.body.style.overflow = 'hidden'; }
  function unlock() { if (modal.hidden && room.hidden) document.body.style.overflow = ''; }

  /* ---------- hash routing: #/c/<key> opens a room ---------- */
  function route() {
    var m = location.hash.match(/^#\/c\/([\w-]+)/);
    if (m) openRoom(m[1]); else { if (!modal.hidden) { modal.hidden = true; } closeRoom(); }
  }
  addEventListener('hashchange', route);
  route();
})();
}).catch(function (e) { console.error('Could not load data.json', e); });

/* contact: postcard, instagram grid (runs independently of data.json) */
(function () {
  var $ = function (s) { return document.querySelector(s); };
  var card = $('#postcard'); if (!card) return;
  // address is assembled here so it is not sitting in the page as plain text
  var P = ['bogamurli', 'gmail.com'], ADDR = P.join('@');
  var name = $('#pcName'), msg = $('#pcMsg'), note = $('#pcNote');
  name.addEventListener('input', function () { $('#pcSign').textContent = name.value.trim() || 'you'; });
  function compose() {
    var t = (card.querySelector('input[name=topic]:checked') || {}).value || 'Hello';
    var who = name.value.trim();
    var body = 'Dear Murli,\n\n' + (msg.value.trim() || '(write your message here)') + '\n\nWarmly,\n' + (who || '');
    return { subject: 'Art from Heart: ' + t, body: body };
  }
  function ready() {
    if (!msg.value.trim()) { note.textContent = 'Write a few words first, then post it.'; msg.focus(); return false; }
    return true;
  }
  var API = (window.AFH_API || '').replace(/\/$/, ''), sending = false;
  function viaMail(m) {
    card.classList.add('sent'); note.textContent = 'On its way. Your mail app should open now.';
    setTimeout(function () {
      location.href = 'mailto:' + ADDR + '?subject=' + encodeURIComponent(m.subject) + '&body=' + encodeURIComponent(m.body);
      setTimeout(function () { card.classList.remove('sent'); note.textContent = 'If nothing opened, copy the address and email directly.'; }, 1400);
    }, 700);
  }
  card.addEventListener('submit', function (e) {
    e.preventDefault(); if (!ready() || sending) return;
    var m = compose();
    if (!API) return viaMail(m);   // no online service configured: open the visitor's mail app instead
    var mail = $('#pcMail').value.trim();
    if (!/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]{2,}$/.test(mail)) { note.textContent = 'Add your email so Murli can write back.'; $('#pcMail').focus(); return; }
    sending = true; $('#pcSend').disabled = true; note.textContent = 'Posting…';
    fetch(API + '/api/contact', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
      name: name.value.trim(), email: mail, topic: (card.querySelector('input[name=topic]:checked') || {}).value, message: msg.value.trim(), hp: $('#pcHp').value }) })
      .then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Could not send.'); }); })
      .then(function () { card.classList.add('sent'); note.textContent = 'Delivered. Murli will write back to you.'; })
      .catch(function (err) { note.textContent = (err.message || 'Could not send.') + ' You can copy the address and email directly.'; })
      .then(function () { sending = false; $('#pcSend').disabled = false; });
  });
  $('#pcCopy').addEventListener('click', function () {
    (navigator.clipboard ? navigator.clipboard.writeText(ADDR) : Promise.reject()).then(function () { note.textContent = 'Address copied.'; }, function () { note.textContent = 'Select the address above and copy it.'; });
  });
  // instagram grid: nine of the artist's works
  fetch('data.json', { cache: 'no-cache' }).then(function (r) { return r.json(); }).then(function (d) {
    var pool = [];
    d.categories.forEach(function (c) { if (c.visible && c.items.length && c.key !== 'photo' && c.key !== 'slides') { var step = Math.max(1, Math.floor(c.items.length / 2)); for (var i = 0; i < c.items.length && pool.length < 400; i += step) pool.push(c.items[i].f); } });
    for (var i = pool.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)), t = pool[i]; pool[i] = pool[j]; pool[j] = t; }
    $('#igGrid').innerHTML = pool.slice(0, 9).map(function (f) { return '<i style="background-image:url(img/' + encodeURI(f) + ')"></i>'; }).join('');
  }).catch(function () {});
})();
