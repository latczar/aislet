// Unpacks the Zstandard-packed parts of Kiwix .zim files for pc/kiwix.py, on a Python older than 3.14 (which has
// no Zstandard of its own). Needs Node.js 22.15 or newer.
//
// Reads {"limit": bytes, "jobs": [{"file", "pos", "length", "wide", "items": [n, ...]}]} from stdin: each job is one
// packed part of a file, and the items wanted from it. Writes a first line, then for every item of every job
// 8 bytes of length (all ones when it couldn't be unpacked) and the item's bytes.
// It only reads the files it is given, and writes nothing but its answer.
import fs from 'node:fs';
import zlib from 'node:zlib';

if (typeof zlib.zstdDecompressSync !== 'function') {
  process.stderr.write('This Node.js is too old to unpack Zstandard.\n');
  process.exit(3);
}

function write(bytes) {
  for (let at = 0; at < bytes.length;) at += fs.writeSync(1, bytes, at, bytes.length - at);
}

// One item of an unpacked part: the part starts with the list of where its items begin (as blob_of in kiwix.py).
function item(part, wide, number) {
  const size = wide ? 8 : 4;
  const at = (i) => (wide ? Number(part.readBigUInt64LE(i * size)) : part.readUInt32LE(i * size));
  if (part.length < size) throw new Error('cut short');
  const table = at(0);
  if (!Number.isInteger(number) || number < 0 || (number + 2) * size > table || table > part.length) throw new Error('no such item');
  const a = at(number);
  const b = at(number + 1);
  if (!(table <= a && a <= b && b <= part.length)) throw new Error('runs past its part');
  return part.subarray(a, b);
}

const { jobs, limit } = JSON.parse(fs.readFileSync(0, 'utf8'));
write(Buffer.from('AISLET-UNZSTD 1\n'));
const failed = Buffer.alloc(8, 0xff);
const open = new Map();
for (const job of jobs) {
  let part = null;
  try {
    if (!open.has(job.file)) open.set(job.file, fs.openSync(job.file, 'r'));
    const packed = Buffer.alloc(job.length);
    if (fs.readSync(open.get(job.file), packed, 0, job.length, job.pos) !== job.length) throw new Error('short read');
    part = zlib.zstdDecompressSync(packed, { maxOutputLength: limit });
  } catch {
    part = null;
  }
  for (const number of job.items) {
    try {
      const bytes = item(part, job.wide, number);
      const length = Buffer.alloc(8);
      length.writeBigUInt64LE(BigInt(bytes.length));
      write(length);
      write(bytes);
    } catch {
      write(failed);
    }
  }
}
