import { Router, Response } from 'express'
import axios from 'axios'
import { verifyToken, AuthRequest } from '../middleware/verifyToken'

const router = Router()

function gh(token: string) {
  return axios.create({
    baseURL: 'https://api.github.com',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
    },
  })
}

router.get('/user', verifyToken, async (req: AuthRequest, res: Response) => {
  try {
    const { data } = await gh(req.githubToken!).get<{
      login: string; name: string; avatar_url: string; email: string
    }>('/user')
    res.json({
      login:      data.login,
      name:       data.name,
      avatar_url: data.avatar_url,
      email:      data.email,
    })
  } catch (err: any) {
    res.status(err.response?.status ?? 500).json({ error: 'Failed to fetch user' })
  }
})

router.get('/repos', verifyToken, async (req: AuthRequest, res: Response) => {
  try {
    const { data } = await gh(req.githubToken!).get<any[]>('/user/repos', {
      params: { sort: 'pushed', per_page: 50, affiliation: 'owner,collaborator' },
    })
    res.json(data.map((r) => ({
      id:                r.id,
      name:              r.name,
      full_name:         r.full_name,
      description:       r.description,
      language:          r.language,
      stargazers_count:  r.stargazers_count,
      open_issues_count: r.open_issues_count,
      updated_at:        r.updated_at,
      private:           r.private,
    })))
  } catch (err: any) {
    res.status(err.response?.status ?? 500).json({ error: 'Failed to fetch repos' })
  }
})

router.get('/repos/:owner/:repo/pulls', verifyToken, async (req: AuthRequest, res: Response) => {
  const { owner, repo } = req.params
  try {
    const { data } = await gh(req.githubToken!).get<any[]>(
      `/repos/${owner}/${repo}/pulls`,
      { params: { state: 'open', per_page: 30, sort: 'updated' } }
    )
    res.json(data.map((pr) => ({
      id:            pr.id,
      number:        pr.number,
      title:         pr.title,
      user:          { login: pr.user.login, avatar_url: pr.user.avatar_url },
      state:         pr.state,
      created_at:    pr.created_at,
      updated_at:    pr.updated_at,
      body:          pr.body,
      additions:     pr.additions     ?? 0,
      deletions:     pr.deletions     ?? 0,
      changed_files: pr.changed_files ?? 0,
      head:          { ref: pr.head.ref },
      base:          { ref: pr.base.ref },
    })))
  } catch (err: any) {
    res.status(err.response?.status ?? 500).json({ error: 'Failed to fetch PRs' })
  }
})

router.get('/repos/:owner/:repo/pulls/:pull_number/files', verifyToken, async (req: AuthRequest, res: Response) => {
  const { owner, repo, pull_number } = req.params
  try {
    const { data } = await gh(req.githubToken!).get<any[]>(
      `/repos/${owner}/${repo}/pulls/${pull_number}/files`,
      { params: { per_page: 30 } }
    )
    res.json(data.map((f) => ({
      filename:  f.filename,
      status:    f.status,
      additions: f.additions,
      deletions: f.deletions,
      patch:     f.patch ?? '',
    })))
  } catch (err: any) {
    res.status(err.response?.status ?? 500).json({ error: 'Failed to fetch diff' })
  }
})

export default router;