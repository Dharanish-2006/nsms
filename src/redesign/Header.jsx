import { isViewer, roleLabel } from "../lib/roles";
import { NavLink } from "react-router-dom";
import logo from "../assets/images/logo.png";
import { USE_MOCK } from "../config";
import { useAuth } from "../context/AuthContext";

const stroke = {
  viewBox: "0 0 24 24",
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 1.8,
  strokeLinecap: "round",
  strokeLinejoin: "round",
  "aria-hidden": true,
};

const MILLS_NAV = [
  "Mills",
  "/mills",
  <svg key="m" {...stroke}>
    <path d="M4 20V9l6 3V9l6 3V5h4v15z" />
  </svg>,
];

const NAV = [
  [
    "Dashboard",
    "/",
    <svg key="d" {...stroke}>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </svg>,
  ],
  [
    "Reports",
    "/reports",
    <svg key="r" {...stroke}>
      <path d="M22 12h-4l-3 8L9 4l-3 8H2" />
    </svg>,
  ],
  [
    "Alerts",
    "/alerts",
    <svg key="a" {...stroke}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>,
  ],
  [
    "Settings",
    "/settings",
    <svg key="s" {...stroke}>
      <line x1="4" y1="21" x2="4" y2="14" />
      <line x1="4" y1="10" x2="4" y2="3" />
      <line x1="12" y1="21" x2="12" y2="12" />
      <line x1="12" y1="8" x2="12" y2="3" />
      <line x1="20" y1="21" x2="20" y2="16" />
      <line x1="20" y1="12" x2="20" y2="3" />
      <line x1="2" y1="14" x2="6" y2="14" />
      <line x1="10" y1="8" x2="14" y2="8" />
      <line x1="18" y1="16" x2="22" y2="16" />
    </svg>,
  ],
];

export function SiteHeader() {
  const { user, logout } = useAuth();
  const name = user?.fullName || user?.username || "?";
  const confirmLogout = () => {
    if (window.confirm("Log out of this device?")) logout();
  };
  return (
    <header className="site-header">
      <NavLink className="site-brand" to="/" aria-label="RiceMillMart dashboard">
        <img className="site-logo" src={logo} alt="RiceMillMart.com" />
      </NavLink>
      <nav className="site-nav" aria-label="Main navigation">
        {(isViewer(user) ? [MILLS_NAV, ...NAV.filter((n) => n[1] !== "/")] : NAV).map(
          ([label, to, icon]) => (
            <NavLink
              key={to}
              to={to}
              end={to === "/"}
              className={({ isActive }) => (isActive ? "current" : undefined)}
            >
              {icon}
              <span>{label}</span>
            </NavLink>
          ),
        )}
      </nav>
      <div className="site-account">
        {USE_MOCK && (
          <span className="site-demo">
            <i />
            DEMO
          </span>
        )}
        <span className="site-avatar" aria-hidden="true">
          {name.slice(0, 2).toUpperCase()}
        </span>
        <span className="site-user">
          {user?.username} · {roleLabel(user)}
        </span>
        <button
          className="site-logout x-logout"
          type="button"
          title="Log out"
          aria-label="Log out"
          onClick={confirmLogout}
        >
          <svg {...stroke}>
            <path d="M10 17l5-5-5-5M15 12H3" />
            <path d="M12 3h7a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2h-7" />
          </svg>
        </button>
      </div>
    </header>
  );
}
