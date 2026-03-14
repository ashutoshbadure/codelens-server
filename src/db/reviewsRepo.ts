import db from "./database";

export interface ReviewRecord {
  id: number;
  owner: string;
  repo: string;
  pr_number: number;
  pr_title: string;
  score: number;
  summary: string;
  comments: string; // JSON string
  triggered_by: string;
  created_at: string;
}

export const reviewsRepo = {
  save(data: Omit<ReviewRecord, "id" | "created_at">) {
    const stmt = db.prepare(`
      INSERT INTO reviews (owner, repo, pr_number, pr_title, score, summary, comments, triggered_by)
      VALUES (@owner, @repo, @pr_number, @pr_title, @score, @summary, @comments, @triggered_by)
    `);
    const result = stmt.run(data);
    return result.lastInsertRowid;
  },

  getAll(limit = 50): ReviewRecord[] {
    return db
      .prepare(
        `
      SELECT * FROM reviews
      ORDER BY created_at DESC
      LIMIT ?
    `,
      )
      .all(limit) as ReviewRecord[];
  },

  getByRepo(owner: string, repo: string): ReviewRecord[] {
    return db
      .prepare(
        `
      SELECT * FROM reviews
      WHERE owner = ? AND repo = ?
      ORDER BY created_at DESC
      LIMIT 30
    `,
      )
      .all(owner, repo) as ReviewRecord[];
  },

  getByPR(owner: string, repo: string, prNumber: number): ReviewRecord[] {
    return db
      .prepare(
        `
      SELECT * FROM reviews
      WHERE owner = ? AND repo = ? AND pr_number = ?
      ORDER BY created_at DESC
    `,
      )
      .all(owner, repo, prNumber) as ReviewRecord[];
  },

  delete(id: number) {
    db.prepare("DELETE FROM reviews WHERE id = ?").run(id);
  },

  getStats() {
    return db
      .prepare(
        `
      SELECT
        COUNT(*)                          AS total_reviews,
        ROUND(AVG(score), 1)              AS avg_score,
        SUM(json_array_length(comments))  AS total_comments,
        COUNT(DISTINCT owner || '/' || repo) AS repos_reviewed
      FROM reviews
    `,
      )
      .get() as {
      total_reviews: number;
      avg_score: number;
      total_comments: number;
      repos_reviewed: number;
    };
  },
};
