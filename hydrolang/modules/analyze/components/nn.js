/**
 * Main class for the creation of machine learning models.
 * Acts as a thin client/proxy to the Web Worker where the actual models reside.
 * @class
 * @name nn
 */
export default class nn {

  static worker = null;
  static pending = new Map();
  static msgId = 0;

  static {
    if (typeof window !== 'undefined' && typeof Worker !== 'undefined') {
      const workerCode = `
importScripts("https://cdnjs.cloudflare.com/ajax/libs/tensorflow/3.10.0/tf.min.js");

/**
 * Fat Worker for Neural Network operations.
 * Holds all model instances and performs all heavy computation.
 */

const modelRegistry = new Map();

self.onmessage = async function (e) {
    const { id, action, payload } = e.data;

    try {
        let result;
        switch (action) {
            case "CREATE":
                result = await createModel(payload);
                break;
            case "TRAIN":
                result = await trainModel(payload);
                break;
            case "PREDICT":
                result = await predictModel(payload);
                break;
            case "SAVE":
                result = await saveModel(payload);
                break;
            case "LOAD":
                result = await loadModel(payload);
                break;
            case "DISPOSE":
                result = disposeModel(payload);
                break;
            default:
                throw new Error(\`Unknown action: \${action}\`);
        }

        // Send success response
        self.postMessage({ id, status: "SUCCESS", payload: result });

    } catch (error) {
        self.postMessage({ id, status: "ERROR", payload: error.message });
    }
};

// --- Model Creation ---

async function createModel({ modelId, type, config }) {
    let model;
    switch (type.toLowerCase()) {
        case "cnn":
            model = createCNN(config);
            break;
        case "lstm":
            model = createLSTM(config);
            break;
        case "transformer":
            model = createTransformer(config);
            break;
        case "segmentation":
            model = createSegmentationModel(config);
            break;
        case "dense":
        default:
            model = createDense(config);
            break;
    }

    modelRegistry.set(modelId, model);
    return { modelId, type, status: "CREATED" };
}

function createDense(config) {
    const model = tf.sequential();
    model.add(tf.layers.dense({
        inputShape: [config.inputs],
        units: config.inputs,
        activation: config.activation || 'relu'
    }));
    model.add(tf.layers.dense({
        units: config.neurons,
        activation: config.activation || 'relu'
    }));
    model.add(tf.layers.dense({
        units: config.outputs,
        activation: config.outputActivation || 'linear' // Default to linear for regression
    }));
    return model;
}

function createCNN(config) {
    const model = tf.sequential();
    model.add(tf.layers.conv2d({
        inputShape: config.inputShape,
        kernelSize: config.kernelSize || 3,
        filters: config.filters || 16,
        activation: 'relu'
    }));
    model.add(tf.layers.maxPooling2d({ poolSize: [2, 2] }));
    model.add(tf.layers.flatten());
    model.add(tf.layers.dense({ units: config.classes || 1, activation: 'softmax' }));
    return model;
}

function createSegmentationModel(config) {
    const model = tf.sequential();

    // Encoder
    model.add(tf.layers.conv2d({
        inputShape: config.inputShape, // [height, width, channels]
        filters: 16,
        kernelSize: 3,
        padding: 'same',
        activation: 'relu'
    }));
    model.add(tf.layers.conv2d({
        filters: 32,
        kernelSize: 3,
        padding: 'same',
        activation: 'relu'
    }));

    // Decoder / Output
    model.add(tf.layers.conv2d({
        filters: config.classes || 2,
        kernelSize: 1,
        padding: 'same',
        activation: 'softmax' // Pixel-wise classification
    }));

    return model;
}

function createLSTM(config) {
    const model = tf.sequential();
    model.add(tf.layers.lstm({
        units: config.units || 50,
        inputShape: [config.timeSteps, config.features],
        returnSequences: false
    }));
    model.add(tf.layers.dense({ units: config.outputs || 1 }));
    return model;
}

function createTransformer(config) {
    const input = tf.input({ shape: [config.timeSteps, config.features] });
    const d_model = config.d_model || 64;
    let x = tf.layers.conv1d({ filters: d_model, kernelSize: 1, padding: 'same', activation: 'linear' }).apply(input);
    const query = tf.layers.dense({ units: d_model }).apply(x);
    const key = tf.layers.dense({ units: d_model }).apply(x);
    const value = tf.layers.dense({ units: d_model }).apply(x);
    x = tf.layers.dense({ units: d_model * 2, activation: 'relu' }).apply(x);
    x = tf.layers.dense({ units: d_model }).apply(x);
    x = tf.layers.globalAveragePooling1d().apply(x);
    const output = tf.layers.dense({ units: config.outputs || 1 }).apply(x);
    const model = tf.model({ inputs: input, outputs: output });
    return model;
}

// --- Training ---

async function trainModel({ modelId, data, config }) {
    const model = modelRegistry.get(modelId);
    if (!model) throw new Error(\`Model \${modelId} not found\`);

    const xs = tf.tensor(data.inputs, data.inputShape);
    const ys = tf.tensor(data.outputs, data.outputShape);

    const { epochs, batchSize, validationSplit } = config;

    model.compile({
        optimizer: config.optimizer || "adam",
        loss: config.loss || "meanSquaredError",
        metrics: config.metrics || ["mse"],
    });

    await model.fit(xs, ys, {
        epochs: epochs || 50,
        batchSize: batchSize || 32,
        validationSplit: validationSplit || 0.1,
        callbacks: {
            onEpochEnd: (epoch, logs) => {
                self.postMessage({
                    action: "EPOCH_END",
                    payload: { modelId, epoch, logs },
                });
            },
        },
    });

    xs.dispose();
    ys.dispose();

    return { modelId, status: "TRAINED" };
}

// --- Prediction ---

async function predictModel({ modelId, inputs, inputShape }) {
    const model = modelRegistry.get(modelId);
    if (!model) throw new Error(\`Model \${modelId} not found\`);

    const xs = tf.tensor(inputs, inputShape);
    const prediction = model.predict(xs);
    const result = await prediction.array();

    xs.dispose();
    prediction.dispose();

    return result;
}

// --- Utilities ---

async function saveModel({ modelId, name }) {
    const model = modelRegistry.get(modelId);
    if (!model) throw new Error(\`Model \${modelId} not found\`);
    await model.save(\`downloads://\${name}\`);
    return { status: "SAVED", name };
}

async function loadModel({ modelId, url }) {
    const model = await tf.loadLayersModel(url);
    modelRegistry.set(modelId, model);
    return { modelId, status: "LOADED" };
}

function disposeModel({ modelId }) {
    const model = modelRegistry.get(modelId);
    if (model) {
        model.dispose();
        modelRegistry.delete(modelId);
    }
    return { status: "DISPOSED" };
}
      `;

      const blob = new Blob([workerCode], { type: 'application/javascript' });
      this.worker = new Worker(URL.createObjectURL(blob));
    }
  }

  static {
    if (this.worker) {
      this.worker.onmessage = (e) => {
        const { id, status, payload, action } = e.data;

        // Handle progress updates (e.g., EPOCH_END) without resolving the promise yet
        if (action === "EPOCH_END") {
          console.log(`[Training] Epoch ${payload.epoch}: loss = ${payload.logs.loss}`);
          return;
        }

        if (this.pending.has(id)) {
          const { resolve, reject } = this.pending.get(id);
          this.pending.delete(id);
          if (status === "SUCCESS") resolve(payload);
          else reject(new Error(payload));
        }
      };
    }
  }

  static _send(action, payload) {
    const id = this.msgId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.worker.postMessage({ id, action, payload });
    });
  }

  /**
   * Creates a machine learning model in the worker.
   * @method createModel
   * @memberof nn
   * @param {Object} params - Contains: type (model type: 'dense', 'cnn', 'lstm', 'transformer', 'segmentation').
   * @param {Object} args - Configuration object for the model (e.g., units, timeSteps, features).
   * @param {Object} data - Not used by this function.
   * @returns {Promise<ModelProxy>} A proxy object to control the model.
   */
  static async createModel({ params = {}, args = {}, data } = {}) {
    const modelId = `model_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const type = params.type || "dense";
    const config = args; // Direct assignment, NO backward compatibility

    await this._send("CREATE", { modelId, type, config });

    // Return a proxy object that remembers its ID and config
    return new ModelProxy(modelId, config);
  }

  static async loadModel({ params = {}, args, data } = {}) {
    const modelId = `model_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`;
    const url = params.url;

    if (!url) {
      throw new Error("URL is required to load a model.");
    }

    await this._send("LOAD", { modelId, url });

    return new ModelProxy(modelId, {});
  }
}

/**
 * Proxy class representing a model living in the worker.
 */
class ModelProxy {
  constructor(modelId, config = {}) {
    this.id = modelId;
    this.config = config;
  }

  /**
   * Preprocesses 1D data into LSTM-ready 3D format.
   * @method preprocess
   * @param {Object} params - Contains: inputWindow (timeSteps), outputWindow (predictions).
   * @param {Array} data - 1D array of values.
   * @returns {Array} [X, y] where X is 3D array and y is 2D array.
   */
  preprocess({ params = {}, data } = {}) {
    const inputWindow = params.inputWindow || this.config.timeSteps || 1;
    const outputWindow = params.outputWindow || 1;
    const series = data;

    if (!Array.isArray(series)) {
      throw new Error("Data must be a 1D array.");
    }

    const X = [];
    const y = [];

    // Sliding window
    for (let i = 0; i <= series.length - inputWindow - outputWindow; i++) {
      const inputSeq = series.slice(i, i + inputWindow).map(val => [val]); // Shape: [timeSteps, features=1]
      const outputSeq = series.slice(i + inputWindow, i + inputWindow + outputWindow); // Shape: [outputWindow]

      X.push(inputSeq);
      y.push(outputSeq);
    }

    return [X, y];
  }

  /**
   * Trains the model with provided data.
   * @method train
   * @param {Object} params - Training config (epochs, etc.).
   * @param {Object|Array} data - Can be { inputs, outputs } OR [inputs, outputs].
   */
  async train({ params = {}, args, data } = {}) {
    let inputs, outputs;

    // Handle [X, y] format
    if (Array.isArray(data) && data.length === 2) {
      inputs = data[0];
      outputs = data[1];
    } else if (typeof data === 'object' && data.inputs && data.outputs) {
      inputs = data.inputs;
      outputs = data.outputs;
    } else {
      // Fallback or cache key handling (omitted helper for brevity in this strict refactor unless needed, assuming direct data for now based on request)
      // If user passes string, we could still support it, but let's stick to the requested simplification first.
      // Re-adding cache support briefly to be safe.
      if (typeof data === 'string') {
        const cache = globalThis.hydro?.cache;
        if (cache) {
          const cached = await cache.get(data);
          if (cached) {
            inputs = cached.data.inputs;
            outputs = cached.data.outputs;
          }
        }
      }
    }

    if (!inputs || !outputs) {
      throw new Error("Invalid data format. Provide [inputs, outputs] or {inputs, outputs}.");
    }

    return nn._send("TRAIN", {
      modelId: this.id,
      data: { inputs, outputs },
      config: params
    });
  }

  /**
   * Generates predictions.
   * @method predict
   * @param {Array} data - Input data. If 1D and matches timeSteps, it's auto-reshaped.
   */
  async predict({ params = {}, args, data } = {}) {
    let inputs = data;
    let inputShape = params.inputShape;

    // Auto-reshape if 1D and we know the timeSteps
    if (Array.isArray(data) && !Array.isArray(data[0]) && this.config.timeSteps) {
      if (data.length === this.config.timeSteps) {
        // Reshape to [1, timeSteps, 1]
        inputs = [data.map(v => [v])];
        // We don't strictly need to pass inputShape if the tensor inference works, 
        // but let's pass it if we can derive it.
        // inputShape = [1, this.config.timeSteps, 1];
      }
    }

    return nn._send("PREDICT", {
      modelId: this.id,
      inputs: inputs,
      inputShape: inputShape
    });
  }

  /**
   * Saves the model to the local file system (browser downloads).
   * @method save
   * @memberof ModelProxy
   * @param {Object} params - Contains: name (filename for the model).
   * @param {Object} args - Not used by this function.
   * @param {Object} data - Not used by this function.
   * @returns {Promise<Object>} Save status.
   * 
   * @example
   * await model.save({
   *   params: { name: 'my-trained-model' }
   * });
   */
  async save({ params = {}, args, data } = {}) {
    return nn._send("SAVE", {
      modelId: this.id,
      name: params.name || 'model'
    });
  }

  /**
   * Disposes the model from memory in the worker.
   * @method dispose
   * @memberof ModelProxy
   * @param {Object} params - Not used by this function.
   * @param {Object} args - Not used by this function.
   * @param {Object} data - Not used by this function.
   * @returns {void}
   * 
   * @example
   * model.dispose();
   */
  dispose({ params, args, data } = {}) {
    nn._send("DISPOSE", { modelId: this.id });
  }
}
