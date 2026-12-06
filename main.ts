// Rubik's Cube solver (3x3x3), Kociemba two-phase, written from scratch in plain JavaScript.
// Node 22, stdlib only. Reads MAKEFUN_INPUT_DIR/<id>/cube.txt (54-letter Kociemba facelets),
// writes MAKEFUN_OUTPUT_DIR/<id>/solution.txt (space-separated moves, half-turn metric).
// Deterministic: every search is cut off by a node budget, never by the clock.
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const FACES = 'URFDLB';

// The six quarter turns as cubie permutations + orientation deltas (corners URF,UFL,ULB,UBR,DFR,DLF,DBL,DRB;
// edges UR,UF,UL,UB,DR,DF,DL,DB,FR,FL,BL,BR).
const BASIC = [
  { cp: [3, 0, 1, 2, 4, 5, 6, 7], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [3, 0, 1, 2, 4, 5, 6, 7, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [4, 1, 2, 0, 7, 5, 6, 3], co: [2, 0, 0, 1, 1, 0, 0, 2], ep: [8, 1, 2, 3, 11, 5, 6, 7, 4, 9, 10, 0], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [1, 5, 2, 3, 0, 4, 6, 7], co: [1, 2, 0, 0, 2, 1, 0, 0], ep: [0, 9, 2, 3, 4, 8, 6, 7, 1, 5, 10, 11], eo: [0, 1, 0, 0, 0, 1, 0, 0, 1, 1, 0, 0] },
  { cp: [0, 1, 2, 3, 5, 6, 7, 4], co: [0, 0, 0, 0, 0, 0, 0, 0], ep: [0, 1, 2, 3, 5, 6, 7, 4, 8, 9, 10, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 2, 6, 3, 4, 1, 5, 7], co: [0, 1, 2, 0, 0, 2, 1, 0], ep: [0, 1, 10, 3, 4, 5, 9, 7, 8, 2, 6, 11], eo: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0] },
  { cp: [0, 1, 3, 7, 4, 5, 2, 6], co: [0, 0, 1, 2, 0, 0, 2, 1], ep: [0, 1, 2, 11, 4, 5, 6, 10, 8, 9, 3, 7], eo: [0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 1, 1] },
];
const F = (face, n) => 9 * FACES.indexOf(face) + n - 1;
const CORNER_FACELET = [
  [F('U', 9), F('R', 1), F('F', 3)], [F('U', 7), F('F', 1), F('L', 3)],
  [F('U', 1), F('L', 1), F('B', 3)], [F('U', 3), F('B', 1), F('R', 3)],
  [F('D', 3), F('F', 9), F('R', 7)], [F('D', 1), F('L', 9), F('F', 7)],
  [F('D', 7), F('B', 9), F('L', 7)], [F('D', 9), F('R', 9), F('B', 7)],
];
const EDGE_FACELET = [
  [F('U', 6), F('R', 2)], [F('U', 8), F('F', 2)], [F('U', 4), F('L', 2)], [F('U', 2), F('B', 2)],
  [F('D', 6), F('R', 8)], [F('D', 2), F('F', 8)], [F('D', 4), F('L', 8)], [F('D', 8), F('B', 8)],
  [F('F', 6), F('R', 4)], [F('F', 4), F('L', 6)], [F('B', 6), F('L', 4)], [F('B', 4), F('R', 6)],
];
const CORNER_COLOR = ['URF', 'UFL', 'ULB', 'UBR', 'DFR', 'DLF', 'DBL', 'DRB'];
const EDGE_COLOR = ['UR', 'UF', 'UL', 'UB', 'DR', 'DF', 'DL', 'DB', 'FR', 'FL', 'BL', 'BR'];
const moveName = (m) => FACES[(m / 3) | 0] + ['', '2', "'"][m % 3];

// Scratch arrays so turn() never allocates (it runs ~1M times while building the move tables).
const sCp = new Array(8), sCo = new Array(8), sEp = new Array(12), sEo = new Array(12);

class Cube {
  constructor() {
    this.cp = [0, 1, 2, 3, 4, 5, 6, 7]; this.co = [0, 0, 0, 0, 0, 0, 0, 0];
    this.ep = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]; this.eo = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0];
  }
  clone() { const c = new Cube(); c.cp = this.cp.slice(); c.co = this.co.slice(); c.ep = this.ep.slice(); c.eo = this.eo.slice(); return c; }
  turn(m) {
    const b = BASIC[(m / 3) | 0];
    for (let k = 0; k <= m % 3; k++) {
      for (let i = 0; i < 8; i++) { sCp[i] = this.cp[i]; sCo[i] = this.co[i]; }
      for (let i = 0; i < 12; i++) { sEp[i] = this.ep[i]; sEo[i] = this.eo[i]; }
      for (let i = 0; i < 8; i++) { this.cp[i] = sCp[b.cp[i]]; this.co[i] = (sCo[b.cp[i]] + b.co[i]) % 3; }
      for (let i = 0; i < 12; i++) { this.ep[i] = sEp[b.ep[i]]; this.eo[i] = (sEo[b.ep[i]] + b.eo[i]) % 2; }
    }
    return this;
  }
  apply(moves) { for (const m of moves) this.turn(m); return this; }
  isSolved() {
    for (let i = 0; i < 8; i++) if (this.cp[i] !== i || this.co[i] !== 0) return false;
    for (let i = 0; i < 12; i++) if (this.ep[i] !== i || this.eo[i] !== 0) return false;
    return true;
  }
  static fromFacelets(s) {
    if (typeof s !== 'string' || !/^[URFDLB]{54}$/.test(s)) return null;
    for (let i = 0; i < 6; i++) if (s[9 * i + 4] !== FACES[i]) return null;
    const c = new Cube();
    const seenC = new Set();
    for (let i = 0; i < 8; i++) {
      let ori = 0;
      while (ori < 3 && s[CORNER_FACELET[i][ori]] !== 'U' && s[CORNER_FACELET[i][ori]] !== 'D') ori++;
      if (ori === 3) return null;
      const col1 = s[CORNER_FACELET[i][(ori + 1) % 3]];
      const col2 = s[CORNER_FACELET[i][(ori + 2) % 3]];
      const j = CORNER_COLOR.findIndex((cc) => cc[0] === s[CORNER_FACELET[i][ori]] && cc[1] === col1 && cc[2] === col2);
      if (j < 0 || seenC.has(j)) return null;
      seenC.add(j); c.cp[i] = j; c.co[i] = ori;
    }
    const seenE = new Set();
    for (let i = 0; i < 12; i++) {
      const a = s[EDGE_FACELET[i][0]], b = s[EDGE_FACELET[i][1]];
      let j = EDGE_COLOR.findIndex((ec) => ec[0] === a && ec[1] === b), o = 0;
      if (j < 0) { j = EDGE_COLOR.findIndex((ec) => ec[0] === b && ec[1] === a); o = 1; }
      if (j < 0 || seenE.has(j)) return null;
      seenE.add(j); c.ep[i] = j; c.eo[i] = o;
    }
    return c;
  }
}

// ---- coordinates ----
const Cnk = (n, k) => { if (n < k) return 0; if (k > n / 2) k = n - k; let s = 1; for (let i = n, j = 1; i !== n - k; i--, j++) { s *= i; s /= j; } return s; };
const fact = (n) => { let r = 1; for (let i = 2; i <= n; i++) r *= i; return r; };
// Permutation index of the cubies start..end (corners or edges), Kociemba's scheme.
function permCoord(corners, start, end, fromEnd = false) {
  const n = end - start, maxB = fact(n + 1), maxAll = corners ? 7 : 11, name = corners ? 'cp' : 'ep';
  const our = new Array(n + 1);
  const rotL = (a, l, r) => { const t = a[l]; for (let i = l; i < r; i++) a[i] = a[i + 1]; a[r] = t; };
  const rotR = (a, l, r) => { const t = a[r]; for (let i = r; i > l; i--) a[i] = a[i - 1]; a[l] = t; };
  return {
    set(cube, index) {
      for (let i = 0; i <= n; i++) our[i] = i + start;
      let b = index % maxB, a = (index / maxB) | 0;
      const perm = cube[name];
      for (let i = 0; i <= maxAll; i++) perm[i] = -1;
      for (let j = 1; j <= n; j++) { let k = b % (j + 1); b = (b / (j + 1)) | 0; while (k-- > 0) rotR(our, 0, j); }
      let x = n;
      if (fromEnd) {
        for (let j = 0; j <= maxAll; j++) { const c = Cnk(maxAll - j, x + 1); if (a - c >= 0) { perm[j] = our[n - x]; a -= c; x--; } }
      } else {
        for (let j = maxAll; j >= 0; j--) { const c = Cnk(j, x + 1); if (a - c >= 0) { perm[j] = our[x]; a -= c; x--; } }
      }
      return cube;
    },
    get(cube) {
      const perm = cube[name];
      for (let i = 0; i <= n; i++) our[i] = -1;
      let a = 0, b = 0, x = 0;
      if (fromEnd) {
        for (let j = maxAll; j >= 0; j--) if (start <= perm[j] && perm[j] <= end) { a += Cnk(maxAll - j, x + 1); our[n - x] = perm[j]; x++; }
      } else {
        for (let j = 0; j <= maxAll; j++) if (start <= perm[j] && perm[j] <= end) { a += Cnk(j, x + 1); our[x] = perm[j]; x++; }
      }
      for (let j = n; j >= 0; j--) { let k = 0; while (our[j] !== start + j) { rotL(our, 0, j); k++; } b = (j + 1) * b + k; }
      return a * maxB + b;
    },
  };
}
const COORD = {
  twist: {
    set(cube, v) { let p = 0; for (let i = 6; i >= 0; i--) { cube.co[i] = v % 3; v = (v / 3) | 0; p += cube.co[i]; } cube.co[7] = (3 - (p % 3)) % 3; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 6; i++) v = 3 * v + cube.co[i]; return v; },
  },
  flip: {
    set(cube, v) { let p = 0; for (let i = 10; i >= 0; i--) { cube.eo[i] = v % 2; v = (v / 2) | 0; p += cube.eo[i]; } cube.eo[11] = (2 - (p % 2)) % 2; return cube; },
    get(cube) { let v = 0; for (let i = 0; i <= 10; i++) v = 2 * v + cube.eo[i]; return v; },
  },
  URFtoDLF: permCoord(true, 0, 5),
  URtoUL: permCoord(false, 0, 2),
  UBtoDF: permCoord(false, 3, 5),
  URtoDF: permCoord(false, 0, 5),
  FRtoBR: permCoord(false, 8, 11, true),
};
const cornerParity = (cube) => { let s = 0; for (let i = 7; i >= 1; i--) for (let j = i - 1; j >= 0; j--) if (cube.cp[j] > cube.cp[i]) s++; return s % 2; };

// ---- tables (built once at startup) ----
const N_TWIST = 2187, N_FLIP = 2048, N_FRtoBR = 11880, N_SLICE1 = 495, N_SLICE2 = 24;
const N_URFtoDLF = 20160, N_URtoDF = 20160, N_URtoUL = 1320, N_UBtoDF = 1320;
const PARITY_MOVE = [[1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1, 1, 0, 1], [0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0, 0, 1, 0]];
const MOVES2 = [0, 1, 2, 4, 7, 9, 10, 11, 13, 16]; // phase 2: U,D quarters/halves, R2,F2,L2,B2
const NEXT1 = Array.from({ length: 7 }, (_, last) => { const o = []; for (let f = 0; f < 6; f++) if (last === 6 || (f !== last && f !== last - 3)) for (let p = 0; p < 3; p++) o.push(f * 3 + p); return Int8Array.from(o); });
const NEXT2 = Array.from({ length: 7 }, (_, last) => Int8Array.from(MOVES2.filter((m) => last === 6 || (((m / 3) | 0) !== last && ((m / 3) | 0) !== last - 3))));
const IN_MOVES2 = new Uint8Array(18); for (const m of MOVES2) IN_MOVES2[m] = 1;

const T = {};
function moveTable(coord, size) {
  const table = new Int32Array(size * 18);
  const cube = new Cube();
  for (let i = 0; i < size; i++) {
    COORD[coord].set(cube, i);
    for (let j = 0; j < 6; j++) {
      for (let k = 0; k < 3; k++) { cube.turn(j * 3); table[i * 18 + j * 3 + k] = COORD[coord].get(cube); }
      cube.turn(j * 3);
    }
  }
  return table;
}
function pruningTable(size, moves, next) {
  const table = new Uint8Array(size).fill(255);
  table[0] = 0;
  let done = 1;
  for (let depth = 0; done < size; depth++) {
    for (let i = 0; i < size; i++) {
      if (table[i] !== depth) continue;
      for (const m of moves) { const j = next(i, m); if (table[j] === 255) { table[j] = depth + 1; done++; } }
    }
  }
  return table;
}
function initTables() {
  if (T.ready) return;
  T.twist = moveTable('twist', N_TWIST);
  T.flip = moveTable('flip', N_FLIP);
  T.FRtoBR = moveTable('FRtoBR', N_FRtoBR);
  T.URFtoDLF = moveTable('URFtoDLF', N_URFtoDLF);
  T.URtoDF = moveTable('URtoDF', N_URtoDF);
  T.URtoUL = moveTable('URtoUL', N_URtoUL);
  T.UBtoDF = moveTable('UBtoDF', N_UBtoDF);
  T.merge = new Int32Array(336 * 336);
  const a = new Cube(), b = new Cube();
  for (let x = 0; x < 336; x++) for (let y = 0; y < 336; y++) {
    COORD.URtoUL.set(a, x); COORD.UBtoDF.set(b, y);
    let v = 0;
    for (let i = 0; i < 8; i++) {
      if (a.ep[i] !== -1) { if (b.ep[i] !== -1) { v = -1; break; } b.ep[i] = a.ep[i]; }
    }
    T.merge[x * 336 + y] = v === -1 ? -1 : COORD.URtoDF.get(b);
  }
  const all = Array.from({ length: 18 }, (_, m) => m);
  T.sliceTwist = pruningTable(N_SLICE1 * N_TWIST, all, (i, m) => T.twist[((i / N_SLICE1) | 0) * 18 + m] * N_SLICE1 + ((T.FRtoBR[(i % N_SLICE1) * 24 * 18 + m] / 24) | 0));
  T.sliceFlip = pruningTable(N_SLICE1 * N_FLIP, all, (i, m) => T.flip[((i / N_SLICE1) | 0) * 18 + m] * N_SLICE1 + ((T.FRtoBR[(i % N_SLICE1) * 24 * 18 + m] / 24) | 0));
  T.sliceURFtoDLFParity = pruningTable(N_SLICE2 * N_URFtoDLF * 2, MOVES2, (i, m) => (T.URFtoDLF[((i / 2 / N_SLICE2) | 0) * 18 + m] * N_SLICE2 + T.FRtoBR[((i / 2) | 0) % N_SLICE2 * 18 + m]) * 2 + PARITY_MOVE[i % 2][m]);
  T.sliceURtoDFParity = pruningTable(N_SLICE2 * N_URtoDF * 2, MOVES2, (i, m) => (T.URtoDF[((i / 2 / N_SLICE2) | 0) * 18 + m] * N_SLICE2 + T.FRtoBR[((i / 2) | 0) % N_SLICE2 * 18 + m]) * 2 + PARITY_MOVE[i % 2][m]);
  // Joint (flip,twist) phase-1 table: tighter than flip/twist alone, ~3x fewer phase-1 nodes.
  T.flipTwist = new Uint8Array(N_FLIP * N_TWIST).fill(255);
  T.flipTwist[0] = 0;
  let done = 1;
  for (let depth = 0; done < N_FLIP * N_TWIST; depth++) {
    for (let i = 0; i < N_FLIP * N_TWIST; i++) {
      if (T.flipTwist[i] !== depth) continue;
      const flip = (i / N_TWIST) | 0, twist = i % N_TWIST;
      for (let m = 0; m < 18; m++) {
        const j = T.flip[flip * 18 + m] * N_TWIST + T.twist[twist * 18 + m];
        if (T.flipTwist[j] === 255) { T.flipTwist[j] = depth + 1; done++; }
      }
    }
  }
  // Slice-only move table (avoids a big FRtoBR lookup + division in the hot loop).
  T.sliceMove = new Int16Array(N_SLICE1 * 18);
  for (let s = 0; s < N_SLICE1; s++) for (let m = 0; m < 18; m++) T.sliceMove[s * 18 + m] = (T.FRtoBR[s * 24 * 18 + m] / 24) | 0;
  T.ready = true;
}

// ---- two-phase IDA* search, cut off by a node budget (deterministic) ----
// Returns the shortest solution found within maxLength moves and `nodes` search nodes,
// or null. With target set, stops as soon as a solution of that length (or shorter) is found.
function solve(cube, { maxLength = 20, nodes = Infinity, target = 0 } = {}) {
  initTables();
  const flipT = T.flip, twistT = T.twist, frtoBrT = T.FRtoBR;
  const urftodlfT = T.URFtoDLF, urtodfT = T.URtoDF, urtoulT = T.URtoUL, ubtodfT = T.UBtoDF;
  const mergeT = T.merge, sFlip = T.sliceFlip, sTwist = T.sliceTwist, fT = T.flipTwist;
  const sUrf = T.sliceURFtoDLFParity, sUdf = T.sliceURtoDFParity, sliceMove = T.sliceMove;
  const flip0 = COORD.flip.get(cube), twist0 = COORD.twist.get(cube), frtobr0 = COORD.FRtoBR.get(cube);
  const slice0 = (frtobr0 / 24) | 0, parity0 = cornerParity(cube);
  const urftodlf0 = COORD.URFtoDLF.get(cube), urtoul0 = COORD.URtoUL.get(cube), ubtodf0 = COORD.UBtoDF.get(cube);
  const path = new Int8Array(64);
  let best = null, bestLen = maxLength + 1, spent = 0, stop = false;

  function phase2(depth, togo, urtodf, urftodlf, frtobr, parity, last) {
    if (++spent > nodes) { stop = true; return false; }
    let h = sUdf[(N_SLICE2 * urtodf + frtobr) * 2 + parity];
    if (h > togo) return false;
    const h2 = sUrf[(N_SLICE2 * urftodlf + frtobr) * 2 + parity];
    if (h2 > h) h = h2;
    if (togo === 0) return h === 0;
    if (h > togo) return false;
    const next = NEXT2[last];
    const uBase = urtodf * 18, cBase = urftodlf * 18, fBase = frtobr * 18;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      if (phase2(depth + 1, togo - 1, urtodfT[uBase + m], urftodlfT[cBase + m], frtoBrT[fBase + m], PARITY_MOVE[parity][m], (m / 3) | 0)) return true;
      if (stop) return false;
    }
    return false;
  }
  function startPhase2(d1len) {
    let urftodlf = urftodlf0, frtobr = frtobr0, parity = parity0, urtoul = urtoul0, ubtodf = ubtodf0;
    for (let i = 0; i < d1len; i++) {
      const m = path[i];
      urftodlf = urftodlfT[urftodlf * 18 + m]; frtobr = frtoBrT[frtobr * 18 + m];
      parity = PARITY_MOVE[parity][m]; urtoul = urtoulT[urtoul * 18 + m]; ubtodf = ubtodfT[ubtodf * 18 + m];
    }
    const urtodf = mergeT[urtoul * 336 + ubtodf];
    const last = d1len === 0 ? 6 : (path[d1len - 1] / 3) | 0;
    let h = sUdf[(N_SLICE2 * urtodf + frtobr) * 2 + parity];
    const h2 = sUrf[(N_SLICE2 * urftodlf + frtobr) * 2 + parity];
    if (h2 > h) h = h2;
    for (let d2len = h; d1len + d2len < bestLen; d2len++) {
      if (phase2(d1len, d2len, urtodf, urftodlf, frtobr, parity, last)) {
        best = Array.from(path.subarray(0, d1len + d2len)); bestLen = d1len + d2len;
        if (bestLen <= target) stop = true;
        return;
      }
      if (stop) return;
    }
  }
  function phase1(depth, togo, flip, twist, slice, last) {
    if (++spent > nodes) { stop = true; return; }
    // Phase-1 distance: max of (slice,flip), (slice,twist) and joint (flip,twist); flipTwist first, it usually binds.
    let h = fT[flip * N_TWIST + twist];
    if (h <= togo) {
      const h2 = sFlip[N_SLICE1 * flip + slice];
      if (h2 > h) h = h2;
      if (h <= togo) {
        const h3 = sTwist[N_SLICE1 * twist + slice];
        if (h3 > h) h = h3;
      }
    }
    if (togo === 0) { if (h === 0 && (depth === 0 || !IN_MOVES2[path[depth - 1]])) startPhase2(depth); return; }
    if (h > togo) return;
    const next = NEXT1[last];
    const fBase = flip * 18, tBase = twist * 18, sBase = slice * 18;
    for (let k = 0; k < next.length; k++) {
      const m = next[k];
      path[depth] = m;
      phase1(depth + 1, togo - 1, flipT[fBase + m], twistT[tBase + m], sliceMove[sBase + m], (m / 3) | 0);
      if (stop) return;
    }
  }
  for (let d = 0; d < bestLen && !stop; d++) phase1(0, d, flip0, twist0, slice0, 6);
  return { moves: best, nodes: Math.min(spent, nodes) };
}

// ---- driver: a fast fallback first (always a valid solution), then spend the
// node budget hunting for a shorter one. Per cube: 35M nodes of improvement. ----
const IMPROVE_NODES = 35_000_000;
const I = process.env.MAKEFUN_INPUT_DIR ?? '/input';
const O = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
initTables();
for (const id of readdirSync(I).sort()) {
  const cube = Cube.fromFacelets(readFileSync(join(I, id, 'cube.txt'), 'utf8').trim());
  let moves = [];
  if (cube !== null) {
    let fb = solve(cube, { maxLength: 21, nodes: 100_000_000, target: 21 });
    if (fb.moves === null) fb = solve(cube, { maxLength: 22, nodes: 500_000_000, target: 22 });
    moves = fb.moves ?? [];
    if (moves.length > 0) {
      const imp = solve(cube, { maxLength: moves.length - 1, nodes: IMPROVE_NODES, target: 0 });
      if (imp.moves !== null) moves = imp.moves;
    }
  }
  mkdirSync(join(O, id), { recursive: true });
  writeFileSync(join(O, id, 'solution.txt'), moves.map(moveName).join(' ') + '\n');
}
