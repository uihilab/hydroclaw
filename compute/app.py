import sys
import json
import importlib.util
import os
import traceback

def load_and_execute_module(entrypoint, payload):
    try:
        # Check if file exists
        if not os.path.exists(entrypoint):
            return {"status": "error", "message": f"Python script not found at {entrypoint}"}

        # Dynamically load the module from the absolute path provided by Node.js
        module_name = os.path.splitext(os.path.basename(entrypoint))[0]
        spec = importlib.util.spec_from_file_location(module_name, entrypoint)
        module = importlib.util.module_from_spec(spec)
        sys.modules[module_name] = module
        spec.loader.exec_module(module)

        # The convention is that python skills must have a `run(payload)` function
        if hasattr(module, 'run'):
            result = module.run(payload)
            return {
                "status": "success",
                "result": result
            }
        else:
            return {"status": "error", "message": f"Module {module_name} is missing the required 'run' function."}
    except Exception as e:
        return {"status": "error", "message": f"Execution failed: {str(e)}", "traceback": traceback.format_exc()}


def main():
    # Dynamic stdin/stdout RPC bridge
    for line in sys.stdin:
        try:
            req = json.loads(line)
            action = req.get("action")
            
            res = {}
            if action == "dynamic_load":
                entrypoint = req.get("payload", {}).get("entrypoint")
                payload = req.get("payload", {}).get("payload", {})
                res = load_and_execute_module(entrypoint, payload)
            else:
                res = {"status": "error", "message": f"Unknown bridge action: '{action}'"}
            
            print(json.dumps(res))
        except Exception as e:
            print(json.dumps({"status": "error", "message": str(e)}))
        sys.stdout.flush()

if __name__ == "__main__":
    main()
