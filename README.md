# Learn MarkItDown

[Practice the lessons](https://ynonp.github.io/learn-markitdown/) · [Source project](https://github.com/ynonp/markitdown) · [Brief](https://github.com/ynonp/markitdown/issues/1)

Daily Code Tutor runs at 06:17 UTC and can also be dispatched from Actions.
It fetches the tip of MarkItDown's main branch with Git using the job's built-in
read-only `GITHUB_TOKEN`. This works because the source is public. Only the
exported files and prior lessons reach the tutor. The temporary Git database
is deleted before the agent starts. The agent gets 20 minutes and
16 AI credits. The independent threat check gets 4 credits. Setup, review and
publication run outside the agent timeout.

## Activation

- Use GitHub Actions as the Pages source.
- Set the [Actions secret](https://github.com/ynonp/learn-markitdown/settings/secrets/actions)
  `COPILOT_GITHUB_TOKEN` to a fine-grained token with Copilot Requests access
  following the [gh-aw authentication guide](https://github.github.com/gh-aw/reference/auth/).
  Do not grant it repository write access.
- In Actions → General, enable “Allow GitHub Actions to create and approve pull requests”.
  The tutor needs PR creation only. No workflow here submits approval reviews.

The agent can propose HTML, JS, CSS and JSON files only under site/lessons/.
After a successful run, Publish lessons checks for a non-draft github-actions[bot]
PR from this repository with the run-specific branch prefix, validates a single
new lesson against main without running its code, and squash-merges that SHA.
The same workflow builds Pages from main because bot merges do not trigger push
workflows. Other PRs require normal review. Review generated JavaScript as
public web content. Never put secrets in the site.

## Local preview

Run `python3 scripts/test_build.py`, then `python3 scripts/build.py` and
`python3 -m http.server 8000 --directory _site`. Open http://localhost:8000/.
The catalog starts empty and is rebuilt newest first from
`site/lessons/YYYY-MM-DD-topic-slug/lesson.json`. Each directory needs index.html
and metadata like the following.

```json
{"title":"Choose a converter","summary":"Trace converter dispatch","minutes":10,
 "sources":["packages/markitdown/src/markitdown/_markitdown.py — MarkItDown"]}
```

Edit .github/workflows/daily-tutor.md and run `gh aw compile daily-tutor`
(gh-aw v1.4.8) to regenerate the committed lock file.

## Evaluation

Have a developer complete the first lesson without hints from its author.
Record time, confusing interactions, and any mismatch with the referenced code.
After one week, ask maintainers to review the set for importance, coverage,
accuracy and overlap. Use those findings to refine the tutor instructions.
