import axios from "axios";
import { io, Socket } from "socket.io-client";
import { buildSignInRedirectUrl } from "@/lib/authRedirect";

let socket: Socket | null = null;
let isRefreshingSocketToken = false;
let lastRefreshAttemptAt = 0;

const SOCKET_REFRESH_COOLDOWN_MS = 10_000;

/**
 * Updates the JWT query parameter used by the Socket.IO handshake so
 * reconnects always present the latest access token to Nginx /auth-validate.
 */
export const syncSocketAuthToken = (token: string | null): void => {
  if (!socket) return;
  socket.io.opts.query = token ? { token } : {};
};

/**
 * Returns a singleton Socket.IO client connected to realtime_service.
 * Passes userId and username as handshake auth so the server can identify
 * the sender without trusting client-sent message payloads.
 */
export const getSocket = (userId: string, username: string): Socket => {
  const latestToken = localStorage.getItem("accessToken");

  if (!socket) {
    socket = io("/", {
      // Vite proxy routes /realtime/* -> nginx -> realtime_service:3004
      path: "/realtime/socket.io",
      auth: {
        userId,
        username,
      },
      query: latestToken ? { token: latestToken } : {},
      transports: ["websocket"],
      autoConnect: false,
    });

    // Always pull the latest accessToken from localStorage right before each reconnect
    socket.io.on("reconnect_attempt", () => {
      syncSocketAuthToken(localStorage.getItem("accessToken"));
    });

    // If the handshake fails (e.g. Nginx returned 401 on an expired 15m JWT),
    // sync any token refreshed by apiClient or trigger a refresh automatically.
    socket.on("connect_error", async () => {
      if (!socket) return;

      const storedToken = localStorage.getItem("accessToken");
      const currentQuery = socket.io.opts.query as Record<string, string> | undefined;
      const currentToken = currentQuery?.token ?? null;

      // Fast path: apiClient already refreshed localStorage since this socket was configured
      if (storedToken && storedToken !== currentToken) {
        syncSocketAuthToken(storedToken);
        return;
      }

      if (!storedToken || isRefreshingSocketToken) return;
      const now = Date.now();
      if (now - lastRefreshAttemptAt < SOCKET_REFRESH_COOLDOWN_MS) return;

      isRefreshingSocketToken = true;
      lastRefreshAttemptAt = now;

      try {
        const res = await axios.post<{ accessToken?: string }>(
          "/auth/refresh",
          {},
          { withCredentials: true }
        );
        const newAccessToken = res.data?.accessToken;
        if (newAccessToken) {
          localStorage.setItem("accessToken", newAccessToken);
          syncSocketAuthToken(newAccessToken);
        }
      } catch (err) {
        // Only force sign-in if the refresh token itself was rejected with 401
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          localStorage.removeItem("accessToken");
          localStorage.removeItem("user");
          disconnectSocket();
          const intended = `${window.location.pathname}${window.location.search}${window.location.hash}`;
          window.location.href = buildSignInRedirectUrl(intended);
        }
      } finally {
        isRefreshingSocketToken = false;
      }
    });
  } else {
    socket.auth = { userId, username };
    syncSocketAuthToken(latestToken);
  }

  return socket;
};

export const disconnectSocket = (): void => {
  if (socket) {
    socket.disconnect();
    socket = null;
  }
};
