'use strict';

// "Our Year with Lily" — a private, offline HTML keepsake built from the local
// data files on this PC: memories, diary lines (+ your margin replies),
// Question Jar answers, doodles, little wins and study time. No network, no
// scripts in the output, no external assets: one self-contained HTML file
// written to data/ and opened in your default viewer.
//
// Security: every piece of stored text is HTML-escaped before it touches the
// document; the page carries CSP `default-src 'none'` so it cannot load or run
// anything even if it is later opened in a browser with other tabs around.
const fs = require('node:fs');
const path = require('node:path');

function esc(value) {
  return String(value == null ? '' : value).replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function readJson(file, fallback) {
  try {
    const raw = fs.readFileSync(file, 'utf8');
    if (raw && raw.trim()) return JSON.parse(raw);
  } catch (e) { /* missing or unreadable: fallback */ }
  return fallback;
}

function readText(file) {
  try { return fs.readFileSync(file, 'utf8'); } catch (e) { return ''; }
}

function dateKey(d) {
  const m = String((d && d.getMonth ? d.getMonth() : 0) + 1).padStart(2, '0');
  const day = String(d && d.getDate ? d.getDate() : 1).padStart(2, '0');
  return d.getFullYear() + '-' + m + '-' + day;
}

function prettyDate(dateStr) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(dateStr || ''));
  if (!m) return String(dateStr || '');
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return months[Number(m[2]) - 1] + ' ' + Number(m[3]) + ', ' + m[1];
}

// Parse diary.md ("## YYYY-MM-DD" blocks) - newest first.
function parseDiary(raw) {
  const entries = [];
  let cur = null;
  for (const line of String(raw || '').split(/\r?\n/)) {
    const m = line.match(/^##\s+(\d{4}-\d{2}-\d{2})\s*$/);
    if (m) {
      if (cur && cur.text) entries.push(cur);
      cur = { date: m[1], lines: [] };
      continue;
    }
    if (!cur) continue;
    const t = line.trim();
    if (!t || /^\(one line per day/i.test(t)) continue;
    cur.lines.push(t);
  }
  if (cur && cur.lines.length) entries.push({ date: cur.date, text: cur.lines.join(' ').slice(0, 1200) });
  return entries.reverse();
}

const DOODLE_LABELS = {
  rain: 'rain on the window', heart: 'a heart', cat: 'a little kitty', coffee: 'coffee',
  us: 'you and me', star: 'a gold star', moon: 'the moon', flower: 'a flower', book: 'a book',
  cloud: 'a sleepy cloud', sun: 'the sun', leaf: 'a leaf', tea: 'a cup of tea',
};

function buildYearKeepsake(opts = {}) {
  const root = path.resolve(__dirname, '..');
  const dataDir = opts.dataDir ? path.resolve(opts.dataDir) : path.join(root, 'data');
  const year = Number(opts.year) || new Date().getFullYear();
  const prefix = String(year) + '-';
  const inYear = (dateStr) => String(dateStr || '').startsWith(prefix);

  const memoryFile = process.env.LILY_MEMORY_FILE ? path.resolve(process.env.LILY_MEMORY_FILE) : path.join(dataDir, 'memory.json');
  const diaryFile = process.env.LILY_DIARY_FILE ? path.resolve(process.env.LILY_DIARY_FILE) : path.join(dataDir, 'diary.md');
  const keepsakesFile = process.env.LILY_KEEPSAKES_FILE ? path.resolve(process.env.LILY_KEEPSAKES_FILE) : path.join(dataDir, 'keepsakes.json');
  const sketchFile = process.env.LILY_SKETCH_FILE ? path.resolve(process.env.LILY_SKETCH_FILE) : path.join(dataDir, 'sketchbook.json');
  const notesFile = process.env.LILY_NOTES_FILE ? path.resolve(process.env.LILY_NOTES_FILE) : path.join(dataDir, 'notes.json');
  const studyFile = path.join(dataDir, 'study.json');

  const mem = readJson(memoryFile, { facts: [] });
  const facts = (Array.isArray(mem.facts) ? mem.facts : [])
    .filter((f) => f && typeof f.text === 'string' && f.text.trim() && (!f.ts || inYear(f.ts) || Number.isNaN(Date.parse(f.ts))))
    .map((f) => String(f.text).trim());

  const diary = parseDiary(readText(diaryFile)).filter((e) => inYear(e.date));
  const keeps = readJson(keepsakesFile, { jar: [], replies: [] });
  const replies = new Map();
  for (const r of (Array.isArray(keeps.replies) ? keeps.replies : [])) {
    if (r && inYear(r.date) && typeof r.text === 'string') replies.set(r.date, r.text);
  }
  const jar = (Array.isArray(keeps.jar) ? keeps.jar : [])
    .filter((j) => j && inYear(j.date) && typeof j.answer === 'string' && j.answer.trim())
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));

  const sketchRaw = readJson(sketchFile, { doodles: [] });
  const sketchList = Array.isArray(sketchRaw) ? sketchRaw : (Array.isArray(sketchRaw.doodles) ? sketchRaw.doodles : []);
  const doodles = sketchList
    .filter((d) => d && typeof d.id === 'string' && d.id && (!d.ts || inYear(d.ts)))
    .slice(-60)
    .reverse();

  const notes = readJson(notesFile, { done: [] });
  const done = (Array.isArray(notes.done) ? notes.done : [])
    .filter((d) => d && typeof d.text === 'string' && d.text.trim() && d.at && new Date(d.at).getFullYear() === year)
    .slice(-40)
    .reverse();

  const study = readJson(studyFile, {});
  const totalSessions = Number(study.totalSessions) || 0;
  const streak = Number(study.streak) || 0;

  const stat = (n, label) => '<div class="stat"><b>' + esc(n) + '</b><span>' + esc(label) + '</span></div>';

  const factsHtml = facts.length
    ? '<ul class="plain">' + facts.slice(-40).reverse().map((f) => '<li>' + esc(f) + '</li>').join('') + '</ul>'
    : '<p class="empty">still being written.</p>';

  const diaryHtml = diary.length
    ? diary.map((e) => {
      const reply = replies.get(e.date);
      return '<div class="entry"><div class="date">' + esc(prettyDate(e.date)) + '</div>'
        + '<div class="line">' + esc(e.text) + '</div>'
        + (reply ? '<div class="reply"><span>you wrote back:</span> ' + esc(reply) + '</div>' : '')
        + '</div>';
    }).join('')
    : '<p class="empty">no diary pages this year yet.</p>';

  const jarHtml = jar.length
    ? jar.map((j) => '<div class="entry"><div class="date">' + esc(prettyDate(j.date)) + '</div>'
      + '<div class="line">' + esc(j.question) + '</div>'
      + '<div class="reply"><span>you:</span> ' + esc(j.answer) + '</div></div>').join('')
    : '<p class="empty">the jar is still waiting for its first answer.</p>';

  const doodlesHtml = doodles.length
    ? '<div class="doodles">' + doodles.map((d) => {
      const label = DOODLE_LABELS[d.id] || d.id;
      const when = d.ts ? prettyDate(String(d.ts).slice(0, 10)) : '';
      return '<div class="doodle"><b>' + esc(label) + '</b>'
        + (d.caption ? '<span>' + esc(d.caption) + '</span>' : '')
        + (when ? '<em>' + esc(when) + '</em>' : '') + '</div>';
    }).join('') + '</div>'
    : '<p class="empty">the sketchbook is still blank.</p>';

  const doneHtml = done.length
    ? '<ul class="plain">' + done.map((d) => '<li>' + esc(d.text) + '</li>').join('') + '</ul>'
    : '<p class="empty">little wins will collect here.</p>';

  const html = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">'
    + '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'">'
    + '<meta name="viewport" content="width=device-width, initial-scale=1">'
    + '<title>Our Year with Lily — ' + esc(year) + '</title>'
    + '<style>'
    + ':root{color-scheme:dark}*{box-sizing:border-box}'
    + 'body{margin:0;background:#0f1320;color:#e8ecf5;font:16px/1.6 "Segoe UI",system-ui,sans-serif;padding:32px 18px 56px}'
    + 'main{max-width:820px;margin:0 auto}'
    + 'header{text-align:center;margin-bottom:28px}'
    + 'header .lamp{width:42px;height:42px;margin:0 auto 10px;border-radius:50%;background:radial-gradient(circle at 50% 45%,#ffe6a8,#e8b25c 55%,rgba(232,178,92,0) 72%);box-shadow:0 0 42px rgba(255,214,140,.45)}'
    + 'h1{font-size:30px;margin:0 0 6px;letter-spacing:.3px}header p{margin:0;color:#aab6cc;font-size:14px}'
    + '.stats{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin:22px 0 8px}'
    + '.stat{min-width:110px;padding:10px 14px;border-radius:12px;background:rgba(255,255,255,.05);border:1px solid rgba(255,255,255,.1)}'
    + '.stat b{display:block;font-size:22px;color:#ffe6a8}.stat span{font-size:12px;color:#aab6cc}'
    + 'section{margin:26px 0;padding:18px 20px;border-radius:14px;background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09)}'
    + 'h2{font-size:17px;margin:0 0 12px;color:#cfe0ff;letter-spacing:.4px}'
    + '.plain{margin:0;padding-left:20px}.plain li{margin:5px 0}'
    + '.entry{padding:10px 0;border-bottom:1px solid rgba(255,255,255,.08)}.entry:last-child{border-bottom:none}'
    + '.date{font-size:11px;letter-spacing:.8px;text-transform:uppercase;color:#8fa0bd;margin-bottom:2px}'
    + '.line{color:#eef3fc}'
    + '.reply{margin-top:5px;padding:6px 10px;border-left:3px solid rgba(255,224,130,.55);background:rgba(255,224,130,.07);border-radius:0 8px 8px 0;color:#ffeec2;font-size:14px}'
    + '.reply span{color:#c9b27a;font-size:12px;text-transform:uppercase;letter-spacing:.5px;margin-right:4px}'
    + '.doodles{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:8px}'
    + '.doodle{padding:9px 11px;border-radius:10px;background:rgba(255,230,168,.08);border:1px solid rgba(255,230,168,.22);color:#ffe6a8;display:flex;flex-direction:column;gap:1px}'
    + '.doodle span{color:#e8ecf5;font-size:13px}.doodle em{color:#8fa0bd;font-size:11px;font-style:normal}'
    + '.empty{color:#8fa0bd;font-style:italic;margin:0}'
    + 'footer{text-align:center;color:#7f8ea9;font-size:12px;margin-top:30px}'
    + '@media print{body{background:#fff;color:#111}section,.stat{background:#fff;border-color:#ddd}h2{color:#333}.line{color:#111}.reply{color:#333}}'
    + '</style></head><body><main>'
    + '<header><div class="lamp"></div><h1>Our Year with Lily</h1><p>' + esc(year) + ' · a little keepsake from this PC</p>'
    + '<div class="stats">'
    + stat(diary.length, 'diary pages')
    + stat(jar.length, 'jar answers')
    + stat(doodles.length, 'doodles')
    + stat(done.length, 'little wins')
    + stat(totalSessions, 'focus sessions')
    + '</div></header>'
    + '<section><h2>Little things I remember</h2>' + factsHtml + '</section>'
    + '<section><h2>From my diary</h2>' + diaryHtml + '</section>'
    + '<section><h2>The Question Jar</h2>' + jarHtml + '</section>'
    + '<section><h2>Doodles</h2>' + doodlesHtml + '</section>'
    + '<section><h2>Little wins</h2>' + doneHtml + '</section>'
    + '<footer>Made locally with Lily on this PC — nothing here was uploaded anywhere.'
    + (streak > 0 ? ' Focus streak: ' + esc(streak) + ' day' + (streak === 1 ? '' : 's') + '.' : '') + '</footer>'
    + '</main></body></html>\n';

  const name = 'our-year-' + year + '.html';
  return { name, file: path.join(dataDir, name), html };
}

module.exports = { buildYearKeepsake, parseDiary, esc };
