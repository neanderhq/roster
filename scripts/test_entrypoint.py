"""Verify literal secret handling in the locally built production image."""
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


if __name__ == "__main__":
    unittest.main()
