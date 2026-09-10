/** @type {import('tailwindcss').Config} */
export default {
  // Tell Tailwind which files to scan for class names, so it only ships
  // the CSS you actually use in the final build.
  content: ["./index.html", "./src/**/*.{js,jsx}"],
  theme: {
    extend: {}, // we lean on default Tailwind utilities; no custom tokens needed
  },
  plugins: [],
};
