// Styles of the documentation site (docs-theme/), built from the app's own
// Tailwind setup (tailwind.config.js and the frame rules of src/index.css), so
// the site looks like the app's Docs page. Build: npm run docs:css
import app from '../../tailwind.config.js';

export default {
  ...app,
  content: ['./docs-theme/**/*.html'],
};
