// District and state owners only look: they see every mill in their area and change nothing.
export const isViewer = (user) =>
  user?.role === "district_owner" || user?.role === "state_owner";

export const roleLabel = (user) =>
  user?.role === "admin"
    ? "Admin"
    : user?.role === "district_owner"
      ? "District owner"
      : user?.role === "state_owner"
        ? "State owner"
        : "User";

export const areaLabel = (user) =>
  user?.role === "district_owner"
    ? `${user.district}, ${user.state}`
    : user?.role === "state_owner"
      ? user.state
      : "";
