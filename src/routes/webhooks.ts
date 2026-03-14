import { Router, Request, Response } from "express";
import crypto from "crypto";
import Anthropic from "@anthropic-ai/sdk";
import axios from "axios";
import { reviewsRepo } from "../db/reviewsRepo";
import { verifyToken, AuthRequest } from "../middleware/verifyToken";

const router = Router();
const WEBHOOK_SECRET = process.env.WEBHOOK_SECRET ?? "codelens-dev-secret";

// Verify GitHub's HMAC signature
function verifySignature(payload: string, signature: string): boolean {
  const expected =
    "sha256=" +
    crypto.createHmac("sha256", WEBHOOK_SECRET).update(payload).digest("hex");
  try {
    return crypto.timingSafeEqual(
      Buffer.from(expected),
      Buffer.from(signature),
    );
  } catch {
    return false;
  }
}

function gh(token: string) {
  return axios.create({
    baseURL: "https://api.github.com",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
    },
  });
}

// POST /webhooks/github — receive GitHub PR events
router.post("/github", async (req: Request, res: Response) => {
  const signature = req.headers["x-hub-signature-256"] as string;
  const event = req.headers["x-github-event"] as string;
  const rawBody = JSON.stringify(req.body);

  // Verify signature
  if (!signature || !verifySignature(rawBody, signature)) {
    res.status(401).json({ error: "Invalid signature" });
    return;
  }

  // Only handle PR opened/reopened events
  if (event !== "pull_request") {
    res.json({ ok: true, skipped: true });
    return;
  }

  const { action, pull_request, repository } = req.body;

  if (!["opened", "reopened", "synchronize"].includes(action)) {
    res.json({ ok: true, skipped: true });
    return;
  }

  // Acknowledge immediately — GitHub expects < 10s response
  res.json({ ok: true, message: "Review queued" });

  // Run review asynchronously
  const owner = repository.owner.login;
  const repo = repository.name;
  const prNumber = pull_request.number;
  const prTitle = pull_request.title;
  const prBody = pull_request.body;

  // Use a stored token or the installation token (for now use env fallback)
  const ghToken = process.env.GITHUB_FALLBACK_TOKEN;
  if (!ghToken) {
    console.log(
      "[webhook] No GITHUB_FALLBACK_TOKEN set — skipping auto-review",
    );
    return;
  }

  try {
    console.log(`[webhook] Auto-reviewing PR #${prNumber} in ${owner}/${repo}`);

    const { data: files } = await gh(ghToken).get<any[]>(
      `/repos/${owner}/${repo}/pulls/${prNumber}/files`,
      { params: { per_page: 30 } },
    );

    if (!files.length) return;

    const diffText = files
      .filter((f) => f.patch)
      .slice(0, 8)
      .map((f) => `### ${f.filename}\n\`\`\`diff\n${f.patch}\n\`\`\``)
      .join("\n\n");

    const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });
    const message = await anthropic.messages.create({
      model: "claude-sonnet-4-5",
      max_tokens: 2048,
      messages: [
        {
          role: "user",
          content: `You are a senior software engineer. Review this PR and respond with ONLY valid JSON:
{
  "score": <0-100>,
  "summary": "<2-3 sentences>",
  "comments": [{"id":"1","filename":"...","line":null,"severity":"critical|warning|suggestion|info","category":"security|performance|logic|style|docs","message":"...","suggestion":"..."}]
}

PR: ${prTitle}
${prBody ? `Description: ${prBody}` : ""}

${diffText}`,
        },
      ],
    });

    const text =
      message.content[0].type === "text" ? message.content[0].text : "";
    const cleaned = text
      .trim()
      .replace(/^```json\s*/i, "")
      .replace(/```\s*$/, "");
    const review = JSON.parse(cleaned);

    reviewsRepo.save({
      owner,
      repo,
      pr_number: prNumber,
      pr_title: prTitle,
      score: review.score,
      summary: review.summary,
      comments: JSON.stringify(review.comments),
      triggered_by: "webhook",
    });

    console.log(
      `[webhook] Auto-review saved for PR #${prNumber} — score ${review.score}`,
    );
  } catch (err: any) {
    console.error("[webhook] Auto-review failed:", err.message);
  }
});

// POST /webhooks/register — register webhook for a repo
router.post(
  "/register",
  verifyToken,
  async (req: AuthRequest, res: Response) => {
    const { owner, repo } = req.body;

    if (!owner || !repo) {
      res.status(400).json({ error: "owner and repo are required" });
      return;
    }

    try {
      const { data } = await gh(req.githubToken!).post<any>(
        `/repos/${owner}/${repo}/hooks`,
        {
          name: "web",
          active: true,
          events: ["pull_request"],
          config: {
            url: `${process.env.WEBHOOK_URL}/webhooks/github`,
            content_type: "json",
            secret: WEBHOOK_SECRET,
          },
        },
      );

      res.json({ ok: true, hook_id: data.id });
    } catch (err: any) {
      const msg = err.response?.data?.message ?? err.message;
      res.status(500).json({ error: `Failed to register webhook: ${msg}` });
    }
  },
);

export default router;
