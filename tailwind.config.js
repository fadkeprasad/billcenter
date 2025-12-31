/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./app/**/*.{ts,tsx}", "./components/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        ink: "#0b1320",
        sand: "#f7f2e8",
        tide: "#0c7c7b",
        coral: "#f26457"
      }
    }
  },
  plugins: []
};
