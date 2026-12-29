import { FastifyInstance } from 'fastify'
import bcrypt from 'bcryptjs'
import { prisma } from '../lib/prisma'
import { signToken, authenticate, AuthenticatedRequest } from '../lib/auth'

export async function authRoutes(app: FastifyInstance): Promise<void> {
  app.post('/api/auth/login', async (req, reply) => {
    const { email, password } = req.body as { email: string; password: string }
    if (!email || !password) return reply.status(400).send({ error: 'Email and password required' })

    const user = await prisma.user.findUnique({ where: { email } })
    if (!user) return reply.status(401).send({ error: 'Invalid credentials' })

    const valid = await bcrypt.compare(password, user.passwordHash)
    if (!valid) return reply.status(401).send({ error: 'Invalid credentials' })

    const token = signToken({ userId: user.id, email: user.email, role: user.role })
    return reply.send({ token, user: { id: user.id, email: user.email, role: user.role } })
  })

  app.get('/api/auth/me', { preHandler: [authenticate] }, async (req, reply) => {
    const { userId } = (req as AuthenticatedRequest).user
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true, role: true, createdAt: true } })
    if (!user) return reply.status(404).send({ error: 'User not found' })
    return reply.send(user)
  })
}
