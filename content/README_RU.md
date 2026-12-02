# Duo V4 picture-vocabulary data pack

Working revision: `2026-12-02.3`

This pack contains 1000 unique English vocabulary cards: 919 illustrated labels from the DK picture book, 9 school cards from the Oxford English-Russian picture dictionary, and 72 non-duplicate entries with locally bundled Commons images. There are 1000 local WebP files.

## Files

- `manifest.json` registers both content packs and languages. Add future content by adding a JSON pack and one manifest entry.
- `data/core-vocabulary.json` contains DK and supplemental Commons records.
- `data/oxford-school-vocabulary.json` contains Oxford school cards.
- `images/` contains local images. The app must precache these paths for offline use.
- `translation-review.csv` lists the six-language rows and their review status.
- `SOURCES_AND_REUSE.md` records source and reuse notes.

## Translation status

This is a complete translation draft, not a native-speaker-approved dictionary. The five target-language fields are populated for every card. Assistant-curated rows carry `draft-needs-native-review`; some also include dictionary or concept-label references for cross-checking. Review translations before using them as final teaching answers. Arabic meanings follow the illustrated page context, so homonyms such as `bat`, `bank`, `light`, and `fall` do not inherit an unrelated sense.
