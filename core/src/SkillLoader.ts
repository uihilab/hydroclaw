import * as fs from 'fs';
import * as path from 'path';

export interface SkillMetadata {
  namespace: string;
  runtime: 'javascript' | 'python' | 'external';
  description: string;
  entrypoint: string; // The path to the file to execute
  parametersSchema?: any; // Optional JSON schema for parameters
}

export class SkillLoader {
  private registry: SkillMetadata[] = [];
  
  // Scans a given root directory recursively for skill.json files
  public scanDirectory(dir: string): void {
    if (!fs.existsSync(dir)) return;

    const files = fs.readdirSync(dir);
    for (const file of files) {
      const fullPath = path.join(dir, file);
      const stat = fs.statSync(fullPath);
      
      if (stat.isDirectory()) {
        this.scanDirectory(fullPath);
      } else if (file.endsWith('.skill.json')) {
        try {
          const content = fs.readFileSync(fullPath, 'utf8');
          const metadata = JSON.parse(content) as SkillMetadata;
          
          // Resolve the entrypoint relative to the json file
          metadata.entrypoint = path.resolve(dir, metadata.entrypoint);
          
          this.registry.push(metadata);
          console.log(`[SkillLoader] Successfully loaded skill: ${metadata.namespace}`);
        } catch (e) {
          console.error(`[SkillLoader] Failed to load skill metadata at ${fullPath}`, e);
        }
      }
    }
  }

  public getRegistry(): SkillMetadata[] {
    return this.registry;
  }
}
