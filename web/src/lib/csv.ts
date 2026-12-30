// Cells come from scraped pages, so defuse anything a spreadsheet would run as a formula
const cell = (value: unknown): string => {
  const text = String(value ?? '')
  return `"${(/^[=+\-@\t\r]/.test(text) ? `'${text}` : text).replace(/"/g, '""')}"`
}

export function downloadCsv(filename: string, rows: unknown[][]): void {
  const blob = new Blob(['\uFEFF' + rows.map((r) => r.map(cell).join(',')).join('\r\n')], { type: 'text/csv;charset=utf-8' })
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = filename
  link.click()
  URL.revokeObjectURL(link.href)
}

/** Reads a CSV file, including quoted cells. Excel in some regions separates with ";". */
export function parseCsv(text: string): string[][] {
  const body = text.replace(/^\uFEFF/, '')
  const header = body.split(/\r?\n/, 1)[0]
  const separator = header.split(';').length > header.split(',').length ? ';' : ','
  const rows: string[][] = []
  let row: string[] = []
  let value = ''
  let quoted = false

  for (let i = 0; i < body.length; i++) {
    const ch = body[i]
    if (quoted) {
      if (ch === '"' && body[i + 1] === '"') { value += '"'; i++ }
      else if (ch === '"') quoted = false
      else value += ch
    } else if (ch === '"') quoted = true
    else if (ch === separator) { row.push(value); value = '' }
    else if (ch === '\n') { row.push(value); rows.push(row); row = []; value = '' }
    else if (ch !== '\r') value += ch
  }
  if (value || row.length) rows.push([...row, value])
  return rows.filter((r) => r.some((v) => v.trim()))
}
