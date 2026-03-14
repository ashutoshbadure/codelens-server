import dotenv from "dotenv";
dotenv.config();

import express from "express";
import cors from "cors";
import authRoutes from "./routes/auth";
import githubRoutes from "./routes/github";
import reviewRoutes from "./routes/review";
import historyRoutes from "./routes/history";
import webhookRoutes from "./routes/webhooks";

const app = express();
const PORT = process.env.PORT ?? 3001;

app.use(cors({ origin: process.env.FRONTEND_URL, credentials: true }));

// Raw body needed for webhook signature verification
app.use("/webhooks", express.raw({ type: "*/*" }), (req, _res, next) => {
  if (req.body && Buffer.isBuffer(req.body)) {
    req.body = JSON.parse(req.body.toString());
  }
  next();
});

app.use(express.json());

app.use("/auth", authRoutes);
app.use("/github", githubRoutes);
app.use("/review", reviewRoutes);
app.use("/history", historyRoutes);
app.use("/webhooks", webhookRoutes);

app.get("/health", (_req, res) => res.json({ ok: true }));

app.listen(PORT, () => {
  console.log(`\n🚀 Server running at http://localhost:${PORT}\n`);
});
