import { all, faces, write } from './geometry.mjs'
const out = {}
for (const row of all) out[row.key] = await faces(row)
write(process.argv[2], out)
