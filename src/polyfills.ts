/**
 * Small runtime polyfills for Hermes. The protocol client (protocol/ts) uses TextEncoder /
 * TextDecoder for fixed-length UTF-8 strings; older Hermes builds lack TextDecoder.
 */
type G = { TextEncoder?: unknown; TextDecoder?: unknown };
const g = globalThis as unknown as G;

if (typeof g.TextEncoder === 'undefined') {
  g.TextEncoder = class {
    encode(s: string): Uint8Array {
      const out: number[] = [];
      for (const ch of s) {
        let c = ch.codePointAt(0)!;
        if (c < 0x80) out.push(c);
        else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 63));
        else if (c < 0x10000) out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63));
        else { out.push(0xf0 | (c >> 18), 0x80 | ((c >> 12) & 63), 0x80 | ((c >> 6) & 63), 0x80 | (c & 63)); c = 0; }
      }
      return Uint8Array.from(out);
    }
  };
}

if (typeof g.TextDecoder === 'undefined') {
  g.TextDecoder = class {
    decode(b?: Uint8Array): string {
      if (!b) return '';
      let s = '';
      for (let i = 0; i < b.length; ) {
        const c = b[i++];
        if (c < 0x80) s += String.fromCharCode(c);
        else if (c < 0xe0) s += String.fromCharCode(((c & 31) << 6) | (b[i++] & 63));
        else if (c < 0xf0) s += String.fromCharCode(((c & 15) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63));
        else {
          const cp = ((c & 7) << 18) | ((b[i++] & 63) << 12) | ((b[i++] & 63) << 6) | (b[i++] & 63);
          s += String.fromCodePoint(cp);
        }
      }
      return s;
    }
  };
}

export {};
