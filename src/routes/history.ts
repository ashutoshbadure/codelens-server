import { Router, Response } from "express";
import { verifyToken, AuthRequest } from "../middleware/verifyToken";
import { reviewsRepo } from "../db/reviewsRepo";

const router = Router();

// GET /history — all reviews
router.get("/", verifyToken, (_req: AuthRequest, res: Response) => {
  try {
    const reviews = reviewsRepo.getAll();
    res.json(
      reviews.map((r) => ({
        ...r,
        comments: JSON.parse(r.comments),
      })),
    );
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch history" });
  }
});

// GET /history/stats
router.get("/stats", verifyToken, (_req: AuthRequest, res: Response) => {
  try {
    res.json(reviewsRepo.getStats());
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch stats" });
  }
});

// GET /history/:owner/:repo — reviews for a specific repo
router.get("/:owner/:repo", verifyToken, (req: AuthRequest, res: Response) => {
  const { owner, repo } = req.params;
  try {
    const reviews = reviewsRepo.getByRepo(owner as any, repo as any);
    res.json(
      reviews.map((r) => ({
        ...r,
        comments: JSON.parse(r.comments),
      })),
    );
  } catch (err) {
    res.status(500).json({ error: "Failed to fetch repo history" });
  }
});

// DELETE /history/:id — delete a review
router.delete("/:id", verifyToken, (req: AuthRequest, res: Response) => {
  const id = parseInt(req.params.id as any);
  try {
    reviewsRepo.delete(id);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: "Failed to delete review" });
  }
});

export default router;
