// Loads apps/api/.env.test when it exists (local runs). In CI the variables come from the workflow.
// Jest gives each test file its own copy of process.env, so values are assigned explicitly
// (process.loadEnvFile would only change the parent process).
const fs = require('node:fs');
const path = require('node:path');
const { parseEnv } = require('node:util');

const file = path.join(__dirname, '..', '.env.test');
if (fs.existsSync(file)) {
  for (const [key, value] of Object.entries(parseEnv(fs.readFileSync(file, 'utf8')))) {
    if (process.env[key] === undefined) {
      process.env[key] = value;
    }
  }
}
process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = process.env.LOG_LEVEL || 'silent';
