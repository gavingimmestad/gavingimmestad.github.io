// What a JPEG, PNG or WebP says beyond what it shows, and a copy without it. The same work as opsec's metadata.py.
// Nothing is recompressed: the picture's own bytes are copied, and the rest is left out.

class CannotClean extends Error { name = 'CannotClean'; }

const latin = (bytes) => Array.from(bytes, (byte) => String.fromCharCode(byte)).join('');
const raw = (text) => Uint8Array.from(text, (c) => c.charCodeAt(0));
const is = (bytes, at, text) => at + text.length <= bytes.length && latin(bytes.subarray(at, at + text.length)) === text;
const view = (bytes) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

function join(parts) {
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) { out.set(part, at); at += part.length; }
  return out;
}

const u32 = (n, little) => { const out = new Uint8Array(4); view(out).setUint32(0, n, little); return out; };

// --- EXIF: a small TIFF file inside the photo

const TELLING = [[0x010f, 'camera'], [0x0110, 'camera'], [0x013b, 'artist'], [0x8298, 'copyright'], [0x9003, 'taken'], [0xa430, 'owner'],
  [0xa431, 'camera serial number'], [0x010e, 'description'], [0x9c9d, 'author']];
const SIZES = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 7: 1, 9: 4, 10: 8 };

/** One directory's tags and their raw values. Whatever doesn't fit in the file is left out. */
function directory(tiff, at, little) {
  const tags = new Map();
  const data = view(tiff);
  if (at + 2 > tiff.length) return tags;
  const count = data.getUint16(at, little);
  for (let i = 0, entry = at + 2; i < count && entry + 12 <= tiff.length; i++, entry += 12) {
    const size = (SIZES[data.getUint16(entry + 2, little)] ?? 1) * data.getUint32(entry + 4, little);
    const start = size <= 4 ? entry + 8 : data.getUint32(entry + 8, little);
    if (start + size <= tiff.length) tags.set(data.getUint16(entry, little), tiff.subarray(start, start + size));
  }
  return tags;
}

/** What the EXIF gives away, which way up the photo goes (1 to 8), and where it was taken. */
function exif(tiff) {
  const little = is(tiff, 0, 'II');
  if (tiff.length < 8 || !(little || is(tiff, 0, 'MM'))) return { said: [], turn: 1, position: null };
  const main = directory(tiff, view(tiff).getUint32(4, little), little);
  const inner = (tag) => { const at = main.get(tag); return directory(tiff, (at?.length === 4 && view(at).getUint32(0, little)) || tiff.length, little); };
  const tags = new Map([...main, ...inner(0x8769)]);
  const facts = new Map();
  for (const [tag, name] of TELLING) {
    const value = new TextDecoder(tag === 0x9c9d ? 'utf-16le' : 'utf-8').decode(tags.get(tag) ?? new Uint8Array()).split('\0')[0].trim();
    if (value) facts.set(name, [...(facts.get(name) ?? []), value]);
  }
  const said = [...facts].map(([name, values]) => `${name}: ${values.join(' ')}`);
  const gps = inner(0x8825);
  if (gps.has(2)) said.unshift('GPS position');
  const degrees = (value, ref, minus) => {
    if (value?.length !== 24) return NaN;
    const [d, m, s] = [0, 8, 16].map((at) => view(value).getUint32(at, little) / view(value).getUint32(at + 4, little));
    return (d + m / 60 + (s || 0) / 3600) * (latin(ref ?? []).startsWith(minus) ? -1 : 1);
  };
  const [latitude, longitude] = [degrees(gps.get(2), gps.get(1), 'S'), degrees(gps.get(4), gps.get(3), 'W')];
  const way = main.get(0x0112);
  return { said, turn: way?.length === 2 ? view(way).getUint16(0, little) : 1,
    position: Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180 ? { latitude, longitude } : null };
}

/** EXIF holding only the way up, or nothing. Phones save photos sideways with a note to turn them, so the note has to stay. */
function upright(tiff) {
  const { turn } = exif(tiff);
  return turn >= 2 && turn <= 8 ? raw(`MM\0*\0\0\0\x08\0\x01\x01\x12\0\x03\0\0\0\x01\0${String.fromCharCode(turn)}\0\0\0\0\0\0`) : new Uint8Array();
}

// --- The parts of each kind of file

function* jpegParts(data) {
  let at = 2;
  while (at + 2 <= data.length) {
    if (data[at] !== 0xff) throw new CannotClean('the JPEG is damaged');
    const marker = data[at + 1];
    if (marker === 0xff) { at += 1; continue; }
    if (marker === 0xd9) return; // anything after the end is left off
    let end = at + 2 + data[at + 2] * 256 + data[at + 3];
    if (marker === 0xda) { // the picture itself follows, where FF 00 is a plain FF and FF D0 to D7 are bookmarks
      while (end < data.length && !(data[end] === 0xff && end + 1 < data.length && data[end + 1] !== 0 && (data[end + 1] < 0xd0 || data[end + 1] > 0xd7))) end += 1;
    }
    if (!(end <= data.length)) break;
    yield [marker, data.subarray(at, end)];
    at = end;
  }
  throw new CannotClean('the JPEG is cut short');
}

function* pngParts(data) {
  let at = 8;
  while (at + 12 <= data.length) {
    const size = view(data).getUint32(at);
    if (at + 12 + size > data.length) break;
    const name = latin(data.subarray(at + 4, at + 8));
    yield [name, data.subarray(at + 8, at + 8 + size), data.subarray(at, at + 12 + size)];
    if (name === 'IEND') return;
    at += 12 + size;
  }
  throw new CannotClean('the PNG is cut short');
}

function* webpParts(data) {
  // the size at the top says where the file ends, so one cut between two parts still shows
  if (data.length < 8 + view(data).getUint32(4, true)) throw new CannotClean('the WebP is cut short');
  for (let at = 12; at + 8 <= data.length;) {
    const size = view(data).getUint32(at + 4, true);
    if (at + 8 + size > data.length) throw new CannotClean('the WebP is cut short');
    yield [latin(data.subarray(at, at + 4)), data.subarray(at + 8, at + 8 + size)];
    at += 8 + size + (size % 2);
  }
}

export function kind(data) {
  if (is(data, 0, '\xff\xd8')) return 'jpeg';
  if (is(data, 0, '\x89PNG\r\n\x1a\n')) return 'png';
  if (is(data, 0, 'RIFF') && is(data, 8, 'WEBP')) return 'webp';
  throw new CannotClean("it isn't a JPEG, PNG or WebP inside");
}

const bare = (body) => (is(body, 0, 'Exif\0\0') ? body.subarray(6) : body);

/** Every piece of EXIF in the photo. */
function* exifs(data) {
  const type = kind(data);
  if (type === 'jpeg') for (const [marker, part] of jpegParts(data)) { if (marker === 0xe1 && is(part, 4, 'Exif\0\0')) yield part.subarray(10); }
  if (type === 'png') for (const [name, body] of pngParts(data)) { if (name === 'eXIf') yield body; }
  if (type === 'webp') for (const [name, body] of webpParts(data)) { if (name === 'EXIF') yield bare(body); }
}

/** Where the photo was taken, in degrees, or null. */
export function position(data) {
  for (const tiff of exifs(data)) { const found = exif(tiff).position; if (found) return found; }
  return null;
}

/** What the photo gives away, in words. */
export function facts(data) {
  const type = kind(data);
  const said = [];
  if (type === 'jpeg') {
    for (const [marker, part] of jpegParts(data)) {
      if (marker === 0xe1) said.push(...(is(part, 4, 'Exif\0\0') ? exif(part.subarray(10)).said : ['XMP metadata']));
      else if (marker === 0xed) said.push('IPTC metadata');
      else if (marker === 0xfe) said.push('a comment');
      else if (is(part, 4, 'JFXX\0') || (is(part, 4, 'JFIF\0') && part.length > 18)) said.push('a thumbnail');
    }
  } else if (type === 'png') {
    for (const [name, body] of pngParts(data)) {
      if (name === 'eXIf') said.push(...exif(body).said);
      else if (/^[tzi]TXt$|^tEXt$/.test(name)) {
        const label = latin(body.subarray(0, body.includes(0) ? body.indexOf(0) : body.length));
        if (label !== 'Software') said.push(`text: ${label}`);
      } else if (name === 'caBX') said.push('content credentials');
    }
  } else {
    for (const [name, body] of webpParts(data)) {
      if (name === 'EXIF') said.push(...exif(bare(body)).said);
      else if (name === 'XMP ') said.push('XMP metadata');
      else if (name === 'C2PA') said.push('content credentials');
    }
  }
  return [...new Set(said)];
}

// --- The copy. Only the parts that draw the picture go in it; any other is dropped, known or not.

const PNG_DRAWS = new Set('IHDR PLTE IDAT IEND tRNS gAMA cHRM sRGB iCCP cICP mDCV cLLI sBIT bKGD pHYs acTL fcTL fdAT'.split(' '));
const WEBP_DRAWS = new Set(['VP8 ', 'VP8L', 'VP8X', 'ALPH', 'ANIM', 'ANMF', 'ICCP', 'EXIF']);

function crc32(bytes) {
  let crc = ~0;
  for (const byte of bytes) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
  }
  return ~crc >>> 0;
}

function copy(data) {
  const type = kind(data);
  if (type === 'jpeg') {
    const kept = [];
    let turn = new Uint8Array();
    for (const [marker, part] of jpegParts(data)) {
      if (marker === 0xe1 && is(part, 4, 'Exif\0\0')) turn = turn.length ? turn : upright(part.subarray(10));
      else if (marker === 0xe0) { if (is(part, 4, 'JFIF\0') && part.length >= 18) kept.push(join([raw('\xff\xe0\0\x10'), part.subarray(4, 16), raw('\0\0')])); }
      else if ((marker >= 0xc0 && marker <= 0xdf) || (marker === 0xee && is(part, 4, 'Adobe')) || (marker === 0xe2 && is(part, 4, 'ICC_PROFILE'))) kept.push(part);
    }
    if (turn.length) kept.splice(kept[0]?.[1] === 0xe0 ? 1 : 0, 0, join([raw(`\xff\xe1\0${String.fromCharCode(turn.length + 8)}Exif\0\0`), turn]));
    return join([raw('\xff\xd8'), ...kept, raw('\xff\xd9')]);
  }
  if (type === 'png') {
    const kept = [data.subarray(0, 8)];
    for (const [name, body, whole] of pngParts(data)) {
      const turn = name === 'eXIf' ? upright(body) : [];
      if (turn.length) { const chunk = join([raw(name), turn]); kept.push(u32(turn.length), chunk, u32(crc32(chunk))); } else if (PNG_DRAWS.has(name)) kept.push(whole);
    }
    return join(kept);
  }
  const parts = [...webpParts(data)].filter(([name]) => WEBP_DRAWS.has(name));
  const noted = parts.find(([name]) => name === 'EXIF');
  const turn = noted ? upright(bare(noted[1])) : new Uint8Array();
  const out = [raw('WEBP')];
  for (const [name, part] of parts) {
    let body = part;
    if (name === 'VP8X') { body = part.slice(); body[0] = (body[0] & ~0x0c) | (turn.length ? 0x08 : 0); } // its flags for EXIF and XMP
    if (name === 'EXIF') body = turn;
    if (body.length || name !== 'EXIF') out.push(raw(name), u32(body.length, true), body, new Uint8Array(body.length % 2));
  }
  const whole = join(out);
  return join([raw('RIFF'), u32(whole.length, true), whole]);
}

/** The same picture, colours and way up, and nothing else. Throws rather than give back one that still says something. */
export function clean(data) {
  const out = copy(data);
  const left = facts(out);
  if (left.length) throw new CannotClean(`it would still have ${left.join(', ')}`);
  return out;
}
