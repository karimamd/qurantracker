---
name: Radix RTL default & dialog scroll lists
description: Radix primitives default to dir="ltr" (no DirectionProvider in app); Radix ScrollArea inside a max-h flex dialog never scrolls; dir="auto" on lists misresolves.
---
- No DirectionProvider is mounted, so Radix Tabs (and other direction-aware primitives) render `dir="ltr"` even in Arabic. Pass `dir={i18n.dir()}` per component.
  **Why:** the onboarding scope dialog's tabs/inputs were laid out LTR in Arabic.
- Don't put Radix `ScrollArea` (viewport is `h-full`) in a flex column whose height is only capped by `max-h`: the percentage height never resolves, the viewport grows to content and is clipped, so touch/wheel scroll does nothing. Use a native `overflow-y-auto min-h-0 flex-1` div and give the dialog a definite height.
  **Why:** new users couldn't scroll the surah list when setting up their scope.
- Language picked on the public landing page is held as a "pending" choice and pushed to server settings on first sync; otherwise new accounts' default (ar) overrides it.
- Headless Chromium + raw CDP (`Input.dispatchTouchEvent`) works for touch-scroll checks; `synthesizeScrollGesture` silently does nothing here.
- With Tailwind v4, use explicit `var(...)` in arbitrary CSS-variable values. The old `max-h-[--variable]` form generates an invalid max-height rather than resolving the variable.
  **Why:** an unbounded reward metric selector extended beyond mobile screens despite appearing to have an available-height cap.
  **How to apply:** verify the emitted CSS when changing popup height constraints; bound the popup and let its inner viewport shrink and scroll.
- `dir="auto"` on a `<ul>` whose `<li>`s carry their own `dir` resolves to LTR (the algorithm skips descendants with a dir attribute), so Arabic bullets land on the wrong side. For user-written mixed-language text, compute dir per block from the first strong character.
  **Why:** Arabic bullet lists in ayah notes showed bullets on the left in the Reader.
- The headless CDP helper lives in /tmp and is lost on sandbox restart; rebuild it with Node's global WebSocket + `chromium --headless=new --remote-debugging-port`. Guest mode: set localStorage `qt_guest_mode=1`; UI language follows server settings, so PATCH /api/settings to switch it.
