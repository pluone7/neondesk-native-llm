/* ChartDesk market news: reading RSS feeds, merging sources and filtering. Pure logic, no screen code.
   Items: { title, link, time (ms, or 0 when the feed gives none), source, summary (plain text) }. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.NEWS = factory();
}(typeof self !== 'undefined' ? self : this, function () {
  'use strict';
  /* Feeds read by the News tab: market sections of Indian business papers, and a Google News search. */
  var FEEDS = [
    { name: 'Economic Times', url: 'https://economictimes.indiatimes.com/markets/rssfeeds/1977021501.cms' },
    { name: 'Moneycontrol', url: 'https://www.moneycontrol.com/rss/marketreports.xml' },
    { name: 'Mint', url: 'https://www.livemint.com/rss/markets' },
    { name: 'Google News', url: 'https://news.google.com/rss/search?q=Nifty+OR+Sensex+OR+%22Bank+Nifty%22+OR+MCX+gold&hl=en-IN&gl=IN&ceid=IN:en' }
  ];
  var ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…' };
  function decode(s) {
    return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, function (m, e) {
      if (e[0] === '#') { var n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return isFinite(n) ? String.fromCharCode(n) : m; }
      return ENT.hasOwnProperty(e.toLowerCase()) ? ENT[e.toLowerCase()] : m;
    });
  }
  function field(item, tag) {
    var m = new RegExp('<' + tag + '(?:\\s[^>]*)?>([\\s\\S]*?)</' + tag + '>', 'i').exec(item);
    if (!m) return '';
    var v = m[1].trim(), cd = /^<!\[CDATA\[([\s\S]*?)\]\]>$/.exec(v);
    return cd ? cd[1] : decode(v);
  }
  function plain(html) { return decode(html.replace(/<[^>]*>/g, ' ')).replace(/\s+/g, ' ').trim(); }
  function parseRss(xml, source) {
    var out = [], re = /<item[\s>][\s\S]*?<\/item>/gi, m;
    if (typeof xml !== 'string') return out;
    while ((m = re.exec(xml))) {
      var it = m[0], title = plain(field(it, 'title')), link = plain(field(it, 'link')), src = plain(field(it, 'source')) || source;
      if (!title || !/^https?:\/\//.test(link)) continue;
      if (src !== source && title.slice(-(src.length + 3)) === ' - ' + src) title = title.slice(0, -(src.length + 3));   // Google News: "Headline - Publisher"
      var t = Date.parse(plain(field(it, 'pubDate')) || plain(field(it, 'dc:date')));
      out.push({ title: title, link: link, time: isFinite(t) ? t : 0, source: src, summary: plain(field(it, 'description')).slice(0, 400) });
    }
    return out;
  }
  function key(title) { return title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); }
  /* All sources together, the same story once (the earliest copy's source kept), newest first. */
  function merge(lists) {
    var seen = {}, all = [];
    lists.forEach(function (l) { (l || []).forEach(function (x) { var k = key(x.title); if (!seen[k]) { seen[k] = x; all.push(x); } else if (!seen[k].summary && x.summary) seen[k].summary = x.summary; }); });
    return all.sort(function (a, b) { return b.time - a.time; });
  }
  function filter(list, q) {
    var words = String(q || '').toLowerCase().split(/\s+/).filter(Boolean);
    if (!words.length) return list;
    return list.filter(function (x) { var t = (x.title + ' ' + x.summary).toLowerCase(); return words.some(function (w) { return t.indexOf(w) >= 0; }); });
  }
  function ago(t, now) {
    var s = Math.max(0, (now - t) / 1000);
    return s < 60 ? 'just now' : s < 3600 ? Math.floor(s / 60) + ' min ago' : s < 86400 ? Math.floor(s / 3600) + ' h ago' : Math.floor(s / 86400) + ' d ago';
  }
  return { FEEDS: FEEDS, parseRss: parseRss, merge: merge, filter: filter, ago: ago };
}));
