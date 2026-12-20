/* Plain Node tests for the pure modules. Run: node tests/run.js */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');
var T = require('../js/time');
var S = require('../js/schema');
var X = require('../js/security');
var Z = require('../js/zip');
var E = require('../js/exporter');
var C = require('../js/collage');

var passed = 0;
function test(name, fn) {
  try { fn(); passed++; console.log('ok   ' + name); }
  catch (e) { console.error('FAIL ' + name + '\n     ' + e.message); process.exitCode = 1; }
}

var stream = { id: 'china-shanghai-2026-12-08', city: 'Shanghai', country: 'China', date: '2026-12-08', startTime: '19:30:00', utcOffset: '+08:00', videoUrl: 'https://www.youtube.com/live/iqaqNA77Vj0', videoDuration: '5:12:44', clips: [] };

/* ---- time ---- */
test('clock capture -> elapsed seconds', function () {
  var r = T.resolveClip(stream, { capturedAt: '19:58:12' });
  assert.strictEqual(r.seconds, 1692);
  assert.strictEqual(T.fmt(r.seconds), '28:12');
});
test('capture after midnight rolls to the next day', function () {
  var s = { date: '2026-12-08', startTime: '23:30:00', utcOffset: '+08:00' };
  var r = T.resolveClip(s, { capturedAt: '00:10:00' });
  assert.strictEqual(r.seconds, 2400);
  assert.strictEqual(r.rolled, true);
});
test('ISO capture in another zone is converted', function () {
  var r = T.resolveClip(stream, { capturedAt: '2026-12-08T19:00:00+07:00' });
  assert.strictEqual(r.seconds, 1800);
});
test('start correction shifts the result', function () {
  var s = Object.assign({}, stream, { startCorrection: 12 });
  assert.strictEqual(T.resolveClip(s, { capturedAt: '19:30:30' }).seconds, 42);
});
test('videoTime wins over the clock', function () {
  var r = T.resolveClip(stream, { capturedAt: '19:58:12', videoTime: '1:00:00' });
  assert.strictEqual(r.seconds, 3600);
  assert.strictEqual(r.source, 'video');
});
test('before start and past the end are flagged', function () {
  assert.ok(/before the stream/.test(T.resolveClip(stream, { capturedAt: '2026-12-08T19:00:00+08:00' }).issue));
  assert.ok(/end of the video/.test(T.resolveClip(stream, { capturedAt: '2026-12-09T05:00:00+08:00' }).issue));
});
test('invalid inputs report an issue instead of throwing', function () {
  assert.ok(/^Invalid/.test(T.resolveClip(stream, { capturedAt: 'tomorrow' }).issue));
  assert.ok(/^Invalid/.test(T.resolveClip(stream, { videoTime: '1:99:00' }).issue));
  assert.strictEqual(T.resolveClip(stream, {}).issue, 'No time set');
});
test('duration parsing', function () {
  assert.strictEqual(T.parseDuration('1:05:09'), 3909);
  assert.strictEqual(T.parseDuration('65:09'), 3909);
  assert.strictEqual(T.parseDuration('3909'), 3909);
  assert.strictEqual(T.parseDuration('1h5m9s'), 3909);
  assert.strictEqual(T.parseDuration('1:75'), null);
  assert.strictEqual(T.parseDuration(''), null);
});
test('timecode formatting', function () {
  assert.strictEqual(T.fmt(3909), '1:05:09');
  assert.strictEqual(T.fmt(59), '0:59');
  assert.strictEqual(T.fmt(3909, true), '01:05:09');
});
test('date validation rejects impossible dates', function () {
  assert.ok(T.parseDate('2026-12-08'));
  assert.strictEqual(T.parseDate('2026-02-30'), null);
  assert.ok(T.parseDate('2028-02-29'));
  assert.strictEqual(T.parseDate('2027-02-29'), null);
});
test('epoch <-> ISO round trip keeps the zone', function () {
  var e = T.parseIso('2026-12-08T19:58:12+07:00');
  assert.strictEqual(T.isoFromEpoch(e, 420), '2026-12-08T19:58:12+07:00');
  assert.strictEqual(T.isoFromEpoch(e, 480), '2026-12-08T20:58:12+08:00');
});
test('YouTube ids and timestamp links', function () {
  assert.strictEqual(T.ytId('https://www.youtube.com/live/iqaqNA77Vj0'), 'iqaqNA77Vj0');
  assert.strictEqual(T.ytId('https://youtu.be/iqaqNA77Vj0?t=5'), 'iqaqNA77Vj0');
  assert.strictEqual(T.ytId('https://www.youtube.com/watch?v=iqaqNA77Vj0&list=x'), 'iqaqNA77Vj0');
  assert.strictEqual(T.ytId('https://example.com/watch?v=iqaqNA77Vj0'), null);
  assert.strictEqual(T.videoLinkAt('https://www.youtube.com/live/iqaqNA77Vj0', 1692), 'https://www.youtube.com/watch?v=iqaqNA77Vj0&t=1692s');
  assert.strictEqual(T.videoLinkAt('https://kick.com/x', 10), 'https://kick.com/x');
});

/* ---- security ---- */
test('allow-lists', function () {
  assert.strictEqual(X.safeUrl('javascript:alert(1)'), '');
  assert.strictEqual(X.safeUrl('http://insecure.example'), '');
  assert.strictEqual(X.safeUrl('https://ok.example/a?b=1'), 'https://ok.example/a?b=1');
  assert.ok(X.safeFile('shanghai_ronaldo.png'));
  assert.ok(!X.safeFile('../x.png'));
  assert.ok(!X.safeFile('a/b.png'));
  assert.ok(!X.safeFile('x.svg'));
  assert.ok(X.safeId('china-shanghai-2026-12-08'));
  assert.ok(!X.safeId('Bad Id'));
  assert.ok(X.safeThumb('thumbs/a.webp'));
  assert.ok(!X.safeThumb('../a.webp'));
  assert.strictEqual(X.cleanFileName('my shot (1)#.png'), 'my shot -1-.png');
});

/* ---- file names ---- */
test('file name parsing', function () {
  var p = S.parseFilename('shanghai_ronaldo.png', []);
  assert.strictEqual(p.city, 'shanghai');
  assert.strictEqual(p.context, 'ronaldo');
  var streams = [{ city: 'Hong Kong', cityAliases: [] }, { city: 'Hangzhou', cityAliases: ['HZ'] }];
  var q = S.parseFilename('hong_kong_street_food.png', streams);
  assert.strictEqual(q.city, 'Hong Kong');
  assert.strictEqual(q.context, 'street food');
  assert.strictEqual(q.matches.length, 1);
  assert.strictEqual(S.parseFilename('hz_crowd.png', streams).matches[0].city, 'Hangzhou');
  assert.strictEqual(S.parseFilename('tokyo-night-walk.png', []).context, 'night walk');
  assert.strictEqual(S.titleCase('street food'), 'Street Food');
});

/* ---- validation ---- */
test('clip config validation', function () {
  var good = { version: 1, settings: { maxClipsPerStream: 10 }, streams: [Object.assign({}, stream, { clips: [{ file: 'shanghai_ronaldo.png', capturedAt: '19:58:12' }] })] };
  var r = S.validate(good);
  assert.strictEqual(r.errors.length, 0, JSON.stringify(r.errors));
  var bad = JSON.parse(JSON.stringify(good));
  bad.streams[0].date = '2026-13-40';
  bad.streams[0].videoUrl = 'http://x';
  bad.streams[0].clips[0].file = '../evil.png';
  var rb = S.validate(bad);
  assert.ok(rb.errors.length >= 3, JSON.stringify(rb.errors));
  var dup = JSON.parse(JSON.stringify(good));
  dup.streams.push(JSON.parse(JSON.stringify(dup.streams[0])));
  assert.ok(S.validate(dup).errors.some(function (e) { return /Duplicate stream/.test(e.msg); }));
  var reserved = JSON.parse(JSON.stringify(good));
  reserved.streams[0].id = 'recap-china';
  assert.ok(S.validate(reserved).errors.some(function (e) { return /reserved/.test(e.msg); }));
});
test('more than the clip limit only warns', function () {
  var clips = [], i;
  for (i = 0; i < 11; i++) { clips.push({ file: 'c' + i + '.png', capturedAt: '19:58:12' }); }
  var r = S.validate({ settings: { maxClipsPerStream: 10 }, streams: [Object.assign({}, stream, { clips: clips })] });
  assert.strictEqual(r.errors.length, 0);
  assert.ok(r.warnings.some(function (w) { return /above the limit/.test(w.msg); }));
});
test('recap config validation', function () {
  var good = { countries: [{ id: 'china', name: 'China', collages: [{ file: 'shanghai_recap.png', city: 'Shanghai', date: '2026-12-08', streamId: 'x' }] }] };
  var r = S.validateRecaps(good, { streams: [{ id: 'x' }] });
  assert.strictEqual(r.errors.length, 0, JSON.stringify(r.errors));
  assert.strictEqual(S.validateRecaps(good, { streams: [] }).warnings.length, 1);
  var bad = { countries: [{ id: 'China!', name: '', collages: [{ file: 'a.exe', city: '' }] }] };
  assert.ok(S.validateRecaps(bad).errors.length >= 4);
});
test('clip ordering: timed first, earliest first', function () {
  var s = Object.assign({}, stream, { clips: [{ file: 'b.png' }, { file: 'c.png', capturedAt: '20:00:00' }, { file: 'a.png', capturedAt: '19:40:00' }] });
  var names = S.clipEntries(s).map(function (e) { return e.clip.file; });
  assert.deepStrictEqual(names, ['a.png', 'c.png', 'b.png']);
});
test('recap virtual streams keep their order and carry no time', function () {
  var v = { isRecap: true, clips: [{ file: 'z.png' }, { file: 'a.png' }] };
  var e = S.clipEntries(v);
  assert.deepStrictEqual(e.map(function (x) { return x.clip.file; }), ['z.png', 'a.png']);
  assert.strictEqual(e[0].r.seconds, null);
  assert.strictEqual(e[0].r.issue, null);
});

/* ---- exporter ---- */
test('timestamp lists in every format', function () {
  var s = Object.assign({}, stream, { clips: [{ file: 'a.png', title: 'Ronaldo', capturedAt: '19:58:12' }, { file: 'b.png' }] });
  var link = 'https://www.youtube.com/watch?v=iqaqNA77Vj0&t=1692s';
  assert.ok(E.timestampText(s, 'plain').indexOf('28:12 Ronaldo ' + link) >= 0);
  assert.ok(E.timestampText(s, 'discord').indexOf('[28:12](<' + link + '>) - Ronaldo') >= 0);
  assert.ok(E.timestampText(s, 'markdown').indexOf('- [28:12](' + link + ') - Ronaldo') >= 0);
  assert.ok(E.timestampText(s, 'whatsapp').indexOf('* 28:12 - Ronaldo') >= 0);
  assert.ok(/1 clip without a timestamp left out/.test(E.timestampText(s, 'plain')));
});
test('CSV escaping and formula guard', function () {
  assert.strictEqual(E.csvCell('a,b'), '"a,b"');
  assert.strictEqual(E.csvCell('say "hi"'), '"say ""hi"""');
  assert.strictEqual(E.csvCell('=SUM(A1)'), "'=SUM(A1)");
  assert.strictEqual(E.csvCell(12), '12');
  var csv = E.toCsv({ streams: [Object.assign({}, stream, { clips: [{ file: 'a.png', title: 'Ronaldo', capturedAt: '19:58:12' }] })] });
  assert.ok(/^stream_id,city,/.test(csv));
  assert.ok(csv.indexOf(',28:12,1692,') > 0);
});

/* ---- zip ---- */
test('zip writer produces a readable archive', function () {
  var files = [
    { name: 'data/streams.json', data: Z.utf8('{"a":1}') },
    { name: 'clips/x/\u00e9.png', data: new Uint8Array([1, 2, 3, 4, 5]) }
  ];
  var bytes = Z.build(files);
  assert.strictEqual(Z.crc32(Z.utf8('123456789')), 0xCBF43926);
  var out = path.join(require('os').tmpdir(), 'iac-test.zip');
  fs.writeFileSync(out, Buffer.from(bytes));
  var res = require('child_process').spawnSync('python3', ['-c',
    'import zipfile,sys\nz=zipfile.ZipFile(sys.argv[1])\nassert z.testzip() is None\nprint(",".join(sorted(z.namelist())))\nassert z.read("data/streams.json")==b\'{"a":1}\'',
    out], { encoding: 'utf8' });
  assert.strictEqual(res.status, 0, res.stderr);
  assert.ok(res.stdout.indexOf('data/streams.json') >= 0);
});

/* ---- collage layout ---- */
function overlaps(a, b) { return a.x < b.x + b.w - 0.5 && b.x < a.x + a.w - 0.5 && a.y < b.y + b.h - 0.5 && b.y < a.y + a.h - 0.5; }
test('collage layout fits the area without overlaps, for 1..12 clips', function () {
  var n, mode, rects, i, j;
  for (n = 1; n <= 12; n++) {
    ['grid', 'featured'].forEach(function (m) {
      mode = m;
      rects = C.layout(n, 1848, 840, 10, mode);
      assert.strictEqual(rects.length, n, mode + ' ' + n + ' count');
      for (i = 0; i < rects.length; i++) {
        assert.ok(rects[i].x >= -0.5 && rects[i].y >= -0.5 && rects[i].x + rects[i].w <= 1848.5 && rects[i].y + rects[i].h <= 840.5, mode + ' ' + n + ' bounds ' + JSON.stringify(rects[i]));
        for (j = i + 1; j < rects.length; j++) { assert.ok(!overlaps(rects[i], rects[j]), mode + ' ' + n + ' overlap ' + i + ',' + j); }
      }
    });
  }
});
test('featured layout makes the first rect the largest', function () {
  var r = C.layout(7, 1848, 840, 10, 'featured');
  assert.ok(r[0].w > r[1].w * 1.9 && r[0].h > r[1].h * 1.9);
});

console.log('\n' + passed + ' checks passed' + (process.exitCode ? ', with failures' : ''));
