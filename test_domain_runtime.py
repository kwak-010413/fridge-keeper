import importlib.util
import json
import shutil
import subprocess
import tempfile
import unittest
from pathlib import Path


ROOT = Path(__file__).resolve().parent
NODE = shutil.which("node") or shutil.which("node.exe")


@unittest.skipUnless(NODE, "Node.js is required to execute the JavaScript recommendation domain")
class RecommendationDomainRuntimeTests(unittest.TestCase):
    def test_real_domain_filters_expired_inventory_and_counts_alias_once(self):
        domain_text = (ROOT / "domain.mjs").read_text(encoding="utf-8")
        with tempfile.TemporaryDirectory() as directory:
            module_path = Path(directory) / "domain.mjs"
            module_path.write_text(domain_text, encoding="utf-8")
            script = f"""
import assert from 'node:assert/strict';
import {{ rankCatalogRecipes }} from {json.dumps(module_path.as_uri())};
const recipes = [
  {{ id: 'egg-aliases', ingredients: ['계란', '달걀'], optional: [], minutes: 5 }},
  {{ id: 'expired-milk', ingredients: ['우유'], optional: [], minutes: 5 }},
];
const ranked = rankCatalogRecipes(recipes, [
  {{ name: '달걀', expiryDate: '2026-12-12' }},
  {{ name: '우유', expiryDate: '2026-12-01' }},
  {{ name: '두부' }},
], '2026-12-10');
assert.deepEqual(ranked.map((result) => result.recipe.id), ['egg-aliases']);
assert.deepEqual(ranked[0].matching, ['계란']);
assert.equal(ranked[0].matchRatio, 1);
console.log(JSON.stringify({{ ids: ranked.map((result) => result.recipe.id), matchRatio: ranked[0].matchRatio }}));
"""
            result = subprocess.run(
                [NODE, "--input-type=module", "-e", script],
                cwd=ROOT,
                check=True,
                capture_output=True,
                text=True,
            )
        output = json.loads(result.stdout)
        self.assertEqual(output["ids"], ["egg-aliases"])
        self.assertEqual(output["matchRatio"], 1)


if __name__ == "__main__":
    unittest.main()
