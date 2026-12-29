import { FastifyRequest, FastifyReply } from 'fastify'
import jwt from 'jsonwebtoken'
import { config } from '../config'

export interface JwtPayload {
  userId: string
  email: string
  role: string
}

export type AuthenticatedRequest = FastifyRequest & { user: JwtPayload }

export function signToken(payload: JwtPayload): string {
  return jwt.sign(payload, config.jwtSecret, { expiresIn: '7d' })
}

export function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, config.jwtSecret) as JwtPayload
}

export async function authenticate(req: FastifyRequest, reply: FastifyReply): Promise<void> {
  const auth = req.headers.authorization
  if (!auth?.startsWith('Bearer ')) {
    reply.status(401).send({ error: 'Unauthorized' })
    return
  }
  const token = auth.slice(7)
  try {
    const payload = verifyToken(token)
    ;(req as AuthenticatedRequest).user = payload
  } catch {
    reply.status(401).send({ error: 'Invalid or expired token' })
  }
}
