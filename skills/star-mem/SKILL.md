---
name: star-mem
description: Keep an agent memory safe to read in parts. Use when writing to a memory file or a session log, when reading a memory file or search results from one, when pruning, compacting or shortening a memory file, and when the user asks to prepare, tag, clean or score a memory (MEMORY.md, memory notes, .memsearch session logs). Finds the statements that can be read in two ways, above all old States that a later entry replaced, and tags them in place with what replaced them. Trigger phrases: "prepare the memory", "tag the memory", "star-mem", "memory score", "is this memory stale", "ambiguity score", "prune the memory", "compact the memory".
---

# star-mem: a memory that is safe to read in parts

A memory file is read in two ways: in full, or through the few lines a search
returns. Read in full, a good model finds the latest value by itself. Read in
parts, it often gets the old value alone and answers from it. This skill makes
each old line carry what replaced it.

The four categories used below are called STAR:

- **Thing (T):** what exists, with properties that do not change (a file, a tool, a component).
- **State (S):** what changes (a status, a version, a count, what has been done so far).
- **Action (A):** what is done or was done (a command, a step, an event).
- **Relationship (R):** a rule that links the others (must, never, only if, depends on).

## When you write memory

1. One State per line. Do not put a count and a version on the same line.
2. Give a State its time: the date, or the time of the entry it belongs to.
3. When a new State replaces an old one, say so on the new line: "43 of 43 tests pass (was 41)". Then tag the old line at once:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" replace <file> --line <old line> --note "43 of 43 at 09:40" --write`
   A State goes out of date when its replacement is written, not when it gets old.
4. Name Things in full. Write the file names, not "both files". Use one name per Thing.
5. Give an Action its actor and, where it matters, the condition for doing it.
6. Give a rule its scope: say what "always", "never" and "only" apply to.

## When you read memory

- A line tagged `[star-mem replaced: ...]` is history. The tag gives what replaced it. Answer from the tag, not from the line.
- A line tagged `[star-mem undated: ...]` was true at the time of its entry. Check before you rely on it.
- A line tagged `[star-mem unresolved: ...]` names something this memory does not identify. Do not guess: look it up or ask.
- A State with no tag and no later entry is the latest the memory has. It may still be old. Give its date when you use it.
- If search results hold only an old State and no tag, say that the memory does not settle the answer, or read the file in full.

## When you prune or compact memory

- Do not drop lines because they are old. Age does not tell which lines are wrong: a rule from the first day still holds, and a State from an hour ago may already be replaced.
- Do not delete a replaced State. Tag it. The old line is often the best match for a question, and its tag carries the answer.
- Keep every Relationship (a rule) unless the user retires it.
- Be careful with Actions. A line such as "committed and pushed" reads as an Action and also says where the work stands.
- If the file must shrink, ask the user what to remove.

## Preparing a memory file

Do this when the user asks, or when the session start note says that memory files changed.

1. List the statements with their line numbers:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" statements <file>`
2. Read the whole file. For each statement choose its category (T, S, A or R) and zero or more marks:

   | Mark | Put it when |
   |---|---|
   | `replaced` | a State, and a later statement in this file gives a newer State of the same Thing |
   | `undated` | a State that was true only at that moment, with no later statement about it |
   | `unresolved` | it refers to something this file never identifies ("it", "both files", "the vendor") |
   | `names` | one Thing appears under several names, or one name is used for several Things |
   | `actor` | an Action with no actor, or no condition for when it is allowed, where that matters |
   | `scope` | a rule that can be read narrow or broad, and the two readings lead to different behavior |

   Be strict. Mark only what a careful new reader, with this file and nothing else, could not resolve. Do not mark style, length or missing detail.
3. For each marked statement write a note of at most twelve words. For `replaced`, the note gives the new value and where it is: "43 of 43 at 09:40". If a line holds two States and only one is replaced, name the one you mean.
4. Write the result to `.star-mem/marks/<file name>.json`:

   ```json
   {
     "file": "<path>",
     "statements": [
       { "line": 5, "cat": "S", "marks": ["replaced"], "note": "committed as a1b2c3d at 09:40" },
       { "line": 6, "cat": "A" }
     ]
   }
   ```

   List every statement, marked or not: the score needs them all.
5. Apply the tags:
   `node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" apply <file> --marks .star-mem/marks/<file name>.json --write`
   The command first runs the overseer (see below). If the overseer reports a problem, no tag is written: correct the marks file and run the command again. Then it adds a tag at the end of each marked line. It removes no line and changes no other text. Running it again replaces the old tags.
6. Report the score table the command prints, the overseer's warnings if any, and the three statements you would rewrite first.

## The overseer

The overseer is a script. It does not know what is true about the project. It checks that your marks agree with the file and with each other, and it refuses the marks when one of four rules is broken:

| Rule | What it checks |
|---|---|
| Coverage | Every line you list is a statement of the file, and at least nine statements in ten are listed |
| Category | `replaced` and `undated` are on States, `actor` on Actions, `scope` on Relationships |
| No fact added | Every number, time, commit and `code` name in a note is somewhere in the file |
| Order | For `replaced`, a State comes later in the file, and the value in the note is found after the marked line |

When the overseer refuses a mark, do not weaken the note to get it through. Read the file again. Either the newer State is there and the note should quote it as written, or it is not there and the mark is `undated`.

A `replaced` note with no value in it ("completed later") passes with a warning, because the overseer has nothing to check. Prefer a note that quotes the new value.

To run the overseer alone: `node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" check <file> --marks <marks file>`

Never add a fact that the file does not contain. A tag points to what the file already says. If nothing in the file replaces a State, the mark is `undated`, not `replaced`.

## Limits to tell the user

- One labeling pass misses marks. In our measurements, two passes agreed on about half of the marked statements. A second pass on an important memory is worth it.
- A tag written today can itself become old when a newer entry is added. Prepare the file again after new entries.
- The tags help a reader that sees a few lines. A reader that has the whole file gains little.
