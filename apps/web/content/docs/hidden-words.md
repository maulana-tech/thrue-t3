# Hidden words

Names of people, clients, companies and projects are not patterns, so detection cannot know them. List them once, and they are hidden in every chat, every quick task and every call an agent makes for you.

## How they are used

```flow
You list them :: Up to 200 words and names, 2 to 100 characters each.
Sealed :: Kept in the enclave for your account only.
Every call :: Added to what is hidden, ignoring case.
The model :: Sees `{{T3_REDACT_CUSTOM_1}}` where the name was.
```

Matching ignores case and finds whole words only: `rina` hides `Rina` and `RINA`, but not the `rina` in `Katarina`. When you save, repeated spaces in a word are made one, and a word that differs only in case is kept once.

## The page

**Protect › Hidden words** is a small database of your list.

- **Add** one word, or paste a list: one per line, or separated by commas, semicolons or tabs, as copied from a spreadsheet. Duplicates and words that are too short are left out, and you are told how many.
- **Search** and **sort** (as added, A to Z, Z to A).
- **Rename** a word in place, or select several and remove them at once.
- Each row shows its status until you save: **Saved**, **New**, or **Removed** (with **Undo**).
- **Import** a `.csv` or `.txt` (up to 64 KB) and **Export** the list as CSV.
- **Try it**: paste a sample text and see which words would be hidden before anything is sent.

Nothing changes in the enclave until you press **Save list**. The save carries the version you loaded, so another tab cannot overwrite it (`terms_changed`).

## This time only

Quick task and chat also have **Also hide, this time only**: up to 50 words for one call, added to your saved list and not kept.

## Who can read them

Only you. An agent's calls hide your words too, but the agent cannot read the list (`owner_only`). The words are never in a label, a log or the history.
