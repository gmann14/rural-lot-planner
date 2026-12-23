# Adding a region

One JSON file adds the rules for a place. No code changes are needed.

1. **Find the document.** Use the one published by the body that sets the rule, such as a health department or a municipality. A blog, a contractor's page or an AI answer is not a source.
2. **Make the file.** Put it in the folder for its region, in lower case. Leave out the levels that do not apply:

   ```
   rules/<country>/<province or state>/<municipality>/<short-name>.json
   rules/ca/ns/onsite-sewage-2022.json
   ```

   Country is the ISO 3166-1 code. Province or state is the ISO 3166-2 code without the country. A rule for a whole country goes straight in the country's folder.
3. **Fill it in.** Copy [the Nova Scotia pack](rules/ca/ns/onsite-sewage-2022.json) and change it. The first line points at the schema, so many editors will show mistakes as you type.
4. **Check it.** Run `npm install`, then `npm test`. Every file in `rules` is checked. Then run `npm run dev`, choose your region on the Rules tab and try a few distances.
5. **Open a pull request.** Say who read the numbers against the document. Someone else should read them again before it is merged.

## The format

[`rules/schema.json`](rules/schema.json) describes every field. For the whole pack:

| Field | What goes in it |
| --- | --- |
| `id` | The folders and file name joined with dashes: `ca-ns-onsite-sewage-2022` |
| `name`, `place` | What people will see in the list |
| `region` | `country`, `subdivision` and `municipality`. Use `null` for the ones that do not apply |
| `about` | What it covers, and how the document says to measure |
| `rules` | The rules, below |
| `notChecked` | What the same document asks for that this page cannot test. Be thorough: people will read a clean result as a pass |

For each rule:

| Field | What goes in it |
| --- | --- |
| `appliesTo` | What is being placed, such as `septic` |
| `measuredFrom` | What the distance is measured from, such as `drilled-well` or `lot-line` |
| `minDistance`, `unit` | The number exactly as printed, and `m` or `ft`. Do not convert it |
| `level` | `fail` for a requirement, `warn` for advice |
| `source.document`, `section`, `date`, `url` | Enough for a stranger to find the exact line |
| `source.checkedOn` | The day someone last read the number against the document, like `2026-01-31` |
| `source.basis` | `legal-minimum` if the document requires it. `working-figure` if it is advice or somebody's choice |
| `note` | Optional. Anything needed to apply the number correctly |

The things a rule can name are listed under `thing` in the schema. If yours is missing, open an issue before working around it.

## Two rules for every pack

- **Never guess a number.** Leave it out and add it to `notChecked`.
- **Keep real places out.** Tests, pictures and examples use invented lots only.

## Updating a pack

When a document changes, read every number again and set each rule's `checkedOn` to that day. For a new edition, add a new file and remove the old one.
