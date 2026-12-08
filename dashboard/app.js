// Token Radar dashboard (model radar-2). Reads window.RADAR from data.js beside
// dashboard/ and renders the ranked board, live tokens, the model and its sandbox.
// No network: every byte shown is in data.js. No protocol name is special-cased:
// every score follows only from category, chains, TVL, growth and age.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var M = DATA.model;
  var state = { q: '', category: 'all', tab: 'pre-token', sort: 'implied', dir: -1, selected: null, gw: M.growth_weight, cs: M.chain_step };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return String(Math.round(n * 1e4) / 1e4); }
  function sandboxOn() { return Math.abs(state.gw - M.growth_weight) > 1e-9 || Math.abs(state.cs - M.chain_step) > 1e-9; }
  function effModel() {
    return { growth_weight: state.gw, growth_floor: M.growth_floor, growth_cap: M.growth_cap,
      maturity_floor: M.maturity_floor, maturity_range: M.maturity_range, maturity_days: M.maturity_days,
      unknown_age_days: M.unknown_age_days, chain_step: state.cs, chain_max: M.chain_max };
  }

  // The model in one function: the page recomputes a row from the snapshot figures
  // with the exact radar-2 formula, so the page's arithmetic and board.json agree.
  // growthPct = clamp(change_7d ?? 0, -60, 120); growthMult = 1 + growthPct/100 x weight
  // maturity = 0.6 + min(max(age ?? 365, 0), 1095)/1095 x 0.4
  // chainMult = 1 + min(max(chains-1, 0), 5) x chain_step
  // implied = max(1, round(tvl x category_multiple x growthMult x maturity x chainMult))
  function impliedOf(row, m) {
    var g = row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d;
    g = Math.min(m.growth_cap, Math.max(m.growth_floor, g));
    var gm = 1 + (g / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var mm = m.maturity_floor + (Math.min(Math.max(age, 0), m.maturity_days) / m.maturity_days) * m.maturity_range;
    var cm = 1 + Math.min(Math.max((row.chains || []).length - 1, 0), m.chain_max) * m.chain_step;
    return { growthPct: g, growthMult: gm, maturity: mm, chainMult: cm,
      implied: Math.max(1, Math.round(row.tvl_usd * row.category_multiple * gm * mm * cm)) };
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k === 'html') node.innerHTML = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function filtered() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.category !== 'all' && r.category !== state.category) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  // Each row carries its recomputed value under the effective model (the sandbox
  // sliders when moved, else the radar-2 constants, which reproduce board.json).
  function scored(list) {
    var m = effModel();
    return list.map(function (r) { var c = impliedOf(r, m); return { r: r, implied: c.implied, calc: c }; });
  }
  function sortedRows(list) {
    var key = state.sort, dir = state.dir;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.r.name.toLowerCase(); bv = b.r.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.r.tvl_usd; bv = b.r.tvl_usd; }
      else if (key === 'growth') { av = a.r.change_7d === null ? -Infinity : a.r.change_7d; bv = b.r.change_7d === null ? -Infinity : b.r.change_7d; }
      else if (key === 'age') { av = a.r.age_days === null ? Infinity : a.r.age_days; bv = b.r.age_days === null ? Infinity : b.r.age_days; }
      else { av = a.implied; bv = b.implied; }
      if (av < bv) return -dir;
      if (av > bv) return dir;
      return a.r.slug < b.r.slug ? -1 : a.r.slug > b.r.slug ? 1 : 0;
    });
  }

  function chainsText(r, n) {
    return r.chains && r.chains.length ? r.chains.slice(0, n || 2).join(', ') : 'an unnamed chain';
  }
  function badge(rank) {
    return el('span', { class: 'badge' + (rank <= 3 ? ' badge-' + rank : ''), 'aria-label': 'Rank ' + rank, text: String(rank) });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark', 'aria-hidden': 'true' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede', 'aria-label': 'About this board' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Implied value is a model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist protocols' }), el('b', { text: String(DATA.watchlist_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Board rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live tokens set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function spotlight() {
    var top = DATA.rows.slice().sort(function (a, b) { return a.rank - b.rank; }).slice(0, 5);
    return el('section', { 'aria-label': 'Top 5 spotlight' },
      el('div', { class: 'section-head' },
        el('div', null, el('div', { class: 'eyebrow', text: 'Spotlight' }), el('h2', { text: 'Top 5 by implied value' })),
        el('span', { class: 'sub', text: 'Board ranks 1–5 · model ' + DATA.model_version })
      ),
      el('div', { class: 'spot-grid' }, top.map(function (r) {
        return el('button', { type: 'button', class: 'spot', 'data-slug': r.slug, 'aria-label': 'Rank ' + r.rank + ': ' + r.name + ', implied value ' + fmtUsd(r.implied_value_usd), onclick: function () { openDetail(r.slug); } },
          el('span', { class: 'spot-top' }, badge(r.rank), el('span', { class: 'sub', text: r.category || 'Other' })),
          el('b', { text: r.name }),
          el('span', { class: 'spot-val num', text: fmtUsd(r.implied_value_usd) }),
          el('span', { class: 'spot-tvl', text: 'TVL ' + fmtUsd(r.tvl_usd) + ' · ' + chainsText(r, 1) })
        );
      }))
    );
  }

  // The shell is built once; only the table, the count and the sandbox readout
  // change after that, so typing in the search box never loses focus.
  var tableHost, countEl, modelEl, badgeEl, preBtn, liveBtn, gwOut, csOut, gwSlider, csSlider;
  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); updateBoard(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); updateBoard(); });
    preBtn = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; updateBoard(); } });
    liveBtn = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; updateBoard(); } });
    countEl = el('span', { class: 'count' });
    badgeEl = el('span', { class: 'sandbox-badge', hidden: sandboxOn() ? null : 'hidden', text: 'Sandbox mode' });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, preBtn, liveBtn)),
      countEl, badgeEl
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', 'aria-label': 'Sort by ' + label, onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } updateBoard(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' ↓' : ' ↑' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(scored(filtered()));
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; writeHash(); buildControlsState(); updateBoard(); } })
      ));
    }
    var sb = sandboxOn();
    var max = Math.max.apply(null, list.map(function (s) { return s.implied; })) || 1;
    var tbody = el('tbody');
    list.forEach(function (s, i) {
      var r = s.r;
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var rank = sb && state.sort === 'implied' && state.dir === -1 ? i + 1 : r.rank;
      var tr = el('tr', {
        'data-slug': r.slug,
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', null, el('span', { class: 'rank-cell' }, badge(rank), el('span', { class: 'num', text: String(rank) }))),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + chainsText(r, 2) })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((s.implied / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(s.implied) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', { 'data-slug': r.slug },
        el('td', null, el('span', { class: 'status', text: 'live' })),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + chainsText(r, 2) }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. Ranked separately from the pre-token board.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    gwOut = el('output', { for: 'gw', text: String(state.gw) });
    csOut = el('output', { for: 'cs', text: String(state.cs) });
    gwSlider = el('input', { type: 'range', id: 'gw', min: '0', max: '1', step: '0.05', value: String(state.gw), 'aria-label': 'Growth weight' });
    csSlider = el('input', { type: 'range', id: 'cs', min: '0', max: '0.05', step: '0.005', value: String(state.cs), 'aria-label': 'Chain bonus per extra chain' });
    gwSlider.addEventListener('input', function () { state.gw = parseFloat(gwSlider.value); syncSandbox(); });
    csSlider.addEventListener('input', function () { state.cs = parseFloat(csSlider.value); syncSandbox(); });
    var compRows = DATA.comparables.map(function (c) {
      return el('tr', null,
        el('td', { text: c.category }),
        el('td', { class: 'num', text: String(c.n) }),
        el('td', { class: 'num', text: fmtMult(c.median_multiple) }),
        el('td', null, c.n < M.min_comparables ? el('span', { class: 'tag', text: 'fallback' }) : el('span', { class: 'sub', text: 'category median' }))
      );
    });
    return el('section', { class: 'panel model', 'aria-label': 'Model and sandbox' },
      el('div', { class: 'section-head', style: 'margin:0' },
        el('div', null, el('div', { class: 'eyebrow', text: 'Model ' + DATA.model_version }), el('h2', { text: 'How implied value is computed' })),
        el('span', { class: 'sub', text: 'One function scores every row' })
      ),
      el('div', { class: 'model-grid' },
        el('div', { class: 'model-col' },
          el('div', { class: 'formula' },
            'implied = max(1, round( tvl_usd × category_multiple × (1 + clamp(change_7d, ' + M.growth_floor + ', ' + M.growth_cap + ') / 100 × ' + M.growth_weight + ') × (' + M.maturity_floor + ' + min(age_days, ' + M.maturity_days + ') / ' + M.maturity_days + ' × ' + M.maturity_range + ') × (1 + min(chains − 1, ' + M.chain_max + ') × ' + M.chain_step + ') ))'
          ),
          el('ul', { class: 'notes' },
            el('li', { text: 'Category multiple: the median mcap / TVL of live-token protocols in the same category (n ≥ ' + M.min_comparables + '); a category with fewer comparables falls back to the overall live-market median, clamped to [' + M.multiple_floor + ', ' + M.multiple_cap + '].' }),
            el('li', { text: 'A $0 market cap is a dead token, not a cheap one: it carries no pricing signal and is left out of the comparables entirely.' }),
            el('li', { text: 'Above the floor the board is the watchlist as given: the watchlist rule also reads parentProtocol, which this snapshot does not carry, so nothing above the floor is added on a guess.' }),
            el('li', { text: '"Records no token" is not "has no token": a protocol is pre-token here when the snapshot records no market cap, no CoinGecko id and no symbol.' }),
            el('li', { text: 'Age is the time since first listing; an unknown age counts as ' + M.unknown_age_days + ' days. No protocol name is special-cased.' })
          ),
          el('div', { class: 'sandbox' },
            el('h3', { text: 'Sandbox — try other weights' }),
            el('div', { class: 'slider-row' }, el('label', { for: 'gw', text: 'Growth weight' }), gwSlider, gwOut),
            el('div', { class: 'slider-row' }, el('label', { for: 'cs', text: 'Chain bonus / chain' }), csSlider, csOut),
            el('div', { class: 'sandbox-foot' },
              el('button', { class: 'button', type: 'button', text: 'Reset to radar-2', onclick: function () { state.gw = M.growth_weight; state.cs = M.chain_step; syncSandbox(); } }),
              el('span', { class: 'sub', text: 'Dragging a slider recomputes every implied value and re-ranks the board. Category multiples and maturity do not change.' })
            )
          )
        ),
        el('div', { class: 'model-col' },
          el('h3', { text: 'Comparables by category' }),
          el('p', { class: 'sub', text: 'Median mcap / TVL of live-token protocols. n < ' + M.min_comparables + ' uses the overall live-market median instead.' }),
          el('div', { class: 'comp-wrap' },
            el('table', null,
              el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Category' }), el('th', { scope: 'col', text: 'n' }), el('th', { scope: 'col', text: 'Median ×' }), el('th', { scope: 'col', text: 'Basis' }))),
              el('tbody', null, compRows)
            )
          )
        )
      )
    );
  }

  function footer() {
    return el('footer', { class: 'foot' },
      el('p', null, el('b', { text: 'Implied value is a model, not a price.' }), ' Snapshot ' + DATA.as_of + ' · ' + DATA.source + '.'),
      el('p', { text: 'Data comes only from the sealed snapshot. No network requests, no live prices, no external fonts or scripts.' })
    );
  }

  function syncSandbox() {
    gwSlider.value = String(state.gw);
    csSlider.value = String(state.cs);
    gwOut.textContent = String(state.gw);
    csOut.textContent = String(state.cs);
    updateBoard();
  }

  function updateBoard() {
    var sb = sandboxOn();
    if (badgeEl) badgeEl.hidden = !sb;
    if (preBtn) preBtn.setAttribute('aria-pressed', state.tab === 'pre-token' ? 'true' : 'false');
    if (liveBtn) liveBtn.setAttribute('aria-pressed', state.tab === 'live' ? 'true' : 'false');
    if (countEl) countEl.textContent = state.tab === 'pre-token'
      ? filtered().length + ' of ' + DATA.board_size + ' rows shown' + (sb ? ' · sandbox' : '')
      : DATA.live.length + ' live-token protocols · ranked separately';
    if (modelEl) modelEl.hidden = state.tab !== 'pre-token';
    tableHost.textContent = '';
    tableHost.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
  }

  // The Clear-filters button is built inside the table, so it cannot reach the
  // shell's own controls; reset the state and rebuild the controls' values.
  var searchInput, categorySelect;
  function buildControlsState() {
    if (searchInput) searchInput.value = '';
    if (categorySelect) categorySelect.value = 'all';
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  // The farm plan is shipped in the row: render its strings, splitting the
  // Cost / Time tail out so the action reads first and the price reads second.
  function parseStep(s) {
    var ci = s.indexOf(' Cost: ');
    if (ci < 0) return { action: s, cost: '', time: '' };
    var tail = s.slice(ci + 1);
    var ti = tail.indexOf(' Time: ');
    return { action: s.slice(0, ci),
      cost: ti >= 0 ? tail.slice(0, ti) : tail,
      time: ti >= 0 ? tail.slice(ti + 1) : '' };
  }

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    var calc = impliedOf(row, effModel());
    var sb = sandboxOn();
    dialog.textContent = '';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (sb ? ' · sandbox' : '') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'kv' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Category multiple' }), el('b', { text: fmtMult(row.category_multiple) }))
      ),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: '× category multiple' }), el('b', { text: fmtMult(row.category_multiple) })),
        el('div', null, el('span', { text: '× growth multiplier' }), el('b', { text: fmtMult(calc.growthMult) })),
        el('div', null, el('span', { text: '× maturity multiplier' }), el('b', { text: fmtMult(calc.maturity) })),
        el('div', null, el('span', { text: '× chain multiplier' }), el('b', { text: fmtMult(calc.chainMult) })),
        el('div', { class: 'total' }, el('span', { text: '= implied value' }), el('b', { text: fmtUsd(calc.implied) }))
      ),
      sb
        ? el('p', { class: 'mismatch', text: 'Sandbox mode: recomputed as ' + fmtUsd(calc.implied) + ' with growth weight ' + state.gw + ' and chain bonus ' + state.cs + ', not the board value ' + fmtUsd(row.implied_value_usd) + '.' })
        : calc.implied === row.implied_value_usd
          ? el('p', { class: 'match', text: 'Page recomputation: ' + fmtUsd(calc.implied) + ' — matches board.json. This is an estimate, not a price.' })
          : el('p', { class: 'mismatch', text: 'Page recomputation with the same radar-2 formula: ' + fmtUsd(calc.implied) + '; board.json carries ' + fmtUsd(row.implied_value_usd) + ' — the two disagree, so this row should not be trusted until the data is rebuilt. This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, (row.farm_steps || []).map(function (s) {
        var p = parseStep(s);
        return el('li', null, el('b', { text: p.action }), el('span', { class: 'cost', text: [p.cost, p.time].filter(Boolean).join(' · ') }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(spotlight());
    shell.appendChild(controls());
    searchInput = shell.querySelector('#q');
    categorySelect = shell.querySelector('#category');
    tableHost = el('div');
    shell.appendChild(tableHost);
    modelEl = modelPanel();
    shell.appendChild(modelEl);
    shell.appendChild(footer());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    updateBoard();
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
