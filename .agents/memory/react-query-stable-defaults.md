---
name: React Query stable defaults
description: Using inline [] as useQuery default causes infinite loops when the value is a useEffect dependency
---

When a `useQuery` result is used as a `useEffect` dependency and you write:

```js
const { data: items = [] } = useQuery(...)
```

While `data` is `undefined` (pending fetch), each render evaluates `[]` as a **new reference**. The useEffect sees a "changed" dependency every render → calls setState → re-render → new `[]` → infinite loop ("Maximum update depth exceeded").

**Why:** JavaScript `[] !== []` — inline array literals are new objects each evaluation.

**How to apply:** Declare stable constants outside the component for any query whose result feeds into a useEffect dependency array:

```js
// Outside component — stable references
const EMPTY_ITEMS: Item[] = [];
const EMPTY_MESSAGES: Message[] = [];

// Inside component
const { data: items = EMPTY_ITEMS } = useQuery(...)
```

This is safe because React Query replaces the default with the real cached array once the fetch resolves, and the stable constant is only used while data is undefined.
