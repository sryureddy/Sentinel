// Generates TypeScript types for the backend API from its OpenAPI document.
//
//   npm run generate:api                      # from the running backend (default URL below)
//   npm run generate:api -- ./openapi.json    # from an exported file
//   npm run check:api -- ./openapi.json       # fail if src/api/schema.d.ts is out of date
//
// The source can also be set with the OPENAPI_SOURCE environment variable.
import { readFile, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'
import { parseArgs } from 'node:util'
import { pathToFileURL } from 'node:url'

import openapiTS, { astToString } from 'openapi-typescript'

const DEFAULT_SOURCE = 'http://localhost:8000/openapi.json'
const OUTPUT = resolve(import.meta.dirname, '../src/api/schema.d.ts')
const HEADER = `/**
 * Generated from the Sentinel backend OpenAPI document by scripts/generate-api.mjs.
 * Do not edit by hand: run \`npm run generate:api\` instead.
 */

`

function toSourceUrl(source) {
  return /^https?:\/\//i.test(source) ? new URL(source) : pathToFileURL(resolve(source))
}

async function readExisting() {
  try {
    return await readFile(OUTPUT, 'utf8')
  } catch {
    return null
  }
}

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: { check: { type: 'boolean', default: false } },
})

const source = positionals[0] ?? process.env.OPENAPI_SOURCE ?? DEFAULT_SOURCE

let generated
try {
  const ast = await openapiTS(toSourceUrl(source))
  generated = HEADER + astToString(ast).replace(/\r\n/g, '\n')
} catch (error) {
  console.error(`Could not generate API types from ${source}`)
  console.error(error instanceof Error ? error.message : error)
  console.error('Is the backend running, or did you export openapi.json? See frontend/README.md.')
  process.exit(1)
}

if (values.check) {
  if ((await readExisting()) !== generated) {
    console.error('src/api/schema.d.ts is out of date with the backend OpenAPI document.')
    console.error('Run `npm run generate:api` and commit the result.')
    process.exit(1)
  }
  console.log('src/api/schema.d.ts is up to date.')
} else {
  await writeFile(OUTPUT, generated, 'utf8')
  console.log(`Wrote src/api/schema.d.ts from ${source}`)
}
