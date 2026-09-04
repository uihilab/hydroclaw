import { spawn, ChildProcess } from 'child_process';
import * as path from 'path';

export class PythonBridge {
  private pythonProcess: ChildProcess;

  constructor() {
    const scriptPath = path.resolve(__dirname, '../../compute/app.py');
    // In a real environment, you'd want to use a specific venv python executable
    this.pythonProcess = spawn('python', [scriptPath]);

    this.pythonProcess.stderr?.on('data', (data) => {
      console.error(`[PythonBridge Error]: ${data}`);
    });
  }

  public async executeTask(action: string, payload: any): Promise<any> {
    return new Promise((resolve, reject) => {
      const request = JSON.stringify({ action, payload }) + '\n';
      
      const onData = (data: Buffer) => {
        try {
          const result = JSON.parse(data.toString().trim());
          this.pythonProcess.stdout?.off('data', onData);
          resolve(result);
        } catch (e) {
          console.error('[PythonBridge] Error parsing JSON response', e);
        }
      };

      this.pythonProcess.stdout?.on('data', onData);
      this.pythonProcess.stdin?.write(request);
    });
  }

  public close() {
    this.pythonProcess.kill();
  }
}
