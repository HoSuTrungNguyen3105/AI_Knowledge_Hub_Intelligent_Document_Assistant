import { api } from "./api";
import { clearTokens, getRefreshToken, storeTokens } from "../utils/auth-tokens";

export const authService = {
  async register(values) {
    const { data } = await api.post("/auth/register", values, { skipAuthRefresh: true });
    storeTokens(data);
    return data.user;
  },
  async login(values) {
    const { data } = await api.post("/auth/login", values, { skipAuthRefresh: true });
    storeTokens(data);
    return data.user;
  },
  async updateProfile(values) {
    const { data } = await api.patch("/auth/me", values);
    return data;
  },
  async me() {
    const { data } = await api.get("/auth/me");
    return data;
  },
  async logout() {
    try {
      await api.post(
        "/auth/logout",
        { refresh_token: getRefreshToken() },
        { skipAuthRefresh: true },
      );
    } finally {
      clearTokens();
    }
  },
};
