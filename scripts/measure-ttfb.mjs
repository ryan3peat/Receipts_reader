// Times how long each page takes to start responding and to finish.
//
// PowerShell:
//   $env:BASE_URL = "https://receipts-reader.vercel.app"
//   $env:COOKIE = "<the Cookie request header copied from the browser while signed in>"
//   node scripts/measure-ttfb.mjs
//
// Pass routes as arguments to time other pages: node scripts/measure-ttfb.mjs /dashboard /sap

const baseUrl = (process.env.BASE_URL || "http://localhost:7331").replace(/\/$/, "")
const cookie = process.env.COOKIE || ""
const runs = Math.max(1, Number(process.env.RUNS) || 5)
const routes =
  process.argv.length > 2
    ? process.argv.slice(2)
    : ["/dashboard", "/transactions", "/unsorted", "/employees", "/sap", "/settings/users"]

function median(values) {
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2
}

async function timeOnce(url) {
  const started = performance.now()
  const response = await fetch(url, {
    redirect: "manual",
    headers: cookie ? { cookie } : {},
  })
  // fetch resolves once the status and headers arrive, which is the first byte.
  const firstByte = performance.now() - started
  await response.arrayBuffer()
  return {
    firstByte,
    total: performance.now() - started,
    status: response.status,
    region: response.headers.get("x-vercel-id") || "",
  }
}

if (!cookie) {
  console.warn("COOKIE is not set, so signed-in pages will only show the redirect to the sign-in page.\n")
}

// The first request opens the connection. A browser pays that once, so it is left out of the timings.
try {
  await timeOnce(`${baseUrl}/enter`)
} catch {
  console.error(`Could not reach ${baseUrl}. Set BASE_URL, or start the app first.`)
  process.exit(1)
}

const rows = []
for (const route of routes) {
  const samples = []
  for (let run = 0; run < runs; run++) {
    samples.push(await timeOnce(baseUrl + route))
  }
  const last = samples[samples.length - 1]
  rows.push({
    route,
    status: last.status,
    "first byte ms": Math.round(median(samples.map((sample) => sample.firstByte))),
    "complete ms": Math.round(median(samples.map((sample) => sample.total))),
    // edge::function region, for example syd1::syd1 once the functions run next to the database.
    region: last.region.split("::").slice(0, -1).join("::"),
  })
}

console.log(`${baseUrl}, median of ${runs} runs`)
console.table(rows)
