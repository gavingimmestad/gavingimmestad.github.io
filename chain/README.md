# chain

Who supplies whom, and which products they all rely on. **[Open it](https://gavingimmestad.github.io/chain/)**

- **A map:** pick a company and see who supplies it on one side and who buys from it on the other.
- **In their words:** the phrase each link rests on, and a link to the report that has it.
- **If it stopped:** who buys from it, then who buys from them.
- **Products:** clouds, business software, planes, engines and drugs, and every company that names them.
- **Two companies:** the suppliers, customers and products they share.

## Where the links come from

A US company has to say in its yearly report when one customer brings in a tenth of its sales. It needn't say who, but plenty do, and many name suppliers too. The SEC lets anybody search the full text. `tools/links.py` asks it for thousands of phrases, such as "sales to Boeing" and "rely on TSMC", and keeps every listed company whose report from the last year has one.

```bash
python tools/links.py FOLDER    # about 5,000 requests, an hour. It can be stopped and run again
```

## Is it right?

The tests work out a made-up set of companies by hand, and look for well-known links in the real data, the right way round.

```bash
node --test test/chain.test.mjs
```

## What it can't do

- The search says which report has the words, not the sentence around them. Some links will be wrong. Each one leads to its report, so you can check.
- It asks about well over a hundred big companies by name. Two small ones that only name each other aren't here.
- Many companies write "Customer A". A missing link doesn't mean there isn't one.
- It has no dollar amounts.

`engine.js` has the rules, and `app.js` is the page.
