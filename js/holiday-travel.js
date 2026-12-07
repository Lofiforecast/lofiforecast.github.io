/* December holiday travel cards — typical climate, not a day-by-day forecast. */
(function () {
  var YT = 'https://www.youtube.com/@LofiForecastHK-h7w';
  // Real places Hong Kong travellers often fly to for Christmas / New Year.
  var HOLIDAY = [
    { id: 'tokyo', name: 'Tokyo' },
    { id: 'taipei', name: 'Taipei' },
    { id: 'seoul', name: 'Seoul' },
    { id: 'bangkok', name: 'Bangkok' },
    { id: 'singapore', name: 'Singapore' },
    { id: 'sydney', name: 'Sydney' },
    { id: 'london', name: 'London' },
    { id: 'newyork', name: 'New York' },
    { id: 'dubai', name: 'Dubai' },
    { id: 'paris', name: 'Paris' }
  ];

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function rainLine(mm, note) {
    if (note) return note;
    if (mm == null) return 'Typical December rain varies';
    if (mm >= 150) return 'Often wet — pack a rain layer';
    if (mm >= 80) return 'Often showery — pack a light rain layer';
    if (mm >= 40) return 'Some rain likely across the month';
    if (mm >= 15) return 'Mostly dry with occasional showers';
    return 'Typically dry';
  }

  function cardHtml(city, month) {
    var m = month || {};
    var hi = m.typical_high_c;
    var lo = m.typical_low_c;
    var href = 'plan-trip.html?city=' + encodeURIComponent(city.name) + '&month=12#holiday-travel';
    return (
      '<li>' +
        '<a class="holiday-card" href="' + href + '">' +
          '<p class="hc-name">' + esc(city.name) + '</p>' +
          '<p class="hc-meta">December typical</p>' +
          '<p class="hc-temps">' +
            (hi != null ? esc(hi) + '°' : '–') +
            '<span>' + (lo != null ? esc(lo) + '°' : '') + '</span>' +
          '</p>' +
          '<p class="hc-note">' + esc(rainLine(m.typical_precip_mm, m.rain_note)) + '</p>' +
        '</a>' +
      '</li>'
    );
  }

  function fillGrid(root, climate) {
    var grid = root.querySelector('[data-holiday-grid]');
    if (!grid) return;
    var cities = (climate && climate.cities) || {};
    var html = HOLIDAY.map(function (c) {
      var row = cities[c.id];
      if (!row || !row.months || !row.months['12']) return '';
      return cardHtml({ id: c.id, name: row.name || c.name }, row.months['12']);
    }).filter(Boolean).join('');
    grid.innerHTML = html || '<li style="color:var(--rust)">December climate cards unavailable right now.</li>';
  }

  function wireTeaser(root) {
    // homepage teaser needs no climate fetch
    var yt = root.querySelector('[data-holiday-yt]');
    if (yt) yt.setAttribute('href', YT);
  }

  function boot() {
    document.querySelectorAll('[data-holiday-root]').forEach(function (root) {
      wireTeaser(root);
      if (!root.querySelector('[data-holiday-grid]')) return;
      fetch('climate-normals.json', { cache: 'no-cache' })
        .then(function (r) { if (!r.ok) throw new Error('climate ' + r.status); return r.json(); })
        .then(function (climate) { fillGrid(root, climate); })
        .catch(function () {
          var grid = root.querySelector('[data-holiday-grid]');
          if (grid) grid.innerHTML = '<li style="color:var(--rust)">Could not load December climate.</li>';
        });
    });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
