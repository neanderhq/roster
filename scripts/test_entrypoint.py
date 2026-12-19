"""Verify entrypoint bindings and managed adapters in the production image."""
from pathlib import Path
import subprocess
import tempfile
import unittest
import os


class StarterEntrypointTests(unittest.TestCase):
    def test_literal_secret_entrypoint(self):
        # Values are data even when they look like shell syntax; never eval/source.
        value = "$(touch /tmp/neander-entrypoint-executed) equals= quote'\" # dollar$"
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp) / "environment"
            publisher_url = "https://fixture.example.test/cloud/auth/first-publisher"
            bundle.write_text(
                f"JOBS_SECRET={value}\nNEANDER_AUTH_FIRST_PUBLISHER_URL={publisher_url}\n"
                "NEANDER_AUTH_CREDENTIAL_MODE=app-pass\n"
            )
            bundle.chmod(0o644)  # Fake sentinel readable by each non-root image user.
            command = ["node", "-e", (
                "if(require('fs').existsSync('/tmp/neander-entrypoint-executed'))process.exit(2);"
                "process.stdout.write([process.env.JOBS_SECRET,process.env.NEANDER_AUTH_FIRST_PUBLISHER_URL,"
                "process.env.NEANDER_AUTH_CREDENTIAL_MODE].join('\\n'))"
            )]
            result = subprocess.run([
                "docker", "run", "--rm", "-v", f"{bundle}:/run/secrets/neander_environment:ro",
                os.environ.get('NEANDER_TEMPLATE_IMAGE', 'neander-app-starter:ci'), *command,
            ], capture_output=True, text=True, timeout=30, check=True)
            self.assertEqual(result.stdout, f"{value}\n{publisher_url}\napp-pass")

    def test_unknown_key_is_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            bundle = Path(tmp) / "environment"
            bundle.write_text("PATH=/untrusted\n")
            bundle.chmod(0o644)
            result = subprocess.run([
                "docker", "run", "--rm", "-v", f"{bundle}:/run/secrets/neander_environment:ro",
                os.environ.get('NEANDER_TEMPLATE_IMAGE', 'neander-app-starter:ci'),
                "node", "-e", "process.stdout.write('executed')",
            ], capture_output=True, text=True, timeout=30)
            self.assertNotEqual(result.returncode, 0)
            self.assertEqual(result.stdout, "")

    def test_outbox_route_loads_the_native_scheduler(self):
        # The shared-runtime startup adapter patches this SDK's Node module.
        command = """
const assert = require('node:assert/strict');
const { registerHooks } = require('node:module');
const { pathToFileURL } = require('node:url');
const nativeScheduler = pathToFileURL(require.resolve('@aws-sdk/client-scheduler')).href;
let loadedScheduler = false;
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    if (result.url === nativeScheduler) loadedScheduler = true;
    return result;
  },
});
(async () => {
  try {
    const { routeModule } = require('./.next/server/app/api/jobs/outbox/route.js');
    await routeModule.ensureUserland();
    assert.equal(typeof routeModule.userland.POST, 'function');
    assert.ok(loadedScheduler, 'the outbox route must load the native SDK used by the runtime adapter');
  } finally {
    hooks.deregister();
  }
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
        result = subprocess.run([
            "docker", "run", "--rm", os.environ.get('NEANDER_TEMPLATE_IMAGE', 'neander-app-starter:ci'),
            "node", "-e", command,
        ], capture_output=True, text=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stderr)

    def test_publisher_route_loads_the_mounted_adapter(self):
        with tempfile.TemporaryDirectory() as tmp:
            adapter = Path(tmp) / "publisher.cjs"
            adapter.write_text(
                "exports.requestFirstPublisher = async () => Response.json({email: 'owner@example.test'});\n"
            )
            adapter.chmod(0o644)
            command = """
const assert = require('node:assert/strict');
Object.assign(process.env, {
  APP_URL: 'https://roster.example.test',
  NEANDER_AUTH_FIRST_PUBLISHER_URL: 'https://runtime.example.test/cloud/auth/first-publisher',
  NEANDER_PUBLISHED_RUNTIME_URL: 'https://runtime.example.test',
  NEANDER_AUTH_CREDENTIAL_MODE: 'app-pass',
  NEANDER_AUTH_PROJECT_ID: 'demo-roster-fixture',
  NEANDER_AUTH_TENANT_ID: 'fixture-tenant',
  NEANDER_AUTH_API_KEY: 'roster-fixture-key',
});
globalThis.rosterDb = {
  execute: async () => ({rows: []}),
  transaction: async (run) => run({
    execute: async () => ({rows: [{count: 0}]}),
    insert: () => ({values: async () => {}}),
  }),
};
(async () => {
  let linkRequests = 0;
  globalThis.fetch = async (url, options) => {
    assert.match(String(url), /^https:\\/\\/identitytoolkit\\.googleapis\\.com\\/v1\\/accounts:sendOobCode\\?/);
    assert.equal(options.redirect, 'error');
    assert.equal(JSON.parse(options.body).email, 'owner@example.test');
    linkRequests++;
    return Response.json({});
  };
  const { routeModule } = require('./.next/server/app/api/publisher-setup/route.js');
  await routeModule.ensureUserland();
  const response = await routeModule.userland.POST(new Request(`${process.env.APP_URL}/api/publisher-setup`, {
    method: 'POST',
    headers: {origin: process.env.APP_URL, 'content-type': 'application/json'},
    body: JSON.stringify({action: 'send-link', email: 'owner@example.test'}),
  }));
  assert.equal(response.status, 200, await response.text());
  assert.equal(linkRequests, 1);
})().catch((error) => { console.error(error); process.exitCode = 1; });
"""
            result = subprocess.run([
                "docker", "run", "--rm", "-v", f"{adapter}:/run/secrets/publisher.cjs:ro",
                os.environ.get('NEANDER_TEMPLATE_IMAGE', 'neander-app-starter:ci'), "node", "-e", command,
            ], capture_output=True, text=True, timeout=30)
            self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
