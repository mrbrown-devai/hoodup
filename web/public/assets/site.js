// Shared by every site page: navigation, footer, and the ladder table.
(function () {
  var here = location.pathname.replace(/\/+$/, '') || '/';
  var links = [['/play', 'Play'], ['/ladder', 'Ladder'], ['/prizes', 'Prizes']];
  var nav = document.createElement('nav'), wrap = document.createElement('div'); wrap.className = 'wrap';
  var logo = document.createElement('a'); logo.className = 'logo'; logo.href = '/'; logo.innerHTML = 'Hood <b>Up</b>'; wrap.appendChild(logo);
  links.forEach(function (l) { var a = document.createElement('a'); a.className = 'l' + (here === l[0] ? ' on' : ''); a.href = l[0]; a.textContent = l[1]; wrap.appendChild(a); });
  var acct = document.createElement('a'); acct.className = 'in'; acct.href = '/profile'; acct.textContent = 'Sign in'; wrap.appendChild(acct);
  nav.appendChild(wrap); document.body.insertBefore(nav, document.body.firstChild);
  // Signed in or not: the account button and the page's sign-in calls to action say which.
  fetch('/api/auth', { method: 'POST', headers: { 'content-type': 'application/json' }, credentials: 'same-origin', body: JSON.stringify({ action: 'me' }) })
    .then(function (r) { return r.json(); }).then(function (m) {
      if (!m.email) return;
      acct.textContent = 'My profile';
      [].forEach.call(document.querySelectorAll('[data-auth-cta]'), function (a) { a.textContent = 'My profile'; });
      [].forEach.call(document.querySelectorAll('[data-auth-note]'), function (n) { n.textContent = 'Signed in as ' + m.email + '. You are in the running for Season 1 prizes.'; });
    }).catch(function () { });

  var f = document.createElement('footer');
  f.innerHTML = '<div class="wrap"><p>Hood Up is a ZFROG Gaming project, built on the Zama Protocol and live on Sepolia testnet. Independent community project, not affiliated with Zama.</p><p>Mosquitos are free in-game points with no monetary value. <span id="f-contract"></span> <a href="/privacy">Privacy and rules</a> · <a href="/api/status">Status</a></p></div>';
  document.body.appendChild(f);
  fetch('/api/config').then(function (r) { return r.json(); }).then(function (c) {
    if (!/^0x[0-9a-fA-F]{40}$/.test(c.address || '')) return;
    var a = document.createElement('a'); a.href = 'https://sepolia.etherscan.io/address/' + c.address; a.target = '_blank'; a.rel = 'noopener'; a.textContent = 'Contract ' + c.address.slice(0, 6) + '…' + c.address.slice(-4);
    var s = document.getElementById('f-contract'); s.appendChild(a); s.appendChild(document.createTextNode(' · '));
  }).catch(function () { });

  // Fills a <tbody> with ladder rows. Names and handles come from other players: text only, never HTML.
  window.renderLadder = function (tbody, rows, limit, mine) {
    tbody.textContent = '';
    rows.slice(0, limit).forEach(function (r, i) {
      var tr = document.createElement('tr'); if (mine && r.player.toLowerCase() === mine.toLowerCase()) tr.className = 'me';
      var cell = function (cls, txt) { var td = document.createElement('td'); if (cls) td.className = cls; td.textContent = txt; tr.appendChild(td); return td; };
      cell('n', String(i + 1)); var nm = cell('', ''); var pl = document.createElement('a'); pl.className = 'frog'; pl.href = '/run?player=' + r.player; pl.title = 'Runs and proofs of this frog'; pl.textContent = r.name || (r.player.slice(0, 6) + '…' + r.player.slice(-4)); nm.appendChild(pl);
      if (r.handle) { var a = document.createElement('a'); a.className = 'handle'; a.href = 'https://x.com/' + encodeURIComponent(r.handle); a.target = '_blank'; a.rel = 'noopener'; a.textContent = '@' + r.handle; a.title = 'X handle as typed by the player, not verified'; nm.appendChild(a); }
      cell('n', String(r.arrivals)); cell('n hide-s', String(r.runs)); cell('n xp', (r.net > 0 ? '+' : '') + r.net.toLocaleString('en-US')); var pf = cell('n', ''), pa = document.createElement('a'); pa.href = '/run?player=' + r.player; pa.textContent = 'Proof'; pf.appendChild(pa);
      tbody.appendChild(tr);
    });
  };
})();
