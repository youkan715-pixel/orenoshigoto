// 画面の描画と操作。データは store.js を通してだけ触る。
// 外から来た文字（広告の言葉・分析の文など）は必ず textContent で出す。innerHTML には入れない。
(function () {
  'use strict';

  var store = createStore({
    storage: localStorage,
    fetch: function (u, o) { return fetch(u, o); },
    uuid: function () { return crypto.randomUUID(); }
  });

  var TABS = [['today', '今日'], ['own', '自社'], ['rival', '競合'], ['read', '分析'], ['idea', '案'], ['settings', '設定']];
  var ERRORS = {config: '設定で URL と合言葉を入れてください', auth: '合言葉が違います。設定を見てください', offline: '電波がないため、保存済みを表示しています',
    bad: '判定を保存できませんでした', none: 'もう無いものです'};
  var MEDIA = {instagram: 'Instagram', tiktok: 'TikTok'};
  var MOVE = {'new': '新しい', up: '↑ 伸びた', down: '↓ 落ちた', stop: '止まった'};
  var CAUTION = '数字は再生の伸び（7日）です。予約が取れたかは分かりません。';
  var state = {data: store.data(), error: null, note: '', side: '', filter: '', ideaSide: '', ideaDone: false, reject: '', reason: '', busy: {}, failed: {}};

  // ---------- 部品 ----------

  function el(tag, props) {
    var node = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) {
      if (k === 'class') node.className = props[k];
      else if (k === 'text') node.textContent = props[k];
      else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), props[k]);
      else if (props[k] === true) node.setAttribute(k, '');
      else if (props[k] !== false && props[k] != null) node.setAttribute(k, props[k]);
    });
    [].slice.call(arguments, 2).flat(Infinity).forEach(function (kid) {
      if (kid == null || kid === false) return;
      node.appendChild(typeof kid === 'string' ? document.createTextNode(kid) : kid);
    });
    return node;
  }
  function card(title) { return el('section', {class: 'card'}, title ? el('h2', {text: title}) : null, [].slice.call(arguments, 1)); }
  function p(cls, text) { return el('p', {class: cls, text: text}); }
  function btn(cls, text, run, props) { return el('button', Object.assign({type: 'button', class: cls, text: text, onclick: run}, props)); }
  function md(ymd) { var x = ymd.split('-'); return Number(x[1]) + '/' + Number(x[2]); }

  function head(title, back) {
    return el('div', {class: 'head'}, back ? el('a', {class: 'back', href: '#' + back, text: '‹ もどる'}) : null, el('h1', {text: title}), window.themeButton ? themeButton('akari') : null);
  }
  function num(n) { return Number(n || 0).toLocaleString('ja-JP'); }
  function none(text) { return p('none', text); }
  function pre(text) { return el('p', {class: 'pre', text: text}); }
  function chips(list, now, pick, label) {
    return el('div', {class: 'chips', role: 'group', 'aria-label': label}, list.map(function (x) {
      return btn('chip', x[1], function () { pick(x[0]); render(); }, {'aria-pressed': String(now === x[0])});
    }));
  }
  // 案件の名前は裏側から来る（このファイルは公開されるので書かない）。
  function sideName(id) { return state.data.sides.filter(function (s) { return s.id === id; }).map(function (s) { return s.name; })[0] || id; }
  function sideChips() { return state.data.sides.map(function (s) { return [s.id, s.name]; }); }
  function readOf(id) { return state.data.reads.filter(function (r) { return r.id === id; })[0]; }
  function readByAd(ad) { return ad ? state.data.reads.filter(function (r) { return r.ad === ad; })[0] : null; }
  function readName(r) { return [sideName(r.side), r.side === r.kind ? '' : r.kind, MEDIA[r.media] || r.media].filter(Boolean).join('・'); }

  // ---------- 今日 ----------

  function workRows(list, main) {
    return list.map(function (x) {
      return el('div', {class: 'item'}, el('b', {text: x.title}), p('', x[main]), p('sub', [x.project, x.why, x.last ? '最後の更新 ' + x.last : ''].filter(Boolean).join('｜')));
    });
  }
  function fold(title, kids) { return el('details', {}, el('summary', {text: title}), kids); }

  function todayPage(d) {
    var w = d.work, n = d.night, left = d.ideas.filter(function (x) { return !x.verdict; }).length, out = [head('俺の仕事')];
    out.push(card('次の一手' + (w ? '（' + md(w.date) + ' の朝）' : ''), !w ? none('まだ作られていません。毎朝5時台に作ります') : [
      w.date < d.today ? p('sub warn', '今日の分は作れていません。前のものを出しています') : null,
      w.first.length ? workRows(w.first, 'todo') : none('急ぎのものはありません'),
      [['あなたの返事待ち', w.waiting, 'what'], ['先方の確認待ち', w.client, 'what'], ['3日以上止まっているもの', w.stuck, 'next']].map(function (g) {
        return g[1].length ? fold(g[0] + '　' + g[1].length + '件', workRows(g[1], g[2])) : null;
      }),
      w.notes.length ? fold('気づいたこと　' + w.notes.length + '件', el('ul', {class: 'steps'}, w.notes.map(function (t) { return el('li', {text: t}); }))) : null]));
    out.push(card('夜の分析' + (n ? '（' + md(n.date) + '）' : ''), !n ? none('まだありません') : [
      n.date < d.today ? p('sub warn', '昨夜の分はまだ届いていません') : null,
      n.points.length ? el('ul', {class: 'steps'}, n.points.map(function (t) { return el('li', {text: t}); })) : none('要点はありません'),
      el('div', {class: 'acts'}, el('a', {class: 'btn2', href: '#read', text: '分析を読む'}), el('a', {class: left ? 'btn' : 'btn2', href: '#idea', text: left ? '案を選ぶ（' + left + '件）' : '案を見る'})),
      n.style ? fold('演出の候補', pre(n.style)) : null, n.miss ? fold('取れなかったもの・気づき', pre(n.miss)) : null]));
    return out;
  }

  // ---------- 自社・競合 ----------

  function rankRow(x, i, media) {
    var r = readOf(media + '-' + x.ad), kids = [el('span', {class: 'num', text: String(i + 1)}), el('span', {}, el('span', {text: x.hook || '（言葉は取れていません）'}),
      el('span', {class: 'meta'}, el('b', {text: '+' + num(x.g7)}), x.move ? el('span', {class: 'tag' + (x.move === 'stop' || x.move === 'down' ? ' stop' : ''), text: MOVE[x.move]}) : null,
        el('span', {text: '再生 ' + num(x.views)}), /^\d{4}-\d{2}-\d{2}$/.test(x.posted) ? el('span', {text: md(x.posted) + ' 投稿'}) : null),
      el('span', {class: 'meta', text: x.owner}), r ? el('span', {class: 'meta', text: '分析を読む ›'}) : null)];
    var url = r ? '#read/' + r.id : media === 'instagram' && /^[\w-]{5,20}$/.test(x.ad) ? 'https://www.instagram.com/p/' + x.ad + '/' : '';
    if (!url) return el('div', {class: 'rank'}, kids);
    if (!r) kids[1].appendChild(el('span', {class: 'meta', text: 'Instagram で見る ↗'}));
    return el('a', Object.assign({class: 'rank', href: url}, r ? {} : {target: '_blank', rel: 'noopener noreferrer'}), kids);
  }
  function rankPage(d, kind) {
    var side = state.side || d.sides[0].id, groups = d.ranks.filter(function (g) { return g.kind === kind && g.side === side; }), own = d.night && kind === '自社' ? d.night.own : [];
    return [head(kind + 'の伸び'), el('div', {class: 'card'}, chips(sideChips(), side, function (v) { state.side = v; }, '商材')),
      p('note', CAUTION + (kind === '自社' ? d.ownNote : '')),
      groups.map(function (g) {
        return card(MEDIA[g.media] + (g.date ? '（' + md(g.date) + (g.prev ? '。くらべた日 ' + md(g.prev) : '') + '）' : ''),
          g.items.length ? g.items.map(function (x, i) { return rankRow(x, i, g.media); }) : none('伸びている動画は見つかっていません'));
      }),
      own.length ? card('昨夜の動き', own.map(function (t) { return p('', t); })) : null,
      p('note', '「止まった」は、直近2日の再生の増えが0のもの。アド.com が観測していないだけのこともあります。')];
  }

  // ---------- 分析 ----------

  function readPage(d) {
    var list = d.reads.filter(function (r) { return !state.filter || r.kind === state.filter; }), last = '';
    return [head('分析'), el('div', {class: 'card'}, chips([['', '全部'], ['自社', '自社'], ['競合', '競合'], ['他ジャンル', '他ジャンル']], state.filter, function (v) { state.filter = v; }, '区分')),
      list.length ? el('section', {class: 'card'}, list.map(function (r) {
        var day = r.date === last ? null : el('h2', {text: md(r.date)}); last = r.date;
        return [day, el('a', {class: 'row', href: '#read/' + r.id}, el('span', {class: 'sub', text: readName(r) + '　+' + num(r.g7) + (r.video ? '　動画あり' : '')}),
          el('b', {text: r.hook || r.product}), r.why ? el('span', {class: 'sub', text: r.why}) : null)];
      })) : p('msg', 'まだありません')];
  }
  function readDetail(r) {
    var x = store.detail(r.id), out = [head('分析', 'read')];
    if (!x && !state.busy[r.id] && !state.failed[r.id]) {
      state.busy[r.id] = true;
      store.loadDetail(r.id).then(function (a) { state.busy[r.id] = false; if (a.error) state.failed[r.id] = a.error; render(); });
    }
    var ideas = state.data.ideas.filter(function (i) { return i.ad === r.ad; });
    out.push(card(readName(r), r.hook ? p('dq', r.hook) : null, p('', r.product), r.form ? p('da', r.form) : null,
      p('sub', md(r.date) + ' に読んだ　7日の伸び +' + num(r.g7) + (x ? '　' + x.secs + '秒' + (x.seen === '見た' ? '' : '　' + x.seen) : '')),
      el('div', {class: 'acts'}, r.video ? el('a', {class: 'btn', href: 'https://drive.google.com/file/d/' + r.video + '/view', target: '_blank', rel: 'noopener noreferrer', text: '動画を見る'}) : null,
        r.media === 'instagram' ? el('a', {class: 'btn2', href: 'https://www.instagram.com/p/' + encodeURIComponent(r.ad) + '/', target: '_blank', rel: 'noopener noreferrer', text: '元の投稿'}) : null),
      r.video ? p('sub', '自分のドライブの動画です。人に送ったり公開したりしない') : p('sub', '動画は保存されていません')));
    if (!x) { out.push(p('msg', state.failed[r.id] ? 'くわしい分析を取れませんでした。電波のある所で開き直してください' : '読み込み中…')); return out; }
    [['なぜ効くか', x.why], ['冒頭3秒', x.head], ['全体の流れ', x.flow], [r.kind === '自社' ? '言葉の決まりに当たりそうな所' : 'うちでそのまま使えない所', x.ng], ['飛び先の記事', x.lp], ['広告主・選んだ理由', x.pick]].forEach(function (s) {
      if (s[1]) out.push(card(s[0], pre(s[1])));
    });
    if (ideas.length) out.push(card('この動画から出した案', ideas.map(function (i) { return el('a', {class: 'row', href: '#idea/' + i.id, text: sideName(i.side) + '｜' + i.title}); })));
    return out;
  }

  // ---------- 案 ----------

  function judge(id, verdict, reason) {
    store.judge(id, verdict, reason); state.reject = ''; state.reason = ''; state.note = ''; state.data = store.data(); render();
    store.flush().then(function (f) { state.error = f.error; if (f.refused) state.note = ERRORS[f.refused]; refresh(); });
  }
  function ideaCard(x) {
    var from = readByAd(x.ad), t, open = state.reject === x.id;
    if (open) {
      t = el('textarea', {'aria-label': 'ボツの理由', maxlength: 200, placeholder: '例：ふざけすぎ、前にもやった（空でもよい）'});
      t.value = state.reason;
      t.addEventListener('input', function () { state.reason = t.value; });
    }
    return el('section', {class: 'card idea'}, p('sub', sideName(x.side) + '　' + md(x.date)), el('h3', {text: x.title}),
      x.verdict ? el('span', {class: 'tag' + (x.verdict === 'ボツ' ? ' ng' : ''), text: x.verdict}) : null, x.reason ? p('sub', '理由：' + x.reason) : null,
      pre(x.body), x.note ? p('sub pre', '要る注記・注意：' + x.note) : null,
      from ? el('a', {class: 'row', href: '#read/' + from.id, text: 'もとの動画：' + (from.hook || from.product) + ' ›'}) : null,
      open ? [t, el('div', {class: 'acts end'}, btn('btn2', 'やめる', function () { state.reject = ''; render(); }), btn('btn', 'ボツにする', function () { judge(x.id, 'ボツ', state.reason); }))] :
        el('div', {class: 'acts end'}, x.verdict ? btn('btn2', '選び直す', function () { judge(x.id, '', ''); }, {'aria-label': x.title + ' を選び直す'}) :
          [btn('btn2', 'ボツ', function () { state.reject = x.id; state.reason = ''; render(); var a = document.querySelector('[aria-label="ボツの理由"]'); if (a) a.focus(); }, {'aria-label': x.title + ' をボツにする'}),
            btn('btn', '使う', function () { judge(x.id, '使う', ''); }, {'aria-label': x.title + ' を使う'})]));
  }
  function ideaPage(d) {
    var list = d.ideas.filter(function (x) { return (!state.ideaSide || x.side === state.ideaSide) && !!x.verdict === state.ideaDone; });
    return [head('冒頭の案'), el('div', {class: 'card'}, chips([[false, 'まだ選んでいない'], [true, '選んだもの']], state.ideaDone, function (v) { state.ideaDone = v; }, '状態'), el('div', {class: 'acts'}),
      chips([['', '両方']].concat(sideChips()), state.ideaSide, function (v) { state.ideaSide = v; }, '商材')),
      p('note', '選んだ結果とボツの理由は、次の晩からの案に使います。'),
      list.length ? list.map(ideaCard) : p('msg', state.ideaDone ? 'まだ選んだものはありません' : '全部選び終わりました')];
  }

  // ---------- 設定 ----------

  function settingsPage() {
    var c = store.config() || {url: '', key: ''};
    var url = el('input', {id: 'cfg-url', type: 'url', inputmode: 'url', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false'});
    var key = el('input', {id: 'cfg-key', type: 'password', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false'});
    url.value = c.url; key.value = c.key;
    var n = store.pending();
    return [head('設定'), card('つなぎ先', p('sub', c.from === 'daily' ? '「俺の一日」の設定をそのまま使っています。何もしなくて大丈夫です。' : '「俺の一日」と同じ URL と合言葉を入れます。'),
      el('form', {class: 'form', onsubmit: function (e) { e.preventDefault(); store.setConfig({url: url.value, key: key.value}); load(); go('today'); }},
        el('label', {for: 'cfg-url', text: 'URL（Google Apps Script のウェブアプリ）'}), url, el('label', {for: 'cfg-key', text: '合言葉'}), key,
        el('button', {type: 'submit', class: 'btn wide', text: '保存'})),
      p('sub', 'URL と合言葉は、このスマホの中にだけ保存されます。')),
      card('送信待ち', p('none', n ? n + '件（つながった時に送ります）' : 'ありません'))];
  }

  // ---------- 全体 ----------

  function page() {
    var h = location.hash.slice(1).split('/'), known = TABS.some(function (t) { return t[0] === h[0]; });
    return known ? [h[0], decodeURIComponent(h[1] || '')] : ['today', ''];
  }
  function typing() { var a = document.activeElement; return !!a && (page()[0] === 'settings' ? a.tagName === 'INPUT' : a.tagName === 'TEXTAREA'); }
  function refresh() { state.data = store.data(); if (!typing()) render(); }
  function load() {
    state.failed = {};
    return store.load().then(function (r) { state.error = r.error; if (r.refused) state.note = ERRORS[r.refused]; refresh(); });
  }
  function go(hash) { if (location.hash === '#' + hash) { render(); window.scrollTo(0, 0); } else location.hash = hash; }

  function body() {
    var h = page(), tab = h[0], id = h[1], d = state.data, x;
    if (tab === 'settings') return settingsPage();
    if (!store.config()) return [head('俺の仕事'), p('msg', ERRORS.config), btn('btn wide', '設定をひらく', function () { go('settings'); })];
    if (!d) return [head('俺の仕事'), p('msg', state.error ? ERRORS[state.error] || ERRORS.offline : '読み込み中…')];
    if (tab === 'own') return rankPage(d, '自社');
    if (tab === 'rival') return rankPage(d, '競合');
    if (tab === 'read') { x = id && readOf(id); return x ? readDetail(x) : readPage(d); }
    if (tab === 'idea') { x = id && d.ideas.filter(function (i) { return i.id === id; })[0]; return x ? [head('冒頭の案', 'idea'), ideaCard(x)] : ideaPage(d); }
    return todayPage(d);
  }

  function render() {
    var view = document.getElementById('view'), a = document.activeElement, focus = a && view.contains(a) && a.getAttribute('aria-label');
    var parts = body().flat(Infinity), n = store.pending(), msg = state.error && state.error !== 'config' ? ERRORS[state.error] || ERRORS.offline : '';
    if (state.note || msg || n) parts.splice(1, 0, el('p', {class: 'badge', role: 'status', text: [state.note, msg, n ? '送信待ち ' + n + '件' : ''].filter(Boolean).join('　')}));
    view.replaceChildren.apply(view, parts.filter(Boolean));
    var tab = page()[0], tabs = document.getElementById('tabs');
    tabs.replaceChildren.apply(tabs, TABS.map(function (t) { return el('a', {href: '#' + t[0], 'aria-current': tab === t[0] ? 'page' : null, text: t[1]}); }));
    if (focus) { var again = view.querySelector('[aria-label="' + CSS.escape(focus) + '"]'); if (again) again.focus(); }
  }

  window.addEventListener('hashchange', function () { state.reject = ''; render(); window.scrollTo(0, 0); });
  window.addEventListener('online', load);
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') load(); });
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
  render();
  if (store.config()) load();
})();
