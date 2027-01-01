<p align="center">
  <img src="assets/duck-pointing.png" width="240" alt="Debug Singh, a yellow duck in a green detective hat">
</p>

<h1 align="center">Debug Singh</h1>

<p align="center">A detective duck that files an FIR against your bugs.</p>

```
$ debug-singh -- mvn spring-boot:run

🦆 FIR No. 2823  filed by Detective Debug Singh

  Crime          NullPointerException
  Crime scene    OrderService.java, line 42
  Victim         Your weekend plan
  Main suspect   Customer.getAddress()
  Motive         Everyone assumed it had a value. Nobody asked it.

  Verdict        Customer.getAddress() is null when this line runs.

  How to fix it
  1. Find out why it is null. Missing data is often the real bug.
  2. If it can be empty, handle that case before this line.
  3. If it must never be empty, check it early with Objects.requireNonNull.

  Sentence       Write one unit test with a missing value.
```

In India, an FIR (First Information Report) is what the police write when you report a crime. Your stack trace is a crime. So.

## Try it

You need Node.js 20 or newer.

```bash
git clone https://github.com/dishantkkk/debug-singh.git
cd debug-singh
npm install
npm link
```

Permission error on `npm link`? Do not use `sudo`. Add a shortcut instead (zsh, run inside the project folder):

```bash
echo "alias debug-singh='node \"$PWD/src/cli.js\"'" >> ~/.zshrc
source ~/.zshrc
```

Then call the detective in any of these ways:

```bash
debug-singh -- mvn test                 # run a command, investigate if it fails
docker logs my-app 2>&1 | debug-singh   # investigate some output
debug-singh error.log                   # investigate a file
```

## Share the FIR

```bash
debug-singh error.log --card fir.png --private
```

<img src="docs/fir-example.png" width="360" alt="An FIR card for a NullPointerException, with the duck pointing at the verdict">

`--private` hides file names and names from your code. Still look at the image before you post it.

## What it can solve

It knows common errors from **Java, Spring Boot, Kafka, Docker, Kubernetes, databases, Maven or Gradle builds and the terminal itself**. See them all with `debug-singh --list`.

It skips the 40 lines of framework noise, finds the deepest "Caused by", and points at the first line that is yours.

If it does not know an error, it says so. It does not invent an answer.

## Private by design

- Works offline. No account, no API key, no tracking.
- Hides passwords, tokens and keys it recognises before showing anything. This is a safety net, not a guarantee.
- `--ai` asks a model on **your own computer** through [Ollama](https://ollama.com), and only for unsolved cases. Answers are marked as a guess.

```bash
ollama pull llama3.2
debug-singh error.log --ai
```

Use another model with `DEBUG_SINGH_MODEL`.

## Options

| Option | What it does |
|---|---|
| `--card <file>` | Save the FIR as an image (.png or .svg) |
| `--private` | Hide names from your code |
| `--ai` | Ask a local model when the case is unsolved |
| `--json` | Print the result as JSON |
| `--list` | Show every known crime |
| `--no-color` | Plain text |

With `-- <command>`, Debug Singh keeps the exit code of your command, so scripts still work.

## Teach him a new crime

Every error is one small entry in [`src/rules.js`](src/rules.js). See [CONTRIBUTING.md](CONTRIBUTING.md), or [report an unsolved crime](https://github.com/dishantkkk/debug-singh/issues/new/choose).

## Who made this

[Dishant Kushwaha](https://github.com/dishantkkk), who builds backends and explains everyday tech on [Dishant in Beta](https://www.youtube.com/channel/UCyECjAlrcWK0CksQx-8idmw). Always a work in progress.

MIT License
