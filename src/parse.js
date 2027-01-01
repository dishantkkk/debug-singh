// Finds the real culprit in a Java stack trace: the deepest "Caused by",
// and the first line that belongs to your code and not to a framework.

const HEADER =
  /^\s*(?:\S.*?\s)??(Caused by: )?(?:Exception in thread "[^"]*" )?((?:[a-zA-Z_][\w$]*\.)+[A-Z][\w$]*(?:Exception|Error|Throwable|Failure))(?:: (.*))?$/;

const FRAME =
  /^\s*at (?:[\w.-]+(?:@[\w.-]+)?\/+)*([\w.$]+)\.([\w$<>]+)\(([\w$-]+\.(?:java|kt|scala|groovy)):(\d+)\)/;

const FRAMEWORK =
  /^(?:java|javax|jdk|sun|com\.sun|jakarta|kotlin|scala|groovy|org\.(?:springframework|apache|hibernate|postgresql|junit|mockito|slf4j|eclipse|gradle|codehaus|jboss|aspectj)|com\.(?:zaxxer|fasterxml|mysql|google|github\.benmanes)|ch\.qos|io\.(?:netty|micrometer|lettuce)|reactor|net\.bytebuddy|lombok|redis\.clients|feign)\./;

export function parse(text) {
  const blocks = [];
  let block = null;
  let section = null;

  for (const line of text.split('\n')) {
    const frame = FRAME.exec(line);
    if (frame) {
      if (section) {
        section.frames.push({
          className: frame[1],
          method: frame[2],
          file: frame[3],
          line: Number(frame[4]),
        });
      }
      continue;
    }
    const header = HEADER.exec(line);
    if (!header) continue;
    section = { type: header[2], message: (header[3] ?? '').trim(), frames: [] };
    if (header[1] && block) block.push(section);
    else blocks.push((block = [section]));
  }

  // The first exception that has a stack trace is usually the real incident.
  const main = blocks.find((b) => b.some((s) => s.frames.length)) ?? blocks[0];
  if (!main) return { root: null, chain: [], scene: null };

  const root = main[main.length - 1];
  const isYours = (f) => !FRAMEWORK.test(f.className);
  const scene =
    root.frames.find(isYours) ??
    main.flatMap((s) => s.frames).find(isYours) ??
    null;

  return { root, chain: main.map((s) => `${s.type}: ${s.message}`), scene };
}
