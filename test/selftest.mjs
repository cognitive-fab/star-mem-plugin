// Run: node test/selftest.mjs
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { statements, stripTags, applyTags, validateMarks, score, pending, oversee, evidence, replaceTag } from '../scripts/star-mem.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)); const root = path.join(here, '..');
// The examples are compared with Unix line ends, whatever the checkout gave.
const lf = (p) => fs.readFileSync(path.join(root, p), 'utf8').replace(/\r\n/g, '\n');
const log = lf('examples/session-log.md');
const marks = JSON.parse(fs.readFileSync(path.join(root, 'examples/session-log.marks.json'), 'utf8'));

// statements: headings, blank lines, code and comments are not statements
const st = statements('# T\n\n- a\n```\ncode\n```\n<!-- x -->\n| a | b |\n|---|---|\n| 1 | 2 |\ntext.');
assert.deepEqual(st.map((s) => s.line), [3, 8, 10, 11]);
assert.equal(statements(log).length, marks.statements.length);

// the marks of the example are valid, and bad marks are refused
assert.deepEqual(validateMarks(marks, log.split('\n').length), []);
assert.ok(validateMarks({ statements: [{ line: 3, cat: 'X' }] }, 30).length);
assert.ok(validateMarks({ statements: [{ line: 3, cat: 'S', marks: ['replaced'] }] }, 30).length, 'a marked statement needs a note');
assert.ok(validateMarks({ statements: [{ line: 999, cat: 'S' }] }, 30).length);
assert.ok(validateMarks({ statements: [{ line: 3, cat: 'S', marks: ['replaced'], note: 'a ] b' }] }, 30).length);

// apply: tags go at the end of the marked lines, nothing else changes, and applying twice changes nothing more
const a = applyTags(log, marks);
assert.equal(a.tagged, 4);
assert.equal(stripTags(a.text), log);
assert.equal(applyTags(a.text, marks).text, a.text);
assert.equal(a.text.split('\n').length, log.split('\n').length);
assert.ok(a.text.split('\n')[5].endsWith('[star-mem replaced: 43 of 43 at 09:40]'));
assert.equal(a.text, lf('examples/session-log.prepared.md'));
// Windows line ends are kept, by apply and by strip
const crlf = log.replace(/\n/g, '\r\n'); const ac = applyTags(crlf, marks);
assert.equal(ac.text, a.text.replace(/\n/g, '\r\n'));
assert.equal(stripTags(ac.text), crlf);
assert.equal(applyTags(ac.text, marks).text, ac.text);

// the overseer: the example passes; each rule refuses what it should
const clone = () => JSON.parse(JSON.stringify(marks));
const ov = (m) => oversee(log, m);
assert.deepEqual(ov(marks).errors, []);
assert.deepEqual(evidence('committed as a1b2c3d at 09:40, `src/a.ts`, 43 of 43, v0.5.0').sort(), ['0.5.0', '09:40', '43', 'a1b2c3d', 'src/a.ts'].sort());
let m1 = clone(); m1.statements.push({ line: 1, cat: 'S' });                    // a heading is not a statement
assert.ok(ov(m1).errors.some((e) => e.includes('not a statement')));
let m2 = clone(); m2.statements = m2.statements.slice(0, 6);                     // most statements missing
assert.ok(ov(m2).errors.some((e) => e.startsWith('coverage')));
let m3 = clone(); m3.statements.find((s) => s.line === 6).cat = 'A';             // "replaced" on an Action
assert.ok(ov(m3).errors.some((e) => e.includes('is for a State')));
let m4 = clone(); m4.statements.find((s) => s.line === 6).note = '47 of 47 at 09:40';   // a value the file does not contain
assert.ok(ov(m4).errors.some((e) => e.includes('"47"') && e.includes('does not contain')));
let m5 = clone(); m5.statements.find((s) => s.line === 13).marks = ['replaced']; m5.statements.find((s) => s.line === 13).note = '41 of 41';   // the "newer" value is older
assert.ok(ov(m5).errors.some((e) => e.includes('a newer State must come later')));
let m6 = clone(); m6.statements.find((s) => s.line === 21).marks = ['replaced']; // the last State of the file cannot be replaced
assert.ok(ov(m6).errors.some((e) => e.includes('no later statement')));
let m7 = clone(); m7.statements.find((s) => s.line === 5).note = 'committed later';      // nothing to check: a warning
assert.ok(ov(m7).warnings.some((w) => w.includes('cannot check')) && ov(m7).errors.length === 0);

// score
const r = score([marks]);
assert.equal(r.n, 13); assert.equal(r.marked, 4); assert.equal(r.by.S.n, 6); assert.equal(r.by.S.marked, 3); assert.equal(r.marks.replaced, 2);

// pending and the command line, in a temporary project
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'star-mem-'));
fs.mkdirSync(path.join(tmp, '.memsearch/memory'), { recursive: true });
const f = path.join(tmp, '.memsearch/memory/2026-01-01.md'); fs.writeFileSync(f, log);
const mf = path.join(tmp, 'marks.json'); fs.writeFileSync(mf, JSON.stringify(marks));
assert.equal(pending(tmp).length, 1);
const cli = path.join(root, 'scripts/star-mem.mjs');
const out = execFileSync('node', [cli, 'apply', f, '--marks', mf, '--write', '--root', tmp], { encoding: 'utf8' });
assert.ok(out.includes('4 statements tagged of 13'));
// apply refuses marks that the overseer refuses, and writes nothing
const bad = path.join(tmp, 'bad.json'); fs.writeFileSync(bad, JSON.stringify(m4));
const before = fs.readFileSync(f, 'utf8');
let code = 0; try { execFileSync('node', [cli, 'apply', f, '--marks', bad, '--write', '--root', tmp], { encoding: 'utf8', stdio: 'pipe' }); } catch (e) { code = e.status; }
assert.equal(code, 2); assert.equal(fs.readFileSync(f, 'utf8'), before);
assert.equal(pending(tmp).length, 0, 'a prepared file is no longer pending');
fs.appendFileSync(f, '\n### 11:00\n\n- A new entry.\n');
assert.equal(pending(tmp).length, 1, 'a file with a new entry is pending again');
assert.ok(execFileSync('node', [cli, 'hook', 'session'], { encoding: 'utf8', cwd: tmp }).startsWith('star-mem: 1 memory file'));
execFileSync('node', [cli, 'strip', f, '--write']);
assert.ok(!fs.readFileSync(f, 'utf8').includes('[star-mem'));
fs.rmSync(tmp, { recursive: true, force: true });

// replace: tags one old State at write time, with the rules that apply to a single mark
const rp = replaceTag(log, 6, '43 of 43 at 09:40');
assert.deepEqual(rp.errors, []);
assert.equal(rp.line, '- Test suite: 41 of 41 tests pass. [star-mem replaced: 43 of 43 at 09:40]');
assert.equal(stripTags(rp.text), log, 'replace removes no line and changes no other text');
assert.ok(replaceTag(log, 6, '47 of 47 at 09:40').errors.some((e) => e.includes('"47"') && e.includes('does not contain')));
assert.ok(replaceTag(log, 12, '41 of 41').errors.some((e) => e.includes('a newer State must come later')));
assert.ok(replaceTag(log, 1, '43 of 43 at 09:40').errors.some((e) => e.includes('not a statement')));
assert.ok(replaceTag(log, 2, '43 of 43 at 09:40').errors.some((e) => e.includes('not a statement')));
assert.equal(replaceTag(rp.text, 6, '43 of 43 at 09:40').text, rp.text, 'replace run twice gives one tag');
assert.equal(replaceTag(a.text, 6, '43 of 43').line, '- Test suite: 41 of 41 tests pass. [star-mem replaced: 43 of 43]', 'a replaced tag written by apply is replaced');
assert.equal(replaceTag('- Queue size: 3. [star-mem unresolved: which queue]\n- Queue size: 5.', 1, '5').line, '- Queue size: 3. [star-mem unresolved, replaced: which queue; 5]', 'other marks are kept, in one tag');
assert.ok(replaceTag(log, 6, '4 of 4').errors.some((e) => e.includes('"4"') && e.includes('does not contain')), 'a value counts only as a whole: 4 is not in 41');
assert.ok(replaceTag(log, 6, '43 of 43').warnings.some((w) => w === 'no label for line 6: tagged as a State without a category check'));
assert.ok(!replaceTag(log, 6, '43 of 43', { entry: { line: 6, cat: 'S' } }).warnings.some((w) => w.startsWith('no label')));
assert.ok(replaceTag(log, 11, '43 of 43', { entry: { line: 11, cat: 'A' } }).errors.some((e) => e === 'line 11 is labeled A in the marks file; pass --as-state to relabel it as a State'));
assert.deepEqual(replaceTag(log, 11, '43 of 43', { entry: { line: 11, cat: 'A' }, asState: true }).errors, []);
assert.equal(replaceTag(crlf, 6, '43 of 43 at 09:40').text, rp.text.replace(/\n/g, '\r\n'), 'Windows line ends are kept');
// replace on the command line: refuses and writes nothing, prints without --write, and keeps the marks file right
const tmp2 = fs.mkdtempSync(path.join(os.tmpdir(), 'star-mem-'));
const g = path.join(tmp2, 'session-log.md'); fs.writeFileSync(g, log);
fs.mkdirSync(path.join(tmp2, '.star-mem/marks'), { recursive: true });
const gm = path.join(tmp2, '.star-mem/marks/session-log.md.json'); const unmarked = clone(); delete unmarked.statements.find((s) => s.line === 6).marks; delete unmarked.statements.find((s) => s.line === 6).note;
unmarked.file = 'session-log.md'; fs.writeFileSync(gm, JSON.stringify(unmarked));
const runOn = (file, ...args) => { const p = spawnSync('node', [cli, 'replace', file, ...args], { encoding: 'utf8', cwd: tmp2 }); return { code: p.status, out: p.stdout, err: p.stderr }; };
const run = (...args) => runOn(g, ...args);
let rr = run('--line', '6', '--note', '47 of 47', '--write');
assert.equal(rr.code, 2); assert.ok(rr.err.includes('No tag was written')); assert.equal(fs.readFileSync(g, 'utf8'), log);
rr = run('--line', '12', '--note', '41 of 41', '--write');
assert.equal(rr.code, 2, 'the order rule holds on the command line'); assert.equal(fs.readFileSync(g, 'utf8'), log);
rr = run('--line', '6', '--note', '43 of 43 at 09:40');
assert.equal(rr.code, 0); assert.equal(rr.out.trim(), rp.line); assert.equal(fs.readFileSync(g, 'utf8'), log, 'without --write nothing is written');
assert.equal(run('--line', '6', '--note', '43 of 43 at 09:40', '--write').code, 0);
assert.equal(run('--line', '6', '--note', '43 of 43 at 09:40', '--write').code, 0);
assert.equal(fs.readFileSync(g, 'utf8'), rp.text);
assert.equal(fs.readFileSync(g, 'utf8').split('[star-mem').length, 2, 'one tag, not two');
const gmAfter = JSON.parse(fs.readFileSync(gm, 'utf8'));
assert.deepEqual(gmAfter.statements.find((s) => s.line === 6), { line: 6, cat: 'S', marks: ['replaced'], note: '43 of 43 at 09:40' });
assert.equal(score([gmAfter]).marked, score([unmarked]).marked + 1);
// replace checks the category in the marks file: an Action is refused, unless --as-state relabels it
const beforeA = fs.readFileSync(g, 'utf8');
rr = run('--line', '11', '--note', '43 of 43', '--write');
assert.equal(rr.code, 2); assert.ok(rr.err.includes('line 11 is labeled A in the marks file; pass --as-state to relabel it as a State'));
assert.equal(fs.readFileSync(g, 'utf8'), beforeA);
assert.equal(run('--line', '11', '--note', '43 of 43', '--write', '--as-state').code, 0);
assert.equal(JSON.parse(fs.readFileSync(gm, 'utf8')).statements.find((s) => s.line === 11).cat, 'S');
// with no marks file, replace warns that it could not check the category
const lone = path.join(tmp2, 'lone.md'); fs.writeFileSync(lone, log);
rr = runOn(lone, '--line', '6', '--note', '43 of 43');
assert.equal(rr.code, 0); assert.ok(rr.err.includes('no label for line 6: tagged as a State without a category check'));
// one tag per line, and apply from the marks file gives the same line as replace
const h = path.join(tmp2, 'queues.md');
fs.writeFileSync(h, ['- Queue size: 3 in both queues. [star-mem unresolved: which queues]', '- Workers: 3 of 4 up. [star-mem names, replaced: pool or fleet; 4 of 4]', '- Queue size: 5.', '- Workers: 4 of 4 up.', '- Workers: 6 of 6 up.', ''].join('\n'));
const hm = path.join(tmp2, '.star-mem/marks/queues.md.json');
fs.writeFileSync(hm, JSON.stringify({ file: 'queues.md', statements: [{ line: 1, cat: 'S', marks: ['unresolved'], note: 'which queues' }, { line: 2, cat: 'S', marks: ['names', 'unresolved', 'replaced'], note: 'pool or fleet; 4 of 4' }, { line: 3, cat: 'S' }, { line: 4, cat: 'S' }, { line: 5, cat: 'S' }] }));
assert.equal(runOn(h, '--line', '1', '--note', '5', '--write').code, 0);
assert.equal(runOn(h, '--line', '2', '--note', '6 of 6', '--write').code, 0);
const ht = fs.readFileSync(h, 'utf8'); const hmAfter = JSON.parse(fs.readFileSync(hm, 'utf8'));
assert.equal(ht.split('\n')[0], '- Queue size: 3 in both queues. [star-mem unresolved, replaced: which queues; 5]');
assert.equal(ht.split('\n')[1], '- Workers: 3 of 4 up. [star-mem names, unresolved, replaced: pool or fleet; 6 of 6]', 'the old replaced note is dropped, a mark only in the marks file is kept');
assert.deepEqual(hmAfter.statements.slice(0, 2), [{ line: 1, cat: 'S', marks: ['unresolved', 'replaced'], note: 'which queues; 5' }, { line: 2, cat: 'S', marks: ['names', 'unresolved', 'replaced'], note: 'pool or fleet; 6 of 6' }]);
assert.equal(applyTags(ht, hmAfter).text, ht, 'apply from the marks file gives the same lines');
assert.deepEqual(oversee(ht, hmAfter).errors, []);
fs.rmSync(tmp2, { recursive: true, force: true });
console.log('selftest passed');
