/** @type {import('tailwindcss').Config} */
export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        espresso: {
          bg: "#110E0A",
          bar: "#0C0A07",
          surface: "#16120D",
          card: "#1A1610",
          track: "#0A0806",
          elev: "#221C14",
          border: "#2B2319",
          gold: "#F5B82E",
          "gold-hover": "#FACC48",
          "gold-dim": "#D9A126",
          ivory: "#F3EFE6",
          muted: "#9B9080",
          dim: "#6D6457",
          led: "#7CE85B",
        },
      },
      fontFamily: {
        sans: ["Inter", "Segoe UI", "system-ui", "-apple-system", "sans-serif"],
        mono: ["Cascadia Code", "JetBrains Mono", "Consolas", "ui-monospace", "monospace"],
      },
    },
  },
  plugins: [],
};
