# star-mem

A Claude Code plugin that keeps an agent memory safe to read in parts.

Status: experimental, version 0.2.0.

## The problem

A coding agent keeps notes between sessions: memory files and session logs. A
note about something that changes goes out of date, and the old note stays in
the file beside the new one:

```
- Test suite: 41 of 41 tests pass.
...
- Test suite: 43 of 43 tests pass.
```

An agent that reads the whole file finds the latest value. An agent that
searches its memory gets a few lines back, often the old line alone, and
answers "41".

## What the plugin does

It tags the old line with what replaced it. Nothing is removed and nothing is
rewritten:

```
- Test suite: 41 of 41 tests pass. [star-mem replaced: 43 of 43 at 09:40]
```

The tag travels with the line. Whatever a search returns, the reader gets the
current value.

```mermaid
flowchart LR
  A[Memory file or session log] --> B[The agent labels each statement]
  B --> C[marks file]
  C --> O{Overseer: do the marks agree with the file?}
  O -- no --> B
  O -- yes --> D[Tags added in place]
  D --> E[Prepared memory]
  C --> F[Ambiguity score]
```

The agent does the labeling inside the session, so no API key is needed. The
overseer, the tagging and the score are one script with no dependency and no
network call.

## The four categories and the six marks

Each statement gets one category, called STAR:

| Category | What it is | Example |
|---|---|---|
| Thing | What exists, with properties that do not change | "The upload client lives in `src/sync/client.ts`" |
| State | What changes | "41 of 41 tests pass" |
| Action | What is done or was done | "Capped the retries at five" |
| Relationship | A rule that links the others | "Never raise the retry cap without changing the timeout" |

And zero or more marks:

| Mark | Meaning |
|---|---|
| `replaced` | An older State, still in the memory beside a newer one |
| `undated` | A State with nothing that says when it held |
| `unresolved` | A reference that the memory alone cannot resolve ("both files") |
| `names` | One Thing under several names, or one name for several Things |
| `actor` | An Action with no actor, or no condition for when it is allowed |
| `scope` | A rule that can be read narrow or broad |

The **ambiguity score** of a memory is the share of its statements that carry
at least one mark.

## The overseer

A tag that is wrong is worse than no tag: the reader trusts it. So no tag is
written until the marks pass the overseer. The overseer is a script that does
not know what is true about the project. It checks that the marks agree with
the file and with each other.

| Rule | What it checks | Example of what it refuses |
|---|---|---|
| Coverage | The marks list the statements of the file, and at least nine in ten of them | A mark on a heading |
| Category | `replaced` and `undated` go on States, `actor` on Actions, `scope` on Relationships | `replaced` on a rule |
| No fact added | Every number, time, commit and code name in a note is somewhere in the file | "47 of 47" when the file never says 47 |
| Order | What replaces a State comes after it in the file | A note that gives the earlier value as the newer one |

When a rule is broken, the script writes nothing and says which line and why.
The agent corrects its marks and tries again.

The overseer checks consistency, not truth. A mark that is missing passes, and
so does a note that quotes a later value of a different Thing.

## Install

```
/plugin marketplace add cognitive-fab/star-mem-plugin
/plugin install star-mem@star-mem
```

Node 18 or later is required.

The script lives in `scripts/` because Cowork does not accept a top-level `bin` folder.

## Use

| Command | What it does |
|---|---|
| `/star-mem:prepare <file>` | Labels the statements of the file, runs the overseer, tags the marked ones in place, prints the score |
| `/star-mem:prepare` | Prepares the memory files that changed since they were last prepared |
| `/star-mem:score` | Prints the score of the files prepared so far |
| `node scripts/star-mem.mjs replace <file> --line N --note "..." --write` | Tags one old State at the moment its replacement is written |

The plugin looks for memory files in `.memsearch/memory/`, `memory/`,
`.claude/memory/` and `MEMORY.md`. Any other file can be given by path.

At the start of a session, a hook prints one line when memory files changed
since they were last prepared. The hook reads files only.

The skill also gives the agent rules for writing memory (one State per line,
with its time and what it replaces) and for reading it (a tagged line is
history, and the tag holds the current value).

The marks and the state of the plugin are kept in `.star-mem/` in the project.
Add that folder to `.gitignore`.

### The script alone

```
node scripts/star-mem.mjs statements examples/session-log.md
node scripts/star-mem.mjs check examples/session-log.md --marks examples/session-log.marks.json
node scripts/star-mem.mjs apply examples/session-log.md --marks examples/session-log.marks.json
node scripts/star-mem.mjs replace <file> --line N --note "..." --write
node scripts/star-mem.mjs score examples/session-log.marks.json
node scripts/star-mem.mjs strip <file> --write      # removes every tag
npm test
```

`examples/` holds an invented session log, its marks, and the prepared result.

## What is known, and what this plugin adds

Marking an old value when a new one is written is an established idea. It is
done in stores that keep the period during which each fact held (MemStrata,
Zep and Graphiti), in records of the current state revised at write time
(CUPMem in the STALE benchmark, StateMem), and by a pointer from the old record
to its replacement (RD-Forget, and several memory products). Measurements on
built test data show that a memory read by search serves an outdated value in
15% to 70% of cases without such handling. On instruction files of public
repositories, Treude and Baltes count 230 references to code that no longer
exists among 18,048 (1.3%).

This plugin applies the pointer to plain text files, which is how coding agents
keep their memory today. It needs no store and no change to the search. What it
adds is small and practical:

- the pointer is a note at the end of the old line, so it travels with the line;
- the labels are checked by an overseer that uses no model. Fixed rules that check what a model writes to memory are already in use (Qin and Lu validate each operation, Li and Li mark by rule the older of two statements). The overseer applies that idea to tags;
- an ambiguity score by category, to see where a memory stands.

References:

- N. Yadav, Temporal Validity in Retrieval Memory, 2026. https://arxiv.org/abs/2606.26511
- P. Rasmussen et al., Zep: A Temporal Knowledge Graph Architecture for Agent Memory, 2025. https://arxiv.org/abs/2501.13956
- H. Chao et al., STALE: Can LLM Agents Know When Their Memories Are No Longer Valid?, 2026. https://arxiv.org/abs/2605.06527
- X. Fan et al., Can Agent Memory Systems Track Evolving State?, 2026. https://arxiv.org/abs/2608.19652
- Y. Li and Y. Li, What Should an Agent Forget?, 2026. https://arxiv.org/abs/2609.10263
- H. Deng and W. P. Sinchaisri, Stale, Misattributed, or Late, 2026. https://arxiv.org/abs/2610.10265
- B. Qin and Y. Lu, Memory of Memory, 2026. https://arxiv.org/abs/2609.25054
- C. Treude and S. Baltes, Context Rot in AI-Assisted Software Development, 2026. https://arxiv.org/abs/2606.09090

## What we measured

The plugin comes from a study of real memory files (paper in preparation). The study measures how often the situation occurs in memories written during real work, and confirms the known effect there.

- **Where the ambiguity is.** A language model labeled 30,660 statements in 485 memory files from 60 projects. By its labels, about 4% are ambiguous. Statements about a State are ambiguous 14% of the time, against 1% to 3% for Things, Actions and Relationships. Half of the marks are States that a later statement replaced. A second, smaller model (Qwen3, 30 billion parameters) labeled 115 of these statements, a sample drawn so that half of them carried a mark of the first model. It agrees on the categories (kappa 0.56) and marks 4 statements where the first model marks 58, so the size of these rates is uncertain.
- **What preparing changes.** On the session logs of one project, with 24 questions about States that had been replaced:

| How the model reads | Raw log | Prepared log |
|---|---|---|
| The whole log | 24 right | 24 right |
| The one line a keyword search returns | 8 right, 6 wrong | 16 right, 3 wrong |

The model in this table is Claude Opus 5.5. A smaller open model (Qwen3, 30 billion parameters) went from 7 right and 15 wrong to 13 right and 8 wrong on the same lines.

So preparing a memory matters when it is read in parts, and changes nothing
when it is read in full.

## Why the plugin tags and does not delete

After that study, we applied forgetting policies to the seven session logs of the test project (801 statements, 24 questions about replaced States). No model was called: a program dropped lines and a keyword search returned one line per question.

| Policy | Lines dropped | Search returns the current State | Search returns an old value alone | Answers destroyed |
|---|---|---|---|---|
| Keep everything | 0 | 3 | 15 | 0 |
| Drop the replaced States | 39 | 9 | 3 | 1 |
| Drop the same number of lines, oldest first | 39 | 3 | 15 | 0 |
| Drop the oldest half | 398 | 3 | 9 | 5 |

Two readings. The kind of statement matters and its age does not: 39 lines chosen by category remove most of the old values, and 39 lines chosen by age remove none. And deleting is weaker than tagging: after the deletion the search finds the current State for 9 questions of 24, where a tag on the old line gave 16 right answers in the study. The one destroyed answer came from a wrong label, which is the known risk of deleting (S. Vinayaka, When Should LLM Agents Forget?, 2026, https://arxiv.org/abs/2611.17338).

Limits: one project, and questions built from the States the labels marked, which favors the category policy. The 9 is a count of search results and the 16 a count of model answers.

## Limits

- The numbers above come from one developer's projects, one main labeling model (Claude Opus 5.5) and one test project.
- One labeling pass misses marks. Two passes of the same model agreed on about half of the marked statements. A statement with no tag is not proven clear, and the overseer cannot see a mark that is missing.
- A tag points to the newest value at the time of preparing. After new entries, prepare the file again.
- The labeling is done by the agent in the session. Its quality depends on the model.
- The labeling needs a strong model. In our check, a 30-billion-parameter model marked almost none of the statements that Claude Opus 5.5 marked. With a small model in the session, the plugin will tag very little.
- The overseer of this plugin has not been evaluated. We do not know how many wrong tags it stops.
- Version 0.2.0 tags one State at write time with the replace command, when the agent follows the skill. It does not yet prepare a whole log by itself at the end of a session.

## License

MIT. See `LICENSE`.

## Glossary

- **Ambiguity score:** the share of the statements of a memory that carry at least one mark.
- **Mark:** the name of one way in which a statement can be read in two ways.
- **Marks file:** a JSON file that lists the statements of a memory file with their category and marks.
- **Memory:** the files an agent keeps about a project between sessions.
- **Overseer:** a script that checks the marks against the memory file before any tag is written, without knowing what is true.
- **Prepared memory:** a memory in which each marked statement carries a tag.
- **Replace command:** tags one old State with what replaced it, at the moment the new value is written.
- **Session log:** a dated file of short notes written after each exchange of a session.
- **STAR:** Things, States, Actions and Relationships, four categories that describe a world.
- **State:** something that changes, such as a status, a version or a count.
- **Statement:** one bullet, one table row or one sentence that says something about the project.
- **Tag:** a short note added at the end of a marked statement, with the mark and what the memory says elsewhere.
