#!/usr/bin/env node
import { main, showError } from '../src/cli.js';

main(process.argv.slice(2)).catch((error) => {
  console.error(`quantshell-praxis: ${error.message}`);
  if (process.argv.includes('--app')) showError(error.message);
  process.exitCode = 1;
});
