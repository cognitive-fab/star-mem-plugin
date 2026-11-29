#!/usr/bin/env node
// star-mem: tag the ambiguous statements of an agent memory file, and score a memory.
// No dependency, no network call, no model call. The labels come from the agent (see skills/star-mem/SKILL.md).
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

export const CATS = { T: 'Thing', S: 'State', A: 'Action', R: 'Relationship' };
export const MARKS = {
  replaced: 'an older State, still in the memory beside a newer one',
  undated: 'a State with nothing that says when it held',
  unresolved: 'a reference that this memory alone cannot resolve',
  names: 'one Thing under several names, or one name for several Things',
  actor: 'an Action with no actor, or no condition for when it is allowed',
  scope: 'a rule that can be read narrow or broad',
};
const TAG_RE = / \[star-mem [a-z, ]+: [^\]\n]*\]$/;

export function stripTags(text) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  return text.split(/\r?\n/).map((l) => { let s = l; while (TAG_RE.test(s)) s = s.replace(TAG_RE, ''); return s; }).join(eol);
}

export function statements(text) {
  const out = []; let fence = false; let comment = false;
  text.split(/\r?\n/).forEach((raw, i) => {
    const l = raw.trim();
    if (l.startsWith('```')) { fence = !fence; return; }
    if (fence) return;
    if (comment) { if (l.includes('-->')) comment = false; return; }
    if (l.startsWith('<!--')) { if (!l.includes('-->')) comment = true; return; }
    if (!l || l.startsWith('#') || l === '---' || /^\|[\s:|-]+\|$/.test(l)) return;
    out.push({ line: i + 1, text: l });
  });
  return out;
}

export function validateMarks(m, nLines) {
  const errs = [];
  if (!m || !Array.isArray(m.statements)) return ['marks file: "statements" must be a list'];
  const seen = new Set();
  for (const s of m.statements) {
    const at = `line ${s.line}`;
    if (!Number.isInteger(s.line) || s.line < 1 || s.line > nLines) { errs.push(`${at}: not a line of the file`); continue; }
    if (seen.has(s.line)) errs.push(`${at}: listed twice`);
    seen.add(s.line);
    if (!CATS[s.cat]) errs.push(`${at}: cat must be one of T, S, A, R`);
    for (const k of s.marks || []) if (!MARKS[k]) errs.push(`${at}: unknown mark "${k}"`);
    if ((s.marks || []).length && !(s.note || '').trim()) errs.push(`${at}: a marked statement needs a note`);
    if (/[\]\n]/.test(s.note || '')) errs.push(`${at}: the note must not contain "]" or a line break`);
  }
  return errs;
}

// The overseer: checks a marks file against the memory file before any tag is written.
// It does not know what is true. It checks that the marks agree with the file and with each other.
const ONLY = { replaced: 'S', undated: 'S', actor: 'A', scope: 'R' };
export function evidence(note) {
  const out = new Set(); let rest = note;
  for (const m of note.matchAll(/`([^`]+)`/g)) out.add(m[1]);
  rest = rest.replace(/`[^`]+`/g, ' ');
  for (const m of rest.matchAll(/\b\d{1,2}:\d{2}\b/g)) out.add(m[0]);
  rest = rest.replace(/\b\d{1,2}:\d{2}\b/g, ' ');
  for (const m of rest.matchAll(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g)) out.add(m[0]);
  rest = rest.replace(/\b(?=[0-9a-f]*\d)(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g, ' ');
  for (const m of rest.matchAll(/\bv?\d+(?:[.,]\d+)*\b/g)) out.add(m[0].replace(/^v/, ''));
  return [...out];
}
export function oversee(text, m) {
  const errors = []; const warnings = [];
  const lines = stripTags(text).split(/\r?\n/);
  const listed = new Map(m.statements.map((s) => [s.line, s]));
  const real = statements(lines.join('\n'));
  const realLines = new Set(real.map((s) => s.line));
  // Rule 1, coverage: the marks describe the statements of this file, all of them.
  for (const s of m.statements) if (!realLines.has(s.line)) errors.push(`line ${s.line}: not a statement of the file (a heading, code, or an empty line)`);
  const missing = real.filter((s) => !listed.has(s.line)).map((s) => s.line);
  if (missing.length > real.length * 0.1) errors.push(`coverage: ${missing.length} of ${real.length} statements are not listed (lines ${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', ...' : ''})`);
  else if (missing.length) warnings.push(`coverage: statements not listed, counted in no score: lines ${missing.join(', ')}`);
  for (const s of m.statements) {
    const marks = s.marks || []; if (!marks.length || !realLines.has(s.line)) continue;
    const at = `line ${s.line}`;
    // Rule 2, category: a mark goes with its category.
    for (const k of marks) if (ONLY[k] && ONLY[k] !== s.cat) errors.push(`${at}: the mark "${k}" is for a ${CATS[ONLY[k]]}, and this statement is labeled ${CATS[s.cat] || s.cat}`);
    // Rule 3, no fact added: every value in the note is somewhere in the file.
    const ev = evidence(s.note || '');
    const absent = ev.filter((v) => !lines.some((l) => l.includes(v)));
    if (absent.length) errors.push(`${at}: the note gives ${absent.map((v) => `"${v}"`).join(', ')}, which the file does not contain`);
    // Rule 4, order: what replaces a State comes after it.
    if (marks.includes('replaced')) {
      const later = lines.slice(s.line);
      if (!m.statements.some((o) => o.line > s.line && o.cat === 'S')) errors.push(`${at}: marked "replaced", and no later statement is labeled as a State`);
      const present = ev.filter((v) => !absent.includes(v));
      if (!present.length) warnings.push(`${at}: the note names no value, so the overseer cannot check what replaced this State`);
      else if (!present.some((v) => later.some((l) => l.includes(v)))) errors.push(`${at}: the note gives ${present.map((v) => `"${v}"`).join(', ')}, found only at or before this line; a newer State must come later`);
    }
  }
  return { errors, warnings };
}

export function applyTags(text, m) {
  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const lines = stripTags(text).split(/\r?\n/);
  let n = 0;
  for (const s of m.statements) {
    if (!(s.marks || []).length) continue;
    lines[s.line - 1] = `${lines[s.line - 1].replace(/\s+$/, '')} [star-mem ${s.marks.join(', ')}: ${s.note.trim()}]`;
    n += 1;
  }
  return { text: lines.join(eol), tagged: n };
}

export function score(markFiles) {
  const by = {}; for (const c of Object.keys(CATS)) by[c] = { n: 0, marked: 0 };
  const marks = {}; for (const k of Object.keys(MARKS)) marks[k] = 0;
  for (const m of markFiles) for (const s of m.statements) {
    if (!by[s.cat]) continue;
    by[s.cat].n += 1;
    if ((s.marks || []).length) { by[s.cat].marked += 1; for (const k of s.marks) marks[k] += 1; }
  }
  const n = Object.values(by).reduce((a, b) => a + b.n, 0); const marked = Object.values(by).reduce((a, b) => a + b.marked, 0);
  return { n, marked, by, marks };
}

const pct = (a, b) => (b ? `${(100 * a / b).toFixed(1)}%` : 'n/a');
export function scoreTable(r) {
  const L = ['| Category | Statements | Ambiguous | Score |', '|---|---|---|---|'];
  for (const [c, name] of Object.entries(CATS)) L.push(`| ${name}s | ${r.by[c].n} | ${r.by[c].marked} | ${pct(r.by[c].marked, r.by[c].n)} |`);
  L.push(`| All | ${r.n} | ${r.marked} | ${pct(r.marked, r.n)} |`, '', '| Mark | Count |', '|---|---|');
  for (const [k, v] of Object.entries(r.marks)) L.push(`| ${k} | ${v} |`);
  return L.join('\n');
}

const sha = (s) => crypto.createHash('sha256').update(s).digest('hex').slice(0, 16);
const MEMORY_DIRS = ['.memsearch/memory', 'memory', '.claude/memory'];
const MEMORY_FILES = ['MEMORY.md'];
export function memoryFiles(root) {
  const out = [];
  for (const d of MEMORY_DIRS) { const p = path.join(root, d); if (fs.existsSync(p) && fs.statSync(p).isDirectory()) for (const f of fs.readdirSync(p).sort()) if (f.endsWith('.md')) out.push(path.join(d, f)); }
  for (const f of MEMORY_FILES) if (fs.existsSync(path.join(root, f))) out.push(f);
  return out;
}
const statePath = (root) => path.join(root, '.star-mem', 'state.json');
const readState = (root) => { try { return JSON.parse(fs.readFileSync(statePath(root), 'utf8')); } catch { return { files: {} }; } };
function writeState(root, st) { fs.mkdirSync(path.dirname(statePath(root)), { recursive: true }); fs.writeFileSync(statePath(root), JSON.stringify(st, null, 1)); }
export function pending(root) {
  const st = readState(root);
  return memoryFiles(root).filter((f) => st.files[f.split(path.sep).join('/')] !== sha(stripTags(fs.readFileSync(path.join(root, f), 'utf8'))));
}

function usage() {
  console.log(`star-mem <command>

  statements <file>                 list the statements of a memory file with their line numbers
  check <file> --marks <marks.json> run the overseer on a marks file, write nothing
  apply <file> --marks <marks.json> [--write] [--root <dir>]
                                    run the overseer, then tag the marked statements;
                                    without --write, print the result
  strip <file> [--write]            remove every star-mem tag
  score <marks.json> [more ...]     ambiguity score from one or more marks files
  pending [--root <dir>]            memory files that changed since they were last prepared
  hook session                      for the SessionStart hook: one line when files are pending`);
}

function main(argv) {
  const [cmd, ...rest] = argv; const flag = (n) => { const i = rest.indexOf(n); return i >= 0 ? rest[i + 1] : undefined; };
  const has = (n) => rest.includes(n); const root = path.resolve(flag('--root') || process.cwd());
  if (cmd === 'statements') { for (const s of statements(stripTags(fs.readFileSync(rest[0], 'utf8')))) console.log(`${s.line}: ${s.text}`); return 0; }
  if (cmd === 'strip') { const t = stripTags(fs.readFileSync(rest[0], 'utf8')); if (has('--write')) fs.writeFileSync(rest[0], t); else process.stdout.write(t); return 0; }
  if (cmd === 'apply') {
    const file = rest[0]; const text = fs.readFileSync(file, 'utf8'); const m = JSON.parse(fs.readFileSync(flag('--marks'), 'utf8'));
    const errs = validateMarks(m, text.split(/\r?\n/).length);
    if (errs.length) { console.error(errs.join('\n')); return 1; }
    if (!has('--no-overseer')) {
      const o = oversee(text, m);
      for (const w of o.warnings) console.error(`overseer, warning: ${w}`);
      if (o.errors.length) { for (const e of o.errors) console.error(`overseer: ${e}`); console.error(`overseer: ${o.errors.length} problem(s). No tag was written. Correct the marks file and run again.`); return 2; }
    }
    const r = applyTags(text, m);
    if (has('--write')) {
      fs.writeFileSync(file, r.text);
      const st = readState(root); st.files[path.relative(root, path.resolve(file)).split(path.sep).join('/')] = sha(stripTags(r.text)); writeState(root, st);
      console.log(`${file}: ${r.tagged} statements tagged of ${m.statements.length}`); console.log(scoreTable(score([m])));
    } else process.stdout.write(r.text);
    return 0;
  }
  if (cmd === 'check') {
    const text = fs.readFileSync(rest[0], 'utf8'); const m = JSON.parse(fs.readFileSync(flag('--marks'), 'utf8'));
    const errs = validateMarks(m, text.split(/\r?\n/).length);
    if (errs.length) { console.error(errs.join('\n')); return 1; }
    const o = oversee(text, m);
    for (const w of o.warnings) console.log(`warning: ${w}`); for (const e of o.errors) console.log(`problem: ${e}`);
    console.log(o.errors.length ? `${o.errors.length} problem(s), ${o.warnings.length} warning(s)` : `the marks pass the overseer (${o.warnings.length} warning(s))`);
    return o.errors.length ? 2 : 0;
  }
  if (cmd === 'score') { console.log(scoreTable(score(rest.filter((a) => !a.startsWith('--')).map((f) => JSON.parse(fs.readFileSync(f, 'utf8')))))); return 0; }
  if (cmd === 'pending') { for (const f of pending(root)) console.log(f); return 0; }
  if (cmd === 'hook' && rest[0] === 'session') {
    try { const p = pending(process.cwd()); if (p.length) console.log(`star-mem: ${p.length} memory file(s) changed since they were last prepared (${p.slice(0, 3).map((f) => f.split(path.sep).join('/')).join(', ')}${p.length > 3 ? ', ...' : ''}). In a memory file, a line tagged "[star-mem replaced: ...]" is history: the tag gives what replaced it. Run /star-mem:prepare to tag the new entries.`); } catch { /* a hook must never fail a session */ }
    return 0;
  }
  usage(); return cmd ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
