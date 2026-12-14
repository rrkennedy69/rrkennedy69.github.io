import { Net, NetOptions, toSheet, netBox, Island } from './core';
import { Pt, rot } from './geom2d';

const f = (n: number) => { let s = (+n.toFixed(4)).toString(); return s === '-0' ? '0' : s; };
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const COLORS = { cut: '#FF0000', score: '#0000FF', tabs: '#00A000', labels: '#000000' };

export interface Sheet { w: number; h: number; cut: Pt[][]; score: Pt[][]; tabs: Pt[][]; labels: { x: number; y: number; rot: number; size: number; text: string }[] }
/** All geometry in sheet mm (y-down, origin top-left). */
export function sheetGeometry(net: Net, o: NetOptions): Sheet {
  const b = netBox(net); const w = Math.max(o.sheetW, b[2] + o.gapMm), h = Math.max(o.sheetH, b[3] + o.gapMm);
  const S: Sheet = { w, h, cut: [], score: [], tabs: [], labels: [] };
  for (const isl of net.islands) {
    const T = (p: Pt) => toSheet(isl, p);
    isl.cuts.forEach(c => S.cut.push(c.map(T)));
    isl.folds.forEach(fd => S.score.push([T(fd.a), T(fd.b)]));
    isl.tabs.forEach(t => S.tabs.push(t.map(T)));
    isl.labels.forEach(l => { const [x, y] = T([l.x, l.y]); S.labels.push({ x, y, rot: (l.rot + isl.rot) % 360, size: l.size, text: l.text }); });
  }
  return S;
}
const isClosed = (p: Pt[]) => p.length > 2 && Math.hypot(p[0][0] - p[p.length - 1][0], p[0][1] - p[p.length - 1][1]) < 1e-3;

export function noteText(net: Net, o: NetOptions) {
  const parts = [`Net Forge unfold of ${o.name}`, `scale ${f(net.scale)} mm per model unit`, `${net.islands.length} piece(s)`];
  if (o.thicknessMm > 0) parts.push(`material thickness ${f(o.thicknessMm)} mm (note only; net is not thickness-compensated)`);
  parts.push('red = cut, blue = score/fold, green = glue tabs (cut), black = edge numbers');
  return parts.join('; ');
}

export function toSVG(net: Net, o: NetOptions): string {
  const S = sheetGeometry(net, o);
  const d = (p: Pt[]) => 'M' + p.map(q => f(q[0]) + ' ' + f(q[1])).join('L') + (isClosed(p) ? 'Z' : '');
  const layer = (id: string, label: string, attrs: string, body: string) => `  <g id="${id}" inkscape:label="${label}" inkscape:groupmode="layer" ${attrs}>\n${body}  </g>\n`;
  const paths = (ps: Pt[][]) => ps.map(p => `    <path d="${d(p)}"/>\n`).join('');
  const txt = S.labels.map(l => `    <text x="${f(l.x)}" y="${f(l.y)}" transform="rotate(${f(l.rot)} ${f(l.x)} ${f(l.y)})" font-size="${f(l.size)}" text-anchor="middle" dominant-baseline="central">${esc(l.text)}</text>\n`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" width="${f(S.w)}mm" height="${f(S.h)}mm" viewBox="0 0 ${f(S.w)} ${f(S.h)}">\n  <title>${esc(o.name)} net</title>\n  <desc>${esc(noteText(net, o))}</desc>\n`
    + layer('cut', 'Cut', `fill="none" stroke="${COLORS.cut}" stroke-width="0.1"`, paths(S.cut))
    + layer('score', 'Score', `fill="none" stroke="${COLORS.score}" stroke-width="0.1" stroke-dasharray="2 1"`, paths(S.score))
    + layer('tabs', 'Tabs', `fill="none" stroke="${COLORS.tabs}" stroke-width="0.1"`, paths(S.tabs))
    + (S.labels.length ? layer('labels', 'Labels', `fill="${COLORS.labels}" stroke="none" font-family="Arial, Helvetica, sans-serif"`, txt) : '')
    + `</svg>\n`;
}

// ---- LightBurn .lbrn2 (same structure Burn Forge writes; LightBurn is Y-up, origin bottom-left) ----
const vlist = (p: Pt[], H: number) => p.map(q => `V${f(q[0])} ${f(H - q[1])}c0x1c1x1`).join('');
function cutSetting(i: number, name: string, prio: number, minP: number, maxP: number, speed: number) {
  return `    <CutSetting type="Cut">\n        <index Value="${i}"/>\n        <name Value="${name}"/>\n        <minPower Value="${minP}"/>\n        <maxPower Value="${maxP}"/>\n        <maxPower2 Value="${maxP}"/>\n        <speed Value="${speed}"/>\n        <priority Value="${prio}"/>\n        <doOutput Value="1"/>\n        <hide Value="0"/>\n        <numPasses Value="1"/>\n        <interval Value="0.1"/>\n    </CutSetting>\n`;
}
export const LB_LAYERS = { cut: 2, score: 1, tabs: 3, labels: 0 };
export function toLBRN2(net: Net, o: NetOptions): string {
  const S = sheetGeometry(net, o); const H = S.h;
  const path = (ci: number, p: Pt[]) => {
    let pts = p, closed = isClosed(p); if (closed) pts = p.slice(0, -1);
    const prims = closed ? 'LineClosed' : pts.slice(0, -1).map((_, k) => `L${k} ${k + 1}`).join('');
    return `    <Shape Type="Path" CutIndex="${ci}">\n        <XForm>1 0 0 1 0 0</XForm>\n        <VertList>${vlist(pts, H)}</VertList>\n        <PrimList>${prims}</PrimList>\n    </Shape>\n`;
  };
  const text = (l: Sheet['labels'][0]) => { const r = -l.rot * Math.PI / 180, c = Math.cos(r), s = Math.sin(r);
    return `    <Shape Type="Text" CutIndex="${LB_LAYERS.labels}" Font="Arial,-1,100,5,50,0,0,0,0,0" Str="${esc(l.text)}" H="${f(l.size)}" LS="0" LnS="0" Ah="1" Av="1" Weld="0">\n        <XForm>${f(c)} ${f(s)} ${f(-s)} ${f(c)} ${f(l.x)} ${f(H - l.y)}</XForm>\n    </Shape>\n`; };
  // Power/speed are placeholders: set real values for your material in LightBurn before cutting.
  let x = `<?xml version="1.0" encoding="UTF-8"?>\n<LightBurnProject AppVersion="1.7.03" FormatVersion="1" MaterialHeight="0" MirrorX="False" MirrorY="False">\n`;
  if (S.labels.length) x += cutSetting(LB_LAYERS.labels, 'Labels', 0, 5, 10, 200);
  x += cutSetting(LB_LAYERS.score, 'Score', 1, 5, 10, 150) + cutSetting(LB_LAYERS.cut, 'Cut', 2, 10, 20, 20);
  if (S.tabs.length) x += cutSetting(LB_LAYERS.tabs, 'Tabs', 3, 10, 20, 20);
  S.labels.forEach(l => x += text(l));
  S.score.forEach(p => x += path(LB_LAYERS.score, p));
  S.cut.forEach(p => x += path(LB_LAYERS.cut, p));
  S.tabs.forEach(p => x += path(LB_LAYERS.tabs, p));
  x += `    <Notes ShowOnLoad="1" Notes="${esc(noteText(net, o) + '. Layer power/speed are placeholders - set them for your material before cutting.')}"/>\n</LightBurnProject>\n`;
  return x;
}
void rot; void (null as unknown as Island);
