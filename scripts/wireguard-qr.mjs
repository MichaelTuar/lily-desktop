#!/usr/bin/env node
// ============================================================================
//  wireguard-qr.mjs - turn one WireGuard config file into a PNG QR code
// ============================================================================
//  Called by scripts/wireguard-setup.ps1 (the user-facing helper is
//  ..\wireguard-setup.bat). Everything happens locally: the config text is
//  read from disk, encoded into a QR code with the vendored MIT library in
//  scripts\vendor\, and written as a grayscale PNG using Node's built-in
//  zlib. No network access, no npm dependency, and the config text (which
//  contains a private key) is never printed to the console.
//
//  Usage:  node scripts\wireguard-qr.mjs <config-file> <output.png>
//
//  The encoded text is the exact config file contents with CRLF normalized
//  to LF - the same text the WireGuard phone app expects from a QR scan.
// ============================================================================
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const qrcode = require('./vendor/qrcode-generator.js');

function fail(message) {
  console.error(`wireguard-qr: ${message}`);
  process.exit(1);
}

const [, , inFile, outFile] = process.argv;
if (!inFile || !outFile) {
  fail('usage: node wireguard-qr.mjs <config-file> <output.png>');
}

let text;
try {
  text = fs.readFileSync(inFile, 'utf8').replace(/\r\n/g, '\n');
} catch (err) {
  fail(`cannot read config file: ${err.message}`);
}
if (!text.trim()) fail('config file is empty');

// --- QR matrix ---------------------------------------------------------------
const QR_ERROR_CORRECTION = 'M'; // ~15% recovery; plenty for a screen scan
let qr;
try {
  qr = qrcode(0, QR_ERROR_CORRECTION); // 0 = pick the smallest version that fits
  qr.addData(text, 'Byte');
  qr.make();
} catch (err) {
  fail(`QR encoding failed: ${err.message}`);
}

const modules = qr.getModuleCount();
const QUIET_ZONE = 4; // modules of white border required by the QR spec
const MAX_IMAGE = 720;
const scale = Math.max(6, Math.floor(MAX_IMAGE / (modules + QUIET_ZONE * 2)));
const size = (modules + QUIET_ZONE * 2) * scale;

// 8-bit grayscale pixels: 255 = white, 0 = black.
const pixels = Buffer.alloc(size * size, 255);
for (let row = 0; row < modules; row++) {
  for (let col = 0; col < modules; col++) {
    if (!qr.isDark(row, col)) continue;
    const x0 = (col + QUIET_ZONE) * scale;
    const y0 = (row + QUIET_ZONE) * scale;
    for (let y = 0; y < scale; y++) {
      pixels.fill(0, (y0 + y) * size + x0, (y0 + y) * size + x0 + scale);
    }
  }
}

// --- Minimal PNG writer (8-bit grayscale, no interlace) ----------------------
const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typed = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(typed), 0);
  return Buffer.concat([length, typed, crc]);
}

function encodeGrayscalePng(width, height, gray) {
  // Every scanline is prefixed with filter type 0 (none).
  const raw = Buffer.alloc((width + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (width + 1)] = 0;
    gray.copy(raw, y * (width + 1) + 1, y * width, (y + 1) * width);
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 0; // color type: grayscale
  ihdr[10] = 0; // compression
  ihdr[11] = 0; // filter method
  ihdr[12] = 0; // no interlace
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

try {
  fs.mkdirSync(path.dirname(path.resolve(outFile)), { recursive: true });
  fs.writeFileSync(outFile, encodeGrayscalePng(size, size, pixels));
} catch (err) {
  fail(`cannot write PNG: ${err.message}`);
}
