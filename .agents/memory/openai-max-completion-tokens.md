---
name: OpenAI max_completion_tokens
description: gpt-5.5+ rejects max_tokens — use max_completion_tokens in all chat.completions.create calls
---

# Rule
Always use `max_completion_tokens` instead of `max_tokens` in `openai.chat.completions.create()` calls.

**Why:** GPT-5.5 (and later models) return a 400 error — "Unsupported parameter: 'max_tokens' is not supported with this model. Use 'max_completion_tokens' instead." Older models (gpt-4o, gpt-4o-mini) also accept `max_completion_tokens`, so using it everywhere is safe.

**How to apply:** Any time you write or review a `chat.completions.create` call, replace `max_tokens` with `max_completion_tokens`. Check `server/ra-llm.ts` and any ad-hoc OpenAI calls in `server/routes.ts` when adding new AI endpoints.
