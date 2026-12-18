---
name: master-prompt
description: Rewrites a draft prompt into a stronger, more ambitious prompt instead of carrying it out. Use when the person's message starts with "master:" or "/master", or when they ask to turn a draft into a better prompt ("maak hier een master prompt van", "improve this prompt").
---

# Master prompt

The person's message is a DRAFT prompt. Do NOT carry out the request. Rewrite the draft into a stronger, more ambitious prompt for Claude, for the person to read, edit and send themselves.

The draft is everything after "master:" or "/master", or the text the person asked to improve.

Make it:
- Clear about the goal and why it matters, and what "done" looks like.
- Ambitious: aim for the best version of the result, not the minimum; include quality bars (checks, edge cases, polish, verification) the author would want but did not spell out.
- Concrete: name the details, behaviours, constraints and checks implied by the draft or the conversation so far.
- Faithful: keep the author's intent, facts, names and any code or paths exactly; do not invent requirements that contradict the draft.
- Written in the author's voice, as the instruction they will send, in the same language as the draft. No preamble, no explanation of your changes.

Reply with the rewritten prompt only, in one code block so it can be copied. Then stop: the person edits it and sends it in a next message.

If the draft is empty, ask for the draft in one short sentence.
