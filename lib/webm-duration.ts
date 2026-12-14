// Las notas de voz que graba Chrome (PC y Android) salen en WebM SIN duracion:
// el navegador no sabe cuanto dura, no puede adelantar ni regresar y a veces
// corta el final. Esto escribe la duracion dentro del archivo (elemento
// Segment > Info > Duration), igual que hacen las apps de mensajes.
// Sin dependencias; si el archivo no tiene la forma esperada, regresa null y
// se usa tal cual.

const EBML = 0x1a45dfa3;
const SEGMENT = 0x18538067;
const INFO = 0x1549a966;
const TIMECODE_SCALE = 0x2ad7b1;
const DURATION = 0x4489;

/** Largo (1-8) de un numero EBML segun sus ceros iniciales */
function vintLength(first: number): number {
  for (let i = 0; i < 8; i++) if (first & (0x80 >> i)) return i + 1;
  return 0;
}

function readId(b: Uint8Array, pos: number): { id: number; len: number } | null {
  if (pos >= b.length) return null;
  const len = vintLength(b[pos]);
  if (!len || len > 4 || pos + len > b.length) return null;
  let id = 0;
  for (let i = 0; i < len; i++) id = id * 256 + b[pos + i];
  return { id, len };
}

function readSize(b: Uint8Array, pos: number): { value: number; len: number; unknown: boolean } | null {
  if (pos >= b.length) return null;
  const len = vintLength(b[pos]);
  if (!len || pos + len > b.length) return null;
  let value = b[pos] & (0xff >> len);
  let allOnes = value === 0xff >> len;
  for (let i = 1; i < len; i++) {
    value = value * 256 + b[pos + i];
    if (b[pos + i] !== 0xff) allOnes = false;
  }
  return { value, len, unknown: allOnes };
}

/** Tamaño EBML con un largo fijo (null si no cabe) */
function encodeSize(value: number, len: number): Uint8Array | null {
  if (value >= Math.pow(2, 7 * len) - 1) return null;
  const out = new Uint8Array(len);
  let v = value;
  for (let i = len - 1; i >= 0; i--) {
    out[i] = v % 256;
    v = Math.floor(v / 256);
  }
  out[0] |= 0x80 >> (len - 1);
  return out;
}

/** ¿Es un archivo WebM/Matroska? */
export function isWebm(b: Uint8Array): boolean {
  return b.length > 4 && ((b[0] << 24) | (b[1] << 16) | (b[2] << 8) | b[3]) >>> 0 === EBML;
}

/** Duracion guardada en el archivo, en segundos (null si no tiene) */
export function readWebmDuration(b: Uint8Array): number | null {
  const info = findInfo(b);
  if (!info) return null;
  return info.durationPos >= 0 ? info.duration : null;
}

function findInfo(b: Uint8Array) {
  if (!isWebm(b)) return null;
  const head = readId(b, 0);
  const headSize = head && readSize(b, head.len);
  if (!head || !headSize) return null;
  let pos = head.len + headSize.len + headSize.value;
  const seg = readId(b, pos);
  if (!seg || seg.id !== SEGMENT) return null;
  const segSize = readSize(b, pos + seg.len);
  if (!segSize) return null;
  const segPos = pos;
  pos += seg.len + segSize.len;
  const segEnd = segSize.unknown ? b.length : Math.min(b.length, pos + segSize.value);
  while (pos < segEnd) {
    const id = readId(b, pos);
    const size = id && readSize(b, pos + id.len);
    if (!id || !size) return null;
    const dataStart = pos + id.len + size.len;
    if (id.id === INFO) {
      if (size.unknown) return null;
      const dataEnd = Math.min(b.length, dataStart + size.value);
      let scale = 1_000_000;
      let durationPos = -1;
      let durationSize = 0;
      let q = dataStart;
      while (q < dataEnd) {
        const cid = readId(b, q);
        const cs = cid && readSize(b, q + cid.len);
        if (!cid || !cs) return null;
        const cd = q + cid.len + cs.len;
        if (cid.id === TIMECODE_SCALE) {
          let v = 0;
          for (let i = 0; i < cs.value; i++) v = v * 256 + b[cd + i];
          if (v > 0) scale = v;
        }
        if (cid.id === DURATION) {
          durationPos = cd;
          durationSize = cs.value;
        }
        q = cd + cs.value;
      }
      const view = new DataView(b.buffer, b.byteOffset, b.byteLength);
      const units = durationPos < 0 ? NaN : durationSize === 8 ? view.getFloat64(durationPos) : durationSize === 4 ? view.getFloat32(durationPos) : NaN;
      const duration = Number.isFinite(units) && units > 0 ? (units * scale) / 1e9 : NaN;
      return { segPos, segSize, infoPos: pos, idLen: id.len, size, dataStart, dataEnd, scale, durationPos, durationSize, duration };
    }
    if (size.unknown) return null;
    pos = dataStart + size.value;
  }
  return null;
}

/**
 * Regresa una copia del WebM con su duracion escrita (o null si no se pudo:
 * entonces se usa el original). Si ya tenia duracion valida, regresa null.
 */
export function fixWebmDuration(input: Uint8Array, seconds: number): Uint8Array | null {
  if (!(seconds > 0) || !Number.isFinite(seconds)) return null;
  const info = findInfo(input);
  if (!info) return null;
  if (Number.isFinite(info.duration) && info.duration > 0) return null;
  const units = (seconds * 1e9) / info.scale;

  // Ya trae el campo (en 0 o vacio): solo se sobrescribe
  if (info.durationPos >= 0 && (info.durationSize === 8 || info.durationSize === 4)) {
    const out = input.slice();
    const view = new DataView(out.buffer);
    if (info.durationSize === 8) view.setFloat64(info.durationPos, units);
    else view.setFloat32(info.durationPos, units);
    return out;
  }

  // Se agrega: solo si el Segment es de tamaño "desconocido" (como graba el navegador),
  // asi no hay que recalcular nada mas del archivo
  if (!info.segSize.unknown) return null;
  const element = new Uint8Array(11);
  element[0] = 0x44;
  element[1] = 0x89;
  element[2] = 0x88; // tamaño 8
  new DataView(element.buffer).setFloat64(3, units);
  const newSize = encodeSize(info.size.value + element.length, info.size.len);
  if (!newSize) return null;

  const out = new Uint8Array(input.length + element.length);
  let o = 0;
  out.set(input.subarray(0, info.infoPos + info.idLen), o);
  o += info.infoPos + info.idLen;
  out.set(newSize, o);
  o += newSize.length;
  out.set(input.subarray(info.dataStart, info.dataEnd), o);
  o += info.dataEnd - info.dataStart;
  out.set(element, o);
  o += element.length;
  out.set(input.subarray(info.dataEnd), o);
  return out;
}
