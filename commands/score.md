---
description: Print the ambiguity score of the memory files that were prepared: the share of statements that can be read in two ways, by category (Things, States, Actions, Relationships). No API key.
argument-hint: [marks files]   default is every file in .star-mem/marks/
allowed-tools: Bash, Read
---

Print the ambiguity score.

With no argument, run:

`node "${CLAUDE_PLUGIN_ROOT}/scripts/star-mem.mjs" score .star-mem/marks/*.json`

Otherwise pass the marks files given in `$ARGUMENTS`.

If `.star-mem/marks/` is empty or missing, say that no memory file was prepared yet and offer to run `/star-mem:prepare`.

Then say, in two or three sentences, which category carries most of the ambiguity and which mark is the most frequent.
