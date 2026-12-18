import { useEffect, useState } from "react";
const options = ["Light", "Dark", "AMOLED"];
export default function Appearance() {
  const [theme, set] = useState(() => {
    const saved = localStorage.getItem("campushive.theme") || "";
    return options.includes(saved)
      ? saved
      : matchMedia("(prefers-color-scheme:dark)").matches
        ? "Dark"
        : "Light";
  });
  const [online, network] = useState(navigator.onLine);
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document
      .querySelector('meta[name="theme-color"]')
      ?.setAttribute(
        "content",
        theme === "AMOLED"
          ? "#000000"
          : theme === "Dark"
            ? "#102120"
            : "#103e3c",
      );
  }, [theme]);
  useEffect(() => {
    const update = () => network(navigator.onLine);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return (
    <div className="appearance">
      {!online && <span>Offline</span>}
      <select
        aria-label="Theme"
        value={theme}
        onChange={(e) => {
          set(e.target.value);
          localStorage.setItem("campushive.theme", e.target.value);
        }}
      >
        {options.map((t) => (
          <option key={t}>{t}</option>
        ))}
      </select>
    </div>
  );
}
