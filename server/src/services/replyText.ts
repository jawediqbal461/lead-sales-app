import { simpleParser } from 'mailparser'

/** The words the person wrote: no headers, encoding or quoted copy of our own email. */
export async function readReplyText(source: Buffer): Promise<string> {
  const mail = await simpleParser(source)
  const lines = (mail.text ?? '').split(/\r?\n/)
  const quoteStart = lines.findIndex((l) => /^\s*>|^On .+wrote:\s*$|^-{3,}\s*Original Message/i.test(l))
  const own = (quoteStart > 0 ? lines.slice(0, quoteStart) : lines).join('\n').trim()
  return own.slice(0, 3000)
}
