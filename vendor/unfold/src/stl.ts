/** Parse binary or ASCII STL into a flat triangle soup (x,y,z per corner, 9 floats per triangle). */
export function parseSTL(buf: ArrayBuffer): Float32Array {
  const dv = new DataView(buf);
  if (buf.byteLength >= 84) {
    const n = dv.getUint32(80, true);
    const head = new TextDecoder().decode(new Uint8Array(buf, 0, Math.min(buf.byteLength, 512)));
    if (84 + n * 50 === buf.byteLength || (n > 0 && 84 + n * 50 < buf.byteLength && !/^\s*solid[\s\S]*facet/i.test(head))) {
      const out = new Float32Array(n * 9);
      for (let i = 0; i < n; i++) { const o = 84 + i * 50 + 12; for (let k = 0; k < 9; k++) out[i * 9 + k] = dv.getFloat32(o + k * 4, true); }
      return out;
    }
  }
  const txt = new TextDecoder().decode(new Uint8Array(buf));
  if (!/facet/i.test(txt)) {
    if (buf.byteLength >= 84) throw new Error('Not a valid STL (binary size mismatch, no ASCII facets)');
    throw new Error('File too small to be an STL');
  }
  const re = /vertex\s+([-+\d.eE]+)\s+([-+\d.eE]+)\s+([-+\d.eE]+)/g; const v: number[] = []; let m;
  while ((m = re.exec(txt))) v.push(+m[1], +m[2], +m[3]);
  if (v.length % 9) v.length -= v.length % 9;
  return new Float32Array(v);
}

/** Binary STL writer (used for samples/tests). */
export function writeSTL(tris: number[][][], name = 'netforge'): Uint8Array {
  const b = new ArrayBuffer(84 + tris.length * 50); const dv = new DataView(b);
  const h = new TextEncoder().encode(name.slice(0, 79)); new Uint8Array(b).set(h, 0);
  dv.setUint32(80, tris.length, true);
  tris.forEach((t, i) => {
    const o = 84 + i * 50; const [a, c, d] = t;
    const u = [c[0] - a[0], c[1] - a[1], c[2] - a[2]], w = [d[0] - a[0], d[1] - a[1], d[2] - a[2]];
    let n = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; const l = Math.hypot(...n) || 1; n = n.map(x => x / l);
    [...n, ...a, ...c, ...d].forEach((x, k) => dv.setFloat32(o + k * 4, x, true));
  });
  return new Uint8Array(b);
}
