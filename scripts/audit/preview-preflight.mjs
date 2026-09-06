/** Read-only, redacted preflight. Run with Node 22.6+ type stripping or Node 24.
 * Never opens a socket, reads an env file or changes a deployment. */
import {deploymentBoundaryIssues} from '../../src/config/deployment-boundary.ts';

const issues = deploymentBoundaryIssues({...process.env, VERCEL: '1', VERCEL_ENV: 'preview', VERCEL_TARGET_ENV: 'preview'});
console.log(JSON.stringify({
  check: 'houseos-isolated-preview-configuration',
  configurationPassed: issues.length === 0,
  credentialsAuthenticated: false,
  databaseSchemaVerified: false,
  productionChanged: false,
  issues,
  nextGate: issues.length ? 'Correct only Preview-scoped configuration. Do not modify Production.' :
    'Verify isolated credential provenance, migrations, build logs and authenticated smoke tests before calling the preview ready.',
}, null, 2));
process.exitCode = issues.length ? 1 : 0;
