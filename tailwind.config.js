/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: "class",
  content: [
    "./app/**/*.{js,ts,jsx,tsx}",
    "./components/**/*.{js,ts,jsx,tsx}",
    "./lib/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        display: [
          "var(--font-display)",
          "Cormorant Garamond",
          "Georgia",
          "serif",
        ],
        sans: [
          "var(--font-body)",
          "Jost",
          "Inter",
          "ui-sans-serif",
          "system-ui",
          "-apple-system",
          "sans-serif",
        ],
        body: [
          "var(--font-body)",
          "Jost",
          "Inter",
          "ui-sans-serif",
          "sans-serif",
        ],
      },
      colors: {
        atelier: {
          canvas: "#FBF8F3",
          card: "#FFFFFF",
          sidebar: "#F3ECE1",
          cream: "#F4EFE6",
          oat: "#EDE3D4",
          border: "#E4DACB",
          obsidian: "#231812",
          espresso: "#3C2B22",
          walnut: "#6E6055",
          brass: "#A67B44",
          "brass-text": "#845E2C",
          terracotta: "#A8432E",
          emerald: "#226048",
        },
      },
    },
  },
  plugins: [],
};
