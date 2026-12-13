import React, {
  createContext,
  useState,
  useContext,
  useEffect,
  useCallback,
} from "react";
import { jwtDecode } from "jwt-decode";
import api from "../utils/api";
import {
  getNotifications,
  markAllAsRead,
  markRead,
} from "../services/notificationService";
import { getActiveTasksCount } from "../services/taskService";
import { getUnreadMessagesCount } from "../services/messagingService";
import { playNotificationChime } from "../utils/soundService";

const AuthContext = createContext(null);

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [notifications, setNotifications] = useState([]);
  const [unreadTasks, setUnreadTasks] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);
  const [vibrateBell, setVibrateBell] = useState(false);
  const [socket, setSocket] = useState(null);

  useEffect(() => {
    if (!isAuthenticated || !user) {
      if (socket) {
        socket.disconnect();
        setSocket(null);
      }
      return;
    }

    const socketUrl = import.meta.env.VITE_API_BASE_URL || "http://localhost:5000";
    let activeSocket = null;

    import("socket.io-client").then(({ io }) => {
      if (!isAuthenticated) return;
      
      const token = localStorage.getItem("authToken");
      activeSocket = io(socketUrl, {
        transports: ["websocket", "polling"],
        withCredentials: true,
        auth: { token }
      });

      activeSocket.on("connect", () => {
        console.log("Global notification socket connected");
        const rolePrefix = user.role === 'superadmin' ? 'superadmin' : user.role === 'parent' ? 'parent' : 'staff';
        const roomName = `user_${rolePrefix}_${user.id}`;
        activeSocket.emit("join", { conversation_id: roomName });
      });

      activeSocket.on("new_inapp_notification", (notif) => {
        console.log("Real-time notification received:", notif);
        
        // Play premium double chime using unlocked sound service
        playNotificationChime();

        // Trigger visual vibration
        setVibrateBell(true);
        setTimeout(() => setVibrateBell(false), 800);

        // Prepend to notifications state
        setNotifications((prev) => {
          // Avoid duplicate items if also polling
          if (prev.some(n => n.id === notif.id)) return prev;
          return [notif, ...prev];
        });

        // Increment unread count or refresh counts
        if (notif.category === "assignment") {
          setUnreadTasks((prev) => prev + 1);
        }
      });

      setSocket(activeSocket);
    });

    return () => {
      if (activeSocket) {
        activeSocket.disconnect();
      }
    };
  }, [isAuthenticated, user]);

  const fetchCounts = useCallback(async () => {
    if (!isAuthenticated || !user || user.role === "parent") return;
    try {
      const [notifData, tasksCount, messagesCount] = await Promise.all([
        getNotifications(),
        getActiveTasksCount(),
        getUnreadMessagesCount(),
      ]);
      setNotifications(notifData);
      setUnreadTasks(tasksCount);
      setUnreadMessages(messagesCount);
    } catch (error) {
      console.error("Failed to poll for counts and notifications.", error);
    }
  }, [isAuthenticated, user]);

  useEffect(() => {
    fetchCounts(); // Fetch immediately on login
    const interval = setInterval(fetchCounts, 30000); // Poll every 30 seconds
    return () => clearInterval(interval);
  }, [fetchCounts]);

  useEffect(() => {
    if (isAuthenticated) {
      import("../utils/push-notifications")
        .then(({ subscribeUser }) => {
          subscribeUser().catch((err) => console.error("Error subscribing to push notifications:", err));
        })
        .catch((err) => console.error("Failed to import push notifications module:", err));
    }
  }, [isAuthenticated]);

  // Synchronize Desktop PWA App Badge & Browser Tab Title
  useEffect(() => {
    if (!isAuthenticated) {
      if ("clearAppBadge" in navigator) {
        navigator.clearAppBadge().catch(() => {});
      }
      return;
    }

    const unreadNotifCount = notifications.filter((n) => !n.is_read).length;
    const totalUnread = unreadNotifCount + unreadMessages;

    // 1. Desktop PWA / Taskbar App Badging API
    if ("setAppBadge" in navigator) {
      if (totalUnread > 0) {
        navigator.setAppBadge(totalUnread).catch((err) => {
          console.log("Desktop PWA App Badge error:", err);
        });
      } else if ("clearAppBadge" in navigator) {
        navigator.clearAppBadge().catch((err) => {
          console.log("Desktop PWA App Badge clear error:", err);
        });
      }
    }

    // 2. Browser Tab Title Badge
    const baseTitle = "ELA Academy Management System";
    if (totalUnread > 0) {
      document.title = `(${totalUnread > 99 ? "99+" : totalUnread}) ${baseTitle}`;
    } else {
      document.title = baseTitle;
    }
  }, [isAuthenticated, notifications, unreadMessages]);

  const markAllNotificationsAsRead = async () => {
    try {
      await markAllAsRead();
      // Optimistic update
      setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    } catch (error) {
      console.error("Failed to mark notifications as read.");
    }
  };

  const markNotificationAsRead = async (id) => {
    try {
      await markRead(id);
      setNotifications((prev) =>
        prev.map((n) => (n.id === id ? { ...n, is_read: true } : n))
      );
    } catch (error) {
      console.error("Failed to mark notification as read.", error);
    }
  };

  const loadUserFromToken = useCallback(async () => {
    const token = localStorage.getItem("authToken");
    if (token) {
      try {
        const decoded = jwtDecode(token);
        if (decoded.exp * 1000 > Date.now()) {
          const initialUser = {
            id: decoded.id,
            email: decoded.sub,
            name: decoded.name,
            role: decoded.role,
            departmentNames: decoded.departmentNames || [],
            dashboardRoutes: decoded.dashboardRoutes || [],
          };
          setUser(initialUser);
          setIsAuthenticated(true);

          if (decoded.role === 'parent') {
            api.get("/parent/me")
              .then((res) => {
                if (res.data) {
                  setUser({
                    id: decoded.id,
                    email: decoded.sub,
                    name: `${res.data.first_name} ${res.data.last_name}`,
                    role: 'parent',
                    children: res.data.children || [],
                    sign_in_pin: res.data.sign_in_pin
                  });
                }
              })
              .catch((err) => {
                console.error("Failed to sync parent profile:", err);
              });
          } else {
            // Fetch fresh profile in background to sync newly assigned departments instantly
            api.get("/profile")
              .then((res) => {
                if (res.data) {
                  const freshDeps = Array.isArray(res.data.department_names)
                    ? res.data.department_names
                    : Array.isArray(res.data.departments)
                    ? res.data.departments
                    : (decoded.departmentNames || []);
                  const freshRoutes = Array.isArray(res.data.dashboard_routes)
                    ? res.data.dashboard_routes
                    : (decoded.dashboardRoutes || []);
                  setUser({
                    id: decoded.id,
                    email: decoded.sub,
                    name: res.data.name || decoded.name,
                    role: decoded.role,
                    departmentNames: freshDeps,
                    department_names: freshDeps,
                    dashboardRoutes: freshRoutes,
                  });
                }
              })
              .catch((err) => {
                console.error("Failed to sync fresh profile departments:", err);
              });
          }
        } else {
          logout();
        }
      } catch (error) {
        console.error("Invalid token:", error);
        logout();
      }
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadUserFromToken();
  }, [loadUserFromToken]);

  const getDeviceId = () => {
    let devId = localStorage.getItem("zbot_device_id");
    if (!devId) {
      devId = "device_" + Math.random().toString(36).substring(2, 15) + Date.now().toString(36);
      localStorage.setItem("zbot_device_id", devId);
    }
    return devId;
  };

  const loginUser = async (loginFunction, credentials) => {
    const response = await loginFunction(credentials);
    if (response.data && response.data.otp_required) {
      return response.data; // Return {"otp_required": true, "email": email, "role": role}
    }
    const { access_token } = response.data;
    localStorage.setItem("authToken", access_token);
    await loadUserFromToken();
    return { success: true };
  };

  const staffLogin = async (email, password, rememberDevice = true) => {
    const device_id = getDeviceId();
    return loginUser((creds) => api.post("/auth/login", creds), {
      email,
      password,
      device_id,
      remember_device: rememberDevice
    });
  };

  const superAdminLogin = async (email, password, rememberDevice = true) => {
    const device_id = getDeviceId();
    return loginUser((creds) => api.post("/superadmin/login", creds), {
      email,
      password,
      device_id,
      remember_device: rememberDevice
    });
  };

  const verifyOtpLogin = async (email, otp, role, rememberDevice = true) => {
    const device_id = getDeviceId();
    const endpoint = role === "superadmin" ? "/superadmin/verify-login-otp" : "/auth/verify-login-otp";
    const response = await api.post(endpoint, { email, otp, device_id, remember_device: rememberDevice });
    const { access_token } = response.data;
    localStorage.setItem("authToken", access_token);
    await loadUserFromToken();
    return { success: true };
  };

  const logout = () => {
    localStorage.removeItem("authToken");
    setUser(null);
    setIsAuthenticated(false);
    setNotifications([]);
    setUnreadTasks(0);
    setUnreadMessages(0);
  };

  const value = {
    user,
    isAuthenticated,
    loading,
    staffLogin,
    superAdminLogin,
    verifyOtpLogin,
    logout,
    notifications,
    unreadCount: notifications.filter((n) => !n.is_read).length,
    unreadTasks,
    unreadMessages,
    markAllNotificationsAsRead,
    markNotificationAsRead,
    refreshCounts: fetchCounts,
    vibrateBell,
  };

  return (
    <AuthContext.Provider value={value}>
      {!loading && children}
    </AuthContext.Provider>
  );
};
