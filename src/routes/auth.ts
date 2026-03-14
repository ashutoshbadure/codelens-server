import { Router, Request, Response } from 'express'
import axios from 'axios'

const router = Router()

// Step 1: Redirect user to GitHub
router.get('/login', (_req: Request, res: Response) => {
  const params = new URLSearchParams({
    client_id: process.env.GITHUB_CLIENT_ID!,
    scope: 'read:user repo',
    allow_signup: 'true',
  })
  res.redirect(`https://github.com/login/oauth/authorize?${params}`)
})

// Step 2: GitHub redirects back here with ?code=...
router.get('/callback', async (req: Request, res: Response) => {
  const { code } = req.query

  if (!code) {
    res.redirect(`${process.env.FRONTEND_URL}/?error=missing_code`)
    return
  }

 try {
    const tokenRes = await axios.post(
      'https://github.com/login/oauth/access_token',
      {
        client_id:     process.env.GITHUB_CLIENT_ID,
        client_secret: process.env.GITHUB_CLIENT_SECRET,
        code,
      },
      { headers: { Accept: 'application/json' } }
    )

    // ADD THESE LINES — see exactly what GitHub returns
    console.log('[auth/callback] GitHub response status:', tokenRes.status)
    console.log('[auth/callback] GitHub response data:', JSON.stringify(tokenRes.data))

    const { access_token, error } = tokenRes.data as { access_token?: string; error?: string }

    if (error || !access_token) {
      console.log('[auth/callback] Token exchange failed — error:', error)
      res.redirect(`${process.env.FRONTEND_URL}/?error=token_exchange_failed`)
      return
    }

    res.redirect(`${process.env.FRONTEND_URL}/auth/success#token=${access_token}`)

  } catch (err: any) {
    console.error('[auth/callback] Exception:', err.message)
    console.error('[auth/callback] Response data:', err.response?.data)
    res.redirect(`${process.env.FRONTEND_URL}/?error=server_error`)
  }
})

export default router