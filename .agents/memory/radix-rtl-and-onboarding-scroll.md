---
name: Radix RTL default & dialog scroll lists
description: Radix primitives default to dir="ltr" (no DirectionProvider in app); Radix ScrollArea inside a max-h flex dialog never scrolls.
---
- No DirectionProvider is mounted, so Radix Tabs (and other direction-aware primitives) render `dir="ltr"` even in Arabic. Pass `dir={i18n.dir()}` per component.
  **Why:** the onboarding scope dialog's tabs/inputs were laid out LTR in Arabic.
- Don't put Radix `ScrollArea` (viewport is `h-full`) in a flex column whose height is only capped by `max-h`: the percentage height never resolves, the viewport grows to content and is clipped, so touch/wheel scroll does nothing. Use a native `overflow-y-auto min-h-0 flex-1` div and give the dialog a definite height.
  **Why:** new users couldn't scroll the surah list when setting up their scope.
- Language picked on the public landing page is held as a "pending" choice and pushed to server settings on first sync; otherwise new accounts' default (ar) overrides it.
- Headless Chromium + raw CDP (`Input.dispatchTouchEvent`) works for touch-scroll checks; `synthesizeScrollGesture` silently does nothing here.
