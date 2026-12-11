/* newsletter.js: ניוזלטר. The list lives in ActiveTrail, not D1. The Worker holds
 * the token and always answers 200 with a `state`, so the panel can say exactly
 * what is missing rather than "error". Also fills the home view's subscriber KPI. */
(function () {
  'use strict';
  var A = window.WAdmin, el = A.el;

  var MSG = {
    not_configured: 'הטוקן של ActiveTrail עדיין לא הוגדר ב-Worker, ולכן ההרשמה באתר מחזירה ״לא זמין״ ואי אפשר לקרוא את מספר המנויים. ' +
      'מתוך תיקיית content-api מריצים: npx wrangler secret put ACTIVETRAIL_TOKEN',
    bad_token: 'ActiveTrail דחה את הטוקן שהוגדר ב-Worker. יש להפיק טוקן חדש ולהגדיר אותו מחדש.',
    unreachable: 'לא ניתן להגיע ל-ActiveTrail כרגע. נסו שוב בעוד מספר דקות.',
    upstream_error: 'ActiveTrail החזיר שגיאה בקריאת הקבוצה. ודאו שמספר הקבוצה נכון.',
    count_unavailable: 'החיבור ל-ActiveTrail תקין, אך לא נמצא בתשובה שלהם שדה שמכיל את מספר המנויים.'
  };

  function render() {
    var host = A.$('#nlAdmin');
    if (!host) return;
    WStore.newsletterStats().then(function (r) { return r; }, function (e) {
      return { state: e && e.status === 401 ? 'login' : 'unreachable' };
    }).then(function (r) {
      host.textContent = '';
      var ok = r.state === 'ok';
      var kids = [el('div', { class: 'panel-head' }, [el('h2', { text: 'שירות הדיוור' }), A.pill(ok ? 'מחובר' : 'ממתין לחיבור', ok ? 'ok' : 'warn'), el('div', { class: 'grow' })])];
      if (ok) {
        kids.push(el('dl', { class: 'kv' }, [
          el('dt', { text: 'שירות' }), el('dd', { text: 'ActiveTrail' }),
          el('dt', { text: 'קבוצת התפוצה' }), el('dd', { text: r.name || A.NONE }),
          el('dt', { text: 'מספר מנויים' }), el('dd', { text: String(r.count) }),
          el('dt', { text: 'אישור כפול במייל' }), el('dd', { text: r.doubleOptin ? 'פעיל' : 'כבוי' })
        ]));
        kids.push(el('p', { class: 'empty-hint', text: 'טופס ההרשמה בעמוד ״ניוזלטר״ שולח ל-Worker, וזה מעביר את הנרשם ל-ActiveTrail. שליחת הדיוור עצמה, ניהול הרשימה והסרות נעשים במערכת של ActiveTrail.' }));
      } else {
        kids.push(el('p', { class: 'empty-hint', text: r.state === 'login' ? 'יש להתחבר כדי לראות את מצב הדיוור.' : MSG[r.state] || 'מצב הדיוור לא ידוע.' }));
      }
      host.appendChild(el('div', { class: 'panel' }, kids));
      A.setText('#kpiNewsletter', ok ? String(r.count) : A.NONE);
      A.setText('#kpiNewsletterSub', ok ? 'בקבוצה ' + (r.name || 'הראשית') : r.state === 'login' ? 'נדרשת התחברות' : 'הדיוור טרם חובר ל-ActiveTrail');
    });
  }

  A.view({ name: 'nl', render: render, auth: render, show: render });

  /* ---- גיליונות האיגרת: the issues on forum-newsletter.html (newsletters) ----
   * Written here (a file and/or text), or mailed to the newsletter address,
   * where the Worker files each mail as an issue (email() in content-api). A
   * mailed issue from an address outside the approved senders waits here as
   * "ממתין לאישור". "תצוגה" shows what the site will show, mailed HTML included. */
  var el2 = A.el, td = A.td;
  var SOURCE = { email: 'דוא״ל', admin: 'ידני' };
  var FIELDS = [
    { name: 'title', label: 'כותרת' },
    { name: 'date', label: 'תאריך', type: 'date' },
    { name: 'summary', label: 'תקציר (לא חובה)', type: 'textarea', wide: true, hint: 'שורה או שתיים, מוצגות ברשימת האיגרות באתר.' },
    { name: 'file', label: 'קובץ האיגרת (לא חובה)', upload: 'news', hint: 'PDF של האיגרת, או תמונה שלה.' },
    { name: 'text', label: 'תוכן האיגרת (לא חובה)', type: 'textarea', wide: true, hint: 'הטקסט מוצג בעמוד האיגרת כפי שנכתב. שורה ריקה מפרידה בין פסקאות.' }
  ];
  var list = null;
  function preview(it, btn) {
    var tr = btn.closest('tr');
    var next = tr.nextElementSibling;
    if (next && next.classList.contains('nl-preview')) { next.remove(); return; }
    var cell = el2('td', { colspan: '5' }, [el2('p', { class: 'empty-hint', text: 'טוען…' })]);
    tr.after(el2('tr', { class: 'nl-preview' }, [cell]));
    WStore.newsletterPage(it.id).then(function (n) {
      cell.textContent = '';
      if (n.sender) cell.appendChild(el2('p', { class: 'empty-hint', text: 'התקבלה מ־' + n.sender }));
      if (n.file) cell.appendChild(el2('p', {}, [el2('a', { href: n.file, target: '_blank', rel: 'noopener', text: 'הקובץ המצורף' })]));
      if (n.text) cell.appendChild(el2('div', { style: 'white-space:pre-line', text: n.text }));
      if (n.html) {
        var f = WDyn.issueFrame(n.html);
        f.style.cssText = 'width:100%;min-height:320px;border:1px solid var(--line);border-radius:12px;background:#fff';
        cell.appendChild(f);
      }
      if (!n.file && !n.text && !n.html) cell.appendChild(el2('p', { class: 'empty-hint', text: 'לאיגרת הזו אין עדיין קובץ או תוכן; באתר יוצגו רק הכותרת והתקציר.' }));
    }, function () { cell.textContent = 'לא ניתן לטעון את האיגרת.'; });
  }
  function howTo() {
    var p = el2('p', { class: 'empty-hint' });
    A.config().then(function (c) {
      if (!c || !c.newsletterInbox) return;
      p.textContent = 'אפשר גם לשלוח או להעביר איגרת בדוא״ל אל ' + c.newsletterInbox + ', והיא תתווסף לכאן מעצמה: נושא ההודעה הוא הכותרת, ותוכנה, תמונותיה וקובץ PDF מצורף נשמרים. ' +
        (c.newsletterSenders.length ? 'איגרת שנשלחה מ־' + c.newsletterSenders.join(' או מ־') + ' מתפרסמת מיד; מכל כתובת אחרת היא ממתינה כאן לאישור.' : 'כל איגרת כזו ממתינה כאן לאישור.');
    });
    return p;
  }
  A.view({
    name: 'nlIssues',
    render: function () {
      var host = A.$('#nlIssuesAdmin');
      if (!host) return;
      host.textContent = '';
      list = A.listPanel({
        col: 'newsletters', title: 'גיליונות האיגרת', addLabel: 'איגרת חדשה', fields: FIELDS,
        defaults: function () { return { date: A.todayISO() }; },
        cols: ['תאריך', 'כותרת', 'מקור', 'סטטוס', ''],
        empty: 'עדיין אין איגרות. הוסיפו אחת, או שלחו אותה בדוא״ל.',
        // Waiting ones first, then newest.
        sort: function (a, b) {
          var ap = a.status === 'pending' ? 0 : 1, bp = b.status === 'pending' ? 0 : 1;
          return ap - bp || ((a.date || '') < (b.date || '') ? 1 : -1);
        },
        row: function (it) {
          return [td(it.date ? A.fmtDate(it.date) : A.NONE, 'muted tnum'), A.titleCell(it.title, it.demo), td(SOURCE[it.source] || A.NONE, 'muted'), td(A.statusPill(it.status))];
        },
        actions: function (it) {
          var out = [];
          if (it.status === 'pending') out.push(A.actBtn('ok', 'אישור ופרסום באתר', function () {
            WStore.update('newsletters', it.id, { status: 'published' }); A.refreshAll();
          }));
          var b = A.actBtn('preview', 'תצוגה', function () { preview(it, b); });
          out.push(b);
          return out;
        }
      });
      list.panel.insertBefore(howTo(), list.panel.children[1]);
      host.appendChild(list.panel);
    },
    draw: function () { if (list) list.draw(); }
  });
})();
