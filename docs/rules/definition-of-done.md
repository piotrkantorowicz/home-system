# Definition of Done

> What *Done* and *Verified* mean in general is in the plugin skill `common:conventions`. A PR in this repo also needs the
> following, and a reviewer rejects one that skips a line silently.

## Code

- [ ] `review-checklist.md` holds for the changed files: nothing marked 🔴.
- [ ] Public API changed → types regenerated (`npm run generate:api:<module>`) and the generated schema committed.
- [ ] Schema changed → migration committed (EF: `dotnet ef migrations add`; Dapper: a numbered `.sql` under
      `Persistence/Migrations/`). Never edit a deployed migration.
- [ ] New text for the user → `en` and `pl` keys.

## Tests

- [ ] Domain rule added or changed → unit test in `<Module>.UnitTests`.
- [ ] Endpoint or handler added or changed → integration test in `<Module>.IntegrationTests`.
- [ ] New UI flow → Playwright spec under `e2e/<module>/` with a page object.
- [ ] `scripts/verify.sh --branch` is green.
