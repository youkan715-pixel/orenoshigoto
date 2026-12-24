// スマホ側の保存・送信待ち・通信。画面（app.js）はここを通してだけデータに触る。
// ブラウザでも Node（試験用）でも同じファイルが動く。受け付け口は「俺の一日」の Apps Script（gas/core.js の handle）。

function createStore(env) {
  var storage = env.storage, P = 'shigoto-v1:', KEEP_READS = 20, flushing = null;

  function read(k) { try { return JSON.parse(storage.getItem(k)); } catch (e) { return null; } }
  function get(k) { return read(P + k); }
  function put(k, v) { storage.setItem(P + k, JSON.stringify(v)); }
  // 読むだけの控えは、入りきらなくても動きを止めない。
  function keep(k, v) { try { put(k, v); } catch (e) {} }

  // 自分の設定が無ければ、同じ場所で動く「俺の一日」の設定を借りる（読むだけ）。
  function config() {
    var own = get('config'), c = own && own.url && own.key ? own : read('daily-v1:config');
    return c && c.url && c.key ? {url: c.url, key: c.key, from: c === own ? 'own' : 'daily'} : null;
  }
  function setConfig(c) { put('config', {url: String(c.url).trim(), key: String(c.key).trim()}); }

  // 返りは {data} か {error}。
  async function call(action, fields) {
    var c = config(), r;
    if (!c) return {error: 'config'};
    try {
      var res = await env.fetch(c.url, {method: 'POST', headers: {'Content-Type': 'text/plain;charset=utf-8'},
        body: JSON.stringify(Object.assign({}, fields, {key: c.key, action: action}))});
      r = res.ok ? await res.json() : null;
    } catch (e) { r = null; }
    return r && r.ok ? {data: r.data} : {error: (r && r.error) || 'offline'};
  }

  // 送信待ちは案の判定だけ。同じ案は最後の1つだけを送る。
  function outbox() { return get('outbox') || []; }
  function judge(id, verdict, reason) {
    put('outbox', outbox().filter(function (x) { return x.id !== id; }).concat([{n: env.uuid(), id: id, verdict: verdict, reason: String(reason || '').trim()}]));
  }
  function apply(d, list) {
    return Object.assign({}, d, {ideas: d.ideas.map(function (x) {
      var o = list.filter(function (y) { return y.id === x.id; })[0];
      return o ? Object.assign({}, x, {verdict: o.verdict, reason: o.verdict ? o.reason : ''}) : x;
    })});
  }
  function data() { var d = get('data'); return d && apply(d, outbox()); }

  // 送信待ちを送る。通信できない・合言葉が違う時は、消さずに止める。
  function flush() {
    if (flushing) return flushing;
    var mine = (async function () {
      var refused = null;
      while (outbox().length) {
        var it = outbox()[0], r = await call('jobJudge', {id: it.id, verdict: it.verdict, reason: it.reason});
        if (r.error && ['bad', 'none'].indexOf(r.error) < 0) return {error: r.error, refused: refused};
        if (r.error) refused = r.error;
        else { var d = get('data'); if (d) keep('data', apply(d, [it])); }
        put('outbox', outbox().filter(function (x) { return x.n !== it.n; }));
      }
      return {error: null, refused: refused};
    })();
    flushing = mine;
    var clear = function () { if (flushing === mine) flushing = null; };
    mine.then(clear, clear);
    return mine;
  }

  // 最新を取りに行く。取れなければ控えを見せる。
  async function load() {
    if (!config()) return {error: 'config'};
    var f = await flush();
    if (f.error) return f;
    var r = await call('job', {});
    if (r.error) return {error: r.error, refused: f.refused};
    keep('data', r.data);
    return {error: null, refused: f.refused};
  }

  // くわしい分析。1度開いたものは端末に残す（新しく開いた20本まで）。
  function detail(id) { return (get('reads') || []).filter(function (x) { return x.id === id; })[0] || null; }
  async function loadDetail(id) {
    var r = await call('jobRead', {id: id});
    if (r.error) return r;
    keep('reads', [r.data].concat((get('reads') || []).filter(function (x) { return x.id !== id; })).slice(0, KEEP_READS));
    return {data: r.data};
  }

  return {config: config, setConfig: setConfig, data: data, load: load, flush: flush, judge: judge, detail: detail, loadDetail: loadDetail,
    pending: function () { return outbox().length; }};
}

if (typeof module !== 'undefined') module.exports = createStore;
