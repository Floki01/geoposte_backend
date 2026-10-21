import type { Request, Response } from "express";
import { sendSuccess } from "../../shared/http-response.js";
import { login, logout, refreshSession } from "./auth.service.js";
import { parseLoginInput, parseRefreshInput } from "./auth.validation.js";

export async function loginHandler(req: Request, res: Response): Promise<void> {
  const session = await login(parseLoginInput(req.body));
  sendSuccess(res, 200, "Sesión iniciada correctamente", session);
}

export async function refreshHandler(req: Request, res: Response): Promise<void> {
  const { refreshToken } = parseRefreshInput(req.body);
  const session = await refreshSession(refreshToken);
  
  sendSuccess(res, 200, "Sesión renovada correctamente", session);
}

export async function logoutHandler(req: Request, res: Response): Promise<void> {
  const { refreshToken } = parseRefreshInput(req.body);
  await logout(refreshToken);
  sendSuccess(res, 200, "Sesión cerrada correctamente", null);
}
