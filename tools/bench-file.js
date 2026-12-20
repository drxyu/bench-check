// tools/bench-file.js
// The prepared bench scan as the bench tool saves it: checks what the tool sent, rebuilds the scan from the
// checked parts only, and writes core/bench-scan.js. The photo comes as a JPEG the tool already turned
// upright and stripped of its metadata.

export const MAX_TUBES = 30;
export const MAX_CODE = 64;
export const MAX_PHOTO_BYTES = 6 * 1024 * 1024;
/** Each save has its own photo, so a stage page left open keeps the photo its scan was read from. */
export const photoPathFor = (id) => `bench/${id}.jpg`;

const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function isLoopback(address) {
  return LOOPBACK.has(String(address ?? ''));
}

const fail = (message) => {
  throw new Error(message);
};

function checkBox(box, n) {
  if (!Array.isArray(box) || box.length !== 4) fail(`tube ${n}: box must be [x, y, width, height]`);
  const [x, y, w, h] = box.map(Number);
  if (![x, y, w, h].every(Number.isFinite)) fail(`tube ${n}: box has a value that is not a number`);
  if (x < 0 || y < 0 || w <= 0 || h <= 0 || x + w > 1.0001 || y + h > 1.0001) fail(`tube ${n}: box is outside the photo`);
  const r = (v) => Math.round(v * 10000) / 10000;
  return [r(x), r(y), r(w), r(h)];
}

function checkCode(code, n) {
  if (typeof code !== 'string') fail(`tube ${n}: code must be text`);
  const trimmed = code.trim();
  if (!trimmed) fail(`tube ${n}: code is empty`);
  if (trimmed.length > MAX_CODE) fail(`tube ${n}: code is longer than ${MAX_CODE} characters`);
  if (/[\u0000-\u001f\u007f]/.test(trimmed)) fail(`tube ${n}: code has control characters`);
  return trimmed;
}

function checkPhoto(dataUrl) {
  const m = /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!m) fail('photo must be a JPEG data URL');
  const bytes = Buffer.from(m[1], 'base64');
  if (bytes.length > MAX_PHOTO_BYTES) fail(`photo is larger than ${MAX_PHOTO_BYTES} bytes`);
  if (bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) fail('photo is not a JPEG');
  return bytes;
}

/** "bench-20261204-165301" from the server's own clock, so every save is told apart by the glasses and the stage. */
export function scanId(now) {
  const d = new Date(now);
  const p = (v) => String(v).padStart(2, '0');
  return `bench-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** What the tool sent, checked; tubes sorted left to right by their box centre. Throws with the first problem. */
export function parseBenchSave(body, now = Date.now()) {
  if (!body || typeof body !== 'object') fail('body missing');
  const size = Array.isArray(body.size) ? body.size.map(Number) : [];
  if (size.length !== 2 || !size.every((v) => Number.isInteger(v) && v > 0 && v <= 10000)) fail('size must be [width, height] in pixels');
  if (!Array.isArray(body.tubes)) fail('tubes must be a list');
  if (body.tubes.length > MAX_TUBES) fail(`more than ${MAX_TUBES} tubes`);
  const tubes = body.tubes
    .map((t, n) => ({ code: checkCode(t?.code, n + 1), box: checkBox(t?.box, n + 1) }))
    .sort((a, b) => a.box[0] + a.box[2] / 2 - (b.box[0] + b.box[2] / 2));
  const id = scanId(now);
  return { scan: { id, photo: photoPathFor(id), size, tubes }, jpeg: checkPhoto(body.photo) };
}

export function benchScanSource(scan) {
  const tubes = scan.tubes.map((t) => `    Object.freeze({ code: ${JSON.stringify(t.code)}, box: Object.freeze(${JSON.stringify(t.box).replace(/,/g, ', ')}) }),`).join('\n');
  return `// core/bench-scan.js
// The prepared bench scan: what one photo of the bench, taken before the demo, read. Per tube from left to
// right: the barcode text and its box in the photo as fractions [x, y, width, height]. Written by the
// stage's bench tool (stage/bench-tool.html); boxes the reader missed can be added by hand.

export const BENCH_SCAN = Object.freeze({
  id: ${JSON.stringify(scan.id)},
  photo: ${JSON.stringify(scan.photo)},
  size: Object.freeze([${scan.size[0]}, ${scan.size[1]}]),
  tubes: Object.freeze([
${tubes}
  ]),
});
`;
}
