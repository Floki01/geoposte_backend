import cors from "cors";
import express from "express";
import { env } from "./config/env.js";
import { errorHandler, notFoundHandler } from "./middleware/error-handler.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { surveysRouter } from "./modules/surveys/surveys.routes.js";

export const app = express();

app.use(cors({ origin: env.corsOrigins, exposedHeaders: ["Content-Disposition"] }));
app.use(express.json({ limit: "100kb" }));

app.get("/health", (_req, res) => {
  res.status(200).json({ status: "ok" });
});

app.use("/auth", authRouter);
app.use("/surveys", surveysRouter);

app.use(notFoundHandler);
app.use(errorHandler);
