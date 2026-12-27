---
name: {{project.slug}}-unslop-ui
description: UI rules for {{project.name}}. Load before building, reviewing or auditing a visible screen, or when someone says a screen looks generic, busy or AI-made.
---

# {{project.name}} UI rules

Load `{{project.slug}}` first.

These rules keep screens short, clear and consistent. If rules disagree, follow `{{project.slug}}/decisions.md` first, then the repo's `AGENTS.md` and design system, then this file. Never remove text that people need for accessibility or safety.
<!-- FILL: this product's exceptions (screens read from a distance, required legal text, a separator or badge that is part of the brand), or delete this comment. -->

## 1. Rules

Use the rule's ID in reviews and reports.

### Words
- W1: Delete text people don't need. A page needs no subtitle that describes it, and a field needs no hint that repeats its label. Keep text that helps someone choose, prevents a mistake or explains an error.
- W2: Write plain sentences. Avoid slogans, clever headings and "X, not Y" lines. Use the customer's words, and the same word for the same thing on every screen. Keep internal names out, and use a technical term only when customers use it too.
- W3: Say each fact once per screen. Put extra explanations in a tooltip or on a help page. Tooltips must work with a keyboard and on touch screens.
- W4: Name the action on the button, such as "Create invoice" instead of "Submit".
- W5: Don't put a small label above a heading. Don't use all caps, "01 / 02" numbering or decorative characters such as "§" and "¶".
- W6: Don't join facts with "·" or "|". Use columns, separate lines or space. On a phone, one joined line is fine when columns don't fit.
- W7: Show only real numbers, quotes and customer names. If there is no real data yet, show the product itself.

### Less on the screen
- L1: Before you show a screen, look at it again and remove more. Keep a count, timestamp, number tile, share bar or filter only if someone acts on it.
- L2: Use a badge only when something needs attention. Show normal states as plain text.
- L3: Use colour only when it means something, and show what matters most with text size and weight first. Don't add coloured left borders, glows, decorative gradients, pulsing dots, sparkles or decorative icons. Take icons from the product's icon set, never emojis.
- L4: Use as few borders as you can, and don't put one box inside another. Try space first.
- L5: Hide a section that doesn't apply to this person. Show an empty state with a button only if they can add what is missing, and say what they will get from it.
- L6: An offer to upgrade or buy may use colour, repeat its button and show before the person can use the feature. Show a locked feature as locked instead of hiding it.

### Layout
- Y1: Give each screen one main element and one filled button.
- Y2: Keep related things close together and leave more space between groups. Put a control next to the thing it changes.
- Y3: Nothing should move when content loads or when someone hovers over or selects an item. Don't change the font weight of a selected item.
- Y4: Line things up exactly, with one alignment per section. Give controls that sit together the same size, and take spacing from the design system.
- Y5: Show the main content without scrolling on a laptop. Check a narrow phone and the longest language too.
- Y6: Use the shared page container and its full width before you wrap or shorten text. Only short forms and standalone cards need a narrower width.
- Y7: Put padding on the parent instead of on each child. Style or hide the default scrollbar on lists and panels that scroll inside the page, and keep it clear that they scroll.

### Behaviour
- B1: Don't open a dialog on top of another dialog. Confirm, choose or create inside the open one.
- B2: If a row opens something, make the whole row clickable and show an arrow or similar sign on it before anyone hovers. Keep the link inside the row reachable by keyboard.
- B3: While a page loads, show one placeholder in the shape of that page. Don't show several in a row, and don't show the empty state before loading ends.
- B4: Keep tabs and filters in the URL so they survive a reload. Don't put personal data there.
- B5: Show a summary first. Shorten long lists with a "Show more" button.

### Consistency
- C1: Use the component that already exists. When you change it, change every similar screen, or say which ones are left.
- C2: Use a monospace font only for code, commands and IDs, and the normal font in menus. Use equal-width digits to line up numbers.
- C3: Before you invent a layout, look at how real apps solve the same problem. Learn from the pattern and don't copy their design or images.
- C4: Show the logo of a known brand or integration where it is quicker to recognise than the name. Give it a text name for screen readers.
- C5: Draw chart lines straight between points, with square corners on bars. Always show a point that has no neighbours.

## 2. Build a screen
1. Decide what the person came to do. That is the screen's main element (Y1).
2. For a large redesign, show {{owner.name}} about three layouts with a different structure, drawn in a design tool if one is available, and wait for a choice.
3. Use existing components, open the running screen and check it against the rules.
4. When you remove something, also remove what only it used: text in every language, styles, state and endpoints.

## 3. Audit existing screens
Don't change anything until {{owner.name}} approves the plan.

1. Open the main screens{{#if tooling.browser}} with {{tooling.browser}}{{/if}}, signed in with test data. Check every theme at phone and laptop width. Say which screens you saw and which you checked only in code.
2. Search the code for things a screenshot can miss: dialogs inside dialogs, one loading placeholder used everywhere, filters that reset on reload, all caps styles, badges, descriptions and bold selected items.
3. Back up each finding with a file and line or a screenshot. Also list the rules the product already follows.
4. Plan small PRs, one per kind of change. Start with the ones that remove the most at the lowest risk. Say what each removes, who might miss it and which open PRs overlap.
5. File the plan as one **Needs decision** issue (`{{board.skill}}`) with acceptance criteria.

## 4. Review a screen
- Compare before and after at the same width, theme and language.
- Request changes when the PR breaks a rule. Give the rule's ID, where it happens, how it affects people and how to fix it.
- Report problems that were there before the PR as follow-ups.
- If no rule covers your comment, mark it as a suggestion.
- Check that every control still has a name for screen readers and every error says what to do next.

Based on [deslop-ui](https://github.com/gwevans/skills) by Grant Evans (MIT License) and posts by [gokhan](https://x.com/gkurttech/status/2136014514784989589) and [grant](https://x.com/gwevans6/status/2135441238375489556).
