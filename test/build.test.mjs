import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { buildSite, normalizeOpenRouterModels } from "../scripts/build.mjs";
import { PROVIDERS, TOOL_GUIDES } from "../src/catalog.mjs";

const DOCS = path.resolve("docs");

test("normalizeOpenRouterModels filters $0 text models and ranks coding models first", () => {
  const sample = [
    { id: "paid/model", name: "Paid", pricing: { prompt: "0.001", completion: "0.002" }, context_length: 128000 },
    { id: "img/only:free", name: "Image Only", pricing: { prompt: "0", completion: "0" }, architecture: { output_modalities: ["image"] } },
    { id: "vendor/general:free", name: "General", pricing: { prompt: "0", completion: "0" }, context_length: 128000, architecture: { output_modalities: ["text"] } },
    { id: "z-ai/glm-5.3:free", name: "GLM 5.3", pricing: { prompt: "0", completion: "0" }, context_length: 1000000, architecture: { output_modalities: ["text"] } },
  ];
  const res = normalizeOpenRouterModels(sample);
  assert.equal(res.length, 2);
  assert.equal(res[0].id, "z-ai/glm-5.3:free");
  assert.equal(res[0].is_coding_focus, true);
  assert.equal(res[1].id, "vendor/general:free");
});

test("offline build generates home, 7 provider SEO pages, 4 guide pages, JSON feeds, sitemap, robots, and llms.txt", async () => {
  const summary = await buildSite({ offline: true });
  assert.equal(summary.pagesGenerated, 1 + PROVIDERS.length + TOOL_GUIDES.length);
  assert.ok(fs.existsSync(path.join(DOCS, "index.html")));
  assert.ok(fs.existsSync(path.join(DOCS, "sitemap.xml")));
  assert.ok(fs.existsSync(path.join(DOCS, "robots.txt")));
  assert.ok(fs.existsSync(path.join(DOCS, "llms.txt")));
  assert.ok(fs.existsSync(path.join(DOCS, ".nojekyll")));

  const modelsJson = JSON.parse(fs.readFileSync(path.join(DOCS, "api/models.json"), "utf8"));
  assert.ok(modelsJson.models.length > 0);
  const providersJson = JSON.parse(fs.readFileSync(path.join(DOCS, "api/providers.json"), "utf8"));
  assert.equal(providersJson.providers.length, PROVIDERS.length);

  for (const p of PROVIDERS) {
    assert.ok(fs.existsSync(path.join(DOCS, "providers", p.slug, "index.html")));
  }
  for (const g of TOOL_GUIDES) {
    assert.ok(fs.existsSync(path.join(DOCS, "guides", g.slug, "index.html")));
  }
});
