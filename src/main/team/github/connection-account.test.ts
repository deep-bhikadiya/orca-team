import { expect, it } from 'vitest'
import { accountInTable } from './connection-account'

// Port 0x1F90 is 8080, the go-between's; 0xC350 and 0xC351 are 50000 and 50001.
const table = `  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode
   0: 0100007F:1F90 00000000:0000 0A 00000000:00000000 00:00000000 00000000 10001        0 11 1
   1: 0100007F:1F90 0100007F:C350 01 00000000:00000000 00:00000000 00000000 10001        0 12 1
   2: 0100007F:C350 0100007F:1F90 01 00000000:00000000 00:00000000 00000000 30001        0 13 1
   3: 0100007F:C351 0100007F:1F90 06 00000000:00000000 03:00000000 00000000     0        0 0 3
   4: 0200007F:C351 0100007F:1F90 01 00000000:00000000 00:00000000 00000000 30002        0 14 1
`

it("finds the account at the client's end, not the server's own", () => {
  expect(accountInTable(table, 50_000, 8080)).toBe(30_001)
})

it('finds nobody for a connection that is over, from elsewhere or not listed', () => {
  expect(accountInTable(table, 50_001, 8080)).toBeUndefined()
  expect(accountInTable(table, 50_002, 8080)).toBeUndefined()
  expect(accountInTable('', 50_000, 8080)).toBeUndefined()
})
