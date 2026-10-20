export type UserRole = "ADMIN" | "FIELD";

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresIn: string;
}

export interface AuthSession extends AuthTokens {
  user: AuthUser;
}
