import axios from "axios";
import { publicBackendUrl } from "../utils/wake-backend";
import {
  clearTokens,
  getAccessToken,
  getRefreshToken,
  storeTokens,
} from "../utils/auth-tokens";

// No BFF: the browser calls the backend service directly at its real
// origin (utils/wake-backend), so the very first API call of a visit
// is itself what starts a sleeping Render backend waking.
export const API_BASE_URL = `${publicBackendUrl()}/api/v1`;

const options = { baseURL: API_BASE_URL, timeout: 20000 };
export const api = axios.create(options);
export const refreshClient = axios.create(options);
let refreshing = null;

// One shared session refresh: the stored refresh token goes in the
// request payload, the rotated pair goes back into storage.
// Concurrent 401s share the same in-flight refresh.
export function refreshSession() {
  if (!refreshing) {
    refreshing = (async () => {
      const refreshToken = getRefreshToken();
      if (!refreshToken) {
        throw { response: { status: 401, data: null } };
      }
      const { data } = await refreshClient.post("/auth/refresh", {
        refresh_token: refreshToken,
      });
      storeTokens(data);
      return data;
    })().finally(() => {
      refreshing = null;
    });
  }
  return refreshing;
}

// Every request carries the stored access token as a Bearer header.
api.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers = config.headers || {};
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const request = error.config;
    if (error.response?.status !== 401 || !request || request.skipAuthRefresh || request._retry) {
      return Promise.reject(error);
    }
    request._retry = true;
    try {
      await refreshSession();
      return await api(request);
    } catch (refreshError) {
      if ([401, 403].includes(refreshError.response?.status) && typeof window !== "undefined") {
        clearTokens();
        window.dispatchEvent(new Event("session-expired"));
      }
      return Promise.reject(refreshError);
    }
  },
);

export function getErrorMessage(error) {
  const status = error.response?.status;
  if (status === 429) return "Bạn thao tác hơi nhanh. Vui lòng thử lại sau một phút.";
  if (status === 409) return "Email này đã được đăng ký. Bạn có thể đăng nhập.";
  if (status === 401) return "Email hoặc mật khẩu chưa đúng, hoặc phiên đăng nhập đã hết hạn.";
  if (status === 403) return "Yêu cầu bị từ chối. Hãy mở ứng dụng bằng địa chỉ đã cấu hình.";
  if (status === 422) return "Thông tin chưa hợp lệ. Hãy kiểm tra email, tên và độ dài mật khẩu.";
  if (status >= 500) return "Máy chủ chưa sẵn sàng. Vui lòng kiểm tra backend và cơ sở dữ liệu.";
  if (!error.response) return "Không kết nối được máy chủ. Hãy kiểm tra kết nối và backend.";
  return "Không thể hoàn tất thao tác. Vui lòng thử lại.";
}
