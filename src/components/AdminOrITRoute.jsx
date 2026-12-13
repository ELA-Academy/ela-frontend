import React from "react";
import { Navigate, Outlet } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import NotFound from "../pages/NotFound";

const AdminOrITRoute = () => {
  const { user, loading } = useAuth();

  if (loading) {
    return <div>Loading...</div>;
  }

  const deptList = Array.isArray(user?.departmentNames)
    ? user.departmentNames
    : Array.isArray(user?.department_names)
    ? user.department_names
    : [];

  const isITUser = user && (
    user.role === "superadmin" || (
      ["staff", "admin"].includes(user.role) &&
      deptList.some((name) =>
        /\b(it|i\.t\.?|information technology|info tech|tech|technology|administration|admin)\b/i.test((name || "").trim())
      )
    )
  );

  if (isITUser) {
    return <Outlet />;
  }

  if (user) {
    return <NotFound />;
  }

  return <Navigate to="/login" replace />;
};

export default AdminOrITRoute;
