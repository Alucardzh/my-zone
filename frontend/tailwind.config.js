/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{vue,js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        // 粽叶绿 —— 麦粽品牌主色
        primary: {
          DEFAULT: "#338047",
          50: "#F0F9F1",
          100: "#DCF1DE",
          200: "#BBE3C1",
          300: "#8FCF9A",
          400: "#63B774",
          500: "#429B58",
          600: "#338047",
          700: "#286639",
          800: "#1F522E",
          900: "#173F24",
        },
        // 麦金 —— 辅助点缀色
        wheat: {
          DEFAULT: "#E8B84B",
          50: "#FDF8EC",
          100: "#FAEFCF",
          200: "#F3DE9C",
          300: "#E8B84B",
          400: "#D9A233",
          500: "#B98421",
          600: "#966719",
        },
        "background-light": "#F4F5F2",
        "background-dark": "#111312",
        "surface-light": "#FFFFFF",
        "surface-dark": "#1A1D1B",
      },
      fontFamily: {
        display: [
          "Inter",
          "PingFang SC",
          "HarmonyOS Sans SC",
          "MiSans",
          "Microsoft YaHei",
          "system-ui",
          "sans-serif",
        ],
      },
      borderRadius: {
        DEFAULT: "0.375rem",
        lg: "0.625rem",
        xl: "0.875rem",
        "2xl": "1.25rem",
        full: "9999px"
      },
      boxShadow: {
        bento: "0 1px 2px rgba(23, 32, 26, 0.04), 0 4px 14px rgba(23, 32, 26, 0.05)",
        "bento-hover":
          "0 2px 6px rgba(23, 32, 26, 0.06), 0 12px 28px rgba(23, 32, 26, 0.09)",
      },
    },
  },
  plugins: [
    require('@tailwindcss/forms'),
  ],
}
