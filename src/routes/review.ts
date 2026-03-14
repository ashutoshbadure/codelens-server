import { Router, Response } from "express";
import Anthropic from "@anthropic-ai/sdk";
import { verifyToken, AuthRequest } from "../middleware/verifyToken";
import { reviewsRepo } from "../db/reviewsRepo";
import axios from "axios";

const router = Router();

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

// Build the prompt from real diff files
function buildReviewPrompt(
  prTitle: string,
  prBody: string | null,
  files: any[],
): string {
  const diffText = files
    .filter((f) => f.patch)
    .slice(0, 8) // max 8 files to stay within context
    .map(
      (f) =>
        `### File: ${f.filename} (+${f.additions} -${f.deletions})\n\`\`\`diff\n${f.patch}\n\`\`\``,
    )
    .join("\n\n");

  return `You are a senior software engineer performing a thorough code review.

## Pull Request: ${prTitle}
${prBody ? `**Description:** ${prBody}\n` : ""}

## Diff
${diffText}

## Your Task
Review this diff and respond with ONLY valid JSON in this exact shape — no markdown, no preamble:

{
  "score": <integer 0-100>,
  "summary": "<2-3 sentence overall assessment>",
  "comments": [
    {
      "id": "<unique string>",
      "filename": "<filename or null>",
      "line": <line number or null>,
      "severity": "<critical|warning|suggestion|info>",
      "category": "<security|performance|logic|style|docs>",
      "message": "<clear explanation of the issue>",
      "suggestion": "<concrete fix or null>"
    }
  ]
}

Rules:
- Score 90-100: excellent, minimal issues
- Score 70-89: good with a few things to address
- Score 50-69: several issues, needs work before merge
- Score below 50: significant problems found
- Include 3-8 comments covering different aspects
- Be specific and actionable, reference actual code from the diff
- critical = must fix before merge, warning = should fix, suggestion = nice to have, info = FYI`;
}

// POST /review/:owner/:repo/:pull_number — stream a review
router.post(
  "/:owner/:repo/:pull_number",
  verifyToken,
  async (req: AuthRequest, res: Response) => {
    const { owner, repo, pull_number } = req.params;

    try {
      // 1. Fetch PR metadata + diff from GitHub
      const [prRes, filesRes] = await Promise.all([
        gh(req.githubToken!).get<any>(
          `/repos/${owner}/${repo}/pulls/${pull_number}`,
        ),
        gh(req.githubToken!).get<any[]>(
          `/repos/${owner}/${repo}/pulls/${pull_number}/files`,
          {
            params: { per_page: 30 },
          },
        ),
      ]);

      const pr = prRes.data;
      const files = filesRes.data;

      if (!files.length) {
        res.status(400).json({ error: "No diff files found for this PR" });
        return;
      }

      const prompt = buildReviewPrompt(pr.title, pr.body, files);

      // 2. Set SSE headers for streaming
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      // 3. Stream Claude's response token by token
      let fullText = "";

      const anthropic = new Anthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      });
      const stream = await anthropic.messages.stream({
        model: "claude-sonnet-4-5",
        max_tokens: 2048,
        messages: [{ role: "user", content: prompt }],
      });

      for await (const chunk of stream) {
        if (
          chunk.type === "content_block_delta" &&
          chunk.delta.type === "text_delta"
        ) {
          const token = chunk.delta.text;
          fullText += token;
          // Send each token to the client as an SSE event
          res.write(`data: ${JSON.stringify({ token })}\n\n`);
        }
      }

      // 4. Parse and validate the completed JSON
      const cleaned = fullText
        .trim()
        .replace(/^```json\s*/i, "")
        .replace(/```\s*$/, "");
      let review: any;

      try {
        review = JSON.parse(cleaned);
      } catch {
        res.write(
          `data: ${JSON.stringify({ error: "Failed to parse AI response" })}\n\n`,
        );
        res.end();
        return;
      }
      // 5. Save to database
      try {
        reviewsRepo.save({
          owner: owner as any,
          repo: repo as any,
          pr_number: parseInt(pull_number as any),
          pr_title: pr.title,
          score: review.score,
          summary: review.summary,
          comments: JSON.stringify(review.comments),
          triggered_by: "manual",
        });
      } catch (dbErr) {
        console.error("[review] DB save failed:", dbErr);
        // Don't fail the request — DB save is best-effort
      }

      // 6. Send final complete event
      res.write(`data: ${JSON.stringify({ done: true, review })}\n\n`);
      res.end();
      // 5. Send final complete event
      res.write(`data: ${JSON.stringify({ done: true, review })}\n\n`);
      res.end();
    } catch (err: any) {
      console.error("[review] Error:", err.message);
      if (!res.headersSent) {
        res.status(500).json({ error: "Review failed" });
      } else {
        res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
        res.end();
      }
    }
  },
);

// POST /review/:owner/:repo/:pull_number/chat — chat about the PR
router.post(
  "/:owner/:repo/:pull_number/chat",
  verifyToken,
  async (req: AuthRequest, res: Response) => {
    const { owner, repo, pull_number } = req.params;
    const { message, history, diffSummary } = req.body;

    if (!message) {
      res.status(400).json({ error: "message is required" });
      return;
    }

    try {
      res.setHeader("Content-Type", "text/event-stream");
      res.setHeader("Cache-Control", "no-cache");
      res.setHeader("Connection", "keep-alive");
      res.flushHeaders();

      // Build messages array from chat history
      const messages: { role: "user" | "assistant"; content: string }[] = [
        {
          role: "user",
          content: `You are a helpful code review assistant. The user is asking about PR #${pull_number} in ${owner}/${repo}.

${diffSummary ? `Here is a summary of the changes:\n${diffSummary}\n` : ""}

Answer questions about this PR clearly and concisely. Reference specific files or lines when relevant.`,
        },
        {
          role: "assistant",
          content: "Understood. I'm ready to answer questions about this PR.",
        },
        ...(history ?? []),
        { role: "user", content: message },
      ];

      const anthropic = new Anthropic({
        apiKey: process.env.ANTHROPIC_API_KEY,
      });
      const stream = await anthropic.messages.stream({
        model: "claude-sonnet-4-5",
        max_tokens: 1024,
        messages,
      });

      for await (const chunk of stream) {
        if (
          chunk.type === "content_block_delta" &&
          chunk.delta.type === "text_delta"
        ) {
          res.write(`data: ${JSON.stringify({ token: chunk.delta.text })}\n\n`);
        }
      }

      res.write(`data: ${JSON.stringify({ done: true })}\n\n`);
      res.end();
    } catch (err: any) {
      console.error("[chat] Error:", err.message);
      res.write(`data: ${JSON.stringify({ error: err.message })}\n\n`);
      res.end();
    }
  },
);

export default router;
