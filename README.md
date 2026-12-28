# Kilo cuts replies to 1,024 tokens with a third of the context free

A reproduction for [Kilo issue 14959](https://github.com/Kilo-Org/kilocode/issues/14959), on Kilo CLI 7.11.3. It doesn't need a GPU, an API key or a Claude account.

## Run it

You need Node.js 20 or newer. It takes about a minute, and changes nothing in your own Kilo settings.

    npm install
    npm start

The script starts a small stand-in for a model with a 32k context and runs Kilo against it with its default agent. The stand-in keeps rewriting the same file, as small local models often do. When `max_tokens` gets low it makes a few small edits before the next rewrite, so that the cut shows up whatever size your prompt is. The table shows what Kilo sent on each request:

         request      prompt really free  max_tokens       reply
               1       14234       18534        8192        1244   rewrite
               2       15501       17267        7860        1244   rewrite
               3       16768       16000        6029        1244   rewrite
               4       18035       14733        4197        1244   rewrite
               5       19302       13466        2365          63   small edit
               6       19387       13381        2164          63   small edit
               7       19472       13296        1962          63   small edit
               8       19557       13211        1761          63   small edit
               9       19642       13126        1559          63   small edit
              10       19727       13041        1358          63   small edit
              11       19812       12956        1155          63   small edit
              12       19897       12871        1024        1024   CUT OFF

- **prompt** is the size of what Kilo sent, counted with a real tokenizer (GPT's `o200k_base`) and reported back to Kilo as usage.
- **really free** is what's left of the 32,768.
- **max_tokens** is what Kilo asked for. The configured limit is 8,192.

The model needed 1,244 tokens for request 12 and had 12,871 free, but Kilo allowed 1,024. The run then ended with exit code 0 and no error in the JSON output, and that rewrite was lost.

## Why

Kilo uses two different counts of how full the context is.

- **`capOutputTokens` uses the larger of the reported usage and Kilo's own estimate** to set `max_tokens`. The estimate is characters / 4, plus 30%, and here it's far above the real count. ([llm.ts](https://github.com/Kilo-Org/kilocode/blob/v7.11.3/packages/opencode/src/kilocode/session/llm.ts))
- **`isOverflow` uses only the reported usage** to decide when to compact, which here is at 24,576 tokens. ([overflow.ts](https://github.com/Kilo-Org/kilocode/blob/v7.11.3/packages/opencode/src/session/overflow.ts))

So `max_tokens` reaches its floor of 1,024 before compaction can start. There's no thinking text in this conversation, so old thinking blocks can't be the only cause.

## Workaround

    npm run workaround

This runs the same conversation with the real context size in `input`, and a larger number in `context`:

    "limit": { "context": 49152, "input": 32768, "output": 8192 }

Every request gets 8,192, compaction still starts at 24,576, and the model finishes.

## The limit also jumps back up

Once the estimate passes the whole context, `capOutputTokens` stops capping and returns the full 8,192. So a reply is only cut while the estimate is just short of full. A model that takes bigger steps can jump past that point, and then nothing goes wrong. That makes the bug look random in real use.

An earlier version of this script only did rewrites, and on Windows it jumped past:

     request      prompt really free  max_tokens       reply
           4       18347       14421        3586        1258   rewrite
           5       19641       13127        1639        1258   rewrite
           6       20935       11833        8192        1258   rewrite

The current version was tested on Windows with Node.js 24.15.0 and on Linux with Node.js 22, both with and without the workaround. On Linux it was also tried with first prompts from about 14,200 to 16,000 tokens.
