const OPT_OUT = 'Not relevant? Just reply "no" and I will not email again.'

/**
 * Last check before an email leaves. Returns null when a placeholder would
 * reach the recipient, e.g. in copy drafted before placeholders were dropped.
 */
export function prepareEmail(subject: string, body: string, businessName: string): { subject: string; body: string } | null {
  const fill = (text: string) =>
    text.replace(/\{\{\s*businessName\s*\}\}/gi, () => businessName).replace(/\{\{\s*firstName\s*\}\}/gi, 'there')
  const out = { subject: fill(subject), body: fill(body) }
  if (/\{\{|\}\}|\[(your|first|company|business|sender|link)\b[^\]]*\]/i.test(out.subject + out.body)) return null
  return { subject: out.subject, body: `${out.body.trim()}\n\n${OPT_OUT}` }
}
