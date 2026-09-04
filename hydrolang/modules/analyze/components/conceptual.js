
/**
 * Conceptual Hydrological Models
 * @module conceptual
 * @description Provides conceptual and distributed hydrological models.
 */

/**
 * Validates if the input is a valid 2D array (raster).
 * @param {Array} grid - The grid to validate.
 * @returns {boolean} True if valid.
 */
function isValidGrid(grid) {
    return Array.isArray(grid) && grid.length > 0 && Array.isArray(grid[0]);
}

/**
 * Gets the value from a grid or scalar at a specific position.
 * @param {number|Array} source - The source (scalar or 2D array).
 * @param {number} r - Row index.
 * @param {number} c - Column index.
 * @returns {number} The value.
 */
function getValue(source, r, c) {
    if (Array.isArray(source)) {
        return source[r][c];
    }
    return source;
}

/**
 * Simple Grid-based Water Balance Model (Bucket Model)
 * Performs a water balance calculation on each cell of a grid.
 * @method simpleGridModel
 * @param {Object} params - Model parameters.
 * @param {number|Array} params.soilCapacity - Soil moisture capacity (mm). Scalar or 2D array.
 * @param {number|Array} params.infiltrationRate - Max infiltration rate (mm/step). Scalar or 2D array.
 * @param {number|Array} params.initialStorage - Initial soil storage (mm). Scalar or 2D array.
 * @param {Object} data - Forcing data.
 * @param {Array} data.precipGrid - Precipitation raster (2D array, mm).
 * @param {Array} data.etGrid - Evapotranspiration raster (2D array, mm).
 * @returns {Object} Result object containing `runoffGrid` (2D array) and `newStorageGrid` (2D array).
 * @example
 * const precip = [[10, 20], [10, 20]];
 * const et = [[5, 5], [5, 5]];
 * const res = simpleGridModel({
 *   params: { soilCapacity: 100, infiltrationRate: 50, initialStorage: 10 },
 *   data: { precipGrid: precip, etGrid: et }
 * });
 */
function simpleGridModel({ params, data } = {}) {
    const { soilCapacity, infiltrationRate, initialStorage = 0 } = params;
    const { precipGrid, etGrid } = data;

    if (!isValidGrid(precipGrid) || !isValidGrid(etGrid)) {
        throw new Error('precipGrid and etGrid must be valid 2D arrays.');
    }

    const rows = precipGrid.length;
    const cols = precipGrid[0].length;

    // Initialize output grids
    const runoffGrid = [];
    const newStorageGrid = [];

    for (let r = 0; r < rows; r++) {
        const runoffRow = [];
        const storageRow = [];
        for (let c = 0; c < cols; c++) {
            const P = precipGrid[r][c];
            const ET = etGrid[r][c];

            const S_cap = getValue(soilCapacity, r, c);
            const f_max = getValue(infiltrationRate, r, c);
            const S_init = getValue(initialStorage, r, c);

            // Water Balance
            // 1. Infiltration (limited by rate and capacity)
            let availableSpace = S_cap - S_init;
            let infiltration = Math.min(P, f_max, availableSpace);

            // 2. Runoff (Saturation excess + Infiltration excess)
            // If P > f_max, excess is infiltration excess runoff
            // If P > availableSpace, excess is saturation excess runoff
            let runoff = P - infiltration;
            if (runoff < 0) runoff = 0;

            // 3. Update Storage
            let S_new = S_init + infiltration - ET;
            if (S_new < 0) {
                S_new = 0; // ET cannot draw below 0
            }
            if (S_new > S_cap) {
                // Should not happen if infiltration is calculated correctly, but safety clamp
                runoff += (S_new - S_cap);
                S_new = S_cap;
            }

            runoffRow.push(runoff);
            storageRow.push(S_new);
        }
        runoffGrid.push(runoffRow);
        newStorageGrid.push(storageRow);
    }

    return {
        runoffGrid,
        newStorageGrid
    };
}

export default {
    simpleGridModel
};
