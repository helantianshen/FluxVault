import { Monitor, Moon, Sun } from "lucide-react";
import { useTheme, type ThemeMode } from "../../lib/theme";

const THEME_OPTIONS: ReadonlyArray<{
  value: ThemeMode;
  label: string;
  icon: typeof Sun;
}> = [
  { value: "light", label: "亮色", icon: Sun },
  { value: "dark", label: "深色", icon: Moon },
  { value: "system", label: "跟随系统", icon: Monitor },
];

/** 亮色 / 深色 / 跟随系统 三态主题切换器 */
export function ThemeSwitcher() {
  const { mode, setMode } = useTheme();
  return (
    <div className="theme-switcher" role="group" aria-label="界面主题">
      {THEME_OPTIONS.map(({ value, label, icon: Icon }) => (
        <button
          key={value}
          type="button"
          className={mode === value ? "is-active" : undefined}
          aria-pressed={mode === value}
          onClick={() => setMode(value)}
          title={label}
        >
          <Icon />
          <span>{label}</span>
        </button>
      ))}
    </div>
  );
}
