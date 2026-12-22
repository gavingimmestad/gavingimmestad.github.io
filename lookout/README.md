# lookout

Three checks for before you click, post or paste. **[Open it](https://gavingimmestad.github.io/lookout/)**

- **A link:** the site it really goes to, whether it uses or imitates a well-known name, what it hides or passes you on to, and the address without its tracking.
- **A photo:** where and when it was taken and with what, and a clean copy to save. The pixels are copied, not compressed again.
- **A text:** keys, passwords, email addresses and account names in it, and a copy with those blanked out.

Nothing leaves your device. The page's Content-Security-Policy has `connect-src 'none'` and `form-action 'none'`, so the browser would refuse if it tried.

## Is it right?

It goes by the same rules as [opsec](https://github.com/gavingimmestad/opsec), a command-line tool in Python. `tools/lookout_rules.py` copies the rules across and writes down opsec's answers for 61 links, 26 texts and 7 photos. The tests want the same 94 answers from the page, and the same bytes in every cleaned photo. They also cut a photo short in many places, and it has to be refused every time.

```bash
node --test test/lookout.test.mjs
```

## What it can't do

- It reads a link's address, not the site. A clean answer doesn't make a site honest, and only 26 often-faked names are known to it.
- It can't see what's in the picture itself, and it doesn't open HEIC, videos, PDFs or Office files.
- Only 15 kinds of key are known by their shape. Passwords are found by the words around them.

## Files

| | |
|---|---|
| `link.js` | reading a link |
| `photo.js` | the parts of a JPEG, PNG or WebP, and the clean copy |
| `text.js` | finding secrets, and blanking them out |
| `rules.js`, `sample.js` | the names and patterns, and the example photo (a drawing, with made-up details), both written by `tools/lookout_rules.py` |
| `app.js`, `view.js` | the page |
