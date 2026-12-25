/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#252923",
        paper: "#f8f7f4",
        leaf: "#71816c",
        clay: "#c8795e",
      },
    },
  },
  plugins: [],
};
