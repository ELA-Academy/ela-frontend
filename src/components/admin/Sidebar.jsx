import React, { useState, useEffect } from "react";
import { NavLink } from "react-router-dom";
import { useAuth } from "../../context/AuthContext";
import { getMyPayrollAccess } from "../../services/payrollService";
import {
  LayoutDashboard,
  FolderKanban,
  ClipboardCheck,
  GraduationCap,
  Users,
  Building2,
  User,
  Settings,
  LogOut,
  ShieldCheck,
  Activity,
  UserPlus,
  DollarSign,
  BriefcaseBusiness,
  BarChart3,
  Star,
  ReceiptText
} from "lucide-react";

const Sidebar = ({ collapsed, setCollapsed }) => {
  const { user, unreadTasks } = useAuth();
  const [hoveredLink, setHoveredLink] = useState(null);

  // Favorites state from localStorage
  const [favorites, setFavorites] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem("ela_quick_access_favorites") || "[]");
    } catch (e) {
      return [];
    }
  });

  React.useEffect(() => {
    const handleFavoritesUpdated = (e) => {
      if (e.detail) {
        setFavorites(e.detail);
      } else {
        try {
          setFavorites(JSON.parse(localStorage.getItem("ela_quick_access_favorites") || "[]"));
        } catch (err) {}
      }
    };

    window.addEventListener("favorites-updated", handleFavoritesUpdated);
    window.addEventListener("storage", handleFavoritesUpdated);
    return () => {
      window.removeEventListener("favorites-updated", handleFavoritesUpdated);
      window.removeEventListener("storage", handleFavoritesUpdated);
    };
  }, []);

  const coreLinks = [
    { path: "/admin/dashboard", icon: LayoutDashboard, label: "Dashboard", role: ["superadmin", "staff"], end: true },
    { path: "/admin/boards", icon: FolderKanban, label: "Workspace", role: ["superadmin", "staff"] },
    { path: "/admin/tasks", icon: ClipboardCheck, label: "My Tasks", role: ["superadmin", "staff"], badgeCount: unreadTasks },
    { path: "/admin/reports", icon: BarChart3, label: "Reports", role: ["superadmin", "staff"] }
  ];

  const departmentDashboardLinks = [
    { path: "/admin/admissions", icon: UserPlus, label: "Admissions", route: "/admin/admissions" },
    { path: "/admin/accounting", icon: DollarSign, label: "Accounting", route: "/admin/accounting" },
    { path: "/admin/administration", icon: BriefcaseBusiness, label: "Administration", route: "/admin/administration" }
  ];

  const isITUser = user?.role === "superadmin" || (
    ["staff", "admin"].includes(user?.role) && (
      (Array.isArray(user?.departmentNames) && user.departmentNames.some(name => /\b(it|i\.t\.?|tech|technology|information|admin(?:istration)?|system|support)\b/i.test((name || "").trim()))) ||
      (Array.isArray(user?.department_names) && user.department_names.some(name => /\b(it|i\.t\.?|tech|technology|information|admin(?:istration)?|system|support)\b/i.test((name || "").trim())))
    )
  );

  // Accounting, IT/Admin, HR, + Super Admin access to Payroll & Time Tracking
  const allUserDeptNames = [
    ...(Array.isArray(user?.departmentNames) ? user.departmentNames : []),
    ...(Array.isArray(user?.department_names) ? user.department_names : []),
    ...(Array.isArray(user?.departments) ? user.departments.map(d => (typeof d === "string" ? d : d?.name || "")) : []),
    ...(user?.department ? [user.department] : [])
  ].filter(Boolean);

  const [hasPayrollAccess, setHasPayrollAccess] = useState(user?.role === "superadmin");

  useEffect(() => {
    if (!user) return;
    if (user.role === "superadmin") {
      setHasPayrollAccess(true);
      return;
    }
    getMyPayrollAccess()
      .then((res) => setHasPayrollAccess(Boolean(res?.has_access)))
      .catch(() => setHasPayrollAccess(false));
  }, [user]);

  const isAccountingOrSuperAdmin =
    user?.role === "superadmin" || hasPayrollAccess;

  const managementLinks = [
    { path: "/admin/students", icon: GraduationCap, label: "Students", role: ["superadmin", "staff"] }
  ];

  const utilityLinks = [
    { path: "/admin/profile", icon: User, label: "Profile", role: ["superadmin", "staff"] },
    { path: "/admin/settings", icon: Settings, label: "Settings", role: ["superadmin", "staff"] }
  ];

  const activeLinks = [];

  // Core Links
  coreLinks.forEach((link) => {
    if (link.role.includes(user?.role)) {
      activeLinks.push(link);
    }
  });

  // Payroll Dashboard for Accounting + Superadmin
  if (isAccountingOrSuperAdmin) {
    activeLinks.push({
      path: "/admin/payroll",
      icon: ReceiptText,
      label: "Payroll",
      role: ["superadmin", "staff"]
    });
  }

  // Department Dashboards
  departmentDashboardLinks.forEach((link) => {
    const isAllowed = 
      user?.role === "superadmin" || 
      user?.dashboardRoutes?.includes(link.route) ||
      (link.route === "/admin/administration" && isITUser);

    if (isAllowed) {
      activeLinks.push({ ...link, role: ["superadmin", "staff"] });
    }
  });

  // Management Links
  managementLinks.forEach((link) => {
    if (link.allowIT && isITUser) {
      activeLinks.push(link);
    } else if (link.role.includes(user?.role)) {
      activeLinks.push(link);
    }
  });

  // Utility Links
  utilityLinks.forEach((link) => {
    if (link.role.includes(user?.role)) {
      activeLinks.push(link);
    }
  });

  const userInitial = user?.name ? user.name.substring(0, 2).toUpperCase() : "ZB";

  const handleMouseEnter = (e, label) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const sidebar = document.querySelector(".sidebar");
    const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : { top: 0 };
    setHoveredLink({
      label,
      top: rect.top - sidebarRect.top + rect.height / 2
    });
  };

  const handleMouseLeave = () => {
    setHoveredLink(null);
  };

  const NavItem = ({ to, icon: Icon, label, badgeCount, end = false }) => (
    <NavLink
      to={to}
      end={end}
      className={({ isActive }) =>
        `sidebar-nav-item group relative flex flex-col items-center justify-center gap-1 w-full py-2.5 transition-all duration-150 ease-out no-underline ${
          isActive ? "sidebar-nav-active" : "sidebar-nav-inactive"
        }`
      }
      onMouseEnter={(e) => handleMouseEnter(e, label)}
      onMouseLeave={handleMouseLeave}
    >
      <div className="relative flex-shrink-0 flex items-center justify-center">
        <Icon size={20} strokeWidth={2.0} />
        {badgeCount > 0 && (
          <span className="sidebar-count-badge">
            {badgeCount > 9 ? "9+" : badgeCount}
          </span>
        )}
      </div>
      <span className="sidebar-label">{label}</span>
    </NavLink>
  );

  return (
    <aside className="sidebar h-screen flex flex-col flex-shrink-0 w-[60px] select-none" style={{ position: "relative" }}>
      <div className="sidebar-header-zbot">
        <div className="sidebar-avatar-logo">
          {userInitial}
        </div>
      </div>

      <div className="sidebar-scroll-zbot">
        <nav className="sidebar-nav-shell-zbot">
          {activeLinks.map((link) => (
            <NavItem
              key={link.path}
              to={link.path}
              icon={link.icon}
              label={link.label}
              badgeCount={link.badgeCount}
              end={link.end}
            />
          ))}

          {favorites.length > 0 && (
            <div className="w-full my-2 pt-2 border-t border-slate-700/40 flex flex-col items-center gap-1">
              <span className="text-[9px] font-bold text-slate-400 uppercase tracking-wider px-1 text-center" style={{ fontSize: "8.5px" }}>
                Favs
              </span>
              {favorites.slice(0, 4).map((fav) => (
                <NavLink
                  key={fav.id}
                  to={fav.path || `/admin/boards/${fav.id}`}
                  className={({ isActive }) =>
                    `sidebar-nav-item group relative flex flex-col items-center justify-center gap-1 w-full py-1.5 transition-all duration-150 ease-out no-underline ${
                      isActive ? "sidebar-nav-active" : "sidebar-nav-inactive"
                    }`
                  }
                  onMouseEnter={(e) => handleMouseEnter(e, `★ ${fav.name}`)}
                  onMouseLeave={handleMouseLeave}
                >
                  <div
                    className="w-5 h-5 rounded-md flex items-center justify-center font-bold text-[10px] text-white shadow-sm"
                    style={{ backgroundColor: fav.color || "#4f46e5" }}
                  >
                    {fav.name ? fav.name.charAt(0).toUpperCase() : "★"}
                  </div>
                  <span className="sidebar-label text-[9.5px] truncate max-w-[50px]">{fav.name}</span>
                </NavLink>
              ))}
            </div>
          )}
        </nav>
      </div>

      <div className="sidebar-footer-zbot">
        <NavLink
          to="/logout"
          className="sidebar-nav-item sidebar-nav-logout-zbot group relative flex flex-col items-center justify-center gap-1 w-full py-2.5 no-underline"
          onMouseEnter={(e) => handleMouseEnter(e, "Logout")}
          onMouseLeave={handleMouseLeave}
        >
          <LogOut size={20} strokeWidth={2.0} />
          <span className="sidebar-label">Logout</span>
        </NavLink>
      </div>

      {hoveredLink && (
        <div
          className="sidebar-tooltip-zbot-portal"
          style={{ top: `${hoveredLink.top}px` }}
        >
          {hoveredLink.label}
        </div>
      )}
    </aside>
  );
};

export default Sidebar;
