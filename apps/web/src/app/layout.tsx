import { useSystem } from "../features/settings/queries";
import { FocusScope } from "@radix-ui/react-focus-scope";
import { lazy, Suspense, useState, useEffect } from "react";
import { NavLink, useLocation, Routes, Route, Navigate } from "react-router";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  Files,
  Database,
  KeyRound,
  Settings2,
  Menu,
  ChevronRight,
  LogOut,
  FlaskConical,
  X,
  UsersRound,
  Server,
  Sun,
  Moon,
  Monitor,
  Share2,
} from "lucide-react";
import { useTheme, type ThemeMode } from "../lib/theme";
import { useAuth } from "../features/auth/auth";
import { useConsoleUser } from "../features/auth/use-console-user";
import { BrandLogo } from "../components/ui/brand-logo";
const FilesPage = lazy(() =>
  import("../features/files/files-page").then((module) => ({
    default: module.FilesPage,
  })),
);
const SharesPage = lazy(() =>
  import("../features/shares/shares-page").then((module) => ({
    default: module.SharesPage,
  })),
);
const InstancesPage = lazy(() =>
  import("../features/instances/instances-page").then((module) => ({
    default: module.InstancesPage,
  })),
);
const KeysPage = lazy(() =>
  import("../features/keys/keys-page").then((module) => ({
    default: module.KeysPage,
  })),
);
const SettingsPage = lazy(() =>
  import("../features/settings/settings-page").then((module) => ({
    default: module.SettingsPage,
  })),
);
const NodesPage = lazy(() =>
  import("../features/settings/nodes-page").then((module) => ({
    default: module.NodesPage,
  })),
);
import { useMediaQuery } from "../lib/use-media-query";
import { LoadingState } from "../components/states";
const UsersPage = lazy(() =>
  import("../features/auth/users-page").then((module) => ({
    default: module.UsersPage,
  })),
);
const navigation = [
  { path: "/files", title: "文件", icon: Files },
  { path: "/shares", title: "分享管理", icon: Share2 },
  { path: "/instances", title: "存储实例", icon: Database },
  { path: "/keys", title: "API Key", icon: KeyRound },
  { path: "/users", title: "用户管理", icon: UsersRound },
  { path: "/nodes", title: "API 节点", icon: Server },
  { path: "/settings", title: "系统设置", icon: Settings2 },
];
export function Layout() {
  const system = useSystem();
  const { data: user, isPending: userPending } = useConsoleUser();
  const admin = user?.role === "admin";
  const managesUsers = admin && !user?.legacy;
  const visibleNavigation = navigation.filter(({ path }) => {
    if (path === "/users") return managesUsers;
    if (path === "/instances" || path === "/keys") return admin;
    return true;
  });
  const mode = system.data?.mode;
  const environment =
    mode === undefined
      ? "正在读取环境"
      : {
          d1: "D1 持久化环境",
          sqlite: "SQLite 持久化环境",
          mock: "本地 Mock 环境",
        }[mode];
  const [menu, setMenu] = useState(false);
  const narrow = useMediaQuery("(max-width: 760px)");
  useEffect(() => {
    if (!menu || !narrow) return;
    document.querySelector<HTMLAnchorElement>(".sidebar nav a")?.focus();
    const dismiss = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setMenu(false);
        document.querySelector<HTMLButtonElement>(".mobile-menu")?.focus();
      }
    };
    document.addEventListener("keydown", dismiss);
    return () => {
      document.removeEventListener("keydown", dismiss);
      requestAnimationFrame(() =>
        document.querySelector<HTMLButtonElement>(".mobile-menu")?.focus(),
      );
    };
  }, [menu, narrow]);
  const { logout, connectedNodes } = useAuth();
  const { mode: themeMode, setMode: setThemeMode } = useTheme();
  const location = useLocation();
  const reduced = useReducedMotion();
  const title =
    navigation.find((item) => item.path === location.pathname)?.title ?? "文件";
  return (
    <div className="app-shell">
      <a href="#workspace" className="skip-link" inert={narrow && menu}>
        跳到工作区
      </a>
      {menu && (
        <button
          className="nav-backdrop"
          tabIndex={-1}
          aria-label="关闭导航"
          onClick={() => setMenu(false)}
        />
      )}
      <FocusScope
        asChild
        trapped={narrow && menu}
        loop={narrow && menu}
        onMountAutoFocus={(event) => event.preventDefault()}
        onUnmountAutoFocus={(event) => event.preventDefault()}
      >
        <aside
          className={`sidebar ${menu ? "is-open" : ""}`}
          aria-label="主导航"
          inert={narrow && !menu}
        >
          <NavLink to="/files" className="brand">
            <span className="brand-mark">
              <BrandLogo />
            </span>
            FluxVault
          </NavLink>
          <div className="workspace-label">
            <span className="workspace-avatar">F</span>
            <span>
              默认工作空间
              <small>
                {connectedNodes.length > 1
                  ? `已连接 ${connectedNodes.length} 个节点`
                  : "管理员控制台"}
              </small>
            </span>
          </div>
          <nav>
            {visibleNavigation.map(({ path, title, icon: Icon }) => (
              <NavLink
                key={path}
                to={path}
                onClick={() => setMenu(false)}
                className={({ isActive }) =>
                  `nav-item ${isActive ? "active" : ""}`
                }
              >
                {({ isActive }) => (
                  <>
                    {isActive && (
                      <motion.span
                        layoutId="nav-indicator"
                        className="nav-indicator"
                        transition={{
                          duration: 0.22,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                      />
                    )}
                    <Icon />
                    {title}
                  </>
                )}
              </NavLink>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="local-state">
              <span className="status-dot" />
              {environment}
              <small>
                {mode === undefined
                  ? "以服务返回信息为准"
                  : {
                      d1: "元数据持久化到 Cloudflare D1",
                      sqlite: "元数据保存在 API 服务器",
                      mock: "数据在后端重启后清空",
                    }[mode]}
              </small>
            </div>
            <div className="profile">
              <span className="avatar">A</span>
              <span>
                {user?.username ?? "当前账号"}
                <small>{admin ? "管理员" : "普通用户"}</small>
              </span>
              <button
                className="icon-button"
                aria-label="退出登录"
                onClick={logout}
              >
                <LogOut />
              </button>
            </div>
          </div>
        </aside>
      </FocusScope>
      <div className="main-shell">
        <header className="topbar">
          <button
            className="icon-button mobile-menu"
            aria-label={menu ? "关闭导航" : "打开导航"}
            aria-expanded={menu}
            onClick={() => setMenu(!menu)}
          >
            {menu ? <X /> : <Menu />}
          </button>
          <div className="breadcrumb">
            <span className="breadcrumb-prefix">
              工作空间
              <ChevronRight />
            </span>
            <span>{title}</span>
          </div>
          <div className="topbar-right">
            <div className="theme-switcher" role="group" aria-label="外观主题">
              {(
                [
                  { value: "light", label: "亮色", icon: Sun },
                  { value: "dark", label: "深色", icon: Moon },
                  { value: "system", label: "跟随系统", icon: Monitor },
                ] as const satisfies ReadonlyArray<{
                  value: ThemeMode;
                  label: string;
                  icon: typeof Sun;
                }>
              ).map(({ value, label, icon: Icon }) => (
                <button
                  key={value}
                  type="button"
                  className={themeMode === value ? "is-active" : undefined}
                  aria-pressed={themeMode === value}
                  onClick={() => setThemeMode(value)}
                  title={label}
                >
                  <Icon />
                  <span>{label}</span>
                </button>
              ))}
            </div>
            <span className="prototype-label">
              <FlaskConical />
              {environment}
            </span>
          </div>
        </header>
        <main id="workspace" tabIndex={-1} inert={narrow && menu}>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={{ opacity: reduced ? 1 : 0.5, y: reduced ? 0 : 5 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: reduced ? 1 : 0 }}
              transition={{
                duration: reduced ? 0 : 0.16,
                ease: [0.16, 1, 0.3, 1],
              }}
            >
              <Suspense fallback={<LoadingState />}>
                <Routes location={location}>
                  <Route path="/files" element={<FilesPage />} />
                  <Route path="/shares" element={<SharesPage />} />
                  <Route
                    path="/instances"
                    element={
                      userPending ? (
                        <LoadingState />
                      ) : admin ? (
                        <InstancesPage />
                      ) : (
                        <Navigate to="/files" replace />
                      )
                    }
                  />
                  <Route
                    path="/keys"
                    element={
                      userPending ? (
                        <LoadingState />
                      ) : admin ? (
                        <KeysPage />
                      ) : (
                        <Navigate to="/files" replace />
                      )
                    }
                  />
                  <Route
                    path="/users"
                    element={
                      userPending ? (
                        <LoadingState />
                      ) : managesUsers ? (
                        <UsersPage />
                      ) : (
                        <Navigate to="/files" replace />
                      )
                    }
                  />
                  <Route path="/nodes" element={<NodesPage />} />
                  <Route path="/settings" element={<SettingsPage />} />
                  <Route path="*" element={<Navigate to="/files" replace />} />
                </Routes>
              </Suspense>
            </motion.div>
          </AnimatePresence>
        </main>
        <footer className="app-footer" inert={narrow && menu}>
          <span>
            Powered by{" "}
            <a href="https://github.com/helantianshen/FluxVault">FluxVault</a>
          </span>
        </footer>
      </div>
    </div>
  );
}
