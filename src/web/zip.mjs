// SPDX-License-Identifier: AGPL-3.0-or-later
// Найпростіший ZIP: файли без стиснення (PDF уже стиснені всередині), імена в UTF-8.
// Без ZIP64, тож разом до 4 ГБ і до 65 535 файлів. Дані не копіюються: Blob складається з частин.

const TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});

/** CRC-32 (як у ZIP і zlib). */
export function crc32(bytes, crc = 0) {
  let c = ~crc;
  for (let i = 0; i < bytes.length; i++) c = TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return ~c >>> 0;
}

export const ZIP_LIMIT = 0xffffffff;

/** Дата й час у форматі MS-DOS (локальний час, з точністю до 2 с). */
function dosDateTime(d) {
  const year = Math.min(2107, Math.max(1980, d.getFullYear()));
  return {
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
  };
}

/** Робить імена унікальними: "a.pdf", "a (2).pdf", … */
export function uniqueNames(names) {
  const seen = new Set();
  return names.map((name) => {
    let n = name, i = 1;
    const dot = name.lastIndexOf(".");
    const [base, ext] = dot > 0 ? [name.slice(0, dot), name.slice(dot)] : [name, ""];
    while (seen.has(n.toLowerCase())) n = `${base} (${++i})${ext}`;
    seen.add(n.toLowerCase());
    return n;
  });
}

/**
 * @param {{name: string, data: Blob | Uint8Array, size: number, crc: number}[]} entries
 * @param {Date} [when]
 * @returns {Blob}
 */
export function makeZip(entries, when = new Date()) {
  if (entries.length > 0xffff) throw new RangeError("Too many files for one ZIP.");
  const enc = new TextEncoder(), { time, date } = dosDateTime(when);
  const parts = [], central = [];
  let offset = 0;
  for (const [i, name] of uniqueNames(entries.map(e => e.name)).entries()) {
    const { data, size, crc } = entries[i];
    const nameBytes = enc.encode(name);
    const local = new DataView(new ArrayBuffer(30));
    local.setUint32(0, 0x04034b50, true);
    local.setUint16(4, 20, true);          // потрібна версія 2.0
    local.setUint16(6, 0x0800, true);      // ім'я в UTF-8
    local.setUint16(8, 0, true);           // без стиснення
    local.setUint16(10, time, true); local.setUint16(12, date, true);
    local.setUint32(14, crc, true); local.setUint32(18, size, true); local.setUint32(22, size, true);
    local.setUint16(26, nameBytes.length, true); local.setUint16(28, 0, true);
    const cd = new DataView(new ArrayBuffer(46));
    cd.setUint32(0, 0x02014b50, true);
    cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true); cd.setUint16(10, 0, true);
    cd.setUint16(12, time, true); cd.setUint16(14, date, true);
    cd.setUint32(16, crc, true); cd.setUint32(20, size, true); cd.setUint32(24, size, true);
    cd.setUint16(28, nameBytes.length, true);
    cd.setUint32(42, offset, true);
    parts.push(local, nameBytes, data);
    central.push(cd, nameBytes);
    offset += 30 + nameBytes.length + size;
    if (offset > ZIP_LIMIT) throw new RangeError("The files are too large for one ZIP.");
  }
  const cdSize = central.reduce((n, p) => n + p.byteLength, 0);
  if (offset + cdSize > ZIP_LIMIT) throw new RangeError("The files are too large for one ZIP.");
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, entries.length, true); end.setUint16(10, entries.length, true);
  end.setUint32(12, cdSize, true); end.setUint32(16, offset, true);
  return new Blob([...parts, ...central, end], { type: "application/zip" });
}
