# darts

Finding π by throwing darts, then doing it properly. **[Open it](https://gavingimmestad.github.io/darts/)**

- **The board:** random points in a square, the share that lands inside a quarter circle, and how the answer settles down.
- **Seven ways:** plain darts, average heights, mirrored pairs, a control variate, slices, importance sampling and evenly spread points, on the same number of points. Slices do best here, by thousands of times.
- **How sure is it?** Each way gives a 95% range. The page counts how often it really holds π, and says why two of them fall short.

## Is it right?

It's the browser version of [monte-carlo-sim](https://github.com/gavingimmestad/monte-carlo-sim). `tools/lab_check.py` gives the Python one the same random numbers, and the tests want the same 28 answers to 12 decimal places. They also measure how fast each error shrinks: five follow the square root, evenly spread points go twice as fast, and slices three times.

```bash
node --test test/darts.test.mjs
```

`engine.js` has the seven ways, `board.js` draws the board, and `app.js` is the page.
