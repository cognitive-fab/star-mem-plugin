---
description: Prepare a memory file. Label its statements, have the overseer check the labels, tag the ambiguous statements in place (above all old States that a later entry replaced) and print the ambiguity score. No API key.
argument-hint: [file]   with no file, prepares the memory files that changed since they were last prepared
allowed-tools: Bash, Read, Write
---

Prepare the memory file given in `$ARGUMENTS`, following the "Preparing a memory file" steps of the star-mem skill.

If `$ARGUMENTS` is empty, list the files to prepare with:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" pending`

and prepare each of them, one at a time. If there are more than five, prepare the five most recent and say how many are left.

Rules:

- Read each file in full before you label it.
- Write the marks to `.star-mem/marks/` and apply them with the `apply --write` command. Do not edit the memory file by hand.
- If the overseer refuses the marks, correct the marks file and apply again. Do not use `--no-overseer`.
- Add no fact that the file does not contain.
- At the end, show the score table and the three statements you would rewrite first.
