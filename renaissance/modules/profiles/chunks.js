'use strict';
// Reads a file one chunk at a time so a large video never sits in memory whole
// (the app has to stay light on a 4 GB PC).

const fs = require('fs/promises');

async function readChunk(filePath, start, length) {
  const fh = await fs.open(filePath, 'r');
  try {
    const buf = Buffer.alloc(length);
    const { bytesRead } = await fh.read(buf, 0, length, start);
    return bytesRead === length ? buf : buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
}

async function fileSize(filePath) {
  return (await fs.stat(filePath)).size;
}

const MIME = { '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.webm': 'video/webm', '.m4v': 'video/mp4', '.avi': 'video/x-msvideo', '.mkv': 'video/x-matroska' };
function mimeFor(filePath) {
  const m = /\.[a-z0-9]+$/i.exec(filePath);
  return (m && MIME[m[0].toLowerCase()]) || 'video/mp4';
}

module.exports = { readChunk, fileSize, mimeFor };
