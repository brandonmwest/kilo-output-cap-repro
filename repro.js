// Shows Kilo shrinking max_tokens to 1,024 while a third of a 32k context is still free.
// Starts a stand-in model, runs Kilo against it, and prints what Kilo asked for on each request.
import { spawn } from "node:child_process"
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs"
import { createServer } from "node:http"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { countTokens } from "gpt-tokenizer"

const CONTEXT = 32768
const OUTPUT = 8192
const REWRITES = 14
const FLOOR = 1024 // Kilo's MIN_OUTPUT
const NEAR = 3000 // a little more than one rewrite takes off max_tokens

const here = dirname(fileURLToPath(import.meta.url))
const workaround = process.argv.includes("--workaround")
// The workaround overstates the context and puts the real size in `input`.
const limit = workaround
  ? { context: 49152, input: CONTEXT, output: OUTPUT }
  : { context: CONTEXT, output: OUTPUT }

const work = mkdtempSync(join(tmpdir(), "kilo-output-cap-"))
const project = join(work, "project")
const home = join(work, "home")
mkdirSync(project)
mkdirSync(home)

const source = readFileSync(join(here, "rewrite.py"), "utf8").replaceAll("\r\n", "\n")
const note = "Checked strikes, spares, open frames and fill balls. The score for each game matched the sheet.\n".repeat(3)
let requests = 0
let rewrites = 0
let cut = false

// Counts the text a model would really be given: no JSON quoting, no padding.
function promptTokens(body) {
  const parts = (body.tools ?? []).map((tool) => JSON.stringify(tool.function))
  for (const message of body.messages) {
    const content = message.content ?? ""
    parts.push(typeof content === "string" ? content : content.map((part) => part.text ?? "").join("\n"))
    for (const call of message.tool_calls ?? []) {
      parts.push(call.function.name, ...Object.values(JSON.parse(call.function.arguments)).map(String))
    }
  }
  return countTokens(parts.join("\n"))
}

function answer(body) {
  if (!body.tools?.length) return { text: "Goal: write bowling.py. Several versions are written.", note: "summary" }
  if (rewrites === REWRITES) return { text: "Done.", note: "finished" }
  // Kilo only cuts a reply while its estimate is just short of the full context. A whole rewrite can
  // jump past that point, so take small steps once max_tokens gets low, then ask for the next rewrite.
  if (body.max_tokens > FLOOR && body.max_tokens < NEAR) {
    return { call: { filePath: join(project, "notes.txt"), content: note }, content: note, note: "small edit" }
  }
  rewrites++
  const content = `# Version ${rewrites}\n${source}`
  return { call: { filePath: join(project, "bowling.py"), content }, content, note: "rewrite" }
}

const server = createServer((request, response) => {
  let raw = ""
  request.on("data", (chunk) => (raw += chunk))
  request.on("end", () => {
    const body = JSON.parse(raw)
    const reply = answer(body)
    const prompt = promptTokens(body)
    const wanted = countTokens(reply.text ?? reply.content)
    const stopped = wanted > (body.max_tokens ?? Infinity)
    const sent = stopped ? body.max_tokens : wanted
    cut ||= stopped

    const row = [++requests, prompt, CONTEXT - prompt, body.max_tokens, sent]
    console.log(row.map((cell) => String(cell).padStart(12)).join("") + `   ${stopped ? "CUT OFF" : reply.note}`)

    // Like Ollama, never send a tool call that was cut off part way.
    const delta = { role: "assistant" }
    if (reply.text) delta.content = reply.text
    if (reply.call && !stopped) {
      const call = { name: "write", arguments: JSON.stringify(reply.call) }
      delta.tool_calls = [{ index: 0, id: `call_${requests}`, type: "function", function: call }]
    }
    const reason = stopped ? "length" : reply.call ? "tool_calls" : "stop"
    const usage = { prompt_tokens: prompt, completion_tokens: sent, total_tokens: prompt + sent }
    response.writeHead(200, { "content-type": "text/event-stream" })
    for (const chunk of [
      { choices: [{ index: 0, delta, finish_reason: null }] },
      { choices: [{ index: 0, delta: {}, finish_reason: reason }] },
      { choices: [], usage },
    ]) {
      response.write(`data: ${JSON.stringify({ id: "x", object: "chat.completion.chunk", model: "fake", ...chunk })}\n\n`)
    }
    response.end("data: [DONE]\n\n")
  })
})

server.listen(0, "127.0.0.1", () => {
  const config = {
    provider: {
      local: {
        npm: "@ai-sdk/openai-compatible",
        options: { baseURL: `http://127.0.0.1:${server.address().port}/v1`, apiKey: "none" },
        models: { fake: { tool_call: true, limit } },
      },
    },
    // Only keeps the chat-naming request out of the table.
    agent: { title: { disable: true } },
  }
  console.log(`limit: ${JSON.stringify(limit)}\n`)
  console.log(["request", "prompt", "really free", "max_tokens", "reply"].map((name) => name.padStart(12)).join(""))

  const env = { ...process.env, HOME: home, USERPROFILE: home, KILO_CONFIG_CONTENT: JSON.stringify(config) }
  for (const name of ["CONFIG", "DATA", "STATE", "CACHE"]) env[`XDG_${name}_HOME`] = join(home, name.toLowerCase())
  const kilo = join(here, "node_modules", "@kilocode", "cli", "bin", "kilo")
  const args = [kilo, "run", "--auto", "--format", "json", "-m", "local/fake", "Write a bowling scorer in bowling.py."]
  const child = spawn(process.execPath, args, { cwd: project, env, stdio: ["ignore", "pipe", "pipe"] })
  let output = ""
  let errors = ""
  child.stdout.on("data", (chunk) => (output += chunk))
  child.stderr.on("data", (chunk) => (errors += chunk))
  child.on("close", (code) => {
    server.close()
    writeFileSync(join(work, "kilo-output.jsonl"), output)
    writeFileSync(join(work, "kilo-stderr.txt"), errors)
    const reported = output.split("\n").filter((line) => line.startsWith('{"type":"error"')).length
    console.log(`\nKilo's exit code: ${code}. Errors in its JSON output: ${reported}.`)
    if (cut) console.log("Reproduced: Kilo cut a reply off, and the run ended there.")
    else if (rewrites === REWRITES) console.log("Not cut off: the model finished all its rewrites.")
    else console.log("Kilo stopped early for another reason. See its output.")
    console.log(`Kilo's output and logs: ${work}`)
  })
})
