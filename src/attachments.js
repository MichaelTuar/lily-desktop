'use strict';

// File-attachment reader for the chat window (runs in Electron's main process).
// The renderer sends only the file name, MIME type and bytes - never a path -
// so nothing here can be used to read arbitrary files off disk.
//
// Supported today:
//   - plain text / Markdown / CSV / JSON / code / logs (auto-detected too)
//   - HTML (tags stripped) and RTF (basic control-word decoder)
//   - PDF (selectable text via pdf-parse)
//   - Word .docx / .docm and OpenDocument .odt (ZIP + XML, no extra deps)
//   - images (PNG/JPEG kept as-is; others converted/resized via nativeImage)
// Extracted text is capped per file so one huge book cannot flood the model.

const path = require('node:path');
const zlib = require('node:zlib');

const MAX_FILE_BYTES = 25 * 1024 * 1024; // per attached file
const MAX_TEXT_CHARS = 20000; // per attached text document
const MAX_IMAGE_DIM = 1600; // downscale larger images before sending to the model
const MAX_IMAGE_BYTES = 6 * 1024 * 1024;

let cachedNativeImage;
function getNativeImage() {
  if (cachedNativeImage !== undefined) return cachedNativeImage;
  cachedNativeImage = null;
  try {
    // In Electron's main process require('electron') is the API object; in a
    // plain Node test run it is only the binary path, so guard the shape.
    const electron = require('electron');
    if (electron && typeof electron === 'object' && electron.nativeImage) {
      cachedNativeImage = electron.nativeImage;
    }
  } catch (e) {}
  return cachedNativeImage;
}

let idCounter = 0;
function nextId() {
  idCounter = (idCounter + 1) % 100000;
  return 'att-' + Date.now().toString(36) + '-' + idCounter.toString(36);
}

function formatBytes(n) {
  const bytes = Number(n) || 0;
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(bytes < 10240 ? 1 : 0) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(1) + ' MB';
}

function sanitizeName(raw) {
  let name = String(raw == null ? '' : raw);
  // Browsers send just the base name, but never trust that blindly.
  name = name.replace(/\\/g, '/');
  name = name.slice(name.lastIndexOf('/') + 1);
  name = name.replace(/[\u0000-\u001f<>:"|?*]+/g, '_').trim();
  if (name.length > 180) {
    const ext = path.extname(name).slice(0, 16);
    name = name.slice(0, 180 - ext.length) + ext;
  }
  return name || 'file';
}

function toBuffer(data) {
  if (data == null) return null;
  if (Buffer.isBuffer(data)) return data;
  if (data instanceof ArrayBuffer) return Buffer.from(data);
  if (ArrayBuffer.isView(data)) return Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  if (typeof data === 'string') return Buffer.from(data, 'base64');
  if (Array.isArray(data)) return Buffer.from(data);
  if (data && data.type === 'Buffer' && Array.isArray(data.data)) return Buffer.from(data.data);
  // Some Electron contextBridge versions turn typed arrays into array-like objects.
  if (data && typeof data === 'object' && typeof data.length === 'number' && data.length >= 0) {
    const out = Buffer.allocUnsafe(data.length);
    for (let i = 0; i < data.length; i++) out[i] = Number(data[i]) & 0xff;
    return out;
  }
  return null;
}

// --- Text helpers -----------------------------------------------------------

function normalizeNewlines(s) {
  return String(s == null ? '' : s).replace(/\r\n?/g, '\n');
}

function cleanText(text) {
  return normalizeNewlines(text)
    .replace(/\u0000/g, '')
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function clampText(clean, max) {
  const chars = clean.length;
  if (chars <= max) return { text: clean, chars, truncated: false };
  let cut = clean.slice(0, max);
  const ws = cut.lastIndexOf(' ');
  if (ws > max * 0.8) cut = cut.slice(0, ws);
  return { text: cut.replace(/\s+$/, ''), chars, truncated: true };
}

function decodeText(buf) {
  if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
    return buf.subarray(3).toString('utf8');
  }
  if (buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe) {
    return buf.subarray(2).toString('utf16le');
  }
  if (buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff) {
    const even = (buf.length - 2) & ~1;
    const b = Buffer.from(buf.subarray(2, 2 + even));
    for (let i = 0; i + 1 < b.length; i += 2) {
      const t = b[i];
      b[i] = b[i + 1];
      b[i + 1] = t;
    }
    return b.toString('utf16le');
  }
  const s = buf.toString('utf8');
  // Old Windows text files are often Windows-1252, which turns into many
  // replacement characters when decoded as UTF-8. Fall back when that happens.
  const n = Math.min(s.length, 40000);
  let bad = 0;
  for (let i = 0; i < n; i++) if (s.charCodeAt(i) === 0xfffd) bad++;
  if (bad > 0 && bad / n >= 0.01) {
    try { return new TextDecoder('windows-1252').decode(buf); } catch (e) {}
  }
  return s;
}

function looksLikeText(buf) {
  if (buf.length >= 2 && ((buf[0] === 0xff && buf[1] === 0xfe) || (buf[0] === 0xfe && buf[1] === 0xff))) {
    return true;
  }
  const n = Math.min(buf.length, 8192);
  if (n === 0) return false;
  let suspicious = 0;
  for (let i = 0; i < n; i++) {
    const b = buf[i];
    if (b === 0) return false;
    if (b < 7 || (b > 13 && b < 32 && b !== 27)) suspicious++;
  }
  return suspicious / n < 0.02;
}

function decodeEntities(s) {
  return String(s || '')
    .replace(/&#x([0-9a-fA-F]+);/g, (m, h) => {
      const code = parseInt(h, 16);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&#(\d+);/g, (m, d) => {
      const code = parseInt(d, 10);
      return Number.isFinite(code) && code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : m;
    })
    .replace(/&nbsp;/gi, ' ')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&apos;/gi, "'")
    .replace(/&mdash;/gi, '\u2014')
    .replace(/&ndash;/gi, '\u2013')
    .replace(/&hellip;/gi, '\u2026')
    .replace(/&rsquo;/gi, '\u2019')
    .replace(/&lsquo;/gi, '\u2018')
    .replace(/&rdquo;/gi, '\u201d')
    .replace(/&ldquo;/gi, '\u201c')
    .replace(/&amp;/gi, '&');
}

function htmlToText(html) {
  let s = normalizeNewlines(html);
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<(script|style|noscript|template|svg)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, '');
  s = s.replace(/<br\s*\/?>/gi, '\n');
  s = s.replace(/<\/(p|div|section|article|header|footer|li|tr|h[1-6]|blockquote|pre|table|ul|ol|dt|dd)\s*>/gi, '\n');
  s = s.replace(/<(?:hr|hr\/)\s*>/gi, '\n');
  s = s.replace(/<li\b[^>]*>/gi, '- ');
  s = s.replace(/<\/t[dh]\s*>/gi, '\t');
  s = s.replace(/<[^>]+>/g, '');
  return decodeEntities(s);
}

// --- RTF (basic) ------------------------------------------------------------
let cp1252Decoder = null;
function rtfHex(hex) {
  try {
    if (!cp1252Decoder) cp1252Decoder = new TextDecoder('windows-1252');
    return cp1252Decoder.decode(Uint8Array.of(parseInt(hex, 16)));
  } catch (e) {
    return String.fromCharCode(parseInt(hex, 16));
  }
}

function rtfToText(src) {
  const skipGroups = new Set([
    'fonttbl', 'colortbl', 'stylesheet', 'info', 'pict', 'object', 'header', 'headerl', 'headerr',
    'footer', 'footerl', 'footerr', 'listtable', 'listoverridetable', 'rsidtbl', 'generator',
    'xmlnstbl', 'themedata', 'colorschememapping', 'latentstyles', 'datastore', 'fldinst',
    'filetbl', 'revtbl', 'pgdsctbl', 'bkmkstart', 'bkmkend', 'listtext', 'pntext', 'shp', 'shpinst',
  ]);
  const out = [];
  const stack = [];
  let skip = false;
  let ucSkip = 1;
  let pendingSkip = 0;
  let i = 0;
  const n = src.length;
  while (i < n) {
    const ch = src[i];
    if (ch === '{') { stack.push(skip); i++; continue; }
    if (ch === '}') { if (stack.length) skip = stack.pop(); i++; continue; }
    if (ch === '\\') {
      const rest = src.slice(i, i + 40);
      const m = /^\\([a-zA-Z]+)(-?\d+)? ?/.exec(rest);
      if (m) {
        const word = m[1];
        i += m[0].length;
        if (skipGroups.has(word)) { skip = true; continue; }
        if (word === 'uc') { ucSkip = m[2] != null ? parseInt(m[2], 10) : 1; continue; }
        if (word === 'u') {
          let code = parseInt(m[2] || '0', 10);
          if (!Number.isFinite(code)) code = 0;
          if (code < 0) code += 65536;
          if (!skip) out.push(String.fromCharCode(code));
          pendingSkip = ucSkip;
          continue;
        }
        if (skip) continue;
        if (word === 'par' || word === 'line') out.push('\n');
        else if (word === 'tab') out.push('\t');
        else if (word === 'emdash') out.push('\u2014');
        else if (word === 'endash') out.push('\u2013');
        else if (word === 'lquote') out.push('\u2018');
        else if (word === 'rquote') out.push('\u2019');
        else if (word === 'ldblquote') out.push('\u201c');
        else if (word === 'rdblquote') out.push('\u201d');
        else if (word === 'bullet') out.push('\u2022');
        continue;
      }
      const sym = src[i + 1];
      i += 2;
      if (sym === undefined) break;
      if (sym === '\\' || sym === '{' || sym === '}') { if (!skip) out.push(sym); }
      else if (sym === '~') { if (!skip) out.push(' '); }
      else if (sym === '_') { if (!skip) out.push('-'); }
      else if (sym === "'") {
        const hex = src.slice(i, i + 2);
        i += 2;
        if (!skip && /^[0-9a-fA-F]{2}$/.test(hex)) out.push(rtfHex(hex));
      } else if (sym === '*') {
        skip = true;
      } else if (sym === '\n' || sym === '\r') {
        if (!skip) out.push('\n');
      }
      continue;
    }
    i++;
    if (ch === '\r') continue;
    if (ch === '\n' && !skip) { /* source formatting newline inside RTF */ }
    if (pendingSkip > 0) { pendingSkip--; continue; }
    if (!skip) out.push(ch);
  }
  return out.join('');
}

// --- ZIP reader (Docx / ODT are ZIP archives) --------------------------------
function readZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new Error('not a ZIP archive');
  let eocd = -1;
  const minPos = Math.max(0, buf.length - 65557);
  for (let i = buf.length - 22; i >= minPos; i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a valid ZIP archive (missing end record)');
  let count = buf.readUInt16LE(eocd + 10);
  let cdOffset = buf.readUInt32LE(eocd + 16);
  // ZIP64 archives: locate the ZIP64 end-of-central-directory record.
  if (count === 0xffff || cdOffset === 0xffffffff) {
    const loc = eocd - 20;
    if (loc >= 0 && buf.readUInt32LE(loc) === 0x07064b50) {
      const z64 = Number(buf.readBigUInt64LE(loc + 8));
      if (z64 >= 0 && z64 + 56 <= buf.length && buf.readUInt32LE(z64) === 0x06064b50) {
        count = Number(buf.readBigUInt64LE(z64 + 32));
        cdOffset = Number(buf.readBigUInt64LE(z64 + 48));
      }
    }
  }
  const entries = new Map();
  let p = cdOffset;
  for (let k = 0; k < count; k++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== 0x02014b50) break;
    const flags = buf.readUInt16LE(p + 8);
    const method = buf.readUInt16LE(p + 10);
    let compSize = buf.readUInt32LE(p + 20);
    let uncompSize = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    let localOff = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    // ZIP64 extended information extra field (0x0001) overrides 32-bit sizes.
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || localOff === 0xffffffff) {
      let e = p + 46 + nameLen;
      const eEnd = e + extraLen;
      while (e + 4 <= eEnd) {
        const id = buf.readUInt16LE(e);
        const size = buf.readUInt16LE(e + 2);
        if (id === 0x0001) {
          let q = e + 4;
          if (uncompSize === 0xffffffff && q + 8 <= e + 4 + size) { uncompSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (compSize === 0xffffffff && q + 8 <= e + 4 + size) { compSize = Number(buf.readBigUInt64LE(q)); q += 8; }
          if (localOff === 0xffffffff && q + 8 <= e + 4 + size) { localOff = Number(buf.readBigUInt64LE(q)); q += 8; }
          break;
        }
        e += 4 + size;
      }
    }
    entries.set(name, { name, flags, method, compSize, uncompSize, localOff });
    p += 46 + nameLen + extraLen + commentLen;
  }
  function read(name) {
    const e = entries.get(name);
    if (!e) return null;
    const lo = e.localOff;
    if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) throw new Error('damaged ZIP entry');
    const nameLen = buf.readUInt16LE(lo + 26);
    const extraLen = buf.readUInt16LE(lo + 28);
    const start = lo + 30 + nameLen + extraLen;
    if (start + e.compSize > buf.length) throw new Error('truncated ZIP entry');
    const comp = buf.subarray(start, start + e.compSize);
    if (e.method === 0) return Buffer.from(comp);
    if (e.method === 8) {
      try {
        return zlib.inflateRawSync(comp, { maxOutputLength: 64 * 1024 * 1024 });
      } catch (err) {
        throw new Error('could not unpack the document (damaged or unsupported compression)');
      }
    }
    throw new Error('unsupported ZIP compression method ' + e.method);
  }
  return {
    names: Array.from(entries.keys()),
    find: (test) => Array.from(entries.keys()).find(test) || null,
    read,
  };
}

// --- Office documents --------------------------------------------------------
function docxXmlToText(xml) {
  const lines = [];
  const paraRe = /<w:p\b[^>]*?(\/>|>([\s\S]*?)<\/w:p>)/g;
  let m;
  while ((m = paraRe.exec(xml))) {
    const body = m[2] || '';
    if (!body) { lines.push(''); continue; }
    let line = '';
    const tokRe = /<w:(t|tab|br|cr|noBreakHyphen|softHyphen|sym)\b([^>]*?)(?:\/>|>([\s\S]*?)<\/w:\1>)/g;
    let t;
    while ((t = tokRe.exec(body))) {
      const tag = t[1];
      if (tag === 't') line += decodeEntities(t[3] || '');
      else if (tag === 'tab') line += '\t';
      else if (tag === 'br' || tag === 'cr') line += '\n';
      else if (tag === 'noBreakHyphen') line += '-';
      else if (tag === 'sym') {
        const cm = /w:char="([0-9A-Fa-f]+)"/.exec(t[2] || '');
        if (cm) {
          const code = parseInt(cm[1], 16);
          if (Number.isFinite(code) && code > 0) {
            line += String.fromCharCode(code >= 0xf000 && code <= 0xf0ff ? code - 0xf000 : code);
          }
        }
      }
    }
    lines.push(line);
  }
  return lines.join('\n');
}

function extractDocx(buf) {
  let zip;
  try { zip = readZip(buf); } catch (e) { throw new Error('This does not look like a valid Word .docx file.'); }
  const mainName = zip.names.find((n) => n.toLowerCase() === 'word/document.xml')
    || zip.find((n) => /(^|\/)word\/document\.xml$/i.test(n));
  if (!mainName) throw new Error('This .docx file is missing its main document part.');
  const xml = zip.read(mainName).toString('utf8');
  let text = docxXmlToText(xml);
  // Footnote/endnote text is occasionally useful; append it when present.
  for (const extraName of ['word/footnotes.xml', 'word/endnotes.xml']) {
    const real = zip.names.find((n) => n.toLowerCase() === extraName);
    if (!real) continue;
    try {
      const extra = docxXmlToText(zip.read(real).toString('utf8')).trim();
      if (extra) text += '\n\n' + extra;
    } catch (e) {}
  }
  return text;
}

function odtXmlToText(xml) {
  let s = xml;
  s = s.replace(/<text:(p|h)\b[^>]*\/>/g, '\n');
  s = s.replace(/<\/text:(p|h)\s*>/g, '\n');
  s = s.replace(/<text:tab\b[^>]*\/>/g, '\t');
  s = s.replace(/<text:line-break\b[^>]*\/>/g, '\n');
  s = s.replace(/<text:s\b[^>]*\/>/g, ' ');
  s = s.replace(/<text:s\b[^>]*text:c="(\d+)"[^>]*\/>/g, (_m, c) => ' '.repeat(Math.min(20, parseInt(c, 10) || 1)));
  s = s.replace(/<[^>]+>/g, '');
  return decodeEntities(s);
}

function extractOdt(buf) {
  let zip;
  try { zip = readZip(buf); } catch (e) { throw new Error('This does not look like a valid OpenDocument .odt file.'); }
  const contentName = zip.find((n) => n.toLowerCase() === 'content.xml');
  if (!contentName) throw new Error('This .odt file is missing its content part.');
  return odtXmlToText(zip.read(contentName).toString('utf8'));
}

// --- PDF ---------------------------------------------------------------------
async function extractPdf(buf) {
  let pdfParse;
  try { pdfParse = require('pdf-parse'); } catch (e) { throw new Error('PDF reading is not available (pdf-parse is missing).'); }
  let data;
  try {
    data = await pdfParse(buf);
  } catch (err) {
    const msg = String((err && err.message) || '');
    if (/password|encrypt/i.test(msg)) throw new Error('This PDF is password-protected, so it cannot be read.');
    throw new Error('Could not read this PDF (it may be damaged or use an unsupported format).');
  }
  const text = cleanText(data && data.text);
  if (!text) {
    throw new Error('This PDF has no selectable text (scanned/image PDFs are not supported yet).');
  }
  return { text, pages: Number(data && data.numpages) || undefined };
}

// --- Images ------------------------------------------------------------------
function sniffImageMime(buf) {
  if (buf.length >= 8 && buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'image/png';
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  if (buf.length >= 6 && buf.subarray(0, 4).toString('ascii') === 'GIF8') return 'image/gif';
  if (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) return 'image/bmp';
  if (buf.length >= 12 && buf.subarray(0, 4).toString('ascii') === 'RIFF' && buf.subarray(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  return '';
}

async function prepareImage(buf, name, detectedMime) {
  const nativeImage = getNativeImage();
  if (!nativeImage) throw new Error('Image reading is not available right now.');
  let img;
  try { img = nativeImage.createFromBuffer(buf); } catch (e) { img = null; }
  if (!img || img.isEmpty()) {
    throw new Error('Could not read this image. Try saving it as PNG or JPEG.');
  }
  let size = img.getSize();
  let width = size.width || 0;
  let height = size.height || 0;
  const maxDim = Math.max(width, height);

  // Small PNG/JPEG files can go through untouched (fast, lossless).
  if ((detectedMime === 'image/png' || detectedMime === 'image/jpeg')
      && buf.length <= MAX_IMAGE_BYTES && maxDim > 0 && maxDim <= MAX_IMAGE_DIM) {
    return {
      kind: 'image',
      label: 'image',
      mime: detectedMime,
      imageBase64: buf.toString('base64'),
      width,
      height,
      converted: false,
    };
  }

  // Otherwise resize and re-encode so requests stay small and decodable.
  let out = img;
  if (maxDim > MAX_IMAGE_DIM) {
    const scale = MAX_IMAGE_DIM / maxDim;
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    try { out = img.resize({ width: w, height: h, quality: 'best' }); } catch (e) { out = img; }
    const ns = out.getSize();
    width = ns.width || w;
    height = ns.height || h;
  }
  let png = detectedMime === 'image/png';
  let encoded = png ? out.toPNG() : out.toJPEG(90);
  let mime = png ? 'image/png' : 'image/jpeg';
  if (!encoded || encoded.length === 0 || encoded.length > MAX_IMAGE_BYTES * 1.6) {
    // Too big even after resize (or PNG failed): use JPEG.
    encoded = out.toJPEG(85);
    mime = 'image/jpeg';
  }
  if (!encoded || encoded.length === 0) throw new Error('Could not convert this image for viewing.');
  return {
    kind: 'image',
    label: 'image',
    mime,
    imageBase64: encoded.toString('base64'),
    width,
    height,
    converted: true,
    convertedFrom: detectedMime || undefined,
  };
}

// --- Entry point -------------------------------------------------------------
const TEXT_EXTS = new Set([
  'txt', 'text', 'md', 'markdown', 'mdown', 'csv', 'tsv', 'json', 'jsonl', 'ndjson', 'xml', 'yaml', 'yml',
  'log', 'ini', 'cfg', 'conf', 'toml', 'env', 'properties', 'srt', 'vtt', 'tex', 'rst', 'adoc', 'nfo',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'pyw', 'java', 'c', 'h', 'cc', 'cpp', 'cxx', 'hpp', 'hh',
  'cs', 'go', 'rs', 'rb', 'php', 'pl', 'lua', 'r', 'swift', 'kt', 'kts', 'scala', 'dart', 'sh', 'bash',
  'zsh', 'bat', 'cmd', 'ps1', 'psm1', 'vbs', 'sql', 'css', 'scss', 'sass', 'less', 'graphql', 'gql',
  'vue', 'svelte', 'dockerfile', 'makefile', 'gitignore', 'editorconfig', 'pem', 'crt', 'asc', 'svg',
]);
const HTML_EXTS = new Set(['html', 'htm', 'xhtml']);
const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tif', 'tiff', 'avif', 'ico']);

function describeExt(ext) {
  return ext ? '.' + ext : 'file';
}

async function extractAttachment(payload) {
  try {
    const p = payload && typeof payload === 'object' ? payload : {};
    const name = sanitizeName(p.name);
    const declaredType = String(p.type || '').toLowerCase().split(';')[0].trim();
    const buf = toBuffer(p.data);
    if (!buf) return { ok: false, error: 'No file data was received.' };
    if (buf.length === 0) return { ok: false, error: 'That file is empty.' };
    if (buf.length > MAX_FILE_BYTES) {
      return { ok: false, error: 'That file is too big (max ' + Math.round(MAX_FILE_BYTES / (1024 * 1024)) + ' MB).' };
    }
    const ext = path.extname(name).toLowerCase().replace(/^\./, '');
    const base = { id: nextId(), name, size: buf.length };

    const imageMime = sniffImageMime(buf);
    const isPdfMagic = buf.subarray(0, 5).toString('ascii') === '%PDF-';
    const isZipMagic = buf.length >= 4 && buf[0] === 0x50 && buf[1] === 0x4b && buf[2] === 0x03 && buf[3] === 0x04;

    // SVG is really XML text; treat it as a text file.
    if (ext === 'svg' || declaredType === 'image/svg+xml') {
      const clean = cleanText(decodeText(buf));
      const cut = clampText(clean, MAX_TEXT_CHARS);
      return { ok: true, attachment: { ...base, kind: 'text', label: 'SVG (as text)', ...cut } };
    }

    // 1) Images (by magic bytes first, then by extension / declared type).
    if (imageMime || IMAGE_EXTS.has(ext) || declaredType.startsWith('image/')) {
      const mime = imageMime || declaredType || '';
      try {
        const img = await prepareImage(buf, name, mime);
        return { ok: true, attachment: { ...base, ...img } };
      } catch (err) {
        return { ok: false, error: (err && err.message) || 'Could not read this image.' };
      }
    }

    // 2) PDF.
    if (isPdfMagic || ext === 'pdf' || declaredType === 'application/pdf') {
      const { text, pages } = await extractPdf(buf);
      const cut = clampText(cleanText(text), MAX_TEXT_CHARS);
      return { ok: true, attachment: { ...base, kind: 'pdf', label: 'PDF document', pages, ...cut } };
    }

    // 3) ZIP-based office documents.
    if (isZipMagic || ext === 'docx' || ext === 'docm' || ext === 'odt') {
      let zip = null;
      try { zip = readZip(buf); } catch (e) {}
      if (zip) {
        const docxPart = zip.names.find((n) => /(^|\/)word\/document\.xml$/i.test(n));
        const odtPart = zip.names.find((n) => n.toLowerCase() === 'content.xml');
        const isOdtMime = zip.names.includes('mimetype');
        if (docxPart) {
          const clean = cleanText(extractDocx(buf));
          if (!clean) throw new Error('This Word document appears to have no text.');
          const cut = clampText(clean, MAX_TEXT_CHARS);
          return { ok: true, attachment: { ...base, kind: 'word', label: 'Word document', ...cut } };
        }
        if (odtPart && (isOdtMime || ext === 'odt')) {
          const clean = cleanText(extractOdt(buf));
          if (!clean) throw new Error('This OpenDocument file appears to have no text.');
          const cut = clampText(clean, MAX_TEXT_CHARS);
          return { ok: true, attachment: { ...base, kind: 'odt', label: 'OpenDocument text', ...cut } };
        }
      }
      if (ext === 'docx' || ext === 'docm') throw new Error('This does not look like a valid Word .docx file.');
      if (ext === 'odt') throw new Error('This does not look like a valid OpenDocument .odt file.');
      // Some other ZIP: fall through to text/unsupported handling.
    }

    // 4) Old binary Word documents.
    if (ext === 'doc' && !looksLikeText(buf)) {
      throw new Error('Old Word .doc files are not supported. Save it as .docx or PDF and try again.');
    }

    // 5) RTF.
    if (ext === 'rtf' || declaredType === 'application/rtf' || declaredType === 'text/rtf'
        || buf.subarray(0, 5).toString('ascii') === '{\\rtf') {
      const clean = cleanText(rtfToText(buf.toString('latin1')));
      const cut = clampText(clean, MAX_TEXT_CHARS);
      return { ok: true, attachment: { ...base, kind: 'rtf', label: 'RTF document', ...cut } };
    }

    // 6) HTML.
    if (HTML_EXTS.has(ext) || declaredType === 'text/html') {
      const clean = cleanText(htmlToText(decodeText(buf)));
      const cut = clampText(clean, MAX_TEXT_CHARS);
      return { ok: true, attachment: { ...base, kind: 'text', label: 'HTML page (as text)', ...cut } };
    }

    // 7) Plain text / code / data files.
    if (TEXT_EXTS.has(ext) || declaredType.startsWith('text/') || looksLikeText(buf)) {
      if (!looksLikeText(buf) && !declaredType.startsWith('text/')) {
        throw new Error('This file does not look like readable text.');
      }
      const raw = decodeText(buf);
      const clean = cleanText(raw);
      const cut = clampText(clean, MAX_TEXT_CHARS);
      return { ok: true, attachment: { ...base, kind: 'text', label: 'text file', ...cut } };
    }

    throw new Error('This file type (' + describeExt(ext) + ') is not supported yet. Try text or code files, PDF, Word .docx, or images.');
  } catch (err) {
    return { ok: false, error: (err && err.message) || 'Could not read that file.' };
  }
}

module.exports = {
  extractAttachment,
  // Exported for tests:
  MAX_FILE_BYTES,
  MAX_TEXT_CHARS,
  cleanText,
  decodeText,
  htmlToText,
  rtfToText,
  readZip,
  docxXmlToText,
  odtXmlToText,
  prepareImage,
  formatBytes,
};
