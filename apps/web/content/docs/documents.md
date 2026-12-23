# Documents

Keep the texts you use again (contracts, invoices, payroll files, notes) sealed in the enclave for your account, and use them in a quick task or a chat whenever you need them.

## Add a document

```flow
Choose files :: Upload, or drop PDF, Word or text files on the page.
Read in your browser :: The text is taken out of the file on your device. The file goes nowhere.
Sealed :: Only the text is sent, encrypted, and kept under your account.
Use it :: Open it, edit it, or send it to a quick task or a chat.
```

| File                                                         | Read as                                                           |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| `.pdf`                                                       | the text of each page, pages separated by a blank line            |
| `.docx`                                                      | each paragraph on its own line; table cells and tabs kept as tabs |
| `.txt`, `.md`, `.csv`, `.tsv`, `.json`, `.log`, `.eml`, code | as written                                                        |

You can also choose **New** and paste a text.

> A **scanned PDF** holds pictures of pages, not text, so there is nothing to read. Thrue-Term says so instead of saving an empty document. Run it through OCR first.

## Limits

- **50 documents**, each up to **32 KiB of text**. A larger text is cut to 32 KiB, at a line end where it can be, and you are told.
- A name of 1 to 120 characters.
- Files up to 20 MB are read; only their text counts toward the limit.

## Edit and keep versions

Open a document to rename it or change its text. **Save changes** appears only when something changed. Each save is a new version; the save carries the version you opened, so an older tab cannot overwrite a newer save (`doc_changed`).

## Use a document

```sequence
actors: Documents, Enclave, Quick task
Documents -> Quick task: Use in a quick task (its id only)
Quick task -> Enclave: read the document
Enclave --> Quick task: its text, into the text box
note Quick task: hidden like anything you type
```

- **Use in a quick task** opens Quick task with the text in place, and picks the kind of text from the file: code and JSON as Code, CSV as Payroll.
- **Ask about it in chat** puts the text at the top of a new message, so you only type the question.
- In both, **From documents** or the paperclip opens a picker of your documents.

The text is redacted when you ask, like any text you type: a document is not sent to a model when you save it.

## Who can read them

- Only you. An agent you allowed cannot list your documents or read one (`owner_only`), even with every permission.
- Another account gets `not_found` for your document's id.
- A document's words are never written to a label, a log or your history; only the operation and its size are.
- **Delete** overwrites the text in the enclave with nothing and removes it from the list.
