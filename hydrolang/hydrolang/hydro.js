// Core modules (always included)
import * as data from "./modules/data/data.js";
import Analyze from "./modules/analyze/analyze.js";
import datasources from "./modules/data/datasources.js";

/**
 * Main framework wrapper. Creates a new instance of all modules as objects.
 * @class
 * @namespace Hydrolang
 * @returns {Object} creates a new instance of the whole library.
 */
class Hydrolang {
  constructor(config = { includeVisuals: true }) {
    this.config = config;
    if (typeof window !== 'undefined') {
      window.hydroConfig = config;
    }
    // Base modules are always loaded
    // Clone module namespace objects to allow mutation (wrapping)
    this.data = { ...data };
    this.analyze = new Analyze(config.analyzeComponents);

    // Attach datasources to data module
    this.datasources = datasources;

    // Cache system removed as requested
    this.cache = null;

    // Ensure globalThis.hydro is set
    globalThis.hydro = this;

    // Only load visual modules if requested
    if (config.includeVisuals) {
      this._loadVisualModules();
    }
  }

  async _loadVisualModules() {
    try {
      const [visualize, map] = await Promise.all([
        import(/* webpackChunkName: "visualize" */ "./modules/visualize/visualize.js"),
        import(/* webpackChunkName: "map" */ "./modules/map/map.js")
      ]);

      // Clone to allow wrapping
      this.visualize = { ...visualize.default };
      this.map = { ...map.default };

    } catch (error) {
      console.warn('Visual modules could not be loaded:', error);
    }
  }
}

if (typeof window !== "undefined") {
  window.Hydrolang = Hydrolang;
}

export default Hydrolang;
