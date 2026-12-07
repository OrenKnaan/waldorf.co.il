/* inst.js: מוסדות חינוך, and the kindergarten map's points under them.
 *
 * Institutions are a real collection (migration 0011), filled from the site's
 * two lists by migration 0019. They are the lists on the site: kinder-list.html
 * shows the active kindergartens and school-list.html the active schools, both
 * drawn from here (WDyn.renderInstitutions). The chips are labelled in the
 * plural and the stored stage is a code, so the label is mapped, not compared.
 */
(function () {
  'use strict';
  var A = window.WAdmin, td = A.td, el = A.el;

  var STAGES = [{ v: 'gan', t: 'גן' }, { v: 'elementary', t: 'יסודי' }, { v: 'high', t: 'תיכון' }];
  var STAGE_LABEL = { gan: 'גן', elementary: 'יסודי', high: 'תיכון' };
  var REGIONS = ['צפון', 'מרכז', 'ירושלים', 'דרום'];
  // Each field is a column of the list on the site; the site shows nothing else.
  var FIELDS = [
    { name: 'name', label: 'שם המוסד' },
    { name: 'town', label: 'יישוב' },
    { name: 'stage', label: 'שלב', type: 'select', options: STAGES, hint: 'גן מופיע ברשימת הגנים באתר; יסודי ותיכון ברשימת בתי הספר.' },
    { name: 'region', label: 'אזור', type: 'select', options: REGIONS, hint: 'לפיו מסננים את רשימת הגנים באתר.' },
    { name: 'address', label: 'כתובת (לגנים)' },
    { name: 'ages', label: 'גילאים (לגנים, למשל 6-3)' },
    { name: 'contact', label: 'פרטי קשר', hint: 'שם, טלפון, דוא״ל. כמה פרטים מפרידים בנקודה ( · ).', wide: true },
    { name: 'url', label: 'אתר המוסד (כתובת, לא חובה)' },
    { name: 'status', label: 'סטטוס', type: 'select', options: [{ v: 'active', t: 'פעיל (מוצג באתר)' }, { v: 'frozen', t: 'מוקפא (מוסתר מהאתר)' }, { v: 'inactive', t: 'לא פעיל (מוסתר מהאתר)' }] }
  ];
  // The order the site lists them in: by town, then name.
  var byTown = function (a, b) {
    return (a.town || '\uffff').localeCompare(b.town || '\uffff', 'he') || (a.name || '').localeCompare(b.name || '', 'he');
  };
  var MAP_FIELDS = [
    { name: 'name', label: 'שם הנקודה' },
    { name: 'town', label: 'יישוב' },
    { name: 'count', label: 'מספר גנים', type: 'number' },
    { name: 'lat', label: 'קו רוחב (lat)', type: 'number' },
    { name: 'lng', label: 'קו אורך (lng)', type: 'number' }
  ];

  var inst, map, filter = '';
  A.view({
    name: 'inst',
    render: function () {
      var view = A.$('.view[data-view="inst"]');
      var panel = view.querySelector('.panel');
      A.wireChips(panel, function (label) {
        return { 'גנים': 'gan', 'יסודי': 'elementary', 'תיכון': 'high' }[label] || '';
      }, function (v) { filter = v; inst.draw(); });
      inst = A.listPanel({
        col: 'institutions', panel: panel, fields: FIELDS, defaults: { stage: 'gan', region: 'מרכז', status: 'active' },
        cols: ['שם המוסד', 'יישוב', 'שלב', 'סטטוס', ''],
        sort: byTown,
        empty: function () { return filter ? 'אין מוסדות בשלב הזה' : 'עדיין לא נוספו מוסדות'; },
        filter: function (items) { return filter ? items.filter(function (i) { return i.stage === filter; }) : items; },
        row: function (it) {
          return [A.titleCell(it.name, it.demo), td(it.town || A.NONE, 'muted'), td(STAGE_LABEL[it.stage] || it.stage || A.NONE, 'muted'), td(A.statusPill(it.status))];
        }
      });

      map = A.listPanel({
        col: 'mapPoints', title: 'נקודות המפה האינטראקטיבית (גני ילדים)', addLabel: 'נקודה חדשה', fields: MAP_FIELDS,
        defaults: { count: 1 },
        // Every point leads to the kindergarten list; it is not a field to fill in.
        beforeSave: function (out) { out.url = './kinder-list.html'; },
        cols: ['יישוב', 'שם', 'גנים', 'קואורדינטות', ''],
        empty: 'אין נקודות',
        row: function (p) {
          return [
            td(p.town || A.NONE, 'muted'),
            A.titleCell(p.name, false, p),
            td(String(p.count || 1), 'muted tnum'),
            td((p.lat != null ? p.lat : A.NONE) + ', ' + (p.lng != null ? p.lng : A.NONE), 'muted tnum')
          ];
        }
      });
      view.appendChild(el('div', { id: 'mapPointsAdmin' }, [map.panel]));
    },
    draw: function () { if (inst) { inst.draw(); map.draw(); } }
  });
})();
