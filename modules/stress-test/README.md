# Stress test

Plays back a recorded load test on a honeycomb. Each cell is one wallet: grey when its transaction is sent, pale when it is in the queue, amber when it is in a block, red when it was refused. Press a cell to read what happened to that wallet. The bars are blocks, and their height is the number of the test's transactions in them.

The module only shows a record. It does not run a test, and it makes nothing up: a moment that the record does not have is not shown.

## Files of a record

Press **Open a recording** and choose the files of one test together. Only the first is needed.

- `events.jsonl`: one JSON object on each line, with `wallet` (a number), `event`, `t` (milliseconds since 1970) and, if known, `attempt`, `block` and `reason`. The events are `built`, `submitted`, `accepted`, `rejected`, `retried`, `in_block` and `gave_up`.
- `blocks.csv`: `height` and `time_ms`, and if known `bytes`, `bytes_limit`, `our_script_memory`, `memory_limit`, `our_script_steps` and `steps_limit`, or `total_fill_percent` for the share of the script steps.
- `run.json`: words about the test. The page shows `title`, `what`, `network` and `note`.

The record in `example/` is a real test of NEXUS, a test currency, on a private Cardano network. Its wallets are scripts.

## Change it

Change the files in `parts/` or `example/`, then run `node build.mjs`. It puts everything in `view.html`, because the page of a module can load nothing. The font is IBM Plex Sans (`plex-LICENSE.txt`).
