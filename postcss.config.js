// Sizes written in px in HydroClaw's own CSS (Tailwind arbitrary values such as text-[12px], and
// src/index.css) become rem, so the whole interface follows the root font size, which steps up on
// wide screens (src/index.css). Third-party CSS (node_modules: Leaflet, xterm, CodeMirror) and 1px
// hairlines stay in px.
export default {
  plugins: {
    tailwindcss: {},
    autoprefixer: {},
    'postcss-pxtorem': {
      rootValue: 16,
      unitPrecision: 4,
      propList: ['font-size', 'line-height', 'letter-spacing', 'width', 'height', 'min-width', 'max-width', 'min-height', 'max-height',
        'padding*', 'margin*', 'gap', 'row-gap', 'column-gap', 'top', 'right', 'bottom', 'left', 'inset*', 'flex-basis',
        'grid-template-columns', 'grid-template-rows', 'border-radius'],
      minPixelValue: 2,
      mediaQuery: false,
      exclude: /node_modules/i,
    },
  },
}
