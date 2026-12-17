/* A supporter's shared link lands here: /l/<link>/<their code>. The tap is counted, then the visitor goes on to the campaign's page. */
(function () {
  var HOME = 'https://www.marshallfordc.com/', C = window.TB_CONFIG || {}, q = new URLSearchParams(location.search);
  var m = location.pathname.match(/^\/l\/([a-z0-9-]{2,30})\/([A-Za-z0-9]{4,20})\/?$/), key = m ? m[1] : q.get('l'), code = m ? m[2] : q.get('r');
  var go = function (u) { location.replace(typeof u === 'string' && /^https:\/\//.test(u) ? u : HOME); };
  var late = setTimeout(function () { go(HOME); }, 6000);      // never leave a visitor waiting
  if (!key || !C.url) return go(HOME);
  fetch(C.url + '/rest/v1/rpc/link_go', { method: 'POST', headers: { apikey: C.key, 'Content-Type': 'application/json' }, body: JSON.stringify({ p_key: key, p_code: code || '' }) })
    .then(function (r) { return r.ok ? r.json() : null; })
    .then(function (u) { clearTimeout(late); go(u); }, function () { clearTimeout(late); go(HOME); });
})();
