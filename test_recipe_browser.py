import shutil
import subprocess
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parent


class RecipeRecommendationContractTests(unittest.TestCase):
    def test_backend_keeps_render_and_api_key_contract(self):
        app = (ROOT / "app.js").read_text(encoding="utf-8")
        api = (ROOT / "server.py").read_text(encoding="utf-8")
        render = (ROOT / "render.yaml").read_text(encoding="utf-8")
        self.assertIn('fetch("/api/recommend"', app)
        self.assertIn('os.getenv("OPENAI_API_KEY")', api)
        self.assertIn("uvicorn server:app", render)
        self.assertNotIn("OPENAI_API_KEY", app)

    @unittest.skipUnless(shutil.which("node") or shutil.which("node.exe"), "Node.js is required")
    def test_clicking_each_mode_runs_only_its_callback(self):
        node = shutil.which("node") or shutil.which("node.exe")
        script = """
import assert from 'node:assert/strict';
import { bindRecipeModeActions } from './recipe-actions.mjs';
const listeners = [];
const calls = [];
bindRecipeModeActions({ addEventListener: (_name, fn) => listeners.push(fn) }, {
  onAi: () => calls.push('ai'),
  onLocal: () => calls.push('local'),
});
assert.equal(listeners.length, 1);
function click(mode, disabled = false) {
  listeners[0]({ target: { closest: () => ({ dataset: { recipeMode: mode }, disabled }) } });
}
click('ai');
click('local');
click('ai', true);
assert.deepEqual(calls, ['ai', 'local']);
console.log('AI click=1, local click=0 API calls, disabled click ignored');
"""
        result = subprocess.run(
            [node, "--input-type=module", "-e", script],
            cwd=ROOT,
            check=True,
            capture_output=True,
            text=True,
        )
        self.assertIn("AI click=1", result.stdout)


if __name__ == "__main__":
    unittest.main()
