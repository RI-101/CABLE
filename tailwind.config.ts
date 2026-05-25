import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./app/**/*.{ts,tsx}",
    "./components/**/*.{ts,tsx}",
    "./lib/**/*.{ts,tsx}"
  ],
  theme: {
    extend: {
      colors: {
        // Theme-responsive — defined as CSS variables in globals.css
        bg:         "var(--color-bg)",
        surface:    "var(--color-surface)",
        "surface-2":"var(--color-surface-2)",
        border:     "var(--color-border)",
        text: {
          DEFAULT: "var(--color-text)",
          muted:   "var(--color-text-muted)"
        },
        // Static across themes (need opacity modifier support → keep as hex)
        accent: {
          DEFAULT: "#6366F1",
          hover:   "#4F46E5"
        },
        success: "#10B981",
        warning: "#F59E0B",
        danger:  "#EF4444"
      },
      fontFamily: {
        sans: ["var(--font-geist-sans)", "system-ui", "sans-serif"],
        mono: ["var(--font-geist-mono)", "ui-monospace", "monospace"]
      },
      borderRadius: {
        lg: "10px",
        md: "8px",
        sm: "6px"
      }
    }
  },
  plugins: []
};

export default config;
