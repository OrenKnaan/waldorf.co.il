/* dynamic.js — שכבת הדינמיקה של המוקאפ.
   WStore: קריאה/כתיבה של אוספי תוכן — מגיע מ-store.js מול D1 (content API),
   כך שעריכה בממשק הניהול משתקפת בעמודים הציבוריים לכל המבקרים, לא רק באותו דפדפן.
   WDyn: רינדור הרכיבים הציבוריים. */
(function () {
  'use strict';
  /* WStore now lives in store.js and is backed by the D1 content API.
     It used to be defined here over data.js + localStorage; that is exactly the
     hardcoded layer this change removes. Renderers below read it through the
     same synchronous get(), but only after WStore.ready has resolved — see the
     deferral wrapper at the bottom of this file. */
  var WStore = window.WStore;

  /* ---------- עוזרי DOM (ללא innerHTML לתוכן משתמש — מניעת XSS) ---------- */
  function el(tag, attrs, children) {
    var n = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      if (k === 'text') n.textContent = attrs[k];
      else if (k === 'html') n.innerHTML = attrs[k]; /* לשימוש פנימי בלבד, אף פעם לא עם קלט משתמש */
      else if (k.indexOf('on') === 0) n.addEventListener(k.slice(2), attrs[k]);
      else n.setAttribute(k, attrs[k]);
    });
    (children || []).forEach(function (c) { if (c) n.appendChild(c); });
    return n;
  }
  function fmtDate(iso) {
    if (!iso) return '';
    var p = String(iso).split('-');
    return p.length === 3 ? (+p[2]) + '.' + (+p[1]) + '.' + p[0] : iso;
  }
  function dayOfMonth(iso) { var p = String(iso).split('-'); return p.length === 3 ? +p[2] : '?'; }
  var HEB_MONTHS = ['ינו׳', 'פבר׳', 'מרץ', 'אפר׳', 'מאי', 'יוני', 'יולי', 'אוג׳', 'ספט׳', 'אוק׳', 'נוב׳', 'דצמ׳'];
  function monthName(iso) { var p = String(iso).split('-'); return p.length === 3 ? HEB_MONTHS[+p[1] - 1] || '' : ''; }
  function todayISO() {
    var d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
  }

  /* ---------- עיצוב הרכיבים (משתמש במשתני ה-CSS הקיימים של העמודים) ---------- */
  var CSS = [
    '.dyn-toolbar{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 16px}',
    '.dyn-toolbar input[type=search],.dyn-toolbar select{font-family:var(--font-body);font-size:.88rem;color:var(--text);background:var(--white);border:1.5px solid var(--beige);border-radius:var(--radius-organic,999px);padding:8px 16px;min-width:0}',
    '.dyn-toolbar input[type=search]{flex:1;min-width:170px}',
    '.dyn-toolbar input[type=search]:focus,.dyn-toolbar select:focus{outline:none;border-color:var(--tan)}',
    '.dyn-empty{background:var(--beige);border-radius:var(--radius-lg);padding:22px;text-align:center;color:var(--text-muted);font-size:.92rem}',
    /* While the content store loads (see loading()). It fades in after a beat, so
       a fast load shows nothing rather than a flash. Without motion, by the
       visitor's system setting or the site's own "stop animations" switch, it
       is a still ring beside the word. */
    '.dyn-loading{display:flex;align-items:center;justify-content:center;gap:10px;padding:22px;color:var(--text-muted);font-size:.92rem;animation:dyn-appear .2s .15s both}',
    '.dyn-spinner{flex:none;width:20px;height:20px;border-radius:50%;border:3px solid var(--beige);border-top-color:var(--brown);animation:dyn-spin .8s linear infinite}',
    '@keyframes dyn-spin{to{transform:rotate(360deg)}}',
    '@keyframes dyn-appear{from{opacity:0}to{opacity:1}}',
    '@media (prefers-reduced-motion:reduce){.dyn-loading{animation:none}.dyn-spinner{animation:none;border-top-color:var(--tan)}}',
    'html.a11y-stopanim .dyn-spinner{border-top-color:var(--tan)}',
    '.dyn-item{background:var(--white);border:1.5px solid var(--beige);border-radius:var(--radius-lg);padding:14px 18px;margin:0 0 12px;box-shadow:var(--shadow)}',
    '.dyn-item h3{margin:0 0 4px;font-family:var(--font-head);font-size:1.05rem;color:var(--brown-dark)}',
    '.dyn-item p{margin:4px 0;font-size:.9rem}',
    '.dyn-meta{display:flex;flex-wrap:wrap;gap:6px;margin:10px 0 0;font-size:.76rem;justify-content:flex-end}',
    '.dyn-chip{background:var(--beige);color:var(--brown);border-radius:var(--radius-organic-sm,999px);padding:2px 11px;font-weight:500}',
    '.dyn-chip.cat{background:color-mix(in oklab,var(--wash-gold) 34%,var(--white));color:var(--brown-dark)}',
    '.dyn-chip.pend{background:#F3DDA7;color:var(--brown-dark);font-weight:600}',
    '.dyn-chip.demo{background:color-mix(in oklab,var(--wash-sky) 26%,var(--white));color:var(--brown-dark)}',
    '.dyn-contact{font-size:.82rem;color:var(--text-muted)}',
    '.dyn-event{display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap}',
    /* רקע בהיר — הגוון החום שמור לכפתורים */
    '.dyn-event .date-badge{flex:0 0 74px;text-align:center;background:color-mix(in oklab,var(--wash-gold) 26%,var(--white));color:var(--brown-dark);border:1px solid color-mix(in oklab,var(--tan) 50%,transparent);border-radius:var(--radius-organic-sm);padding:10px 6px}',
    '.dyn-event .date-badge b{display:block;font-family:var(--font-head);font-size:1.7rem;font-weight:700;line-height:1.05;color:var(--brown)}',
    '.dyn-event .date-badge span{font-size:.76rem;color:var(--text-muted)}',
    '.dyn-event.past{opacity:.62}',
    '.dyn-event .body{flex:1;min-width:220px}',
    '.dyn-btn{display:inline-block;font-family:var(--font-body);font-size:.85rem;font-weight:600;color:#fff;background:var(--brown);border:none;border-radius:var(--radius-organic,999px);padding:8px 20px;cursor:pointer;text-decoration:none}',
    // These buttons are <a> elements, and the page stylesheet carries a bare
    // a:hover{color:var(--brown-dark)} that outranks .dyn-btn's own colour on
    // specificity (0,1,1 against 0,1,0). Without restating the colour here,
    // hovering "להרשמה (טופס גוגל)" painted --brown-dark text onto a
    // --brown-dark background: 1:1, the label vanished entirely. Restate it on
    // every hover rule below rather than relying on what a:hover happens to be;
    // .btn-primary in the page stylesheet already does the same.
    '.dyn-btn:hover{background:var(--brown-dark);color:#fff}',
    '.dyn-btn.ghost{background:transparent;color:var(--brown);border:1.5px solid var(--tan)}',
    // The איגרת: an issue's text, and a mailed issue in its own sandboxed frame.
    '.dyn-issue-text{white-space:pre-line;line-height:1.75}',
    '.dyn-issue-frame{display:block;width:100%;min-height:320px;border:0;border-radius:var(--radius-lg);background:#fff}',
    '.dyn-issue-actions{display:flex;flex-wrap:wrap;gap:10px;margin:0 0 18px}',
    '.dyn-issue-img{display:block;max-width:100%;height:auto;border-radius:var(--radius-lg);margin:0 0 18px}',
    '.dyn-btn.ghost:hover{background:var(--beige);color:var(--brown-dark)}',
    'details.dyn-form{background:var(--beige);border-radius:var(--radius-lg);padding:0;margin:0 0 18px;overflow:hidden}',
    'details.dyn-form>summary{cursor:pointer;list-style:none;padding:13px 20px;font-weight:600;color:var(--brown-dark);display:flex;align-items:center;gap:8px}',
    'details.dyn-form>summary::before{content:"+";font-family:var(--font-head);font-size:1.2rem;color:var(--tan-dark)}',
    'details.dyn-form[open]>summary::before{content:"–"}',
    '.dyn-form .fields{padding:4px 20px 18px;display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px}',
    '.dyn-form .fields .wide{grid-column:1/-1}',
    '.dyn-form label{display:flex;flex-direction:column;gap:4px;font-size:.8rem;font-weight:600;color:var(--brown-dark)}',
    '.dyn-form input,.dyn-form select,.dyn-form textarea{font-family:var(--font-body);font-size:.88rem;color:var(--text);background:var(--white);border:1.5px solid transparent;border-radius:var(--radius);padding:9px 12px}',
    '.dyn-form input:focus,.dyn-form select:focus,.dyn-form textarea:focus{outline:none;border-color:var(--tan)}',
    '.dyn-form textarea{min-height:74px;resize:vertical}',
    '.dyn-form .actions{grid-column:1/-1;display:flex;align-items:center;gap:12px;flex-wrap:wrap}',
    '.dyn-form .ok-msg{color:var(--brown-dark);background:#E7EEDF;border-radius:var(--radius-organic,999px);padding:6px 15px;font-size:.84rem;font-weight:600}',
    '.dyn-form .ok-msg.err{background:#F1DED7}',
    '.dyn-form .ok-msg:empty{display:none}',
    '.dyn-form .privacy-note{grid-column:1/-1;margin:0;font-size:.8rem;color:var(--text)}',
    '.dyn-hp{position:absolute;width:1px;height:1px;margin:-1px;padding:0;border:0;overflow:hidden;clip:rect(0 0 0 0);clip-path:inset(50%)}',
    '.dyn-note{font-size:.8rem;color:var(--text-muted);margin:2px 0 14px}',
    '.dyn-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:14px}',
    '.dyn-video{background:var(--white);border:1.5px solid var(--beige);border-radius:var(--radius-lg);overflow:hidden;box-shadow:var(--shadow)}',
    '.dyn-video .thumb{position:relative;aspect-ratio:16/9;display:flex;align-items:center;justify-content:center;background:radial-gradient(80% 95% at 18% 12%,color-mix(in oklab,var(--wash-rose) 40%,transparent),transparent 60%),radial-gradient(85% 95% at 86% 20%,color-mix(in oklab,var(--wash-gold) 42%,transparent),transparent 60%),var(--beige);cursor:pointer;border:none;width:100%;padding:0}',
    '.dyn-video .thumb img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}',
    '.dyn-video .thumb .play{position:relative;width:46px;height:46px;border-radius:50%;background:rgba(61,43,31,.82);display:flex;align-items:center;justify-content:center}',
    '.dyn-video .thumb .play::before{content:"";border-style:solid;border-width:9px 14px 9px 0;border-color:transparent #fff transparent transparent;margin-inline-end:-3px}',
    // The player (playVideo): a lightbox over most of the screen on a desktop,
    // the whole screen on a phone or tablet. 16:9 at the largest size that fits.
    '.dyn-player{padding:0;border:0;background:transparent;max-width:none;max-height:none;overflow:visible}',
    '.dyn-player::backdrop{background:rgba(20,12,6,.86)}',
    '.dyn-player .stage{position:relative}',
    '.dyn-player .frame{position:relative;width:min(92vw,calc(86vh * 16 / 9));aspect-ratio:16/9;background:#000;border-radius:12px;overflow:hidden;box-shadow:0 20px 60px rgba(0,0,0,.5)}',
    '.dyn-player iframe{position:absolute;inset:0;width:100%;height:100%;border:0}',
    '.dyn-player .close{position:absolute;inset-block-start:-50px;inset-inline-end:0;width:42px;height:42px;border-radius:50%;border:1.5px solid rgba(255,255,255,.6);background:rgba(0,0,0,.4);color:#fff;font:inherit;font-size:1.6rem;line-height:1;cursor:pointer;display:flex;align-items:center;justify-content:center}',
    '.dyn-player .close:hover,.dyn-player .close:focus-visible{background:rgba(255,255,255,.2)}',
    '.dyn-player .close:focus-visible{outline:2.5px solid #fff;outline-offset:2px}',
    // A phone or tablet: the whole screen, black, the video centred, the close
    // button in the corner over it; the stage itself is what goes full screen.
    // An iPhone stays at the filled dialog: only a <video> may enter true full
    // screen there, which the player's own button still offers.
    '.dyn-player.full{width:100vw;height:100vh;height:100dvh;margin:0;background:#000}',
    '.dyn-player.full[open]{display:flex}',
    '.dyn-player.full .stage,.dyn-player .stage:fullscreen{flex:1;width:100%;height:100%;display:flex;align-items:center;justify-content:center;background:#000}',
    '.dyn-player.full .frame,.dyn-player .stage:fullscreen .frame{width:min(100vw,calc(100dvh * 16 / 9));border-radius:0;box-shadow:none}',
    '.dyn-player.full .close,.dyn-player .stage:fullscreen .close{position:fixed;inset-block-start:max(12px,env(safe-area-inset-top));inset-inline-end:max(12px,env(safe-area-inset-right));z-index:1}',
    '.dyn-video .info{padding:11px 14px 13px}',
    '.dyn-video .info h3{margin:0 0 3px;font-family:var(--font-head);font-size:.98rem;color:var(--brown-dark)}',
    '.dyn-video .info p{margin:0;font-size:.82rem;color:var(--text-muted)}',
    '.dyn-episode{display:flex;gap:14px;align-items:flex-start}',
    // 152px is Spotify's own compact episode-player height; below that their iframe
    // scrolls its own content instead of shrinking.
    '.dyn-spotify{width:100%;height:152px;border:0;border-radius:12px;margin-top:8px;display:block}',
    '.dyn-episode .num{flex:0 0 44px;height:44px;border-radius:50%;background:radial-gradient(130% 150% at 18% 22%,color-mix(in oklab,var(--wash-gold) 42%,transparent),transparent 72%),var(--beige);display:flex;align-items:center;justify-content:center;font-family:var(--font-head);font-weight:700;font-size:1.15rem;color:var(--brown-dark)}',
    '.dyn-map{height:380px;border-radius:var(--radius-lg);overflow:hidden;box-shadow:var(--shadow);margin:0 0 8px;background:var(--beige)}',
    // Leaflet's attribution credits Leaflet and OpenStreetMap as links inside a
    // run of plain text, distinguished from it by colour alone: #0078a8 against
    // #333 is 2.55:1, under the 3:1 that WCAG 1.4.1 asks for when colour is the
    // only cue. Underlining them is the cue, so the ratio stops mattering. The
    // stylesheet comes from unpkg, so the override has to live here.
    '.dyn-map .leaflet-control-attribution a{text-decoration:underline}',
    '.dyn-lib-item{display:block;padding:10px 14px;border-inline-start:3px solid var(--tan);background:var(--white);border-radius:var(--radius);margin:0 0 9px;box-shadow:var(--shadow)}',
    '.dyn-lib-item b{color:var(--brown-dark)}',
    '.dyn-lib-item small{display:block;color:var(--text-muted);font-size:.82rem;margin-top:2px}',
    '@media (max-width:560px){.dyn-event .date-badge{flex-basis:60px}}'
  ].join('\n');
  function injectCSS() {
    if (document.getElementById('dyn-css')) return;
    var s = document.createElement('style');
    s.id = 'dyn-css';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  function chip(text, cls) { return el('span', { class: 'dyn-chip' + (cls ? ' ' + cls : ''), text: text }); }
  function demoChip(item) { return item.demo ? chip('רשומת הדגמה', 'demo') : null; }
  function pendChip(item) { return item.status === 'pending' ? chip('ממתין לאישור מנהל', 'pend') : null; }
  function emptyBox(text) { return el('div', { class: 'dyn-empty', text: text }); }

  /* פריטים לתצוגה ציבורית: מאושרים + "שלי" הממתינים (הדגמת מודרציה) */
  function publicItems(col) {
    return WStore.get(col).filter(function (it) {
      return it.status === undefined || it.status === 'approved' ||
        (it.status === 'pending' && WStore.isMine(it.id));
    });
  }

  /* ---------- אירועים והודעות ---------- */
  function eventCard(ev, past) {
    var body = el('div', { class: 'body' }, [
      el('h3', { text: ev.title }),
      ev.description ? el('p', { text: ev.description }) : null,
      (!past && ev.registerUrl) ? el('a', { class: 'dyn-btn', href: ev.registerUrl, target: '_blank', rel: 'noopener', text: 'להרשמה (טופס גוגל)' }) : null,
      el('div', { class: 'dyn-meta' }, [
        ev.location ? chip(ev.location) : null,
        ev.time ? chip(ev.time) : null,
        demoChip(ev)
      ])
    ]);
    return el('div', { class: 'dyn-item dyn-event' + (past ? ' past' : '') }, [
      el('div', { class: 'date-badge' }, [
        el('b', { text: dayOfMonth(ev.date) }),
        el('span', { text: monthName(ev.date) + ' ' + String(ev.date).slice(0, 4) })
      ]),
      body
    ]);
  }

  function renderEvents(upcomingMount, pastMount) {
    var today = todayISO();
    var evs = WStore.get('events').filter(function (e) { return e.status === 'published'; });
    var up = evs.filter(function (e) { return e.date >= today; }).sort(function (a, b) { return a.date < b.date ? -1 : 1; });
    var past = evs.filter(function (e) { return e.date < today; }).sort(function (a, b) { return a.date > b.date ? -1 : 1; });
    upcomingMount.textContent = '';
    pastMount.textContent = '';
    if (up.length) up.forEach(function (e) { upcomingMount.appendChild(eventCard(e, false)); });
    else upcomingMount.appendChild(emptyBox('אין כרגע אירועים קרובים.'));
    if (past.length) past.forEach(function (e) { pastMount.appendChild(eventCard(e, true)); });
    else pastMount.appendChild(emptyBox('ארכיון האירועים ריק.'));
  }

  function renderNews(mount) {
    var items = WStore.get('news').slice().sort(function (a, b) { return a.date > b.date ? -1 : 1; });
    mount.textContent = '';
    if (!items.length) { mount.appendChild(emptyBox('אין הודעות כרגע.')); return; }
    items.forEach(function (n) {
      mount.appendChild(el('div', { class: 'dyn-item' }, [
        el('h3', { text: n.title }),
        n.summary ? el('p', { text: n.summary }) : null,
        n.link ? el('a', { class: 'dyn-btn ghost', href: n.link, text: 'לקריאה' }) : null,
        el('div', { class: 'dyn-meta' }, [chip(fmtDate(n.date)), chip(n.section, 'cat'), demoChip(n)])
      ]));
    });
  }

  /* ---------- איגרת תקופתית ---------- */
  var ISSUE_PAGE = './newsletter-issue.html?id=';
  function renderNewsletters(mount) {
    var items = WStore.get('newsletters').slice().sort(function (a, b) { return (a.date || '') > (b.date || '') ? -1 : 1; });
    mount.textContent = '';
    if (!items.length) { mount.appendChild(emptyBox('עדיין לא פורסמו איגרות.')); return; }
    items.forEach(function (n) {
      mount.appendChild(el('div', { class: 'dyn-item' }, [
        el('h3', {}, [el('a', { href: ISSUE_PAGE + encodeURIComponent(n.id), text: n.title })]),
        n.summary ? el('p', { text: n.summary }) : null,
        el('a', { class: 'dyn-btn ghost', href: ISSUE_PAGE + encodeURIComponent(n.id), text: 'לקריאת האיגרת' }),
        el('div', { class: 'dyn-meta' }, [n.date ? chip(fmtDate(n.date)) : null, demoChip(n)])
      ]));
    });
  }

  /* A mailed issue's HTML is shown in a frame that may run no script (sandbox
     without allow-scripts), on top of the Worker's own cleaning, so whatever a
     mail carries cannot act on the site; and its own styles, written for a mail
     reader, stay inside it. allow-same-origin only lets this page measure the
     frame's height; links open in a new tab. The observers that keep the height
     in step are kept here, or the browser may collect them. */
  var frameSizers = [];
  function issueFrame(html) {
    var f = el('iframe', { class: 'dyn-issue-frame', title: 'תוכן האיגרת', sandbox: 'allow-same-origin allow-popups allow-popups-to-escape-sandbox' });
    f.srcdoc = '<!doctype html><html><head><meta charset="utf-8"><base target="_blank">' +
      // A mail is laid out for a 600px reading pane; nothing in it may be wider than the frame.
      '<style>body{margin:0;padding:12px;font-family:Arial,sans-serif;overflow-wrap:anywhere}body *{max-width:100%!important;box-sizing:border-box}img{height:auto}</style>' +
      '</head><body>' + html + '</body></html>';
    f.addEventListener('load', function () {
      var doc = f.contentDocument;
      if (!doc) return;
      // Hebrew mail sometimes forgets to say so; an issue without a direction reads right to left.
      if (!doc.documentElement.getAttribute('dir') && !doc.body.getAttribute('dir')) doc.body.setAttribute('dir', 'rtl');
      var fit = function () { f.style.height = (doc.documentElement.scrollHeight + 4) + 'px'; };
      fit();
      if (window.ResizeObserver) { var ro = new ResizeObserver(fit); ro.observe(doc.body); frameSizers.push(ro); }
    });
    return f;
  }

  /* One issue, on newsletter-issue.html?id=<id>: its file (a PDF to open, or an
     image shown), and its text or mailed content. The page's title and last
     breadcrumb take the issue's title. */
  function renderNewsletterIssue(mount) {
    var id = new URLSearchParams(location.search).get('id');
    mount.textContent = '';
    var missing = function () { mount.textContent = ''; mount.appendChild(emptyBox('האיגרת לא נמצאה. ייתכן שהוסרה מהאתר.')); };
    if (!id) return missing();
    return WStore.newsletterPage(id).then(function (n) {
      document.title = n.title + ' · איגרת תקופתית';
      var h1 = document.querySelector('.hero-title'); if (h1) h1.textContent = n.title;
      var last = document.querySelector('.crumb.current'); if (last) last.textContent = n.title;
      if (n.date) mount.appendChild(el('p', { class: 'dyn-meta', style: 'justify-content:flex-start' }, [chip(fmtDate(n.date))]));
      if (n.summary) mount.appendChild(el('p', { text: n.summary }));
      if (n.file) {
        if (/\.(jpe?g|png|webp|gif)(\?|$)/i.test(n.file)) mount.appendChild(el('img', { class: 'dyn-issue-img', src: n.file, alt: n.title }));
        else mount.appendChild(el('div', { class: 'dyn-issue-actions' }, [
          el('a', { class: 'dyn-btn', href: n.file, target: '_blank', rel: 'noopener', text: 'פתיחת האיגרת (PDF)' })
        ]));
      }
      if (n.text) mount.appendChild(el('div', { class: 'dyn-issue-text', text: n.text }));
      if (n.html) mount.appendChild(issueFrame(n.html));
    }, missing);
  }

  /* ---------- לוחות (קהילתי + משרות): סינון, רשימה, טופס הגשה ---------- */
  function boardWidget(mount, cfg) {
    var state = { q: '', cat: '', region: '' };
    var toolbar = el('div', { class: 'dyn-toolbar' }, [
      el('input', { type: 'search', placeholder: cfg.searchPlaceholder || 'חיפוש חופשי…', 'aria-label': 'חיפוש', oninput: function (e) { state.q = e.target.value.trim(); draw(); } }),
      (cfg.categories && cfg.categories.length) ? sel('כל הקטגוריות', cfg.categories, function (v) { state.cat = v; draw(); }) : null,
      (cfg.regions && cfg.regions.length) ? sel('כל האזורים', cfg.regions, function (v) { state.region = v; draw(); }) : null
    ]);
    function sel(allLabel, opts, onCh) {
      var s = el('select', { 'aria-label': allLabel, onchange: function (e) { onCh(e.target.value); } },
        [el('option', { value: '', text: allLabel })].concat(opts.map(function (o) { return el('option', { value: o, text: o }); })));
      return s;
    }
    var list = el('div', { 'aria-live': 'polite' });
    var form = submitForm(cfg, function () { draw(); });
    mount.textContent = '';
    mount.appendChild(toolbar);
    mount.appendChild(form);
    mount.appendChild(list);

    var catField = cfg.categoryField || 'category';
    function matches(it) {
      var hay = [it.title, it.role, it.institution, it.description, it.summary, it.region, it[catField]].join(' ').toLowerCase();
      return (!state.q || hay.indexOf(state.q.toLowerCase()) !== -1) &&
             (!state.cat || it[catField] === state.cat) &&
             (!state.region || it.region === state.region);
    }
    function draw() {
      var items = publicItems(cfg.collection).filter(matches);
      if (cfg.sortByDateDesc) items.sort(function (a, b) { return (a.date || '') < (b.date || '') ? 1 : -1; });
      list.textContent = '';
      if (!items.length) { list.appendChild(emptyBox(cfg.emptyText)); return; }
      items.forEach(function (it) {
        list.appendChild(el('div', { class: 'dyn-item' }, [
          el('h3', { text: it.title || it.role }),
          (it.description || it.summary) ? el('p', { text: it.description || it.summary }) : null,
          it.contact ? el('p', { class: 'dyn-contact', text: 'יצירת קשר: ' + it.contact }) : null,
          it.link ? el('a', { class: 'dyn-btn ghost', href: it.link, text: 'לקריאה' }) : null,
          el('div', { class: 'dyn-meta' }, [
            it.institution ? chip(it.institution) : null,
            it[catField] ? chip(it[catField], 'cat') : null,
            it.region ? chip(it.region) : null,
            it.scope ? chip(it.scope) : null,
            it.date ? chip(fmtDate(it.date)) : null,
            pendChip(it), demoChip(it)
          ])
        ]));
      });
    }
    function submitForm(cfg2, after) {
      // Always in the page and empty until there is news, so a screen reader
      // announces what lands in it.
      var msg = el('span', { class: 'ok-msg', role: 'status' });
      var inputs = {};
      var fields = cfg2.fields.map(function (f) {
        var input = f.type === 'textarea' ? el('textarea', { name: f.name })
          : f.type === 'select' ? el('select', { name: f.name }, f.options.map(function (o) { return el('option', { value: o, text: o }); }))
          : el('input', { type: f.type === 'email' || f.type === 'date' ? f.type : 'text', name: f.name, required: f.required ? '' : null, autocomplete: f.type === 'email' ? 'email' : null });
        // el() writes a null attribute as the string "null", so an optional field
        // came out required. Removed by what the field asks for, not by its value.
        if (!f.required) input.removeAttribute('required');
        if (f.type !== 'email') input.removeAttribute('autocomplete');
        inputs[f.name] = input;
        return el('label', { class: f.wide ? 'wide' : '' }, [document.createTextNode(f.label), input]);
      });
      // Honeypot, the same one the newsletter form carries: out of sight and out
      // of the tab order, so only a form-filling bot fills it in. The Worker
      // answers such a post like a success and stores nothing.
      var hp = el('input', { name: 'website', type: 'text', tabindex: '-1', autocomplete: 'off', id: 'hp-' + cfg2.collection });
      var send = el('button', { class: 'dyn-btn', type: 'submit', text: cfg2.submitLabel });
      var d = el('details', { class: 'dyn-form' }, [
        el('summary', { text: cfg2.formTitle }),
        el('form', {
          class: 'fields',
          onsubmit: function (e) {
            e.preventDefault();
            var form = e.target;
            var item = { date: todayISO(), status: 'pending', website: hp.value };
            cfg2.fields.forEach(function (f) { item[f.name] = inputs[f.name].value.trim(); });
            if (!item[cfg2.fields[0].name]) return;
            send.disabled = true;
            msg.textContent = '';
            // Waits for the server: a post refused (too many from this address,
            // or the network) must not be reported as sent.
            WStore.submit(cfg2.collection, item).then(function (saved) {
              WStore.markMine(saved.id);
              form.reset();
              msg.textContent = cfg2.okText || 'המודעה נשלחה ותוצג לאחר אישור מנהל.';
              msg.className = 'ok-msg';
              after();
            }, function (err) {
              msg.textContent = err && err.status === 429
                ? 'נשלחו יותר מדי פרסומים מהחיבור הזה בשעה האחרונה. נסו שוב מאוחר יותר.'
                : 'השליחה נכשלה. בדקו את החיבור ונסו שוב; מה שכתבתם נשמר בטופס.';
              msg.className = 'ok-msg err';
            }).then(function () { send.disabled = false; });
          }
        }, fields.concat([
          el('p', { class: 'privacy-note' }, [
            document.createTextNode('פרטי הקשר שבמודעה יתפרסמו באתר. כתובת הדוא"ל לעדכון לא תתפרסם, ותשמש רק כדי להודיע לכם על המודעה. פרטים נוספים ב'),
            el('a', { href: './privacy.html', text: 'מדיניות הפרטיות' }),
            document.createTextNode('.')
          ]),
          el('div', { class: 'dyn-hp', 'aria-hidden': 'true' }, [el('label', { for: 'hp-' + cfg2.collection, text: 'אתר' }), hp]),
          el('div', { class: 'actions' }, [send, msg])
        ]))
      ]);
      return d;
    }
    draw();

    // The visitor's own post sits here marked as waiting. Back on this tab, a
    // moderator may have approved it meanwhile (the forum's own people post from
    // here and approve in the admin, in the next tab), so the board asks again
    // rather than go on saying "waiting" until the page is refreshed.
    var asking = false;
    function recheck() {
      if (document.hidden || asking) return;
      var waiting = WStore.get(cfg.collection).some(function (it) { return it.status === 'pending' && WStore.isMine(it.id); });
      if (!waiting) return;
      asking = true;
      WStore.reload().then(draw, function () {}).then(function () { asking = false; });
    }
    window.addEventListener('focus', recheck);
    document.addEventListener('visibilitychange', recheck);
  }

  /* ---------- מוסדות חינוך: רשימת הגנים ורשימת בתי הספר ---------- */
  /* The rows of a list page's table come from the institutions collection, which
     the admin edits. The page carries the same rows in its HTML, for a visitor
     whose script does not run; once the store is in, they are replaced.
       cfg.stages  which stages the page lists, e.g. ['gan']
       cfg.cols    the field shown in each column, in the order of the page's <th>s
     Each row keeps the id the page gave it (inst-<id>), which other pages link
     to, and carries data-region and data-stage for the page's own filter, which
     listens for 'dyn:rows' to read the rows again. */
  function renderInstitutions(tbody, cfg) {
    var labels = [].map.call(tbody.closest('table').querySelectorAll('thead th'), function (th) { return th.textContent.trim(); });
    var items = WStore.get('institutions').filter(function (it) { return cfg.stages.indexOf(it.stage) !== -1; });
    if (!items.length) return;   // nothing came back: keep what the page has
    items.sort(function (a, b) {
      return (a.town || '\uffff').localeCompare(b.town || '\uffff', 'he') || (a.name || '').localeCompare(b.name || '', 'he');
    });
    tbody.textContent = '';
    items.forEach(function (it) {
      var tr = el('tr', { id: 'inst-' + it.id, 'data-region': it.region || '', 'data-stage': it.stage });
      cfg.cols.forEach(function (f, i) {
        var td = el('td', { 'data-label': labels[i] || '' });
        if (f === 'contact') {
          if (it.contact) td.appendChild(document.createTextNode(it.contact));
          if (it.url) {
            if (it.contact) td.appendChild(document.createTextNode(' · '));
            var a = el('a', { href: it.url, target: '_blank', rel: 'noopener', text: it.url.replace(/^https?:\/\/(www\.)?/, '').split('/')[0] });
            a.appendChild(el('span', { class: 'sr-only', text: ' (נפתח בחלון חדש)' }));
            td.appendChild(a);
          }
        } else {
          // An empty address or age range reads as a dash, the way the page wrote it.
          td.textContent = it[f] || (f === 'address' || f === 'ages' ? '\u2014' : '');
        }
        tr.appendChild(td);
      });
      tbody.appendChild(tr);
    });
    tbody.dispatchEvent(new CustomEvent('dyn:rows'));
    // A link to one row (associations.html) scrolled to it in the page's own
    // rows; the order here may differ, so it is found again.
    var target = location.hash && document.getElementById(decodeURIComponent(location.hash.slice(1)));
    if (target && tbody.contains(target)) target.scrollIntoView({ block: 'center' });
  }

  /* ---------- ספרייה, חומרי הוראה, טפסים ---------- */
  function libItem(node) {
    var a = node.url ? el('a', { class: 'dyn-lib-item', href: node.url, target: '_blank', rel: 'noopener' }) : el('div', { class: 'dyn-lib-item' });
    a.appendChild(el('b', { text: node.title }));
    var metaBits = [node.kind || node.group || node.category, node.demo ? 'רשומת הדגמה' : ''].filter(Boolean).join(' · ');
    a.appendChild(el('small', { text: (node.description ? node.description + ' — ' : '') + metaBits }));
    return a;
  }
  function renderSearchableList(mount, col, searchLabel) {
    var q = '';
    var input = el('input', { type: 'search', placeholder: searchLabel, 'aria-label': searchLabel, oninput: function (e) { q = e.target.value.trim().toLowerCase(); draw(); } });
    var list = el('div', { 'aria-live': 'polite' });
    mount.textContent = '';
    mount.appendChild(el('div', { class: 'dyn-toolbar' }, [input]));
    mount.appendChild(list);
    function draw() {
      var items = WStore.get(col).filter(function (it) {
        return !q || [it.title, it.description, it.kind, it.group, it.category].join(' ').toLowerCase().indexOf(q) !== -1;
      });
      list.textContent = '';
      if (!items.length) { list.appendChild(emptyBox('לא נמצאו פריטים.')); return; }
      items.forEach(function (it) { list.appendChild(libItem(it)); });
    }
    draw();
  }
  function renderGroupedTeaching(mount) {
    var items = WStore.get('teaching');
    var groups = {};
    items.forEach(function (it) { (groups[it.group] = groups[it.group] || []).push(it); });
    mount.textContent = '';
    if (!items.length) { mount.appendChild(emptyBox('אין חומרי הוראה כרגע.')); return; }
    Object.keys(groups).forEach(function (g) {
      mount.appendChild(el('h3', { class: 'sub', text: g }));
      groups[g].forEach(function (it) { mount.appendChild(libItem(it)); });
    });
  }

  /* ---------- ספרים אלקטרוניים ----------
     Separate from libItem: a purchase link opens in a new tab (leaving the
     site to buy), a free one does not (it is this site's own page). */
  function ebookItem(node) {
    var external = !!node.purchaseUrl;
    var href = node.purchaseUrl || node.url;
    var a = !href ? el('div', { class: 'dyn-lib-item' })
      : external ? el('a', { class: 'dyn-lib-item', href: href, target: '_blank', rel: 'noopener' })
      : el('a', { class: 'dyn-lib-item', href: href });
    a.appendChild(el('b', { text: node.title }));
    var metaBits = [node.author, node.demo ? 'רשומת הדגמה' : '',
      external ? 'לרכישה באתר חיצוני' : (href ? 'קריאה חופשית באתר' : 'בקרוב')].filter(Boolean).join(' · ');
    a.appendChild(el('small', { text: (node.description ? node.description + '. ' : '') + metaBits }));
    return a;
  }
  function renderEbooks(mount) {
    var items = WStore.get('library').filter(function (r) { return r.kind === 'ספר אלקטרוני'; });
    mount.textContent = '';
    if (!items.length) { mount.appendChild(emptyBox('אין כרגע ספרים אלקטרוניים נוספים.')); return; }
    items.forEach(function (it) { mount.appendChild(ebookItem(it)); });
  }

  /* ---------- מדיה: סרטונים ופודקאסט ---------- */
  // YouTube hands out a video in many shapes, and people paste whichever they
  // copied: the watch page (youtube.com/watch?v=<id>&t=12s, often with more
  // parameters), the share link (youtu.be/<id>?si=...), /shorts/, /embed/,
  // /live/, or the bare id. Each reduces to the same 11-character id, which is
  // all the embed and the thumbnail take. The id alone was once copied out of a
  // watch address with its "&t=1s" still attached, and that video would not
  // play; so anything that does not reduce to an id returns '', the way
  // spotifyEpisodeId does, and the card shows no player.
  function youtubeVideoId(raw) {
    var v = String(raw || '').trim();
    if (!v) return '';
    var m = v.match(/(?:[?&]v=|youtu\.be\/|\/(?:shorts|embed|live|v)\/)([A-Za-z0-9_-]{11})(?![A-Za-z0-9_-])/);
    if (m) return m[1];
    m = v.match(/^([A-Za-z0-9_-]{11})(?:[?&#].*)?$/);
    return m ? m[1] : '';
  }

  /* The video plays over the page, not in its card: in a lightbox over most of
     the screen on a desktop, and on a phone or tablet (a touch screen with no
     hover) in full screen, asked for in the same click, since a browser grants
     full screen only to a click it is still handling. A <dialog> may not itself
     go full screen, so the stage inside it does. Where nothing but a <video> can
     (iPhone), the dialog fills the screen instead. The dialog is modal: the page
     behind is inert, Escape closes it, focus starts on the close button and goes
     back to the card's button. Closing removes the player, which stops it. */
  var player = null, opener = null;
  function playVideo(yid, title, from) {
    // Kept to give focus back to: a tap, unlike a click, leaves nothing focused
    // for the dialog to return to.
    opener = from;
    var touch = window.matchMedia && matchMedia('(hover: none) and (pointer: coarse)').matches;
    if (!player) {
      // autofocus: without it the dialog focuses the first thing it can, the player.
      var shut = el('button', { class: 'close', type: 'button', 'aria-label': 'סגירת הסרטון', text: '×', autofocus: '' });
      player = el('dialog', { class: 'dyn-player' }, [el('div', { class: 'stage' }, [el('div', { class: 'frame' }), shut])]);
      shut.addEventListener('click', function () { player.close(); });
      // A click on the dark area around the video, which is the dialog itself.
      player.addEventListener('click', function (e) { if (e.target === player || e.target.classList.contains('stage')) player.close(); });
      player.addEventListener('close', function () {
        player.querySelector('.frame').textContent = '';
        // After full screen has ended: focus given while it lasts is dropped on leaving it.
        var back = function () { if (opener && opener.isConnected) opener.focus(); };
        if (document.fullscreenElement && player.contains(document.fullscreenElement)) document.exitFullscreen().then(back, back);
        else back();
      });
      // Leaving full screen (the system's back gesture, the player's own button)
      // also ends the video, rather than leaving a lightbox behind it.
      document.addEventListener('fullscreenchange', function () {
        if (!document.fullscreenElement && player.open && player.classList.contains('full')) player.close();
      });
      document.body.appendChild(player);
    }
    player.classList.toggle('full', touch);
    player.setAttribute('aria-label', title);
    player.querySelector('.frame').appendChild(el('iframe', {
      src: 'https://www.youtube-nocookie.com/embed/' + encodeURIComponent(yid) + '?autoplay=1&rel=0',
      title: title, allow: 'autoplay; encrypted-media; picture-in-picture; fullscreen'
    }));
    player.showModal();
    var stage = player.querySelector('.stage');
    if (touch && stage.requestFullscreen) {
      stage.requestFullscreen().then(function () {
        // Sideways, where the phone allows it (Android); ignored elsewhere.
        if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function () {});
      }, function () {});
    }
  }

  function renderVideos(mount) {
    var vids = WStore.get('videos');
    mount.textContent = '';
    if (!vids.length) { mount.appendChild(emptyBox('אין סרטונים כרגע.')); return; }
    var grid = el('div', { class: 'dyn-grid' });
    vids.forEach(function (v) {
      var yid = youtubeVideoId(v.youtubeId);
      var thumb = el('button', { class: 'thumb', type: 'button', 'aria-label': 'ניגון: ' + v.title }, [
        yid ? el('img', { src: 'https://img.youtube.com/vi/' + encodeURIComponent(yid) + '/hqdefault.jpg', alt: '', loading: 'lazy' }) : null,
        el('span', { class: 'play' })
      ]);
      thumb.addEventListener('click', function () { if (yid) playVideo(yid, v.title, thumb); });
      grid.appendChild(el('div', { class: 'dyn-video' }, [
        thumb,
        el('div', { class: 'info' }, [
          el('h3', { text: v.title }),
          el('p', { text: v.description || '' }),
          el('div', { class: 'dyn-meta' }, [demoChip(v)])
        ])
      ]));
    });
    mount.appendChild(grid);
  }

  // Spotify hands out an episode in three shapes and people paste whichever one they
  // copied: the share link (open.spotify.com/episode/<id>?si=..., sometimes with an
  // /intl-he/ segment in front), the desktop app's spotify:episode:<id> URI, or the
  // bare id. All three reduce to the same 22-character base62 id, which is what the
  // embed URL needs. Anything that does not reduce to one returns '' rather than being
  // passed through, so a mistyped value shows as "no episode" instead of as an iframe
  // pointing at nothing.
  function spotifyEpisodeId(raw) {
    var v = String(raw || '').trim();
    if (!v) return '';
    var m = v.match(/(?:episode[\/:])([A-Za-z0-9]{22})/);
    if (m) return m[1];
    return /^[A-Za-z0-9]{22}$/.test(v) ? v : '';
  }

  function renderPodcast(mount) {
    var eps = WStore.get('podcast').slice().sort(function (a, b) { return (b.num || 0) - (a.num || 0); });
    mount.textContent = '';
    if (!eps.length) { mount.appendChild(emptyBox('אין פרקים כרגע.')); return; }
    eps.forEach(function (p) {
      var body = el('div', { class: 'body', style: 'flex:1;min-width:200px' }, [
        el('h3', { text: 'פרק ' + p.num + ' · ' + p.title }),
        p.description ? el('p', { text: p.description }) : null,
        el('div', { class: 'dyn-meta' }, [chip(fmtDate(p.date)), p.duration ? chip(p.duration) : null, demoChip(p)])
      ]);
      // Episodes are attached as Spotify ids now (migration 0010). `url`, the direct
      // audio file the old <audio> player used, is still read as a fallback so an
      // episode saved before the change keeps playing.
      var sid = spotifyEpisodeId(p.spotifyId);
      if (sid) {
        body.appendChild(el('iframe', {
          class: 'dyn-spotify', src: 'https://open.spotify.com/embed/episode/' + encodeURIComponent(sid),
          title: 'נגן Spotify — פרק ' + p.num + ': ' + p.title,
          loading: 'lazy', allow: 'clipboard-write; encrypted-media; fullscreen; picture-in-picture'
        }));
      } else if (p.url) {
        var audio = el('audio', { controls: '', preload: 'none', style: 'width:100%;margin-top:6px' });
        audio.appendChild(el('source', { src: p.url }));
        body.appendChild(audio);
      }   // an episode without a link yet shows no player and no note
      mount.appendChild(el('div', { class: 'dyn-item dyn-episode' }, [
        el('div', { class: 'num', text: String(p.num) }), body
      ]));
    });
  }

  /* ---------- מפה אינטראקטיבית (Leaflet + OSM, נטען עצלה) ---------- */
  function renderMap(mount) {
    var box = el('div', { class: 'dyn-map', role: 'application', 'aria-label': 'מפת גני ולדורף' });
    mount.textContent = '';
    mount.appendChild(box);
    mount.appendChild(el('p', { class: 'dyn-note', text: 'המיקומים מקורבים, ברמת יישוב.' }));
    var link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.css';
    document.head.appendChild(link);
    var s = document.createElement('script');
    s.src = 'https://unpkg.com/leaflet@1.9.4/dist/leaflet.js';
    s.onload = function () {
      // Leaflet works out the pin images' folder from its stylesheet, which is
      // loaded alongside and is sometimes not there yet: it then asks for
      // .../distmarker-icon.png and the pins come out broken. Name the folder.
      L.Icon.Default.imagePath = 'https://unpkg.com/leaflet@1.9.4/dist/images/';
      var map = L.map(box, { scrollWheelZoom: false }).setView([31.9, 34.95], 8);
      L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
        maxZoom: 17, attribution: '&copy; OpenStreetMap'
      }).addTo(map);
      WStore.get('mapPoints').forEach(function (p) {
        if (typeof p.lat !== 'number' || typeof p.lng !== 'number') return;
        var pop = el('div', {}, [
          el('b', { text: p.name }),
          el('div', { text: p.town + (p.count > 1 ? ' · ' + p.count + ' גנים' : '') }),
          p.url ? el('a', { href: p.url, text: 'לרשימה המלאה' }) : null
        ]);
        L.marker([p.lat, p.lng]).addTo(map).bindPopup(pop);
      });
    };
    s.onerror = function () {
      box.appendChild(el('div', { class: 'dyn-empty', style: 'margin:24px', text: 'לא ניתן לטעון את המפה (אין חיבור לרשת?). הנתונים זמינים ברשימה שמתחת.' }));
    };
    document.head.appendChild(s);
  }

  /* ---------- אודות הפורום: החלת עריכות מהאדמין על הטקסט הקבוע ---------- */
  function applyAbout(map) {
    var about = WStore.get('about');
    if (!about) return;
    Object.keys(map).forEach(function (key) {
      if (!about[key]) return;
      var target = document.querySelector(map[key]);
      if (!target) return;
      target.textContent = '';
      String(about[key]).split(/\n{2,}/).forEach(function (par) {
        var lines = par.split('\n').filter(function (l) { return l.trim(); });
        if (lines.length > 1 && lines.every(function (l) { return /^[-•]\s/.test(l.trim()); })) {
          target.appendChild(el('ul', {}, lines.map(function (l) { return el('li', { text: l.trim().replace(/^[-•]\s*/, '') }); })));
        } else {
          target.appendChild(el('p', { text: par }));
        }
      });
    });
  }

  /* תקצירים לעמוד הבית: כמה פריטים אחרונים/קרובים + כפתור לעמוד המלא */
  function renderHighlights(mount, opts) {
    if (!mount) return;
    mount.textContent = '';
    var items = opts.items();
    if (!items.length) {
      mount.appendChild(emptyBox(opts.emptyText));
    } else {
      items.slice(0, opts.limit || 3).forEach(function (it) { mount.appendChild(opts.card(it)); });
    }
    mount.appendChild(el('div', { class: 'btn-row', style: 'margin-top:14px' }, [
      el('a', { class: 'btn btn-ghost btn-sm', href: opts.href, text: opts.linkText })
    ]));
  }

  function upcomingEvents() {
    var today = todayISO();
    return WStore.get('events')
      .filter(function (e) { return e.status === 'published' && e.date >= today; })
      .sort(function (a, b) { return a.date < b.date ? -1 : 1; });
  }
  function approvedNews() {
    return WStore.get('news')
      .filter(function (n) { return n.status === undefined || n.status === 'approved'; })
      .sort(function (a, b) { return a.date < b.date ? 1 : -1; });
  }

  window.WStore = WStore;
  /* A spinner in an empty mount until the content store has loaded. Every
     renderer empties its mount before drawing, so drawing is what takes it
     away. A mount that already holds something (static text the data replaces)
     keeps it. aria-busy rather than a live region: a page with five lists
     loading would otherwise announce "טוען" five times. */
  function loading(mount) {
    if (!(mount instanceof HTMLElement) || mount.children.length || WStore.isLoaded()) return;
    injectCSS();
    mount.setAttribute('aria-busy', 'true');
    mount.appendChild(el('div', { class: 'dyn-loading' }, [
      el('span', { class: 'dyn-spinner', 'aria-hidden': 'true' }),
      document.createTextNode('טוען…')
    ]));
  }
  function loaded(mount) { if (mount instanceof HTMLElement) mount.removeAttribute('aria-busy'); }

  /* Every renderer mounts into an element and returns nothing, so deferring one
     is invisible to the caller: the 43 pages calling WDyn.renderX(mount, ...)
     inline did not have to change. Each element argument gets a spinner while
     it waits (renderEvents takes two). On failure the mount says so in Hebrew
     rather than staying mysteriously empty. */
  function deferred(fn) {
    return function () {
      var args = arguments, self = this;
      var mount = args[0] instanceof HTMLElement ? args[0] : null;
      var mounts = Array.prototype.filter.call(args, function (a) { return a instanceof HTMLElement; });
      mounts.forEach(loading);
      return WStore.ready.then(function () {
        return fn.apply(self, args);
      }).then(function (r) { mounts.forEach(loaded); return r; }).catch(function (err) {
        mounts.forEach(function (m) { loaded(m); if (m !== mount) m.textContent = ''; });
        if (mount) {
          mount.textContent = '';
          mount.appendChild(el('div', { class: 'dyn-empty',
            text: 'לא ניתן לטעון את התוכן כרגע. רעננו את הדף או נסו שוב בעוד רגע.' }));
        }
        if (window.console) console.error('WStore load failed', err);
      });
    };
  }

  window.WDyn = {
    injectCSS: injectCSS,
    loading: loading,
    loaded: loaded,
    renderEvents: deferred(renderEvents),
    renderNews: deferred(renderNews),
    renderNewsletters: deferred(renderNewsletters),
    renderNewsletterIssue: deferred(renderNewsletterIssue),
    issueFrame: issueFrame,
    boardWidget: deferred(boardWidget),
    // Not deferred(): on a failed load that empties the mount for a message, and
    // here the mount is a table whose own rows are the better fallback.
    renderInstitutions: function (tbody, cfg) {
      return WStore.ready.then(function () { renderInstitutions(tbody, cfg); })
        .catch(function (err) { if (window.console) console.error('institutions: kept the page\'s own rows', err); });
    },
    renderSearchableList: deferred(renderSearchableList),
    renderGroupedTeaching: deferred(renderGroupedTeaching),
    renderEbooks: deferred(renderEbooks),
    renderVideos: deferred(renderVideos),
    renderPodcast: deferred(renderPodcast),
    renderMap: deferred(renderMap),
    applyAbout: deferred(applyAbout),
    renderHighlights: deferred(renderHighlights),
    spotifyEpisodeId: spotifyEpisodeId,
    youtubeVideoId: youtubeVideoId,
    upcomingEvents: upcomingEvents,
    approvedNews: approvedNews,
    eventCard: eventCard,
    chip: chip,
    fmtDate: fmtDate,
    el: el,
    todayISO: todayISO
  };
})();
