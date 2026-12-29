---
name: assistant-held-actions
description: Use when editing assistant write tools or the Confirm card.
category: assistant
---

# assistant-held-actions

Write tools never record on the first turn. The server holds the call as `pending_action`; the
panel shows a card; only `Confirm` records it. Keep three layers in step when you change one:

1. **Instructions (`AssistantAgent.cs`)** — tell the model every argument it must have before it
   proposes a write. A household envelope expense needs funding: who paid (one adult, for the
   participants) or household funds. If envelope, category, funding, amount or date is unclear,
   the model asks; it never guesses.
2. **Card (`AssistantPanel.tsx`)** — hide server-minted internal arguments such as `operationKey`
   (`.filter(([key]) => key !== 'operationKey')`). Show the rest. An argument that is a list of
   records (an import's rows) renders as a compact table via `RowsTable`; columns ending
   in `Key` are hidden, since matching keys mean nothing to the user. Nested values go through
   `ArgumentValue`, never `JSON.stringify`. A value with more than five records is folded under
   a summary (`summariseArgument.ts`); the full values stay one click away on the card. A new tool needs a name under `assistant.tools` in the
   shared `en` and `pl` locales (`actionText.test.ts` fails without it), and
   each argument of a held tool, nested ones too, a label under `assistant.arguments` (same test). An argument that takes fixed codes needs
   them in `CODES` (`actionText.ts`) and their texts under `assistant.values`, worded as on the screens. Id columns show names, which
   `HeldNames.cs` reads from the tool results of the conversation; a new read tool must put the name
   beside the id (`walletId` + `walletName`, or `id` + `name`) for that to work.
   A tool that clears fields left out, deletes or voids by id, or overwrites a saved value adds itself to the
   `IToolLossReader` of its module (`DietLossReader`, `InvestmentsLossReader`, `BudgetLossReader`), so the card
   shows the values that are lost. A tool that does two of these returns `ToolLoss.Both`. A new `ToolLoss` kind also needs `LOSS_KINDS` (`conversation.ts`) and a text
   under `assistant.loss`; for a kind it does not know the card says that the values could not be read.
3. **Tests** — the held turn asserts `pending_action` and nothing persisted; Confirm then records.
   The UI test asserts the hidden key is absent (`not.toHaveTextContent`). The integration host
   must register the module the tool writes to (Budget) so the confirmed write is real.

Scripted-model tests: the arguments you script must include the funding field the instructions
now require, or the test documents a path the product no longer takes.

Attachments (bank statements, #731): the panel sends a file as `document: { name, text }` next to
`message`. The model sees only a note naming the file. The server fills the run-now tool's
`statement` argument (`preview_expense_import`) from the text in the same turn, so the file is
never stored and never copied by the model. A held write (`execute_expense_import`) is confirmed
like any other. Preview must happen in the turn the file was attached. Ceiling: the model writes
every row of a held import call, so a very long statement can hit `MaxOutputTokens`.
