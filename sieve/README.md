# sieve

A stock screener built on what US companies file. **[Open it](https://gavingimmestad.github.io/sieve/)**

- **Sort them by your own rules:** return on capital, cash kept from sales, growth, debt, new shares, Piotroski's nine checks, size and industry. Pick what "best" means, and download the list.
- **Warnings:** seven things that have sunk companies before, such as running out of cash or printing shares.
- **Your prices:** paste tickers and prices from a spreadsheet to get P/E and cash yield. They stay in the browser.
- **One company up close:** its last five years, the checks, and what a price is counting on. That last one finds the growth that would make the price fair.

It leaves out companies worth more than $100 billion, and banks, insurers, funds and landlords, whose accounts these measures don't fit.

## Where the numbers come from

The SEC's data service, which is public domain. No prices are included, because price data can't be given away.

```bash
python tools/filings.py FOLDER    # about 4,000 requests, half an hour
pip install pandas
python tools/sieve.py FOLDER      # writes sieve/companies.json and test/sieve.json
```

A blank stays a blank: it shows as a question mark and can't pass a rule. The builder also throws out figures that can't be right, such as a year of sales smaller than one of its quarters, and corrects sizes typed in thousands.

## Is it right?

The tests work one company out by hand, and compare six measures of 80 real ones with pandas.

```bash
node --test test/sieve.test.mjs
```

## What it can't tell you

- Whether to buy anything. It sorts companies by rules. It isn't advice.
- Whether these rules will work. The page says what research found, and what my own test did: 2 to 3% a year better than similar companies before costs, and still behind the whole market. This screen itself hasn't been tested on past prices.
- What happened since the last yearly report, except for the latest quarter's sales.

`engine.js` has the sums, and `app.js` is the page.
