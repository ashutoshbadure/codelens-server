import { Request, Response, NextFunction } from 'express'

export interface AuthRequest extends Request {
  githubToken?: string
}

export function verifyToken(req: AuthRequest, res: Response, next: NextFunction) {
  const auth = req.headers.authorization
  if (!auth || !auth.startsWith('Bearer ')) {
    res.status(401).json({ error: 'Missing token' })
    return
  }
  req.githubToken = auth.split(' ')[1]
  next()
}