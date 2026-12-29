import assert from 'node:assert/strict';
import { mkdtemp, mkdir, writeFile, readFile, readdir, cp, rm, realpath } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { registerHooks } from 'node:module';
import test from 'node:test';
import { buildPlugin } from '../dist/index.mjs';

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(), 'asterism-plugin-build-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  return root;
}
async function put(root, path, contents) {
  await mkdir(dirname(join(root, path)), { recursive: true });
  await writeFile(join(root, path), contents);
}
async function manifest(root, id, build, metadata = {}) {
  await put(root, 'package.json', JSON.stringify({ name: id, type: 'module', ...metadata, asterism: { id, build } }));
}
const load = (build, path) => import(pathToFileURL(join(build.outputDirectory, path)).href);
async function files(root) {
  return (await Promise.all((await readdir(root, { withFileTypes: true })).map(async entry => entry.isDirectory()
    ? (await files(join(root, entry.name))).map(path => entry.name + '/' + path) : [entry.name]))).flat();
}
const hooksFor = map => registerHooks({ resolve(specifier, context, next) {
  return map[specifier] ? { url: map[specifier], shortCircuit: true } : next(specifier, context);
} });

test('independent provider graphs share objects, classes and live exports with runtime, storage and two consumers in both realms', async t => {
  const root = await fixture(t);
  const provider = join(root, 'provider');
  await manifest(provider, 'fixture.provider', { runtime: 'runtime.ts', storage: 'storage.ts', renderer: 'renderer.ts',
    public: { runtime: ['@fixture/api'], renderer: ['@fixture/api'] } },
  { name: '@fixture/api', exports: { '.': { browser: './api/renderer.ts', default: './api/state.ts' } } });
  await put(provider, 'api/state.ts', 'export const state = {}; export class Token {}; export let count = 0; export function increment() { count++; }');
  await put(provider, 'api/renderer.ts', 'export * from "./state.ts";');
  for (const entry of ['runtime', 'storage', 'renderer']) await put(provider, entry + '.ts', 'export * from "@fixture/api";');
  const provided = await buildPlugin({ root: provider });
  const consumers = [];
  for (const name of ['one', 'two']) {
    const consumer = join(root, name);
    await manifest(consumer, 'fixture.' + name, { runtime: 'entry.ts', renderer: 'entry.ts' }, { peerDependencies: { '@fixture/api': '*' } });
    await put(consumer, 'entry.ts', 'import { state, Token, count, increment } from "@fixture/api"; export { state, Token, increment }; export const read = () => count;');
    await put(consumer, 'node_modules/@fixture/api/package.json', JSON.stringify({ name: '@fixture/api', type: 'module', exports: './index.js' }));
    await put(consumer, 'node_modules/@fixture/api/index.js', 'throw new Error("Consumer-private API must never be selected");');
    consumers.push(await buildPlugin({ root: consumer }));
  }
  for (const realm of ['runtime', 'renderer']) {
    const hooks = hooksFor({ '@fixture/api': pathToFileURL(join(provided.outputDirectory, provided.artifact.public[realm]['@fixture/api'])).href });
    try {
      const api = await load(provided, provided.artifact.public[realm]['@fixture/api']);
      const implementation = await load(provided, provided.artifact[realm]);
      assert.equal(implementation.state, api.state);
      if (realm === 'runtime') assert.equal((await load(provided, provided.artifact.storage)).state, api.state);
      const loaded = await Promise.all(consumers.map(consumer => load(consumer, consumer.artifact[realm])));
      assert.equal(loaded[0].state, api.state);
      assert.equal(loaded[1].state, api.state);
      assert.ok(new loaded[0].Token() instanceof api.Token);
      assert.equal(loaded[1].read(), 0);
      api.increment();
      assert.equal(loaded[0].read(), 1);
      assert.equal(loaded[1].read(), 1);
    } finally { hooks.deregister(); }
  }
  assert.deepEqual(consumers[0].artifact.imports, { runtime: ['@fixture/api'], renderer: ['@fixture/api'] });
});

test('nested helpers record only used realm-specific peer requests; public-only entries do not execute during build', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.public', { public: { runtime: ['@fixture/api/runtime'], renderer: ['@fixture/api/renderer'] } }, {
    name: '@fixture/api', exports: { './runtime': './runtime.ts', './renderer': './renderer.ts' },
    peerDependencies: { '@other/api': '*', '@unused/api': '*', zod: '*', react: '*', '@asterism-app/sdk': '*', 'radix-ui': '*' },
  });
  await put(root, 'runtime.ts', 'export * from "./runtime-helper.ts"; throw new Error("Never execute at build time");');
  await put(root, 'runtime-helper.ts', 'export { external } from "@other/api/contracts"; export { z } from "zod"; export { definePlugin } from "@asterism-app/sdk/runtime";');
  await put(root, 'renderer.ts', 'export * from "./renderer-helper.ts"; throw new Error("Never execute at build time");');
  await put(root, 'renderer-helper.ts', 'export { Button } from "@asterism-app/sdk/ui"; export { Tooltip } from "radix-ui"; export { external } from "@other/api/renderer"; export { createElement } from "react";');
  const result = await buildPlugin({ root });
  assert.deepEqual(result.artifact.imports.runtime, ['@asterism-app/sdk/runtime', '@other/api/contracts', 'zod']);
  assert.deepEqual(result.artifact.imports.renderer, ['@asterism-app/sdk/ui', '@other/api/renderer', 'radix-ui', 'react']);
  assert.equal(result.artifact.runtime, undefined);
  assert.equal(result.artifact.renderer, undefined);
  assert.deepEqual(Object.keys(result.artifact.public.runtime), ['@fixture/api/runtime']);
  assert.deepEqual(Object.keys(result.artifact.public.renderer), ['@fixture/api/renderer']);
});

// Without the peer declaration the plugin would bundle or resolve a private copy, splitting React context or Zod classes.
test('application-supplied modules must be peer dependencies; undeclared backend packages fail the build', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.boundaries', { runtime: 'entry.ts' });
  await put(root, 'entry.ts', 'export { z } from "zod";');
  await assert.rejects(buildPlugin({ root }), /zod is supplied by the application; declare zod in peerDependencies/u);
  // A plugin built before the application supplied the package bundled it privately; rebuilding requires the peer declaration.
  await manifest(root, 'fixture.boundaries', { renderer: 'entry.ts' }, { dependencies: { 'radix-ui': '*' } });
  await put(root, 'entry.ts', 'export { Tooltip } from "radix-ui";');
  await assert.rejects(buildPlugin({ root }), /radix-ui is supplied by the application; declare radix-ui in peerDependencies/u);
  await manifest(root, 'fixture.boundaries', { renderer: 'entry.ts' }, { peerDependencies: { '@asterism-app/ui': '*' } });
  await put(root, 'entry.ts', 'export { Button } from "@asterism-app/ui/ui/button";');
  await assert.rejects(buildPlugin({ root }), /@asterism-app\/ui\/ui\/button is not a module the application supplies in renderer/u);
  await manifest(root, 'fixture.boundaries', { runtime: 'entry.ts' });
  await put(root, 'entry.ts', 'export { thing } from "undeclared";');
  await assert.rejects(buildPlugin({ root }), /Backend import undeclared is not declared/u);
  await assert.rejects(readFile(join(root, 'dist/artifact.json')), { code: 'ENOENT' });
});

test('renderer CommonJS dependencies consume host and provider ESM values without a browser require', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.cjs-renderer', { renderer: 'entry.ts', public: { renderer: ['@fixture/local'] } },
    { dependencies: { 'private-cjs': '*', '@fixture/local': '*' }, peerDependencies: { react: '*', '@fixture/api': '*' } });
  await put(root, 'entry.ts', 'export { state, Token, local, lazy } from "private-cjs";');
  await put(root, 'node_modules/private-cjs/package.json', JSON.stringify({ name: 'private-cjs', main: 'index.cjs' }));
  await put(root, 'node_modules/private-cjs/index.cjs', `
    exports.state = require("react").state;
    exports.Token = require("@fixture/api/contracts").Token;
    exports.local = require("@fixture/local").local;
    exports.lazy = () => import("./lazy.cjs");
  `);
  await put(root, 'node_modules/private-cjs/lazy.cjs', 'exports.state = require("react").state;');
  await put(root, 'node_modules/react/package.json', JSON.stringify({ name: 'react', main: 'index.cjs' }));
  await put(root, 'node_modules/react/index.cjs', 'throw new Error("Private React must not be bundled");');
  await put(root, 'node_modules/@fixture/local/package.json', JSON.stringify({ name: '@fixture/local', type: 'module', exports: './local.js' }));
  await put(root, 'node_modules/@fixture/local/local.js', 'export const local = {};');
  await put(root, 'host.mjs', 'export const state = {}; export class Token {}');
  const result = await buildPlugin({ root });
  const hostUrl = pathToFileURL(await realpath(join(root, 'host.mjs'))).href;
  const host = await import(hostUrl);
  const hooks = hooksFor({ react: hostUrl, '@fixture/api/contracts': hostUrl });
  try {
    // Native ESM has no require, just like the browser. Loading executes the bundled CJS wrapper.
    const output = await load(result, result.artifact.renderer);
    assert.equal(output.state, host.state);
    assert.equal(output.local, (await load(result, result.artifact.public.renderer['@fixture/local'])).local);
    assert.ok(new output.Token() instanceof host.Token);
    assert.equal((await output.lazy()).state, host.state);
    assert.deepEqual(result.artifact.imports.renderer, ['@fixture/api/contracts', 'react']);
  } finally { hooks.deregister(); }
});

test('bundled ESM and CommonJS helpers load builtins and shared peers without devDependencies', async t => {
  const root = await fixture(t);
  const config = { runtime: 'entry.ts', storage: 'storage.ts', bundleRuntime: ['helper'] };
  const metadata = { devDependencies: { helper: '*' }, peerDependencies: { '@fixture/api': '*' } };
  await manifest(root, 'fixture.bundle', config, metadata);
  await put(root, 'entry.ts', `
    import { createRequire } from "node:module";
    const require = createRequire(import.meta.url);
    export const readFile = require("fs").readFile;
    export { token } from "helper";
    export { default as common } from "helper/common.cjs";
  `);
  await put(root, 'storage.ts', 'export { default as common } from "helper/common.cjs";');
  await put(root, 'node_modules/helper/package.json', JSON.stringify({ name: 'helper', type: 'module', main: 'index.js' }));
  await put(root, 'node_modules/helper/index.js', 'export { token } from "@fixture/api";');
  await put(root, 'node_modules/helper/common.cjs', `
    exports.readFile = require("fs").readFile;
    exports.token = require("@fixture/api/contracts").token;
  `);
  const result = await buildPlugin({ root });
  await rm(join(root, 'node_modules'), { recursive: true });
  await put(root, 'shared.mjs', 'export const token = {};');
  const shared = pathToFileURL(await realpath(join(root, 'shared.mjs'))).href;
  const hooks = hooksFor({ '@fixture/api': shared, '@fixture/api/contracts': shared });
  try {
    assert.deepEqual(result.artifact.imports.runtime, ['@fixture/api', '@fixture/api/contracts']);
    const runtime = await load(result, result.artifact.runtime);
    const storage = await load(result, result.artifact.storage);
    assert.equal(runtime.token, (await import(shared)).token);
    assert.equal(runtime.common.token, runtime.token);
    assert.equal(runtime.common.readFile, runtime.readFile);
    assert.equal(storage.common, runtime.common);
  } finally { hooks.deregister(); }
  await manifest(root, 'fixture.bundle', { ...config, bundleRuntime: ['@fixture/api'] }, metadata);
  await assert.rejects(buildPlugin({ root }), /Only private build-time packages/);
});

test('backend output keeps installed packages as bare imports that resolve from a relocated package with their own conditions', async t => {
  const root = await fixture(t);
  const original = join(root, 'original');
  await manifest(original, 'fixture.private', { runtime: 'entry.ts' }, { dependencies: { dual: '*' } });
  await put(original, 'entry.ts', 'import { createRequire } from "node:module"; import { mode } from "dual"; export const imported = mode; export const required = createRequire(import.meta.url)("dual").mode;');
  await put(original, 'node_modules/dual/package.json', JSON.stringify({ name: 'dual', type: 'module', exports: { import: './index.js', require: './index.cjs' } }));
  await put(original, 'node_modules/dual/index.js', 'export const mode = "import";');
  await put(original, 'node_modules/dual/index.cjs', 'exports.mode = "require";');
  const built = await buildPlugin({ root: original });
  assert.ok((await readFile(join(built.outputDirectory, built.artifact.runtime), 'utf8')).includes('from "dual"'));
  const relocated = join(root, 'relocated');
  await cp(original, relocated, { recursive: true });
  await rm(original, { recursive: true });
  const artifact = JSON.parse(await readFile(join(relocated, 'dist/artifact.json'), 'utf8'));
  const result = await import(pathToFileURL(join(relocated, 'dist', artifact.runtime)).href);
  assert.equal(result.imported, 'import'); assert.equal(result.required, 'require');
  assert.deepEqual(built.artifact.imports.runtime, []);
  for (const path of (await files(join(relocated, 'dist'))).filter(path => path.endsWith('.mjs'))) {
    assert.ok(!(await readFile(join(relocated, 'dist', path), 'utf8')).includes(original));
  }
});

test('renderer CSS namespace includes plugin and stylesheet identity; public and lazy stylesheet closure is eager and deduped', async t => {
  const root = await fixture(t);
  const results = [];
  for (const id of ['one', 'two']) {
    const dir = join(root, id);
    await manifest(dir, 'fixture.' + id, { renderer: 'entry.ts', public: { renderer: ['@fixture/css-' + id] } },
      { name: '@fixture/css-' + id, exports: './public.ts' });
    await put(dir, 'entry.ts', 'import css from "./one.module.css"; export const className = css.shared; export const lazy = () => import("./lazy.ts");');
    await put(dir, 'one.module.css', '.shared { color: red; }');
    await put(dir, 'public.ts', 'import css from "./two.module.css"; export const publicClassName = css.shared;');
    await put(dir, 'two.module.css', '.shared { color: blue; }');
    await put(dir, 'lazy.ts', 'import "./lazy.css"; export const value = 1;');
    await put(dir, 'lazy.css', '.lazy-only { color: green; }');
    const result = await buildPlugin({ root: dir });
    const entry = await load(result, result.artifact.renderer);
    const pub = await load(result, result.artifact.public.renderer['@fixture/css-' + id]);
    assert.notEqual(entry.className, pub.publicClassName);
    assert.ok(result.artifact.stylesheets.length > 0, 'CSS emitted after Vite generation must be recorded');
    assert.equal(new Set(result.artifact.stylesheets).size, result.artifact.stylesheets.length);
    const css = (await Promise.all(result.artifact.stylesheets.map(path => readFile(join(result.outputDirectory, path), 'utf8')))).join('\n');
    assert.ok(css.includes(entry.className)); assert.ok(css.includes(pub.publicClassName)); assert.ok(css.includes('.lazy-only'));
    await entry.lazy();
    results.push(entry.className);
  }
  assert.notEqual(results[0], results[1]);
});

test('URL directory assets retain sibling resources, normal URL imports and Vite workers are emitted', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.assets', { renderer: 'entry.ts' });
  await put(root, 'entry.ts', 'import directory from "./resources/?url"; import file from "./resources/worker.js?url"; export { directory, file }; export const worker = () => new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });');
  await put(root, 'resources/worker.js', 'fetch("./nested/table.bin");');
  await put(root, 'resources/nested/table.bin', 'table-data');
  await put(root, 'worker.ts', 'postMessage("worker-payload");');
  const result = await buildPlugin({ root });
  const output = await load(result, result.artifact.renderer);
  assert.equal(await readFile(new URL('nested/table.bin', output.directory), 'utf8'), 'table-data');
  assert.equal(await readFile(new URL('worker.js', output.directory), 'utf8'), 'fetch("./nested/table.bin");');
  assert.equal(await readFile(new URL(output.file), 'utf8'), 'fetch("./nested/table.bin");');
  assert.ok((await files(result.outputDirectory)).some(path => path.includes('worker-') && path.endsWith('.js')));
  for (const file of (await files(result.outputDirectory)).filter(path => /\.(?:mjs|js)$/u.test(path))) {
    const text = await readFile(join(result.outputDirectory, file), 'utf8');
    assert.ok(!text.includes(await realpath(root)), 'Virtual asset IDs must not leak author-machine paths into output comments');
  }
});

test('a successful build replaces the whole output; a failed build leaves the previous output and no temporary directory', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.publish', { runtime: 'entry.ts' });
  await put(root, 'entry.ts', 'export const lazy = () => import("./lazy.ts");');
  await put(root, 'lazy.ts', 'export const value = "old";');
  const first = await buildPlugin({ root });
  const before = await files(first.outputDirectory);
  await put(root, 'entry.ts', 'this is invalid javascript !');
  await assert.rejects(buildPlugin({ root }));
  assert.deepEqual(await files(first.outputDirectory), before);
  assert.deepEqual((await readdir(root)).filter(name => name.startsWith('.asterism-build-')), []);
  await put(root, 'entry.ts', 'export const value = "new";');
  const second = await buildPlugin({ root });
  assert.equal(second.outputDirectory, first.outputDirectory);
  // Earlier chunks do not accumulate: the output holds exactly the latest build.
  assert.deepEqual((await files(second.outputDirectory)).sort(), ['artifact.json', 'backend/runtime.mjs']);
});

test('public specifiers resolve through the providing package exports, including installed authoring packages', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.installed-provider', { runtime: 'entry.ts', public: { runtime: ['@fixture/installed/contracts', '@fixture/installed/runtime'] } },
    { dependencies: { '@fixture/installed': '*' } });
  await put(root, 'entry.ts', 'export { singleton } from "@fixture/installed/runtime";');
  await put(root, 'node_modules/@fixture/installed/package.json', JSON.stringify({ name: '@fixture/installed', type: 'module', exports: { './contracts': './src/contracts.ts', './runtime': './src/runtime.ts' } }));
  await put(root, 'node_modules/@fixture/installed/src/contracts.ts', 'export const singleton = {};');
  await put(root, 'node_modules/@fixture/installed/src/runtime.ts', 'export { singleton } from "@fixture/installed/contracts";');
  const result = await buildPlugin({ root });
  const implementation = await load(result, result.artifact.runtime);
  const contracts = await load(result, result.artifact.public.runtime['@fixture/installed/contracts']);
  const runtime = await load(result, result.artifact.public.runtime['@fixture/installed/runtime']);
  assert.equal(implementation.singleton, contracts.singleton);
  assert.equal(runtime.singleton, contracts.singleton);
  assert.deepEqual(result.artifact.imports.runtime, []);
  // Another subpath of an owned public package cannot become a private copy.
  await put(root, 'entry.ts', 'export { singleton } from "@fixture/installed/other";');
  await assert.rejects(buildPlugin({ root }), /belongs to a public package of this plugin/u);
});

test('both executable realms reject imported test sources before publishing an artifact', async t => {
  for (const realm of ['runtime', 'renderer']) {
    const root = await fixture(t);
    await manifest(root, 'fixture.' + realm, { [realm]: 'entry.ts' });
    await put(root, 'entry.ts', 'import "./helper.test.ts"; export default {};');
    await put(root, 'helper.test.ts', 'globalThis.testCodeExecuted = true;');
    await assert.rejects(buildPlugin({ root }), /Runtime entry imports a test module/);
    await assert.rejects(readFile(join(root, 'dist/artifact.json')), { code: 'ENOENT' });
  }
});

test('renderer CSS Modules emit plugin-scoped classes with host tokens and zero @layer utilities, while unsupported host stylesheet imports are rejected', async t => {
  const root = await fixture(t);
  await manifest(root, 'fixture.styles', { renderer: 'src/entry.tsx' }, { peerDependencies: { '@asterism-app/sdk': '*', react: '*' } });
  await put(root, 'src/panel.module.css', '.card { display: flex; gap: 0.75rem; background: var(--card-shell); color: var(--muted-foreground); border-radius: var(--radius-md); }\n');
  await put(root, 'src/entry.tsx', 'import styles from "./panel.module.css"; export function View() { return <div className={styles.card} />; }\n');
  const result = await buildPlugin({ root });
  assert.equal(result.artifact.stylesheets.length, 1);
  const css = await readFile(join(result.outputDirectory, result.artifact.stylesheets[0]), 'utf8');
  assert.match(css, /\.asterism_[0-9a-f]{20}_card\b/u);
  assert.match(css, /var\(--card-shell\)/u);
  assert.match(css, /var\(--radius-md\)/u);
  assert.doesNotMatch(css, /@layer utilities\b/u);
  assert.doesNotMatch(css, /@layer base\b/u);
  assert.doesNotMatch(css, /:root\s*\{/u);

  // Removed Tailwind theme stylesheet is not supplied by the host.
  await put(root, 'src/entry.tsx', 'import "@asterism-app/sdk/ui/theme.css"; export function View() { return <div />; }\n');
  await assert.rejects(buildPlugin({ root }), /not a module the application supplies in renderer/u);
});
