import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: "class",
  content: [
    "./pages/**/*.{js,ts,jsx,tsx,mdx}",
    "./components/**/*.{js,ts,jsx,tsx,mdx}",
    "./app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ["var(--font-sans)", "system-ui", "-apple-system", "sans-serif"],
        display: ["var(--font-display)", "var(--font-sans)", "system-ui", "sans-serif"],
      },
      colors: {
        background: "var(--background)",
        foreground: "var(--foreground)",
        "surface-canvas": "#f8fafc",
        "surface-warm": "#faf6ee",
        "surface-card": "#ffffff",
        "surface-footer": "#020617",
        "surface-tinted": "#faf8ff",
        "surface-low": "#f2f3ff",
        "primary-deep": "#1a146b",
        "primary-container": "#312e81",
        "navy-ink": "#1e1b4b",
        "amber-gold": "#fe932c",
        "amber-tint": "#fef3c7",
        "amber-ink": "#78350f",
        "parchment-border": "#fef3c7",
        "emerald-tint": "#ecfdf5",
        "emerald-ink": "#065f46",
        "mrp-strikethrough": "#9ca3af",
      },
    },
  },
  plugins: [],
};
export default config;
